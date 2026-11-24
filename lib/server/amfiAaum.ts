import "server-only";
import { logOp, supabaseAdmin } from "./supabase";
import { amcKey } from "../amcRta";

// Fund-house-wise quarterly average AUM (all categories) from AMFI's public "Average AUM" page API.
// Read-only GETs; AMFI reports in ₹ lakh, stored here in ₹ Cr.
const BASE = "https://www.amfiindia.com/api/average-aum-fundwise";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 'July - September 2026' -> '2026-09-30' */
export function periodEnd(label: string): string | null {
  const m = label.match(/-\s*([A-Za-z]+)\s+(\d{4})/);
  if (!m) return null;
  const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[1].toLowerCase());
  if (mi < 0) return null;
  const d = new Date(Date.UTC(Number(m[2]), mi + 1, 0));
  return d.toISOString().slice(0, 10);
}

async function getJson(url: string) {
  const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0 (rta-live-aum-tracker, read-only)" } });
  if (!res.ok) throw new Error(`AMFI returned ${res.status} for ${url}`);
  return res.json();
}

/** Store the latest published quarter (no-op if already stored). */
export async function pullAmfiAaum(trigger: string) {
  const sb = supabaseAdmin();
  try {
    const years = ((await getJson(BASE)).data ?? []) as { id: number; financial_year: string }[];
    // newest FY first; at the start of a FY it may have no quarter yet, so fall back to the previous one
    for (const fy of years.slice(0, 2)) {
      const periods = ((await getJson(`${BASE}?fyId=${fy.id}`)).data?.periods ?? []) as { id: number; period: string }[];
      if (!periods.length) continue;
      const p = periods[0];
      const end = periodEnd(p.period);
      const body = await getJson(`${BASE}?fyId=${fy.id}&periodId=${p.id}`);
      const data = (body.data ?? []) as { MutualFundName: string; averageAUM?: Record<string, number | null> }[];
      if (data.length < 20) throw new Error(`Only ${data.length} fund houses in AMFI AAUM for ${p.period}`);
      const now = new Date().toISOString();
      const rows = data.map((r) => ({
        period: p.period,
        fy: fy.financial_year,
        period_end: end,
        name_key: amcKey(r.MutualFundName),
        name: r.MutualFundName,
        aaum_cr: Number(r.averageAUM?.average_aum_excluding_domestic_including_overseas ?? 0) / 100,
        fof_domestic_cr: Number(r.averageAUM?.average_aum_fund_of_funds_domestic ?? 0) / 100,
        updated_at: now,
      }));
      const { error } = await sb.from("amc_total_aaum").upsert(rows, { onConflict: "period,name_key" });
      if (error) throw new Error(error.message);
      const total = rows.reduce((a, r) => a + r.aaum_cr, 0);
      await logOp("amfi_aaum", "ok", `AMFI fund-wise AAUM ${p.period}: ${rows.length} fund houses, ₹${Math.round(total).toLocaleString("en-IN")} Cr`, { trigger });
      return { period: p.period, fundHouses: rows.length, totalCr: total };
    }
    throw new Error("No AMFI AAUM quarter found");
  } catch (e) {
    await logOp("amfi_aaum", "error", e instanceof Error ? e.message : String(e), { trigger });
    throw e;
  }
}
