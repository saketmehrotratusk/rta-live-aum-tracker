"use client";
import { useMemo, useState } from "react";
import type { AumRow } from "@/lib/data";
import { dow, fq, fy, inr, mean, monthFull, parseD } from "@/lib/stats";
import { Chg } from "../ui";

type Bucket = { key: string; label: string; vals: number[] };
type Row = AumRow & { oth: number };
type K = "tot" | "eq" | "oth";
const VIEWS: { k: K; title: string; first: string }[] = [
  { k: "tot", title: "Total AUM", first: "Total" },
  { k: "eq", title: "Equity AUM", first: "Equity" },
  { k: "oth", title: "Debt & others (Total − Equity)", first: "Debt & oth." },
];

function bucketize(rows: Row[], basis: K, keyOf: (d: string) => [string, string]): Bucket[] {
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

function View({ aum, basis, title, first, hideWeekday }: { aum: Row[]; basis: K; title: string; first: string; hideWeekday: boolean }) {

  // The period holding the latest day is still running (and live today in market hours): label it so.
  const lastD = aum[aum.length - 1].d;
  const tagLive = (b: Bucket[], key: string, tag: string) => b.map((x) => (x.key === key ? { ...x, label: `${x.label} ${tag}` } : x));
  const years = useMemo(() => tagLive(bucketize(aum, basis, (d) => [String(fy(d)), `FY ${fy(d)}`]), String(fy(lastD)), "YTD live"), [aum, basis, lastD]);
  const quarters = useMemo(
    () => tagLive(bucketize(aum, basis, (d) => [`${fy(d)}-Q${fq(d)}`, `Q${fq(d)} FY ${fy(d)}`]), `${fy(lastD)}-Q${fq(lastD)}`, "live"),
    [aum, basis, lastD],
  );
  const months = useMemo(
    () =>
      bucketize(aum, basis, (d) => {
        const x = parseD(d);
        return [d.slice(0, 7), `FY ${fy(d)} ${monthFull(x.getUTCMonth())}`];
      }).map((b) => (b.key === lastD.slice(0, 7) ? { ...b, label: `${b.label} MTD live` } : b)),
    [aum, basis, lastD],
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

  return (
    <div className="as-view" aria-label={title}>
          <div className="as-title">{title}</div>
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
                <th scope="col">{first}</th>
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
  );
}

export default function AumSummary({ aum, asOf, debtRate }: { aum: AumRow[]; asOf: string; debtRate: number }) {
  const [hideWeekday, setHideWeekday] = useState(true);
  const rows = useMemo(() => aum.map((r) => ({ ...r, oth: r.tot - r.eq })), [aum]);
  return (
    <>
      <section className="pl-panel" aria-label="Industry AUM">
        <div className="pl-band">
          Industry AUM <span className="pl-band-unit">₹ Cr · daily avg · total, equity, debt &amp; others</span>
          <label className="pl-band-toggle">
            <input type="checkbox" checked={hideWeekday} onChange={(e) => setHideWeekday(e.target.checked)} />
            Hide weekday tables
          </label>
        </div>
        <div className="pl-row as-views">
          {VIEWS.map((v) => (
            <View key={v.k} aum={rows} basis={v.k} title={v.title} first={v.first} hideWeekday={hideWeekday} />
          ))}
        </div>
      </section>
      <p className="aa-note">
        Every figure is the average daily industry AUM over the window (sum of daily values ÷ trading days), data to {asOf}. Only month-end values are
        actual; days in between are modelled. Total excludes liquid and overnight funds. Equity moves with NIFTY 500, with each month&apos;s unexplained gap
        phased in evenly by trading day. Debt &amp; others = Total − Equity: hybrid, solution-oriented and other funds (which also move with NIFTY 500) plus
        core debt, which grows at {(debtRate * 100).toFixed(1)}% a year by calendar day with its month-end gap (net flows) phased in the same way. Days after
        the last month-end are provisional; the running year, quarter and month include today&apos;s live estimate in market hours.
      </p>
    </>
  );
}
