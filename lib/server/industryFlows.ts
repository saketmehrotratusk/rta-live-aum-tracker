import "server-only";
import { parseTrackerFlows } from "../industryFlows";
import { AMC_TRACKER_URL } from "./amcAum";
import { logOp, supabaseAdmin } from "./supabase";

// AMFI industry monthly flows (SIP, equity net flows, bulk flows), read from the AMC Live AUM Tracker's
// public endpoint (one read-only GET, no credentials; nothing is written there) and stored in our own
// app_settings "industry_monthly_flows" for the Industry SIP section.
const FLOWS_URL = new URL("/api/industry-monthly-flows", AMC_TRACKER_URL).toString();

export async function pullIndustryFlows(trigger: string) {
  try {
    const res = await fetch(FLOWS_URL, { cache: "no-store", headers: { "User-Agent": "rta-live-aum-tracker (read-only daily snapshot)" } });
    if (!res.ok) throw new Error(`AMC tracker flows returned ${res.status}`);
    const pts = parseTrackerFlows(await res.json());
    if (!pts || pts.length < 24) throw new Error(`Only ${pts?.length ?? 0} monthly flow points from the AMC tracker; its format may have changed`);
    const syncedAt = new Date().toISOString();
    const value = { points: pts, source: FLOWS_URL, syncedAt };
    const { error } = await supabaseAdmin().from("app_settings").upsert({ key: "industry_monthly_flows", value, updated_at: syncedAt }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    const last = pts[pts.length - 1];
    await logOp("amc", "ok", `Industry monthly flows stored: ${pts.length} months to ${last.m}, SIP ₹${Math.round(last.sip).toLocaleString("en-IN")} Cr`, { trigger });
    return { months: pts.length, last: last.m };
  } catch (e) {
    await logOp("amc", "error", `Industry flows: ${e instanceof Error ? e.message : String(e)}`, { trigger });
    throw e;
  }
}
