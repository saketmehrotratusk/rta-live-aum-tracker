"use client";
import { useMemo, useState } from "react";
import type { Joined } from "@/lib/data";
import { computeFit, type FitSettings } from "@/lib/fit";
import { inr, mean } from "@/lib/stats";
import { usePersisted } from "@/lib/persist";
import { Band, Chg, Kv } from "../ui";

const STARTS = [
  { v: 0, l: "Last close (0D)" },
  { v: 5, l: "5D avg" },
  { v: 10, l: "10D avg" },
  { v: 15, l: "15D avg" },
  { v: 20, l: "20D avg" },
];

export default function Predictor({ all, s, basisUnit }: { all: Joined[]; s: FitSettings; basisUnit: string }) {
  // Same range as the Ratio / Regression toolbar, but a 45D-avg AUM line (as in the AMC tracker).
  const fit = useMemo(() => computeFit(all, { ...s, ma: 45 }), [all, s]);
  const [start, setStart] = usePersisted<number>("predictor.start", 0);
  const aums = all.map((r) => r.aum);
  const startAum = start === 0 ? aums[aums.length - 1] : mean(aums.slice(-start));
  const [input, setInput] = useState<string | null>(null);
  const [saved, setSaved] = usePersisted<number | null>("predictor.default", null);

  if (!fit) return null;
  const typed = input != null ? Number(input.replace(/,/g, "")) : null;
  const used = typed && isFinite(typed) ? typed : saved ?? startAum;
  const target = fit.a + fit.b * used;
  const liveAum = aums[aums.length - 1];
  const implied = fit.a + fit.b * liveAum;
  const outside = (x: number) => x < fit.aumMin || x > fit.aumMax;
  const rangeTxt = `₹${inr(fit.aumMin)}–₹${inr(fit.aumMax)} Cr`;

  return (
    <div className="aa-stack">
      <section className="pl-panel" aria-label="AUM what-if">
        <Band title="AUM what-if" unit="₹ per share · 45D-avg regression line" />
        <div className="aa-controls">
          <label className="aa-field">
            Starting AUM
            <select
              className="aa-select"
              value={start}
              onChange={(e) => {
                setStart(Number(e.target.value));
                setInput(null);
                setSaved(null);
              }}
            >
              {STARTS.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.l}
                </option>
              ))}
            </select>
          </label>
          <label className="aa-field">
            Input industry {basisUnit === "equity AUM" ? "equity" : "total"} AAUM (₹ Cr)
            <input className="aa-input" inputMode="decimal" value={input ?? inr(used)} onChange={(e) => setInput(e.target.value)} />
          </label>
          <button type="button" className="aa-btn" onClick={() => setSaved(used)}>
            Save as default
          </button>
        </div>
        <Kv
          rows={[
            ["AUM used (₹ Cr)", inr(used)],
            ["Target price", `₹${inr(target, 2)}`],
            ["Last close", `₹${inr(fit.priceNow, 2)}`],
            ["Upside", <Chg key="u" v={target / fit.priceNow - 1} />],
          ]}
        />
        {outside(used) && <p className="aa-warn">Outside the fitted range ({rangeTxt}): the line is extrapolated here.</p>}
      </section>
      <section className="pl-panel" aria-label="Live fair value">
        <Band title="Latest fair value" unit="₹ per share · latest AUM on the 45D-avg regression line" />
        <Kv
          rows={[
            ["Latest AUM (₹ Cr)", inr(liveAum)],
            ["Implied price", `₹${inr(implied, 2)}`],
            ["Last close", `₹${inr(fit.priceNow, 2)}`],
            ["Gap (implied vs price)", <Chg key="g" v={implied / fit.priceNow - 1} />],
          ]}
        />
        {outside(liveAum) && <p className="aa-warn">Latest AUM is outside the fitted range ({rangeTxt}): the line is extrapolated here.</p>}
      </section>
    </div>
  );
}
