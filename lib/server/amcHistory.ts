import "server-only";
import { parseTrackerHistory } from "../amcHistory";
import { AMC_TRACKER_URL } from "./amcAum";
import { logOp, supabaseAdmin } from "./supabase";

// AMC-wise daily equity AUM history, read from the AMC Live AUM Tracker's public endpoint
// (one read-only GET, no credentials; nothing is written there) and stored in our own
// app_settings "amc_equity_history" for the AMC-wise AUM section and the AMC-wise AUM basis.
const HISTORY_FROM = "2022-01-01";

export async function pullAmcHistory(trigger: string) {
  try {
    const to = new Date().toISOString().slice(0, 10);
    const url = new URL(`/api/aum-history-range?from=${HISTORY_FROM}&to=${to}`, AMC_TRACKER_URL).toString();
    const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": "rta-live-aum-tracker (read-only daily snapshot)" } });
    if (!res.ok) throw new Error(`AMC tracker history returned ${res.status}`);
    const h = parseTrackerHistory(await res.json(), new URL("/api/aum-history-range", AMC_TRACKER_URL).toString());
    if (!h || h.dates.length < 250 || h.amcs.length < 20) throw new Error(`AMC tracker history looks incomplete (${h?.dates.length ?? 0} days, ${h?.amcs.length ?? 0} AMCs); its format may have changed`);
    const { error } = await supabaseAdmin().from("app_settings").upsert({ key: "amc_equity_history", value: h, updated_at: h.syncedAt }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    const last = h.dates[h.dates.length - 1];
    await logOp("amc", "ok", `AMC-wise equity AUM history stored: ${h.amcs.length} AMCs, ${h.dates.length - h.amcFrom} AMC-wise days to ${last}`, { trigger });
    return { amcs: h.amcs.length, days: h.dates.length, amcDays: h.dates.length - h.amcFrom, last };
  } catch (e) {
    await logOp("amc", "error", `AMC history: ${e instanceof Error ? e.message : String(e)}`, { trigger });
    throw e;
  }
}
