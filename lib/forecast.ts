// Quarter Predictor assumptions (Q3 / Q4 FY27), saved for everyone in Supabase (app_settings "quarter_forecast").
export interface Forecast {
  aumGrowth: number; // industry AUM growth from today's level, % a year (0 = flat at today's AUM)
  yieldChgQ: number; // MF yield change per quarter, %
  otherGrowthQ: { CAMS: number; KFINTECH: number }; // other (non-AUM) revenue growth per quarter, %
  opexGrowthQ: { CAMS: number; KFINTECH: number }; // opex growth Q3 -> Q4, %
}
export interface SavedForecast extends Forecast {
  savedAt: string | null;
}

export const DEFAULT_FORECAST: Forecast = { aumGrowth: 0, yieldChgQ: -0.75, otherGrowthQ: { CAMS: 0, KFINTECH: 0 }, opexGrowthQ: { CAMS: 0, KFINTECH: 0 } };

const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const pair = (v: unknown) => {
  const o = (v ?? {}) as Record<string, unknown>;
  const c = n(o.CAMS, -50, 100), k = n(o.KFINTECH, -50, 100);
  return c == null || k == null ? null : { CAMS: c, KFINTECH: k };
};

/** Strictly validate an untrusted value; null if anything is off. */
export function parseForecast(v: unknown): Forecast | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const aumGrowth = n(o.aumGrowth, -50, 100), yieldChgQ = n(o.yieldChgQ, -50, 50);
  const otherGrowthQ = pair(o.otherGrowthQ), opexGrowthQ = pair(o.opexGrowthQ);
  if (aumGrowth == null || yieldChgQ == null || !otherGrowthQ || !opexGrowthQ) return null;
  return { aumGrowth, yieldChgQ, otherGrowthQ, opexGrowthQ };
}
