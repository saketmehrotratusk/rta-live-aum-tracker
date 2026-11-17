// Valuation Model inputs, saved for everyone in Supabase (app_settings "valuation.<COMPANY>").
// Shared by the browser (initial state, Save) and the server (validation before storing).
import { RANGES, type Range } from "./stats";

/** Bear / Base / Bull; null = not typed (Bear/Bull follow Base, Base uses the default). */
export type Trio = [number | null, number | null, number | null];

export interface ValInputs {
  pat: Trio; // FY28E PAT, Rs Cr
  rev: Trio; // FY28E revenue, Rs Cr
  shares: number | null; // crore shares
  pe: Trio; // target PE (null = band default)
  ps: Trio; // target Mcap / Sales (null = band default)
  d27: number; // discount % FY27
  d26: number; // discount % FY26
}
export interface ValWeights {
  ratio: number;
  fit: number;
  pe: number;
  ps: number;
}
export interface ValMethods {
  ratioRange: Range;
  ratioMa: number;
  ratioToday: number;
  fitRange: Range;
  fitMa: number;
  fitToday: number;
}
export interface ValuationConfig {
  inputs: ValInputs;
  weights: ValWeights;
  methods: ValMethods;
  bandRange: Range;
}
export interface SavedValuation extends ValuationConfig {
  savedAt: string | null;
}

export const TODAY_DAYS = [0, 5, 10, 20];

export const DEFAULT_VALUATION: ValuationConfig = {
  inputs: { pat: [null, null, null], rev: [null, null, null], shares: null, pe: [null, null, null], ps: [null, null, null], d27: 20, d26: 10 },
  weights: { ratio: 30, fit: 15, pe: 50, ps: 5 },
  methods: { ratioRange: "3Y", ratioMa: 10, ratioToday: 0, fitRange: "3Y", fitMa: 10, fitToday: 0 },
  bandRange: "3Y",
};

const numIn = (v: unknown, lo: number, hi: number): number | null | undefined => {
  if (v === null) return null;
  const n = Number(v);
  return typeof v === "number" && Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; // undefined = invalid
};
const trio = (v: unknown, lo: number, hi: number): Trio | null => {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const t = v.map((x) => numIn(x, lo, hi));
  return t.some((x) => x === undefined) ? null : (t as Trio);
};

/** Strictly validate an untrusted config (database or Save request); null if anything is off. */
export function parseValuation(v: unknown): ValuationConfig | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const i = (o.inputs ?? {}) as Record<string, unknown>;
  const w = (o.weights ?? {}) as Record<string, unknown>;
  const m = (o.methods ?? {}) as Record<string, unknown>;
  const pat = trio(i.pat, 0, 1e7), rev = trio(i.rev, 0, 1e7), pe = trio(i.pe, 0, 1000), ps = trio(i.ps, 0, 1000);
  const shares = numIn(i.shares, 0.0001, 1e5);
  const d27 = numIn(i.d27, -50, 100), d26 = numIn(i.d26, -50, 100);
  if (!pat || !rev || !pe || !ps || shares === undefined || d27 == null || d26 == null) return null;
  const wt = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 100 && x % 5 === 0 ? x : null);
  const weights = { ratio: wt(w.ratio), fit: wt(w.fit), pe: wt(w.pe), ps: wt(w.ps) };
  if (Object.values(weights).some((x) => x == null)) return null;
  const rng = (x: unknown) => (RANGES.includes(x as Range) ? (x as Range) : null);
  const ma = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 1 && x <= 250 ? x : null);
  const td = (x: unknown) => (typeof x === "number" && TODAY_DAYS.includes(x) ? x : null);
  const methods = {
    ratioRange: rng(m.ratioRange),
    ratioMa: ma(m.ratioMa),
    ratioToday: td(m.ratioToday),
    fitRange: rng(m.fitRange),
    fitMa: ma(m.fitMa),
    fitToday: td(m.fitToday),
  };
  if (Object.values(methods).some((x) => x == null)) return null;
  const bandRange = rng(o.bandRange);
  if (!bandRange) return null;
  return {
    inputs: { pat, rev, shares, pe, ps, d27, d26 },
    weights: weights as ValWeights,
    methods: methods as ValMethods,
    bandRange,
  };
}

export const sameValuation = (a: ValuationConfig, b: ValuationConfig) => JSON.stringify(parseValuation(a)) === JSON.stringify(parseValuation(b));
