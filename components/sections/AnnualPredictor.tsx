"use client";
import type { ReactNode } from "react";
import type { AumRow, Basis } from "@/lib/data";
import { ANNUAL_YEARS, type AnnualCo, type AumMethod, type Forecast } from "@/lib/forecast";
import type { RtaKey } from "@/lib/quarterly";
import { fmtShort, inr } from "@/lib/stats";
import { Band } from "../ui";
import type { Col } from "./QuarterPredictor";

const DAY = 86400000;
const NIFTY_AUTO = 0.12; // blank NIFTY 500 level = today's level +12% a year
const TARGET_AUTO = 0.15; // blank AUM target = +15% a year
const METHODS: { v: AumMethod; l: string }[] = [
  { v: "nifty", l: "NIFTY 500 levels + flows" },
  { v: "growth", l: "Simple AUM growth" },
  { v: "target", l: "Industry AUM targets" },
];

interface Year {
  label: string;
  sub: string;
  est: boolean;
  endAum: number | null;
  aum: number | null;
  share: number | null;
  yieldBps: number | null;
  mf: number | null;
  other: number | null;
  total: number | null;
  opex: number | null;
  ebitda: number | null;
  oi: number | null;
  int: number | null;
  dep: number | null;
  pbt: number | null;
  pat: number | null;
  eps: number | null;
}

export default function AnnualPredictor({
  cur,
  name,
  basis,
  basisUnit,
  aumRows,
  fy26,
  fy27,
  q4Aum,
  shares,
  fc,
  field,
  edit,
  editNullable,
  setMethod,
  saveBar,
}: {
  cur: RtaKey;
  name: string;
  basis: Basis;
  basisUnit: string;
  aumRows: AumRow[];
  fy26: Col | null;
  fy27: Col;
  q4Aum: number | null;
  shares: number | null;
  fc: Forecast;
  field: (k: string, v: number | null) => string;
  edit: (k: string, v: string, set: (n: number) => Forecast) => void;
  editNullable: (k: string, v: string, set: (n: number | null) => Forecast) => void;
  setMethod: (m: AumMethod) => void;
  saveBar: ReactNode;
}) {
  const a = fc.annual;
  const co = a.co[cur];
  const L = aumRows[aumRows.length - 1];
  const nNow = L.n500;
  // the NIFTY-linked part and the debt part of today's AUM on the dashboard's basis
  const eqNow = basis === "tot" ? L.exd : basis === "ehs" ? L.ehs : L.eq;
  const debtNow = basis === "tot" ? L.debt : 0;
  const yrsFromNow = (fy: number) => (Date.parse(`20${fy}-03-31T00:00:00Z`) - Date.parse(L.d + "T00:00:00Z")) / DAY / 365;
  const fys = [27, ...ANNUAL_YEARS];
  const niftyAt = (i: number) => a.nifty[i] ?? nNow * Math.pow(1 + NIFTY_AUTO, yrsFromNow(fys[i]));

  // Year-end (31 March) industry AUM by method; the year's average AUM = mean of its opening and closing levels.
  const endAum = fys.map((fy, i) => {
    const t = yrsFromNow(fy);
    if (a.method === "nifty") return eqNow * (niftyAt(i) / nNow) * Math.pow(1 + a.flowPct / 100, t) + debtNow * Math.pow(1 + a.debtGrowth / 100, t);
    if (a.method === "target") {
      if (i === 0) return q4Aum;
      return a.target[i - 1] ?? (q4Aum == null ? null : q4Aum * Math.pow(1 + TARGET_AUTO, fy - 27));
    }
    return null;
  });
  const avgAum = ANNUAL_YEARS.map((fy, k) => {
    if (a.method === "growth") return fy27.aum == null ? null : fy27.aum * Math.pow(1 + a.growth / 100, fy - 27);
    const s = endAum[k], e = endAum[k + 1];
    return s == null || e == null ? null : (s + e) / 2;
  });

  const y27 = fy27.aum ? (fy27.mf / (fy27.aum * fy27.share)) * 1e4 : null;
  const below = cur === "CAMS";
  const years: Year[] = [
    ...(fy26
      ? [
          {
            label: fy26.label,
            sub: "actual",
            est: false,
            endAum: null,
            aum: fy26.aum,
            share: fy26.share,
            yieldBps: fy26.aum ? (fy26.mf / (fy26.aum * fy26.share)) * 1e4 : null,
            mf: fy26.mf,
            other: fy26.other,
            total: fy26.total,
            opex: fy26.opex,
            ebitda: fy26.ebitda,
            oi: fy26.oi,
            int: fy26.int,
            dep: fy26.dep,
            pbt: fy26.pbt,
            pat: fy26.pat,
            eps: fy26.eps,
          },
        ]
      : []),
    {
      label: fy27.label,
      sub: "Quarter Predictor",
      est: true,
      endAum: a.method === "growth" ? null : endAum[0],
      aum: fy27.aum,
      share: fy27.share,
      yieldBps: y27,
      mf: fy27.mf,
      other: fy27.other,
      total: fy27.total,
      opex: fy27.opex,
      ebitda: fy27.ebitda,
      oi: fy27.oi,
      int: fy27.int,
      dep: fy27.dep,
      pbt: fy27.pbt,
      pat: fy27.pat,
      eps: fy27.eps,
    },
    ...ANNUAL_YEARS.map((fy, k): Year => {
      const n = fy - 27;
      const aum = avgAum[k];
      const share = Math.max(0, fy27.share + (n * co.shareChgPp) / 100);
      const yieldBps = y27 == null ? null : y27 * Math.pow(1 + co.yieldChgY / 100, n);
      const mf = aum == null || yieldBps == null ? null : (aum * share * yieldBps) / 1e4;
      const other = fy27.other * Math.pow(1 + co.otherGrowthY / 100, n);
      const total = mf == null ? null : mf + other;
      const opex = fy27.opex == null ? null : fy27.opex * Math.pow(1 + co.opexGrowthY / 100, n);
      const ebitda = total == null || opex == null ? null : total - opex;
      const oi = below ? fy27.oi : null; // flat
      const int = below ? fy27.int : null; // flat
      const dep = below && fy27.dep != null ? fy27.dep * Math.pow(1 + co.depGrowthY / 100, n) : null;
      const pbt = below && ebitda != null && oi != null && int != null && dep != null ? ebitda + oi - int - dep : null;
      const pat = pbt == null ? null : pbt * (1 - fc.taxPct[cur] / 100);
      return {
        label: `FY${fy}E`,
        sub: "",
        est: true,
        endAum: a.method === "growth" ? null : endAum[k + 1],
        aum,
        share,
        yieldBps,
        mf,
        other,
        total,
        opex,
        ebitda,
        oi,
        int,
        dep,
        pbt,
        pat,
        eps: pat != null && shares ? pat / shares : null,
      };
    }),
  ];
  const first = years.find((y) => y.label === fy27.label)!;
  const last = years[years.length - 1];
  const cagrN = ANNUAL_YEARS[ANNUAL_YEARS.length - 1] - 27;
  const cagr = (f: (y: Year) => number | null) => {
    const s = f(first), e = f(last);
    return s && e && s > 0 && e > 0 ? Math.pow(e / s, 1 / cagrN) - 1 : null;
  };
  const pct = (v: number | null | undefined, dp = 1) => (v == null ? "—" : `${(v * 100).toFixed(dp)}%`);

  type Row = [string, (y: Year) => ReactNode, ((y: Year) => number | null) | null, string?];
  const rows: Row[] = [
    ...(a.method === "growth" ? [] : ([[`Industry ${basisUnit}, end-March (₹ Cr)`, (y) => inr(y.endAum), (y) => y.endAum]] as Row[])),
    [`Industry ${basisUnit}, year avg (₹ Cr)`, (y) => inr(y.aum), (y) => y.aum],
    [`${name} market share`, (y) => pct(y.share), null],
    ["AUM serviced, avg (₹ Cr)", (y) => inr(y.aum == null || y.share == null ? null : y.aum * y.share), (y) => (y.aum == null || y.share == null ? null : y.aum * y.share)],
    ["MF yield (bps)", (y) => y.yieldBps?.toFixed(2) ?? "—", null, "ms-yield"],
    [cur === "CAMS" ? "Asset-based MF revenue" : "MF Solutions revenue", (y) => inr(y.mf, 1), (y) => y.mf],
    [cur === "CAMS" ? "Non-asset MF + non-MF revenue" : "Issuer + International revenue", (y) => inr(y.other, 1), (y) => y.other],
    ["Total revenue", (y) => inr(y.total, 1), (y) => y.total, "ms-strong"],
    ["Opex (excl. depreciation)", (y) => inr(y.opex, 1), (y) => y.opex],
    ["EBITDA", (y) => inr(y.ebitda, 1), (y) => y.ebitda, "ms-strong"],
    ["EBITDA margin", (y) => pct(y.ebitda == null || !y.total ? null : y.ebitda / y.total), null],
    ...(below
      ? ([
          ["Other income", (y) => inr(y.oi, 1), (y) => y.oi],
          ["Interest", (y) => inr(y.int, 1), (y) => y.int],
          ["Depreciation", (y) => inr(y.dep, 1), (y) => y.dep],
          ["Profit before tax", (y) => inr(y.pbt, 1), (y) => y.pbt, "ms-strong"],
          ["PAT", (y) => inr(y.pat, 1), (y) => y.pat, "ms-strong"],
          ["PAT margin", (y) => pct(y.pat == null || !y.total ? null : y.pat / y.total), null],
          ["EPS (₹)", (y) => inr(y.eps, 2), (y) => y.eps, "ms-strong"],
        ] as Row[])
      : []),
  ];

  const coInputs: [keyof AnnualCo, string][] = [
    ["shareChgPp", "Market share change (pp a year)"],
    ["yieldChgY", "MF yield change (% a year)"],
    ["otherGrowthY", "Other revenue growth (% a year)"],
    ["opexGrowthY", "Opex growth (% a year)"],
    ...(below ? ([["depGrowthY", "Depreciation growth (% a year)"]] as [keyof AnnualCo, string][]) : []),
  ];
  const setCo = (k: keyof AnnualCo) => (n: number): Forecast => ({ ...fc, annual: { ...a, co: { ...a.co, [cur]: { ...co, [k]: n } } } });
  const setA = (patch: Partial<typeof a>): Forecast => ({ ...fc, annual: { ...a, ...patch } });

  return (
    <section className="pl-panel" aria-label="Annual predictor">
      <Band title={`${name} · annual predictor FY28E–FY30E`} unit="₹ Cr · builds on the FY27E above">
        {saveBar}
      </Band>
      <div className="vm-yearbar">
        <span className="vm-yearlbl">Industry AUM method</span>
        <div className="vm-seg" role="group" aria-label="Industry AUM method">
          {METHODS.map((m) => (
            <button key={m.v} type="button" aria-pressed={a.method === m.v} onClick={() => setMethod(m.v)}>
              {m.l}
            </button>
          ))}
        </div>
      </div>
      <div className="aa-controls">
        {a.method === "nifty" && (
          <>
            {fys.map((fy, i) => (
              <label key={fy} className="aa-field">
                NIFTY 500 · Mar-{fy}
                <input
                  className="aa-input ms-in"
                  inputMode="decimal"
                  placeholder={inr(niftyAt(i))}
                  value={field(`n${fy}`, a.nifty[i])}
                  onChange={(e) => editNullable(`n${fy}`, e.target.value, (n) => setA({ nifty: a.nifty.map((x, j) => (j === i ? n : x)) }))}
                />
              </label>
            ))}
            <label className="aa-field">
              Net inflows (% of AUM a year)
              <input className="aa-input ms-in" inputMode="decimal" value={field("flow", a.flowPct)} onChange={(e) => edit("flow", e.target.value, (n) => setA({ flowPct: n }))} />
            </label>
            {basis === "tot" && (
              <label className="aa-field">
                Debt AUM growth (% a year)
                <input className="aa-input ms-in" inputMode="decimal" value={field("dg", a.debtGrowth)} onChange={(e) => edit("dg", e.target.value, (n) => setA({ debtGrowth: n }))} />
              </label>
            )}
          </>
        )}
        {a.method === "growth" && (
          <label className="aa-field">
            Industry AUM growth (% a year)
            <input className="aa-input ms-in" inputMode="decimal" value={field("g", a.growth)} onChange={(e) => edit("g", e.target.value, (n) => setA({ growth: n }))} />
          </label>
        )}
        {a.method === "target" &&
          ANNUAL_YEARS.map((fy, i) => (
            <label key={fy} className="aa-field">
              Industry {basisUnit} · Mar-{fy} (₹ Cr)
              <input
                className="aa-input"
                inputMode="decimal"
                placeholder={inr(endAum[i + 1])}
                value={field(`t${fy}`, a.target[i])}
                onChange={(e) => editNullable(`t${fy}`, e.target.value, (n) => setA({ target: a.target.map((x, j) => (j === i ? n : x)) }))}
              />
            </label>
          ))}
      </div>
      <div className="aa-controls" style={{ paddingTop: 0 }}>
        {coInputs.map(([k, label]) => (
          <label key={k} className="aa-field">
            {name} {label.charAt(0).toLowerCase() + label.slice(1)}
            <input className="aa-input ms-in" inputMode="decimal" value={field(`a${cur}${k}`, co[k])} onChange={(e) => edit(`a${cur}${k}`, e.target.value, setCo(k))} />
          </label>
        ))}
      </div>
      <div className="ms-wrap">
        <table className="ms-t">
          <thead>
            <tr>
              <th scope="col"></th>
              {years.map((y) => (
                <th key={y.label} scope="col" className={y.est ? "qp-est" : ""}>
                  {y.label}
                  {y.sub && (
                    <>
                      <br />
                      <small>{y.sub}</small>
                    </>
                  )}
                </th>
              ))}
              <th scope="col">
                CAGR
                <br />
                <small>
                  {fy27.label.replace("E", "")}–FY{ANNUAL_YEARS[ANNUAL_YEARS.length - 1]}
                </small>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, fn, val, cls]) => {
              const g = val ? cagr(val) : null;
              return (
                <tr key={label} className={cls === "ms-strong" ? "ms-strong" : ""}>
                  <th scope="row">{label}</th>
                  {years.map((y) => (
                    <td key={y.label} className={`${y.est ? "qp-est" : ""} ${cls === "ms-yield" ? "ms-yield" : ""}`}>
                      {fn(y)}
                    </td>
                  ))}
                  <td>{g == null ? "" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
        {a.method === "nifty" && (
          <>
            End-March AUM = today&apos;s NIFTY-linked {basis === "tot" ? "AUM (equity + hybrid + solution + others)" : basisUnit} ₹{inr(eqNow)} Cr × (NIFTY 500 level ÷ today&apos;s {inr(nNow)}) × (1 +
            net inflows) per year{basis === "tot" && <>, plus today&apos;s debt AUM ₹{inr(debtNow)} Cr × (1 + debt growth) per year</>}. Blank NIFTY levels = today +{NIFTY_AUTO * 100}% a year
            (as of {fmtShort(L.d)}).{" "}
          </>
        )}
        {a.method === "growth" && <>Year-average AUM = {fy27.label}&apos;s average × (1 + growth) per year. </>}
        {a.method === "target" && (
          <>
            End-March AUM as typed (blank = +{TARGET_AUTO * 100}% a year from the Q4 FY27E average, ₹{inr(q4Aum)} Cr), on the dashboard&apos;s {basisUnit} basis.{" "}
          </>
        )}
        {a.method !== "growth" && "Year-average AUM = mean of the opening and closing end-March levels. "}
        From {fy27.label}: market share moves by the pp change a year, the MF yield by the % change a year (compounded); MF revenue = average AUM × share × yield;
        other revenue and opex grow at their rates.
        {below && ` Other income and interest stay at ${fy27.label}'s level; depreciation grows at its rate; tax ${fc.taxPct[cur]}% (Quarter Predictor input); EPS on ${inr(shares, 2)} Cr shares.`}{" "}
        All inputs here are saved for everyone with Save.
      </p>
    </section>
  );
}
