"use client";
import { useMemo, useState } from "react";
import type { AumRow, Basis } from "@/lib/data";
import { BASIS_TITLE, BASIS_UNIT } from "@/lib/data";
import { dow, fq, fy, inr, mean, monthFull, parseD } from "@/lib/stats";
import { Chg } from "../ui";
import { rtaShareFor } from "@/lib/rtaShare";
import type { RtaKey } from "@/lib/quarterly";

type Bucket = { key: string; label: string; vals: number[] };

function bucketize(rows: AumRow[], basis: Basis, keyOf: (d: string) => [string, string]): Bucket[] {
  const map = new Map<string, Bucket>();
  for (const r of rows) {
    const [k, l] = keyOf(r.d);
    if (!map.has(k)) map.set(k, { key: k, label: l, vals: [] });
    map.get(k)!.vals.push(r[basis]);
  }
  return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1)); // newest first
}

function SelRow({
  buckets,
  value,
  onChange,
  aria,
  base,
  cur,
}: {
  buckets: Bucket[];
  value: string;
  onChange: (v: string) => void;
  aria: string;
  base: number | null;
  cur?: boolean;
}) {
  const b = buckets.find((x) => x.key === value);
  const v = b ? mean(b.vals) : null;
  return (
    <tr className={cur ? "pl-cur" : undefined}>
      <td className="pl-c-sel">
        <select className="pl-sel" aria-label={aria} value={value} onChange={(e) => onChange(e.target.value)}>
          {buckets.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </select>
      </td>
      <td>
        <span className="pl-num">{inr(v)}</span>
      </td>
      <td className="pl-c-chg">{!cur && base != null && v != null ? <Chg v={base / v - 1} /> : null}</td>
      <td></td>
    </tr>
  );
}

function useRows(initial: string[]) {
  const [rows, setRows] = useState(initial);
  return [rows, (i: number, v: string) => setRows((r) => r.map((x, j) => (j === i ? v : x)))] as const;
}

export default function AumSummary({
  aum: industry,
  basis,
  asOf,
  debtRate,
  company,
}: {
  aum: AumRow[];
  basis: Basis;
  asOf: string;
  debtRate: number;
  company: RtaKey;
}) {
  // The RTA's own AUM: industry AUM × its share for that fiscal quarter (KFintech = industry − CAMS).
  const aum = useMemo(
    () =>
      industry.map((r) => {
        const q = `${fy(r.d)}-Q${fq(r.d)}`;
        const st = rtaShareFor(company, q, false), se = rtaShareFor(company, q, true);
        return { ...r, tot: r.tot * st, ehs: r.ehs * se, eq: r.eq * se };
      }),
    [industry, company],
  );
  const [hideWeekday, setHideWeekday] = useState(true);

  const years = useMemo(() => bucketize(aum, basis, (d) => [String(fy(d)), `FY ${fy(d)}`]), [aum, basis]);
  const quarters = useMemo(
    () => bucketize(aum, basis, (d) => [`${fy(d)}-Q${fq(d)}`, `Q${fq(d)} FY ${fy(d)}`]),
    [aum, basis],
  );
  const months = useMemo(
    () =>
      bucketize(aum, basis, (d) => {
        const x = parseD(d);
        return [d.slice(0, 7), `FY ${fy(d)} ${monthFull(x.getUTCMonth())}`];
      }),
    [aum, basis],
  );

  const [yRows, setY] = useRows([years[0]?.key, years[1]?.key].filter(Boolean) as string[]);
  const sameQLastYear = (() => {
    const [y, q] = quarters[0].key.split("-");
    return `${Number(y) - 1}-${q}`;
  })();
  const [qRows, setQ] = useRows([quarters[0].key, quarters[1]?.key, quarters[2]?.key, sameQLastYear].filter(Boolean) as string[]);
  const [mRows, setM] = useRows([months[0].key, months[1]?.key, months[2]?.key].filter(Boolean) as string[]);

  const vals = aum.map((r) => r[basis]);
  const n = vals.length;
  const avg = (from: number, to: number) => mean(vals.slice(Math.max(0, n - to), n - from));
  const last5 = avg(0, 5);
  const prev5 = avg(5, 10);
  const last20 = avg(0, 20);
  const last45 = avg(0, 45);
  const avg6m = avg(0, 125);

  // latest Mon–Fri calendar week
  const lastDate = parseD(aum[n - 1].d);
  const monday = new Date(lastDate);
  monday.setUTCDate(lastDate.getUTCDate() - ((lastDate.getUTCDay() + 6) % 7));
  const wk = aum.filter((r) => parseD(r.d) >= monday).map((r) => r[basis]);
  const wkAvg = mean(wk);

  const ym = (k: string) => {
    const b = years.find((x) => x.key === k);
    return b ? mean(b.vals) : null;
  };
  const qm = (k: string) => {
    const b = quarters.find((x) => x.key === k);
    return b ? mean(b.vals) : null;
  };
  const mm = (k: string) => {
    const b = months.find((x) => x.key === k);
    return b ? mean(b.vals) : null;
  };

  // weekday table: average by day of week over the last 4 weeks
  const recent = aum.slice(-20);
  const weekday = [1, 2, 3, 4, 5].map((d) => {
    const xs = recent.filter((r) => dow(r.d) === d).map((r) => r[basis]);
    return { d, v: xs.length ? mean(xs) : null };
  });
  const DOW = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

  const rtaName = company === "CAMS" ? "CAMS" : "KFintech";
  const title = BASIS_TITLE[basis].replace("Industry", rtaName);

  return (
    <>
      <section className="pl-panel" aria-label={title}>
        <div className="pl-band">
          {title} <span className="pl-band-unit">₹ Cr · daily avg · industry × {rtaName} share{company === "KFINTECH" ? " (100% − CAMS)" : ""}</span>
          <label className="pl-band-toggle">
            <input type="checkbox" checked={hideWeekday} onChange={(e) => setHideWeekday(e.target.checked)} />
            Hide weekday tables
          </label>
        </div>
        <div className="pl-row">
          <table className="pl-period">
            <colgroup>
              <col className="pl-col-period" />
              <col className="pl-col-val" />
              <col className="pl-col-chg1" />
              <col className="pl-col-chg2" />
            </colgroup>
            <tbody className="pl-sec">
              <tr className="pl-hdr">
                <th scope="col">Financial Year</th>
                <th scope="col">Total</th>
                <th scope="col">YoY %</th>
                <th scope="col"></th>
              </tr>
              {yRows.map((k, i) => (
                <SelRow
                  key={i}
                  buckets={years}
                  value={k}
                  onChange={(v) => setY(i, v)}
                  aria={i === 0 ? "Financial year row 1" : `Financial year row ${i + 1}, compared with row 1`}
                  base={ym(yRows[0])}
                  cur={i === 0}
                />
              ))}
            </tbody>
            <tbody className="pl-sec">
              <tr className="pl-hdr">
                <th scope="col">Quarter&gt;&gt;</th>
                <th scope="col">Val (In Cr)</th>
                <th scope="col">QoQ %</th>
                <th scope="col"></th>
              </tr>
              {qRows.map((k, i) => (
                <SelRow
                  key={i}
                  buckets={quarters}
                  value={k}
                  onChange={(v) => setQ(i, v)}
                  aria={i === 0 ? "Quarter row 1" : `Quarter row ${i + 1}, compared with row 1`}
                  base={qm(qRows[0])}
                  cur={i === 0}
                />
              ))}
            </tbody>
            <tbody className="pl-sec">
              <tr className="pl-hdr">
                <th scope="col">Month&gt;&gt;</th>
                <th scope="col">Val (In Cr)</th>
                <th scope="col">MoM %</th>
                <th scope="col"></th>
              </tr>
              {mRows.map((k, i) => (
                <SelRow
                  key={i}
                  buckets={months}
                  value={k}
                  onChange={(v) => setM(i, v)}
                  aria={i === 0 ? "Month row 1" : `Month row ${i + 1}, compared with row 1`}
                  base={mm(mRows[0])}
                  cur={i === 0}
                />
              ))}
              <tr>
                <td className="pl-muted">Avg 6M (125 days)</td>
                <td>
                  <span className="pl-num">{inr(avg6m)}</span>
                </td>
                <td className="pl-c-chg">{mm(mRows[0]) != null && <Chg v={mm(mRows[0])! / avg6m - 1} />}</td>
                <td className="pl-c-chg"></td>
              </tr>
            </tbody>
            <tbody className="pl-sec">
              <tr className="pl-hdr">
                <th scope="col">Week&gt;&gt;</th>
                <th scope="col">Val (In Cr)</th>
                <th scope="col">WoW</th>
                <th scope="col" title="Last 5 days vs the last 45 days">
                  vs 45D
                </th>
              </tr>
              <tr className="pl-cur">
                <td>Last 5 Days</td>
                <td>
                  <span className="pl-num">{inr(last5)}</span>
                </td>
                <td className="pl-c-chg">
                  <Chg v={last5 / prev5 - 1} />
                </td>
                <td className="pl-c-chg">
                  <Chg v={last5 / last45 - 1} />
                </td>
              </tr>
              {(
                [
                  ["Prev 5 Days", prev5],
                  ["Last 20 Days", last20],
                  ["Last 45 Days", last45],
                  ["Mon–Fri Avg (Latest)", wkAvg],
                ] as [string, number][]
              ).map(([l, v]) => (
                <tr key={l}>
                  <td>{l}</td>
                  <td>
                    <span className="pl-num">{inr(v)}</span>
                  </td>
                  <td className="pl-c-chg"></td>
                  <td className="pl-c-chg"></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!hideWeekday && (
            <table className="pl-period">
              <colgroup>
                <col className="pl-col-period" />
                <col className="pl-col-val" />
                <col className="pl-col-chg1" />
                <col className="pl-col-chg2" />
              </colgroup>
              <tbody className="pl-sec">
                <tr className="pl-hdr">
                  <th scope="col">Weekday&gt;&gt;</th>
                  <th scope="col">Val (In Cr)</th>
                  <th scope="col">vs 20D</th>
                  <th scope="col"></th>
                </tr>
                {weekday.map((w) => (
                  <tr key={w.d}>
                    <td>{DOW[w.d]}</td>
                    <td>
                      <span className="pl-num">{inr(w.v)}</span>
                    </td>
                    <td className="pl-c-chg">{w.v != null && <Chg v={w.v / last20 - 1} />}</td>
                    <td></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <p className="aa-note">
        {rtaName}&apos;s AUM = daily industry {BASIS_UNIT[basis]} × {rtaName}&apos;s market share for that quarter (Market Share tab: CAMS MF AAUM ÷ AMFI
        industry AAUM{company === "KFINTECH" ? "; KFintech = 100% − CAMS" : ""}{basis === "tot" ? "" : "; equity bases use the share of the two RTAs' equity AAUM"}).
        Quarters after the latest reported one ({"Q2 FY27"}) use its share. Every figure is the average daily {rtaName} {BASIS_UNIT[basis]} over the window (sum of daily values ÷ trading days), data to {asOf}. Only
        month-end values are actual; days in between are modelled.{" "}
        {basis === "tot"
          ? `Equity, hybrid, solution-oriented and others move with NIFTY 500, with each month's unexplained gap phased in evenly by trading day; debt (excl. liquid and overnight) grows at ${(debtRate * 100).toFixed(1)}% a year by calendar day, with its month-end gap (net flows) phased in the same way. `
          : basis === "ehs"
            ? "Equity + hybrid + solution-oriented moves with NIFTY 500, with each month's unexplained gap phased in evenly by trading day. "
            : "Equity moves with NIFTY 500, with each month's unexplained gap phased in evenly by trading day. "}
        Days after the last month-end are provisional.
      </p>
    </>
  );
}
