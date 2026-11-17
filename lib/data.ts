/** exd = industry AUM excl. debt (NIFTY 500 model); tot = excl. debt + debt core (growth-rate model). */
export type Basis = "exd" | "tot";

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
  tot: number;
  exd: number; // excl. debt
  debt: number; // debt core (excl. liquid & overnight)
  n500: number; // NIFTY 500 close that day
  rep: boolean; // month-end anchor day (actual), otherwise modelled
  prov: boolean; // after the last month-end anchor
}

export interface Dataset {
  company: { key: string; ticker: string; name: string };
  asOf: string;
  prices: PriceRow[];
  aum: AumRow[];
  debtRate: number; // annual debt growth rate used by the model
}

export const BASIS_LABEL: Record<Basis, string> = { exd: "Excl. debt", tot: "Total" };
export const BASIS_UNIT: Record<Basis, string> = { exd: "AUM excl. debt", tot: "total AUM" };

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
