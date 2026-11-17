"use client";
import { useMemo, useState } from "react";
import { BASES, BASIS_LABEL, BASIS_UNIT, joined, type Basis, type Dataset } from "@/lib/data";
import { computeFit, DEFAULT_FIT, normalizeFit, type FitSettings } from "@/lib/fit";
import { usePersisted } from "@/lib/persist";
import { fmtDow, inr } from "@/lib/stats";
import AumSummary from "./sections/AumSummary";
import Predictor from "./sections/Predictor";
import Ratio from "./sections/Ratio";
import Regression from "./sections/Regression";
import Valuation from "./sections/Valuation";
import { FitBar } from "./ui";
import { useLive } from "@/lib/useLive";
import { withLive } from "@/lib/live";

type Section = "summary" | "predictor" | "ratio" | "regression" | "valuation";

const NAV: { key: Section; label: string; icon: React.ReactNode }[] = [
  {
    key: "summary",
    label: "AUM Summary",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="16" />
        <path d="M3 9h18M3 14h18M9 4v16" />
      </>
    ),
  },
  { key: "predictor", label: "AUM Predictor", icon: <path d="M2 12h4l3-7 4 14 3-7h6" /> },
  {
    key: "ratio",
    label: "Ratio",
    icon: (
      <>
        <path d="M19 5L5 19" />
        <circle cx="7" cy="7" r="2.5" />
        <circle cx="17" cy="17" r="2.5" />
      </>
    ),
  },
  { key: "regression", label: "Regression", icon: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" /> },
  { key: "valuation", label: "Valuation Model", icon: <path d="M12 2l9 5v10l-9 5-9-5V7z" /> },
];

const TITLES: Record<Section, string> = {
  summary: "AUM Summary",
  predictor: "AUM Predictor",
  ratio: "Ratio",
  regression: "Regression",
  valuation: "Valuation Model",
};

// RTAs tracked. KFin follows once its data is loaded.
const RTAS = [
  { key: "CAMS", ready: true },
  { key: "KFINTECH", ready: false },
];

export default function RtaAnalytics({ ds: stored }: { ds: Dataset }) {
  const live = useLive();
  const { ds, isLive } = useMemo(() => withLive(stored, live), [stored, live]);
  const [section, setSection] = usePersisted<Section>("section", "summary");
  // Total (incl. debt) is the default view
  const [basisRaw, setBasis] = usePersisted<Basis>("basis.v3", "tot");
  const basis: Basis = BASES.includes(basisRaw) ? basisRaw : "tot";
  const [rail, setRail] = useState(false);
  const [savedRaw, setSaved] = usePersisted<{ s: FitSettings; at: string } | null>("fit.default", null);
  const saved = savedRaw ? { ...savedRaw, s: normalizeFit(savedRaw.s) } : null; // older saves had { levels }
  const [fitS, setFitS] = useState<FitSettings | null>(null);
  const s = fitS ?? saved?.s ?? DEFAULT_FIT;
  const setFit = (p: Partial<FitSettings>) => setFitS({ ...s, ...p });
  const dirty = JSON.stringify(s) !== JSON.stringify(saved?.s ?? DEFAULT_FIT);

  const all = useMemo(() => joined(ds, basis), [ds, basis]);
  const fit = useMemo(() => computeFit(all, s), [all, s]);
  const modelledN = useMemo(() => {
    if (!fit) return 0;
    const rep = new Set(ds.aum.filter((a) => a.rep).map((a) => a.d));
    return fit.rows.filter((r) => !rep.has(r.d)).length;
  }, [ds, fit]);

  const prices = ds.prices;
  const last = prices[prices.length - 1];
  const prev = prices[prices.length - 2];
  // Day change: vs Yahoo's previous close when live (stored history may lag until the EOD job catches up)
  const liveQ = live.status === "ok" && live.d === last.d ? live.quotes[ds.company.key] : undefined;
  const dayChg = liveQ?.prevClose ? last.c / liveQ.prevClose - 1 : last.c / prev.c - 1;
  const priceNote = isLive ? "live" : "close";
  const lastAum = ds.aum[ds.aum.length - 1][basis];
  const savedNote = saved
    ? `On the saved settings (${saved.s.range} · ${saved.s.ma}D · ${saved.s.corr}) · saved ${saved.at}`
    : `On the default settings (${DEFAULT_FIT.range} · ${DEFAULT_FIT.ma}D · monthly % chg)`;

  const showFitBar = section === "ratio" || section === "regression";

  return (
    <div className={`aa${rail ? " is-nav-rail" : ""}`}>
      <aside className="aa-side" id="aa-side">
        <div className="aa-brand">
          <span className="aa-brand-mark" aria-hidden="true">
            R
          </span>
          <div className="aa-brand-text">
            <span className="aa-brand-title">RTA ANALYTICS</span>
            <span className="aa-brand-sub">INDUSTRY AUM INTELLIGENCE</span>
          </div>
          <button
            type="button"
            className="aa-collapse"
            aria-controls="aa-side"
            aria-expanded={!rail}
            aria-label={rail ? "Show the section menu" : "Hide the section menu"}
            title={rail ? "Show menu" : "Hide menu"}
            onClick={() => setRail((v) => !v)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={rail ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
            </svg>
          </button>
        </div>
        <nav aria-label="RTA Analytics sections">
          <ul className="aa-nav">
            {NAV.map((n) => (
              <li key={n.key}>
                <button type="button" className="aa-nav-btn" aria-current={section === n.key ? "page" : undefined} onClick={() => setSection(n.key)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {n.icon}
                  </svg>
                  <span className="aa-nav-label">{n.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="aa-main">
        <div className="aa-strip">
          <span className="aa-strip-label">Industry {BASIS_UNIT[basis]}</span>
          <span className="aa-chip">
            <span className="aa-chip-key">INDUSTRY</span>
            <span className="aa-chip-val">₹{inr(lastAum)} Cr</span>
            <span className="aa-chip-note">
              {fmtDow(last.d)} · {isLive ? "live, NIFTY 500-linked" : last.d === ds.aum[ds.aum.length - 1].d && ds.aum[ds.aum.length - 1].rep ? "month-end actual" : "modelled"}
            </span>
          </span>
          <span className="aa-chip">
            <span className="aa-chip-key">{ds.company.ticker}</span>
            <span className="aa-chip-val">₹{inr(last.c, 2)}</span>
            {isLive ? <span className="aa-live">LIVE</span> : <span className="aa-chip-note">LAST CLOSE</span>}
          </span>
          <span className="aa-chip" role="group" aria-label="AUM basis" style={{ marginLeft: "auto", gap: 4, padding: "3px 4px" }}>
            {BASES.map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={basis === b}
                onClick={() => setBasis(b)}
                className="aa-basis-btn"
                data-on={basis === b ? "1" : undefined}
              >
                {BASIS_LABEL[b]}
              </button>
            ))}
          </span>
        </div>

        <h2 className="aa-title">{TITLES[section]}</h2>
        <div className="aa-body">
          <div className="pl-ledger">
            <div className="pl-tabs" role="tablist" aria-label="RTA">
              {RTAS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  role="tab"
                  aria-selected={r.key === ds.company.key}
                  tabIndex={r.key === ds.company.key ? 0 : -1}
                  disabled={!r.ready}
                  title={r.ready ? undefined : "Coming next"}
                  className={`pl-tab${r.key === ds.company.key ? " is-active" : ""}`}
                  style={r.ready ? undefined : { opacity: 0.5, cursor: "not-allowed" }}
                >
                  {r.key}
                  {r.ready ? (
                    <span className="pl-tab-px">
                      ₹{inr(last.c, 2)}
                      <span className={`pl-tab-chg ${dayChg >= 0 ? "pl-tab-chg--pos" : "pl-tab-chg--neg"}`}>{(dayChg * 100).toFixed(1)}%</span>
                    </span>
                  ) : (
                    <span className="pl-tab-px">Coming next</span>
                  )}
                </button>
              ))}
            </div>

            {showFitBar && (
              <FitBar
                s={s}
                set={setFit}
                showAumOnly={section === "ratio"}
                savedNote={savedNote}
                dirty={dirty}
                onSave={() => {
                  const now = new Date();
                  const at = `${now.getDate()} ${now.toLocaleString("en-GB", { month: "short" })}, ${now.toTimeString().slice(0, 5)}`;
                  setSaved({ s, at });
                  setFitS(null);
                }}
              />
            )}

            {section === "summary" && <AumSummary aum={ds.aum} basis={basis} asOf={ds.asOf} debtRate={ds.debtRate} />}
            {section === "ratio" && fit && <Ratio fit={fit} s={s} ticker={ds.company.ticker} basisUnit={BASIS_UNIT[basis]} priceNote={priceNote} />}
            {section === "regression" && fit && <Regression fit={fit} s={s} ticker={ds.company.ticker} modelledN={modelledN} priceNote={priceNote} />}
            {section === "predictor" && <Predictor all={all} s={s} basisUnit={BASIS_UNIT[basis]} />}
            {section === "valuation" && <Valuation ds={ds} all={all} basisUnit={BASIS_UNIT[basis]} />}
            {(section === "ratio" || section === "regression") && !fit && <p className="aa-note">Not enough sessions in this range to fit.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
