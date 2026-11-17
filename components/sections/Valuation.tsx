"use client";
import { useMemo } from "react";
import type { Dataset, Joined } from "@/lib/data";
import { computeFit } from "@/lib/fit";
import { usePersisted } from "@/lib/persist";
import { fmtShort, inr, mean, rangeStart, sd, type Range } from "@/lib/stats";
import { BAND_COLORS, BandChart } from "../charts";
import { Band, Chg, RangeButtons, Seg } from "../ui";

type Trio = [number | null, number | null, number | null];
interface Inputs {
  pat: number | null;
  rev: number | null;
  shares: number | null;
  pe: Trio;
  ps: Trio;
  d27: number;
  d26: number;
}
interface Weights {
  ratio: number;
  fit: number;
  pe: number;
  ps: number;
}
interface MethodSettings {
  ratioRange: Range;
  ratioMa: number;
  ratioToday: number;
  fitRange: Range;
  fitMa: number;
  fitToday: number;
}

const WEIGHT_OPTS = Array.from({ length: 21 }, (_, i) => i * 5);
const TODAY_OPTS = [
  { v: 0, l: "Last close (0D)" },
  { v: 5, l: "5D avg" },
  { v: 10, l: "10D avg" },
  { v: 20, l: "20D avg" },
];

function bandStats(ds: Dataset, key: "pe" | "ps", range: Range) {
  const start = rangeStart(ds.asOf, range);
  const data = ds.prices.filter((p) => p[key] != null && (!start || p.d >= start)).map((p) => ({ d: p.d, v: p[key] as number }));
  const vs = data.map((x) => x.v);
  const m = mean(vs), s = sd(vs);
  const cur = vs[vs.length - 1];
  return { data, m, s, cur, z: (cur - m) / s, start: data[0]?.d ?? ds.asOf };
}

function num(v: string): number | null {
  const n = Number(v.replace(/,/g, ""));
  return v.trim() === "" || !isFinite(n) ? null : n;
}

export default function Valuation({ ds, all, basisUnit }: { ds: Dataset; all: Joined[]; basisUnit: string }) {
  const last = ds.prices[ds.prices.length - 1];
  const cmp = last.c;
  const ttmShares = last.mcap / last.c; // ₹ Cr ÷ ₹ → crore shares
  const ttmPat = last.pe ? last.mcap / last.pe : null;
  const ttmRev = last.ps ? last.mcap / last.ps : null;

  const [bandRange, setBandRange] = usePersisted<Range>("val.bandRange", "3Y");
  const peBand = useMemo(() => bandStats(ds, "pe", bandRange), [ds, bandRange]);
  const psBand = useMemo(() => bandStats(ds, "ps", bandRange), [ds, bandRange]);
  const pe3 = useMemo(() => bandStats(ds, "pe", "3Y"), [ds]);
  const ps3 = useMemo(() => bandStats(ds, "ps", "3Y"), [ds]);

  // Placeholder FY28E = TTM grown 15% a year for two years, until real estimates are typed in.
  const [inp, setInp] = usePersisted<Inputs>("val.inputs", {
    pat: null,
    rev: null,
    shares: null,
    pe: [null, null, null],
    ps: [null, null, null],
    d27: 20,
    d26: 10,
  });
  const [w, setW] = usePersisted<Weights>("val.weights", { ratio: 30, fit: 15, pe: 50, ps: 5 });
  const [ms, setMs] = usePersisted<MethodSettings>("val.methods", {
    ratioRange: "3Y",
    ratioMa: 10,
    ratioToday: 0,
    fitRange: "3Y",
    fitMa: 10,
    fitToday: 0,
  });

  const patDef = ttmPat ? Math.round(ttmPat * 1.15 ** 2) : null;
  const revDef = ttmRev ? Math.round(ttmRev * 1.15 ** 2) : null;
  const pat = inp.pat ?? patDef;
  const rev = inp.rev ?? revDef;
  const shares = inp.shares ?? Number(ttmShares.toFixed(2));
  const peBandDef: [number, number, number] = [pe3.m - pe3.s, pe3.m, pe3.m + pe3.s];
  const psBandDef: [number, number, number] = [ps3.m - ps3.s, ps3.m, ps3.m + ps3.s];
  const peX = inp.pe.map((v, i) => v ?? peBandDef[i]);
  const psX = inp.ps.map((v, i) => v ?? psBandDef[i]);
  const disc = (fy28: number) => {
    const t27 = fy28 / (1 + inp.d27 / 100);
    return { t27, now: t27 / (1 + inp.d26 / 100) };
  };

  const eps = pat && shares ? pat / shares : null;
  const rps = rev && shares ? rev / shares : null;
  const peT = peX.map((x) => (eps ? eps * x : null));
  const psT = psX.map((x) => (rps ? rps * x : null));

  // Ratio and best-fit methods
  const aums = all.map((r) => r.aum);
  const todayAum = (n: number) => (n === 0 ? aums[aums.length - 1] : mean(aums.slice(-n)));
  const rFit = useMemo(() => computeFit(all, { range: ms.ratioRange, ma: ms.ratioMa, aumOnly: true, corr: "levels" }), [all, ms.ratioRange, ms.ratioMa]);
  const bFit = useMemo(() => computeFit(all, { range: ms.fitRange, ma: ms.fitMa, aumOnly: true, corr: "levels" }), [all, ms.fitRange, ms.fitMa]);
  const rAum = todayAum(ms.ratioToday);
  const bAum = todayAum(ms.fitToday);
  const ratioT = rFit ? [-1, 0, 1].map((k) => (rFit.ratioMean + k * rFit.ratioSd) * rAum) : [null, null, null];
  const fitT = bFit ? [0.9, 1, 1.1].map((k) => bFit.a + bFit.b * bAum * k) : [null, null, null];
  const peNow = peT.map((v) => (v == null ? null : disc(v).now));
  const psNow = psT.map((v) => (v == null ? null : disc(v).now));

  const methods: { key: keyof Weights; name: string; note: string; vals: (number | null)[] }[] = [
    {
      key: "ratio",
      name: "Ratio",
      note: `Price ÷ ${ms.ratioMa}D-avg industry ${basisUnit} (${ms.ratioRange}, ${rFit?.n ?? 0} sessions): −1 SD / Mean / +1 SD × today's AUM (₹${inr(rAum)} Cr)`,
      vals: ratioT,
    },
    {
      key: "fit",
      name: "Best fit line",
      note: `Line fitted on ${ms.fitRange} with ${ms.fitMa}D-avg AUM (R² ${bFit ? bFit.r2Levels.toFixed(2) : "—"}, ${bFit?.n ?? 0} sessions), read at today's AUM (₹${inr(bAum)} Cr) −10% / as is / +10%`,
      vals: fitT,
    },
    { key: "pe", name: "PE", note: "FY28E PAT × target PE ÷ shares, discounted 2 periods (FY27, FY26 rates)", vals: peNow },
    { key: "ps", name: "Mcap / Sales", note: "FY28E revenue × Mcap / Sales ÷ shares, discounted 2 periods", vals: psNow },
  ];
  const wTotal = w.ratio + w.fit + w.pe + w.ps;
  const weighted = [0, 1, 2].map((i) => {
    let sum = 0, wt = 0;
    for (const m of methods) {
      const v = m.vals[i];
      if (v == null || w[m.key] === 0) continue;
      sum += v * w[m.key];
      wt += w[m.key];
    }
    return wt ? sum / wt : null;
  });

  const setTrio = (k: "pe" | "ps", i: number, v: string) =>
    setInp((p) => {
      const t = [...p[k]] as Trio;
      t[i] = num(v);
      return { ...p, [k]: t };
    });

  const MethodTable = ({
    caption,
    rowsTop,
    multLabel,
    k,
    defs,
    targets,
  }: {
    caption: React.ReactNode;
    rowsTop: [string, React.ReactNode, React.ReactNode, React.ReactNode][];
    multLabel: string;
    k: "pe" | "ps";
    defs: [number, number, number];
    targets: (number | null)[];
  }) => (
    <div className="vs-block">
      <p className="vs-cap">{caption}</p>
      <table className="vs-t">
        <thead>
          <tr>
            <th scope="col">CMP ₹{inr(cmp)}</th>
            <th scope="col" className="vs-bear">
              Bear
            </th>
            <th scope="col" className="vs-base">
              Base
            </th>
            <th scope="col" className="vs-bull">
              Bull
            </th>
          </tr>
        </thead>
        <tbody>
          {rowsTop.map(([l, a, b, c]) => (
            <tr key={l}>
              <th scope="row">{l}</th>
              <td>{a}</td>
              {typeof b === "string" || typeof b === "number" ? <td>{b}</td> : <td className="vs-in">{b}</td>}
              <td>{c}</td>
            </tr>
          ))}
          <tr className="vs-mult">
            <th scope="row">{multLabel}</th>
            {[0, 1, 2].map((i) => (
              <td key={i} className="vs-in">
                <input
                  className={`vm-in ${inp[k][i] == null ? "is-band" : ""}`}
                  inputMode="decimal"
                  aria-label={`${multLabel} ${["bear", "base", "bull"][i]}`}
                  placeholder={defs[i].toFixed(1)}
                  value={inp[k][i] ?? ""}
                  onChange={(e) => setTrio(k, i, e.target.value)}
                />
              </td>
            ))}
          </tr>
          <tr className="vs-strong">
            <th scope="row">Price Target FY28</th>
            {targets.map((t, i) => (
              <td key={i}>{inr(t)}</td>
            ))}
          </tr>
          <tr className="vs-up">
            <th scope="row">Upside</th>
            {targets.map((t, i) => (
              <td key={i}>{t != null && <Chg v={t / cmp - 1} />}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Discount % (FY27)</th>
            <td>{inp.d27.toFixed(1)}%</td>
            <td className="vs-in">
              <input className="vm-in" inputMode="decimal" aria-label="Discount FY27" value={inp.d27} onChange={(e) => setInp((p) => ({ ...p, d27: num(e.target.value) ?? 0 }))} />
            </td>
            <td>{inp.d27.toFixed(1)}%</td>
          </tr>
          <tr>
            <th scope="row">Target Price FY27</th>
            {targets.map((t, i) => (
              <td key={i}>{t == null ? "—" : inr(disc(t).t27)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Discount % (FY26)</th>
            <td>{inp.d26.toFixed(1)}%</td>
            <td className="vs-in">
              <input className="vm-in" inputMode="decimal" aria-label="Discount FY26" value={inp.d26} onChange={(e) => setInp((p) => ({ ...p, d26: num(e.target.value) ?? 0 }))} />
            </td>
            <td>{inp.d26.toFixed(1)}%</td>
          </tr>
          <tr className="vs-strong">
            <th scope="row">Target Price Current</th>
            {targets.map((t, i) => (
              <td key={i}>{t == null ? "—" : inr(disc(t).now)}</td>
            ))}
          </tr>
          <tr className="vs-up">
            <th scope="row">Upside</th>
            {targets.map((t, i) => (
              <td key={i}>{t != null && <Chg v={disc(t).now / cmp - 1} />}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );

  const baseInput = (key: "pat" | "rev" | "shares", label: string, val: number | null) => (
    <input
      className="vm-in"
      inputMode="decimal"
      aria-label={label}
      placeholder="—"
      value={inp[key] ?? val ?? ""}
      onChange={(e) => setInp((p) => ({ ...p, [key]: num(e.target.value) }))}
    />
  );

  const Bands = ({ b, label }: { b: ReturnType<typeof bandStats>; label: string }) => (
    <div className="space-y-2 rounded-lg border bg-card p-4">
      <p className="text-center text-sm text-foreground/80">
        {ds.company.name} | {label} – {bandRange === "All" ? "since listing" : `last ${bandRange}`} ({fmtShort(b.start)} to {fmtShort(ds.asOf)})
      </p>
      <div className="flex flex-wrap justify-center gap-1.5">
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums text-white" style={{ backgroundColor: "rgb(31, 42, 92)" }}>
          Current {b.cur.toFixed(1)}x
        </span>
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums bg-muted text-foreground">Mean {b.m.toFixed(1)}x</span>
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums bg-muted text-foreground">{b.z.toFixed(2)} SD vs mean</span>
        <span className="rounded-full px-2.5 py-0.5 text-xs tabular-nums bg-muted text-foreground">
          −2 SD {(b.m - 2 * b.s).toFixed(1)} · +2 SD {(b.m + 2 * b.s).toFixed(1)}
        </span>
      </div>
      <div className="h-[340px] w-full">
        <BandChart data={b.data} m={b.m} s={b.s} name={label} />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 border-t-[3px]" style={{ borderColor: BAND_COLORS.series }} />
          {label}
        </span>
        {(
          [
            ["Average", BAND_COLORS.avg, ""],
            ["SD+1", BAND_COLORS.p1, "border-dashed"],
            ["SD+2", BAND_COLORS.p2, "border-dashed"],
            ["SD-1", BAND_COLORS.m1, "border-dashed"],
            ["SD-2", BAND_COLORS.m2, "border-dashed"],
          ] as const
        ).map(([l, c, d]) => (
          <span key={l} className="flex items-center gap-1.5">
            <span className={`inline-block w-6 border-t-2 ${d}`} style={{ borderColor: c }} />
            {l}
          </span>
        ))}
      </div>
    </div>
  );

  const todaySel = (val: number, on: (v: number) => void, aria: string) => (
    <select className="vm-sel" aria-label={aria} value={val} onChange={(e) => on(Number(e.target.value))}>
      {TODAY_OPTS.map((o) => (
        <option key={o.v} value={o.v}>
          {o.l}
        </option>
      ))}
    </select>
  );

  return (
    <>
      <section className="pl-panel vm" aria-label="Valuation FY28E" style={{ marginBottom: 16 }}>
        <Band title="Valuation · FY28E" unit="Bear / Base / Bull · income ₹ Cr · targets ₹ per share" />
        <div className="vs-grid">
          {MethodTable({
            caption: (
              <>
                <b>PE method</b> FY28E PAT × target PE ÷ shares, discounted to today
              </>
            ),
            rowsTop: [
              ["PAT FY28E (₹ Cr)", inr(pat), baseInput("pat", "PAT FY28E (₹ Cr)", patDef), inr(pat)],
              ["Shares (Cr)", shares.toFixed(2), baseInput("shares", "Shares (Cr)", shares), shares.toFixed(2)],
              ["EPS FY28E (₹)", eps?.toFixed(1) ?? "—", eps?.toFixed(1) ?? "—", eps?.toFixed(1) ?? "—"],
            ],
            multLabel: "PE (x)",
            k: "pe",
            defs: peBandDef,
            targets: peT,
          })}
          {MethodTable({
            caption: (
              <>
                <b>Mcap / Sales method</b> FY28E revenue × Mcap / Sales multiple ÷ shares, discounted to today
              </>
            ),
            rowsTop: [
              ["Revenue FY28E (₹ Cr)", inr(rev), baseInput("rev", "Revenue FY28E (₹ Cr)", revDef), inr(rev)],
              ["Shares (Cr)", shares.toFixed(2), baseInput("shares", "Shares (Cr)", shares), shares.toFixed(2)],
              ["Revenue / share FY28E (₹)", rps?.toFixed(1) ?? "—", rps?.toFixed(1) ?? "—", rps?.toFixed(1) ?? "—"],
            ],
            multLabel: "Mcap / Sales (x)",
            k: "ps",
            defs: psBandDef,
            targets: psT,
          })}
        </div>
        <p className="aa-note" style={{ padding: "0px 12px 12px" }}>
          Blue cells save straight away (in this browser for the preview). PAT and revenue default to a placeholder of TTM × 1.15² (TTM PAT ₹{inr(ttmPat)} Cr,
          TTM revenue ₹{inr(ttmRev)} Cr from the Ace Equity multiples) until you type your FY28E estimates. Grey PE and Mcap / Sales multiples are the
          chart&apos;s 3Y −1 SD / Mean / +1 SD; type to override, clear to go back to the band. Upsides use the last close.
        </p>
      </section>

      <div className="aa-reused">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-3">
            <span className="text-sm font-semibold">Valuation bands · PE and Mcap / Sales</span>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">RTA</span>
                <span className="max-w-xs truncate rounded-md border bg-card px-2 py-1 text-xs text-foreground">{ds.company.name}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">Valuation range</span>
                <RangeButtons value={bandRange} onChange={setBandRange} label="Valuation range" />
              </div>
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Bands b={peBand} label="TTM PE (x)" />
            <Bands b={psBand} label="Mcap / Sales (x)" />
          </div>
          <p className="text-xs text-muted-foreground">
            Consolidated TTM multiples from the Ace Equity file (data to {fmtShort(ds.asOf)}); standalone used where consolidated is missing.
          </p>
        </div>
      </div>

      <section className="pl-panel vm" aria-label="Target price" style={{ marginTop: 16 }}>
        <Band title="Target Price" unit={`₹ per share · vs last close ₹${inr(cmp, 2)}`} />
        <div className="vm-grid">
          <table className="vm-t">
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col" className="vm-wcol">
                  Weight
                </th>
                <th scope="col">Bear</th>
                <th scope="col">Base</th>
                <th scope="col">Bull</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => (
                <tr key={m.key}>
                  <th scope="row">
                    <b>{m.name}</b>
                    <small>{m.note}</small>
                  </th>
                  <td className="vm-wcol">
                    <select className="vm-sel vm-w" aria-label={`${m.name} weight`} value={w[m.key]} onChange={(e) => setW((p) => ({ ...p, [m.key]: Number(e.target.value) }))}>
                      {WEIGHT_OPTS.map((o) => (
                        <option key={o} value={o}>
                          {o}%
                        </option>
                      ))}
                    </select>
                  </td>
                  {m.vals.map((v, i) => (
                    <td key={i} className="vm-c">
                      <span className="vm-p">{inr(v)}</span>
                      {v != null && <Chg v={v / cmp - 1} />}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="vm-avg">
                <th scope="row">
                  <b>Weighted average</b>
                  <small>
                    Ratio {w.ratio}% · Best fit line {w.fit}% · PE {w.pe}% · Mcap / Sales {w.ps}%
                  </small>
                </th>
                <td className="vm-wcol">
                  <span className={`vm-total ${wTotal === 100 ? "vm-total--ok" : "vm-total--off"}`}>{wTotal}%</span>
                </td>
                {weighted.map((v, i) => (
                  <td key={i} className="vm-c">
                    <span className="vm-p">{inr(v)}</span>
                    {v != null && <Chg v={v / cmp - 1} />}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <table className="vm-t vm-inputs">
            <colgroup>
              <col className="vm-col-label" />
              <col />
              <col />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" colSpan={4}>
                  Settings
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="vm-grp">
                <td colSpan={4}>Ratio</td>
              </tr>
              <tr>
                <th scope="row">
                  Period <small>window for the mean and SD</small>
                </th>
                <td colSpan={3}>
                  <Seg value={ms.ratioRange} onChange={(v) => setMs((p) => ({ ...p, ratioRange: v }))} label="Ratio period" />
                </td>
              </tr>
              <tr>
                <th scope="row">
                  History AUM avg (days) <small>the mean and SD are built on</small>
                </th>
                <td colSpan={3}>
                  <input
                    className="vm-in"
                    inputMode="numeric"
                    aria-label="Ratio history AUM average (days)"
                    value={ms.ratioMa}
                    onChange={(e) => setMs((p) => ({ ...p, ratioMa: Math.max(1, Math.min(250, num(e.target.value) ?? 1)) }))}
                  />
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Today&apos;s AUM <small>multiplied into the mean ratio</small>
                </th>
                <td colSpan={3}>
                  <div className="vm-inline">{todaySel(ms.ratioToday, (v) => setMs((p) => ({ ...p, ratioToday: v })), "Ratio today's AUM")}</div>
                </td>
              </tr>
              <tr className="vm-grp">
                <td colSpan={4}>Best fit</td>
              </tr>
              <tr>
                <th scope="row">
                  Period <small>window the line is fitted on</small>
                </th>
                <td colSpan={3}>
                  <Seg value={ms.fitRange} onChange={(v) => setMs((p) => ({ ...p, fitRange: v }))} label="Best fit period" />
                </td>
              </tr>
              <tr>
                <th scope="row">
                  AUM avg (days) <small>the line is fitted on</small>
                </th>
                <td colSpan={3}>
                  <input
                    className="vm-in"
                    inputMode="numeric"
                    aria-label="Best fit AUM average (days)"
                    value={ms.fitMa}
                    onChange={(e) => setMs((p) => ({ ...p, fitMa: Math.max(1, Math.min(250, num(e.target.value) ?? 1)) }))}
                  />
                </td>
              </tr>
              <tr>
                <th scope="row">
                  Today&apos;s AUM <small>read on the line</small>
                </th>
                <td colSpan={3}>
                  <div className="vm-inline">{todaySel(ms.fitToday, (v) => setMs((p) => ({ ...p, fitToday: v })), "Best fit today's AUM")}</div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "0px 12px 12px" }}>
          PE, Mcap / Sales, PAT, revenue, shares and discount rates are edited in the Valuation · FY28E tables at the top.
        </p>
      </section>
    </>
  );
}
