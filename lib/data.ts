export type Basis = "eq" | "tot";

export interface PriceRow {
  d: string;
  c: number;
  mcap: number;
  pe: number | null;
  ps: number | null;
  nifty: number;
}

export interface AumRow {
  d: string;
  eq: number;
  tot: number;
  rep: boolean; // a reported anchor (true) or modelled between anchors (false)
}

export interface Dataset {
  company: { key: string; ticker: string; name: string };
  asOf: string;
  prices: PriceRow[];
  aum: AumRow[];
  anchors: { d: string; freq: string; eq: number; tot: number }[];
}

export const BASIS_LABEL: Record<Basis, string> = { eq: "Equity", tot: "Total" };
export const BASIS_UNIT: Record<Basis, string> = { eq: "equity AUM", tot: "total AUM" };

/** Joined daily rows: share price + industry AUM on the same session. */
export interface Joined {
  d: string;
  price: number;
  aum: number;
}

export function joined(ds: Dataset, basis: Basis): Joined[] {
  const px = new Map(ds.prices.map((p) => [p.d, p.c]));
  return ds.aum
    .filter((a) => px.has(a.d))
    .map((a) => ({ d: a.d, price: px.get(a.d)!, aum: a[basis] }));
}
