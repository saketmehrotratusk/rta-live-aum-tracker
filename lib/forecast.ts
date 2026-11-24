// Quarter Predictor assumptions (Q3 / Q4 FY27), saved for everyone in Supabase (app_settings "quarter_forecast").
export interface Forecast {
  aumGrowth: number; // industry AUM growth from today's level, % a year (0 = flat at today's AUM)
  yieldChgQ: number; // MF yield change per quarter, %
  otherGrowthQ: { CAMS: number; KFINTECH: number }; // other (non-AUM) revenue growth per quarter, %
  opexGrowthQ: { CAMS: number; KFINTECH: number }; // opex growth Q3 -> Q4, %
  depY: { CAMS: number; KFINTECH: number }; // depreciation, ₹ Cr a year
  otherIncQ: { CAMS: number; KFINTECH: number }; // other income, ₹ Cr a quarter
  interestQ: { CAMS: number; KFINTECH: number }; // interest, ₹ Cr a quarter
  taxPct: { CAMS: number; KFINTECH: number }; // tax rate, %
}
export interface SavedForecast extends Forecast {
  savedAt: string | null;
}

export const DEFAULT_FORECAST: Forecast = {
  aumGrowth: 0,
  yieldChgQ: -0.75,
  otherGrowthQ: { CAMS: 0, KFINTECH: 0 },
  opexGrowthQ: { CAMS: 0, KFINTECH: 0 },
  depY: { CAMS: 100, KFINTECH: 0 },
  otherIncQ: { CAMS: 14, KFINTECH: 0 },
  interestQ: { CAMS: 1, KFINTECH: 0 },
  taxPct: { CAMS: 25, KFINTECH: 25 },
};

const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const pair = (v: unknown, lo = -50, hi = 100) => {
  const o = (v ?? {}) as Record<string, unknown>;
  const c = n(o.CAMS, lo, hi), k = n(o.KFINTECH, lo, hi);
  return c == null || k == null ? null : { CAMS: c, KFINTECH: k };
};

/** Strictly validate an untrusted value; null if anything is off. */
export function parseForecast(v: unknown): Forecast | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const aumGrowth = n(o.aumGrowth, -50, 100), yieldChgQ = n(o.yieldChgQ, -50, 50);
  const otherGrowthQ = pair(o.otherGrowthQ), opexGrowthQ = pair(o.opexGrowthQ);
  // below-EBITDA lines added later: values saved before them fall back to the defaults
  const opt = (x: unknown, d: { CAMS: number; KFINTECH: number }, hi: number) => (x === undefined ? d : pair(x, 0, hi));
  const depY = opt(o.depY, DEFAULT_FORECAST.depY, 1e5), otherIncQ = opt(o.otherIncQ, DEFAULT_FORECAST.otherIncQ, 1e5);
  const interestQ = opt(o.interestQ, DEFAULT_FORECAST.interestQ, 1e5), taxPct = opt(o.taxPct, DEFAULT_FORECAST.taxPct, 60);
  if (aumGrowth == null || yieldChgQ == null || !otherGrowthQ || !opexGrowthQ || !depY || !otherIncQ || !interestQ || !taxPct) return null;
  return { aumGrowth, yieldChgQ, otherGrowthQ, opexGrowthQ, depY, otherIncQ, interestQ, taxPct };
}
