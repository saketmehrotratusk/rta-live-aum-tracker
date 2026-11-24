import "server-only";
import { logOp, supabaseAdmin } from "./supabase";

// Per-AMC equity AUM, read from the public AMC Live AUM Tracker page (read-only: one GET of the
// public page, nothing is written there). The page embeds one record per AMC in its React payload.
export const AMC_TRACKER_URL = "https://amc-live-aum-tracker.vercel.app/";

export interface AmcRecord {
  slug: string;
  name: string;
  reportPeriod: string;
  reportedAumCr: number;
  liveAumCr: number;
  avg90AumCr: number | null;
}

/** Pull every AMC's record out of the page HTML. */
export function parseAmcPage(html: string): AmcRecord[] {
  const h = html.replace(/\\"/g, '"');
  const out = new Map<string, AmcRecord>();
  let i = h.indexOf('{"amcId":');
  while (i >= 0) {
    // the record ends at the matching close brace
    let depth = 0, j = i;
    for (; j < h.length; j++) {
      if (h[j] === "{") depth++;
      else if (h[j] === "}" && --depth === 0) break;
    }
    try {
      const o = JSON.parse(h.slice(i, j + 1)) as Record<string, unknown>;
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
      const rep = num(o.reportedAumCr), live = num(o.liveAumCr);
      if (typeof o.slug === "string" && typeof o.overviewName === "string" && typeof o.reportPeriod === "string" && rep != null && live != null && !out.has(o.slug)) {
        out.set(o.slug, { slug: o.slug, name: o.overviewName, reportPeriod: o.reportPeriod, reportedAumCr: rep, liveAumCr: live, avg90AumCr: num(o.avgLiveAumCr90d) });
      }
    } catch {
      // not a plain record (e.g. a fragment); skip it
    }
    i = h.indexOf('{"amcId":', j);
  }
  return [...out.values()];
}

/** Fetch the tracker page and store today's snapshot under `d` (the latest stored trading day). */
export async function pullAmcAum(trigger: string) {
  const sb = supabaseAdmin();
  try {
    const res = await fetch(AMC_TRACKER_URL, { cache: "no-store", headers: { "User-Agent": "rta-live-aum-tracker (read-only daily snapshot)" } });
    if (!res.ok) throw new Error(`AMC tracker returned ${res.status}`);
    const recs = parseAmcPage(await res.text());
    if (recs.length < 10) throw new Error(`Only ${recs.length} AMC records found on the AMC tracker page; its layout may have changed`);
    const { data: last } = await sb.from("daily_prices").select("d").eq("company_key", "CAMS").order("d", { ascending: false }).limit(1).maybeSingle();
    const d = last ? String(last.d) : new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const rows = recs.map((r) => ({
      d,
      slug: r.slug,
      name: r.name,
      report_period: r.reportPeriod,
      reported_aum_cr: r.reportedAumCr,
      live_aum_cr: r.liveAumCr,
      avg90_aum_cr: r.avg90AumCr,
      updated_at: now,
    }));
    const { error } = await sb.from("amc_equity_aum").upsert(rows, { onConflict: "d,slug" });
    if (error) throw new Error(error.message);
    const total = rows.reduce((a, r) => a + r.live_aum_cr, 0);
    await logOp("amc", "ok", `AMC equity AUM stored for ${d}: ${rows.length} AMCs, live ₹${Math.round(total).toLocaleString("en-IN")} Cr`, { trigger });
    return { d, amcs: rows.length, liveTotalCr: total };
  } catch (e) {
    await logOp("amc", "error", e instanceof Error ? e.message : String(e), { trigger });
    throw e;
  }
}
