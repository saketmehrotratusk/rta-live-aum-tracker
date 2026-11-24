// Quarterly RTA P&L (data/rta_quarterly.json, built by scripts/build_quarterly.py) and helpers
// shared by the AUM Predictor and the Quarter Predictor.
import quarterly from "@/data/rta_quarterly.json";
import type { Joined } from "./data";
import { mean } from "./stats";

export type RtaKey = "CAMS" | "KFINTECH";
export const RTAS: { key: RtaKey; name: string }[] = [
  { key: "CAMS", name: "CAMS" },
  { key: "KFINTECH", name: "KFintech" },
];

export interface CamsQ {
  mfAsset: number;
  mfNonAsset: number;
  nonMf: number;
  total: number;
  opex: number;
  ebitda: number;
}
export interface KfinQ {
  mf: number;
  issuer: number;
  intl: number;
  total: number;
  pbit: number;
  pat: number;
}
export interface Quarter {
  q: string; // e.g. "Sep-26"
  end: string; // YYYY-MM, quarter-end month
  camsShare: number; // %
  CAMS: CamsQ;
  KFINTECH: KfinQ;
}
export const QUARTERS = quarterly.quarters as Quarter[];
export const QUARTERLY_SOURCE = quarterly.source;

/** MF revenue that moves with industry AUM (CAMS: asset-based; KFintech: MF Solutions). */
export const mfRev = (q: Quarter, k: RtaKey) => (k === "CAMS" ? q.CAMS.mfAsset : q.KFINTECH.mf);
/** Revenue that does not move with industry AUM (CAMS: non-asset MF + non-MF; KFintech: issuer + international). */
export const otherRev = (q: Quarter, k: RtaKey) => (k === "CAMS" ? q.CAMS.mfNonAsset + q.CAMS.nonMf : q.KFINTECH.issuer + q.KFINTECH.intl);
export const totalRev = (q: Quarter, k: RtaKey) => (k === "CAMS" ? q.CAMS.total : q.KFINTECH.total);
export const qShare = (q: Quarter, k: RtaKey) => (k === "CAMS" ? q.camsShare : 100 - q.camsShare) / 100;

/** The three months (YYYY-MM) of the quarter ending in YYYY-MM. */
export function quarterMonths(end: string) {
  const [y, m] = end.split("-").map(Number);
  return [m - 2, m - 1, m].map((mm) => `${y}-${String(mm).padStart(2, "0")}`);
}

/** Mean daily industry AUM over a quarter's sessions; null if the dashboard has none. */
export function quarterAvg(all: Joined[], end: string) {
  const months = quarterMonths(end);
  const inQ = all.filter((r) => months.includes(r.d.slice(0, 7)));
  return inQ.length ? mean(inQ.map((r) => r.aum)) : null;
}

/** Annualised MF yield (bps) for a reported quarter, on the dashboard's AUM base. */
export function quarterYield(all: Joined[], q: Quarter, k: RtaKey) {
  const avg = quarterAvg(all, q.end);
  return avg ? ((mfRev(q, k) * 4) / (avg * qShare(q, k))) * 1e4 : null;
}

/** CAMS below-EBITDA lines by quarter-end (consolidated, ₹ Cr; from the quarterly results table the user shared). */
export interface BelowLine {
  oi: number; // other income
  int: number; // interest
  dep: number; // depreciation
  pbt: number;
  tax: number; // tax rate, %
  pat: number; // net profit
  eps: number; // ₹
}
export const CAMS_BELOW: Record<string, BelowLine> = {
  "2025-03": { oi: 13, int: 2, dep: 23, pbt: 148, tax: 24, pat: 113, eps: 4.61 },
  "2025-06": { oi: 13, int: 2, dep: 21, pbt: 144, tax: 25, pat: 108, eps: 4.41 },
  "2025-09": { oi: 12, int: 2, dep: 25, pbt: 153, tax: 26, pat: 114, eps: 4.64 },
  "2025-12": { oi: 13, int: 2, dep: 25, pbt: 165, tax: 24, pat: 125, eps: 5.07 },
  "2026-03": { oi: 13, int: 2, dep: 28, pbt: 166, tax: 24, pat: 125, eps: 5.1 },
  "2026-06": { oi: 17, int: 1, dep: 25, pbt: 173, tax: 27, pat: 127, eps: 5.16 },
  "2026-09": { oi: 14, int: 1, dep: 28, pbt: 174, tax: 25, pat: 131, eps: 5.29 },
};
