import "server-only";
import { revalidatePath } from "next/cache";
import { istNow, modelAum, niftyLookup, scaleMultiples } from "../model";
import { dailyCandles, NIFTY_SYMBOL } from "./yahoo";
import { logOp, supabaseAdmin } from "./supabase";

export interface EodResult {
  from: string;
  to: string;
  dates: string[];
  prices: { company: string; d: string; close: number }[];
  aumDays: number;
  skipped: string[];
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

/**
 * Store end-of-day closes from Yahoo Finance daily candles for every RTA with a Yahoo symbol,
 * plus NIFTY, and extend the modelled industry AUM to those dates.
 * Rows already sourced from Ace Equity are never overwritten.
 */
export async function runEod(opts: { from?: string; to?: string; trigger: string }): Promise<EodResult> {
  const sb = supabaseAdmin();
  const now = istNow();
  // Today's candle is only final after the close settles.
  const lastFinal = now.weekday && now.mins >= 15 * 60 + 40 ? now.d : addDays(now.d, -1);
  const to = opts.to && opts.to < lastFinal ? opts.to : lastFinal;

  const { data: companies, error: cErr } = await sb.from("companies").select("key,yahoo_symbol").not("yahoo_symbol", "is", null);
  if (cErr) throw new Error(cErr.message);

  // Default start: the day after the latest stored CAMS row, at most 30 days back.
  let from = opts.from;
  if (!from) {
    const { data: last } = await sb.from("daily_prices").select("d").eq("company_key", "CAMS").order("d", { ascending: false }).limit(1).maybeSingle();
    from = last ? addDays(String(last.d), 1) : addDays(to, -5);
    if (from < addDays(to, -30)) from = addDays(to, -30);
  }
  const result: EodResult = { from, to, dates: [], prices: [], aumDays: 0, skipped: [] };
  if (from > to) {
    await logOp("eod", "ok", `Nothing to store — already up to date through ${to}`, { trigger: opts.trigger });
    return result;
  }

  try {
    const niftyCandles = await dailyCandles(NIFTY_SYMBOL, from, to);
    const niftyByDate = new Map(niftyCandles.map((c) => [c.d, c.close]));
    result.dates = niftyCandles.map((c) => c.d);

    for (const co of companies ?? []) {
      const candles = await dailyCandles(String(co.yahoo_symbol), from, to);
      // Base for multiples: the last Ace Equity row (TTM EPS, sales, shares held there).
      const { data: base } = await sb
        .from("daily_prices")
        .select("d,close,mcap,pe,ps")
        .eq("company_key", co.key)
        .eq("source", "ace_equity")
        .order("d", { ascending: false })
        .limit(1)
        .maybeSingle();
      const { data: aceDays } = await sb.from("daily_prices").select("d").eq("company_key", co.key).eq("source", "ace_equity").gte("d", from).lte("d", to);
      const keep = new Set((aceDays ?? []).map((r) => String(r.d)));

      const rows = candles
        .filter((c) => !keep.has(c.d))
        .map((c) => {
          const m = base
            ? scaleMultiples({ c: Number(base.close), mcap: Number(base.mcap), pe: base.pe == null ? null : Number(base.pe), ps: base.ps == null ? null : Number(base.ps) }, c.close)
            : { mcap: null, pe: null, ps: null };
          return {
            company_key: co.key,
            d: c.d,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume,
            mcap: m.mcap,
            pe: m.pe,
            ps: m.ps,
            nifty: niftyByDate.get(c.d) ?? null,
            source: "yahoo",
            updated_at: new Date().toISOString(),
          };
        });
      if (rows.length) {
        const { error } = await sb.from("daily_prices").upsert(rows, { onConflict: "company_key,d" });
        if (error) throw new Error(`${co.key}: ${error.message}`);
      }
      rows.forEach((r) => result.prices.push({ company: co.key, d: r.d, close: r.close }));
      // Sessions NIFTY traded but Yahoo left blank for this stock
      const missing = niftyCandles.map((c) => c.d).filter((d) => !candles.some((c) => c.d === d) && !keep.has(d));
      if (missing.length) result.skipped.push(`${co.key}: Yahoo has no candle for ${missing.join(", ")}`);
    }

    // Extend modelled industry AUM to the new NIFTY dates (never touch reported anchor days).
    if (niftyCandles.length) {
      const { data: anchors } = await sb.from("industry_aum_anchors").select("d,equity,total").order("d");
      const before = (anchors ?? []).filter((a) => String(a.d) <= from);
      const firstAnchor = before.length ? String(before[before.length - 1].d) : from;
      // NIFTY closes from just before the anchor that applies to `from` (well under the 1000-row cap).
      const [{ data: niftyRows }, { data: reported }] = await Promise.all([
        sb.from("daily_prices").select("d,nifty").eq("company_key", "CAMS").order("d").gte("d", addDays(firstAnchor, -10)),
        sb.from("industry_aum_daily").select("d").eq("reported", true).gte("d", from).lte("d", to),
      ]);
      const rep = new Set((reported ?? []).map((r) => String(r.d)));
      const lookup = niftyLookup((niftyRows ?? []).map((r) => ({ d: String(r.d), nifty: r.nifty == null ? null : Number(r.nifty) })));
      const anc = (anchors ?? []).map((a) => ({ d: String(a.d), eq: Number(a.equity), tot: Number(a.total) }));
      const aumRows = niftyCandles
        .filter((c) => !rep.has(c.d))
        .map((c) => {
          const m = modelAum(anc, lookup, c.d, c.close);
          return m ? { d: c.d, equity: Math.round(m.eq * 100) / 100, total: Math.round(m.tot * 100) / 100, reported: false } : null;
        })
        .filter(Boolean);
      if (aumRows.length) {
        const { error } = await sb.from("industry_aum_daily").upsert(aumRows, { onConflict: "d" });
        if (error) throw new Error(`industry_aum_daily: ${error.message}`);
      }
      result.aumDays = aumRows.length;
    }

    revalidatePath("/");
    let msg = result.prices.length
      ? `Stored ${result.prices.length} close${result.prices.length === 1 ? "" : "s"} for ${result.dates.join(", ")}`
      : `No new trading days between ${from} and ${to}`;
    if (result.skipped.length) msg += ` · ${result.skipped.join("; ")}`;
    await logOp("eod", result.prices.length && !result.skipped.length ? "ok" : "warn", msg, { trigger: opts.trigger, ...result });
    return result;
  } catch (e) {
    await logOp("eod", "error", e instanceof Error ? e.message : String(e), { trigger: opts.trigger, from, to });
    throw e;
  }
}
