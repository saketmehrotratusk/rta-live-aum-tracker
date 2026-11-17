import "server-only";
import { revalidatePath } from "next/cache";
import { istNow, scaleMultiples } from "../model";
import { NIFTY500_KEY, rebuildAum } from "./rebuildAum";
import { dailyCandles, NIFTY500_SYMBOL, NIFTY_SYMBOL } from "./yahoo";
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
 * plus NIFTY 50 and NIFTY 500, then rebuild the modelled industry AUM.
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

    // NIFTY 500 closes drive the excl.-debt AUM model. Uploaded NSE rows are never overwritten.
    const n500 = await dailyCandles(NIFTY500_SYMBOL, from, to);
    if (n500.length) {
      const { data: nseDays } = await sb.from("index_closes").select("d").eq("index_key", NIFTY500_KEY).eq("source", "nse").gte("d", from).lte("d", to);
      const nse = new Set((nseDays ?? []).map((r) => String(r.d)));
      const rows = n500.filter((c) => !nse.has(c.d)).map((c) => ({ index_key: NIFTY500_KEY, d: c.d, close: c.close, source: "yahoo", updated_at: new Date().toISOString() }));
      if (rows.length) {
        const { error } = await sb.from("index_closes").upsert(rows, { onConflict: "index_key,d" });
        if (error) throw new Error(`index_closes: ${error.message}`);
      }
    }
    const missing500 = result.dates.filter((d) => !n500.some((c) => c.d === d));
    if (missing500.length) result.skipped.push(`NIFTY 500: Yahoo has no close for ${missing500.join(", ")}`);
    const rebuilt = await rebuildAum(`eod:${opts.trigger}`);
    result.aumDays = rebuilt.days;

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
