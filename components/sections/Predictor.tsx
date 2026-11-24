"use client";
import { useMemo, useState } from "react";
import type { Joined } from "@/lib/data";
import { computeFit, type FitSettings } from "@/lib/fit";
import { inr, mean } from "@/lib/stats";
import { usePersisted } from "@/lib/persist";
import { parseMarketShare, shareOf, type MarketShare, type SavedMarketShare } from "@/lib/marketShare";
import { Band, Chg, Kv } from "../ui";

const RTAS = [
  { key: "CAMS", name: "CAMS" },
  { key: "KFINTECH", name: "KFintech" },
] as const;

const STARTS = [
  { v: 0, l: "Last close (0D)" },
  { v: 5, l: "5D avg" },
  { v: 10, l: "10D avg" },
  { v: 15, l: "15D avg" },
  { v: 20, l: "20D avg" },
];

export default function Predictor({
  all,
  s,
  basisUnit,
  company,
  marketShare,
  onShareSaved,
}: {
  all: Joined[];
  s: FitSettings;
  basisUnit: string;
  company: string;
  marketShare: SavedMarketShare;
  onShareSaved: (m: SavedMarketShare) => void;
}) {
  // Same range as the Ratio / Regression toolbar, but a 45D-avg AUM line (as in the AMC tracker).
  const fit = useMemo(() => computeFit(all, { ...s, ma: 45 }), [all, s]);
  const [start, setStart] = usePersisted<number>("predictor.start", 0);
  const aums = all.map((r) => r.aum);
  const startAum = start === 0 ? aums[aums.length - 1] : mean(aums.slice(-start));
  const [input, setInput] = useState<string | null>(null);
  const [saved, setSaved] = usePersisted<number | null>("predictor.default", null);

  // Market share (CAMS typed, KFintech = 100 − CAMS) and TTM revenue: working copy, Save stores it for everyone.
  const [ms, setMs] = useState<MarketShare>(marketShare);
  const [txt, setTxt] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msMsg, setMsMsg] = useState<string | null>(null);
  const field = (k: string, v: number) => txt[k] ?? String(v);
  const edit = (k: string, v: string, set: (n: number) => MarketShare) => {
    setTxt((t) => ({ ...t, [k]: v }));
    setMsMsg(null);
    const n = Number(v.replace(/,/g, ""));
    if (v.trim() !== "" && Number.isFinite(n)) setMs(set(n));
  };
  const valid = parseMarketShare(ms);
  const dirty = JSON.stringify(valid) !== JSON.stringify(parseMarketShare(marketShare));
  async function saveShare() {
    setSaving(true);
    setMsMsg(null);
    try {
      const r = await fetch("/api/market-share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ms) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Save failed");
      onShareSaved(j as SavedMarketShare);
      setTxt({});
      setMsMsg("Saved for everyone");
    } catch (e) {
      setMsMsg(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }
  // TTM average industry AUM: mean of the daily modelled AUM over the last 365 days (sessions only).
  const lastD = all[all.length - 1]?.d;
  const yearAgo = lastD ? new Date(Date.parse(lastD + "T00:00:00Z") - 365 * 86400000).toISOString().slice(0, 10) : "";
  const ttm = all.filter((r) => r.d > yearAgo);
  const ttmAvg = mean(ttm.map((r) => r.aum));
  const rows = RTAS.map((c) => {
    const sh = shareOf(ms, c.key);
    const serviced = ttmAvg * sh;
    const rev = ms.rev[c.key];
    return { ...c, sh, serviced, rev, yieldBps: serviced > 0 ? (rev / serviced) * 1e4 : null };
  });
  const mine = rows.find((r) => r.key === company) ?? rows[0];
  const impliedRev = (aum: number) => (mine.yieldBps == null ? null : (aum * mine.sh * mine.yieldBps) / 1e4);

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
            Input industry {basisUnit} (₹ Cr)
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
            [`${mine.name} AUM serviced at ${(mine.sh * 100).toFixed(1)}% share (₹ Cr)`, inr(used * mine.sh)],
            [`Implied ${mine.name} revenue at ${mine.yieldBps?.toFixed(2) ?? "—"} bps (₹ Cr a year)`, inr(impliedRev(used))],
          ]}
        />
        {outside(used) && <p className="aa-warn">Outside the fitted range ({rangeTxt}): the line is extrapolated here.</p>}
      </section>
      <section className="pl-panel" aria-label="Market share and blended yield">
        <Band title="Market share · blended yield" unit={`TTM revenue ÷ (TTM avg industry ${basisUnit} × market share)`}>
          <span className="vm-savebar">
            <span className="vm-savenote">
              {msMsg ??
                (!valid
                  ? "Check the inputs"
                  : dirty
                    ? "Unsaved changes"
                    : marketShare.savedAt
                      ? `Saved for everyone · ${new Date(marketShare.savedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                      : "Default inputs")}
            </span>
            <button type="button" className="vm-savebtn" disabled={!dirty || !valid || saving} onClick={saveShare}>
              {saving ? "Saving..." : "Save"}
            </button>
          </span>
        </Band>
        <div className="aa-controls">
          <label className="aa-field">
            CAMS market share (%)
            <input
              className="aa-input ms-in"
              inputMode="decimal"
              value={field("share", ms.camsShare)}
              onChange={(e) => edit("share", e.target.value, (n) => ({ ...ms, camsShare: n }))}
            />
          </label>
          <label className="aa-field">
            KFintech market share (%)
            <input className="aa-input ms-in" value={(100 - ms.camsShare).toFixed(1)} readOnly aria-readonly tabIndex={-1} style={{ background: "transparent" }} />
          </label>
          {RTAS.map((c) => (
            <label key={c.key} className="aa-field">
              {c.name} TTM revenue (₹ Cr)
              <input
                className="aa-input ms-in"
                inputMode="decimal"
                value={field(c.key, ms.rev[c.key])}
                onChange={(e) => edit(c.key, e.target.value, (n) => ({ ...ms, rev: { ...ms.rev, [c.key]: n } }))}
              />
            </label>
          ))}
        </div>
        <div className="ms-wrap">
          <table className="ms-t">
            <thead>
              <tr>
                <th scope="col">RTA</th>
                <th scope="col">Market share</th>
                <th scope="col">TTM avg industry AUM (₹ Cr)</th>
                <th scope="col">AUM serviced (₹ Cr)</th>
                <th scope="col">TTM revenue (₹ Cr)</th>
                <th scope="col">Blended yield (bps)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.key === company ? "is-cur" : ""}>
                  <th scope="row">{r.name}</th>
                  <td>{(r.sh * 100).toFixed(1)}%</td>
                  <td>{inr(ttmAvg)}</td>
                  <td>{inr(r.serviced)}</td>
                  <td>{inr(r.rev, 1)}</td>
                  <td className="ms-yield">{r.yieldBps == null ? "—" : r.yieldBps.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          TTM average = mean of the daily modelled industry {basisUnit} over the last 365 days ({ttm.length} sessions, {ttm[0]?.d ?? "—"} to {lastD ?? "—"}); it
          follows the AUM switch at the top. Total excludes liquid and overnight funds. Type the CAMS share; KFintech is 100 − CAMS. Revenue is the full TTM
          revenue as typed, so non-MF income is included in the yield. <b>Save</b> stores the share and revenues for everyone.
        </p>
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
