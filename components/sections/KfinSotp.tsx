"use client";
import type { KfinSotp } from "@/lib/sotp";
import { inr } from "@/lib/stats";
import { Band, Chg } from "../ui";

// KFintech core-only SOTP from the user's workbook (named ranges, synced into Supabase), shown on the KFintech Valuation tab
// next to the dashboard's own model.
const x1 = (v: number) => `${v.toFixed(1)}x`;
const p1 = (v: number) => `${(v * 100).toFixed(1)}%`;

export default function KfinSotpPanel({
  sotp,
  price,
  projected,
}: {
  sotp: KfinSotp | null;
  price: number; // live / last close
  projected: Record<number, { pat: number | null; eps: number | null } | undefined>;
}) {
  if (!sotp) {
    return (
      <section className="pl-panel" aria-label="KFintech core SOTP">
        <Band title="KFintech · core SOTP (workbook)" unit="not synced yet" />
        <p className="aa-note" style={{ padding: "8px 12px 12px" }}>
          The workbook values have not been synced into the dashboard.
        </p>
      </section>
    );
  }
  const v = sotp.values, i = sotp.inputs;
  const synced = sotp.syncedAt
    ? new Date(sotp.syncedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
  // what today's live price pays for the core alone (same formula as the workbook: (market cap − net cash) ÷ core PAT)
  const liveMcap = i ? (price * i.sharesMn) / 10 : null;
  const livePe = (pat: number) => (liveMcap == null || !i ? null : (liveMcap - i.netCashCr) / pat);
  const dash28 = projected[28]?.pat ?? null, dash29 = projected[29]?.pat ?? null;
  const rows: { label: string; fy28: React.ReactNode; fy29: React.ReactNode; note?: string; strong?: boolean }[] = [
    { label: "Core PAT (₹ Cr)", fy28: inr(v.KFin_CorePAT_FY28), fy29: inr(v.KFin_CorePAT_FY29), note: "KFin_CorePAT_FY28 / _FY29", strong: true },
    { label: "Core EPS (₹)", fy28: inr(v.KFin_CoreEPS_FY28, 2), fy29: inr(v.KFin_CoreEPS_FY29, 2), note: "KFin_CoreEPS_FY28 / _FY29" },
    { label: "Core EBITDA margin", fy28: p1(v.KFin_CoreEBITDAMargin_FY28), fy29: "—", note: "KFin_CoreEBITDAMargin_FY28" },
    {
      label: `Fair value / share (${i ? `${i.peLow}x – ${i.peHigh}x` : "low – high"} P/E)`,
      fy28: `₹${inr(v.KFin_FV_FY28_Low)} – ₹${inr(v.KFin_FV_FY28_High)}`,
      fy29: `₹${inr(v.KFin_FV_FY29_Low)} – ₹${inr(v.KFin_FV_FY29_High)}`,
      note: "KFin_FV_FY28_Low / _High, KFin_FV_FY29_Low / _High",
      strong: true,
    },
    {
      label: `vs live price ₹${inr(price, 2)}`,
      fy28: (
        <>
          <Chg v={v.KFin_FV_FY28_Low / price - 1} /> / <Chg v={v.KFin_FV_FY28_High / price - 1} />
        </>
      ),
      fy29: (
        <>
          <Chg v={v.KFin_FV_FY29_Low / price - 1} /> / <Chg v={v.KFin_FV_FY29_High / price - 1} />
        </>
      ),
    },
    {
      label: `Market-implied core P/E at the workbook price ₹${inr(v.KFin_Price)}`,
      fy28: x1(v.KFin_ImpliedPE_FY28),
      fy29: x1(v.KFin_ImpliedPE_FY29),
      note: "KFin_ImpliedPE_FY28 / _FY29, KFin_Price",
    },
    {
      label: `Market-implied core P/E at the live price ₹${inr(price, 2)}`,
      fy28: livePe(v.KFin_CorePAT_FY28) == null ? "—" : x1(livePe(v.KFin_CorePAT_FY28)!),
      fy29: livePe(v.KFin_CorePAT_FY29) == null ? "—" : x1(livePe(v.KFin_CorePAT_FY29)!),
    },
    {
      label: "Dashboard model PAT, all businesses (₹ Cr)",
      fy28: dash28 == null ? "—" : inr(dash28),
      fy29: dash29 == null ? "—" : inr(dash29),
      note: "Annual Predictor (simple growth), as used in the Valuation above",
    },
    {
      label: "Gap: international, other income and model differences (₹ Cr)",
      fy28: dash28 == null ? "—" : inr(dash28 - v.KFin_CorePAT_FY28),
      fy29: dash29 == null ? "—" : inr(dash29 - v.KFin_CorePAT_FY29),
    },
  ];

  return (
    <section className="pl-panel" aria-label="KFintech core SOTP">
      <Band title="KFintech · core SOTP from the workbook" unit={`MF RTA + Issuer · international at zero · synced ${synced}${sotp.source.revision != null ? ` · revision ${sotp.source.revision}` : ""}`} />
      <div className="ms-wrap" style={{ paddingTop: 10 }}>
        <table className="ms-t">
          <thead>
            <tr>
              <th scope="col">Core (MF RTA + Issuer)</th>
              <th scope="col">FY28E</th>
              <th scope="col">FY29E</th>
              <th scope="col">Named range</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className={r.strong ? "ms-strong" : undefined}>
                <th scope="row">{r.label}</th>
                <td>{r.fy28}</td>
                <td>{r.fy29}</td>
                <td style={{ textAlign: "left", color: "var(--pl-color-text-muted)", fontSize: 11 }}>{r.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {i && (
        <p className="aa-note" style={{ padding: "8px 12px 0" }}>
          Workbook inputs: core TTM to Sep-26 revenue ₹{inr(i.ttmRevenueCr)} Cr, costs ₹{inr(i.ttmCostsCr)} Cr (incl. D&amp;A ₹{inr(i.ttmDaCr)} Cr), core
          PAT ₹{inr(i.ttmCorePatCr)} Cr; revenue +{i.revGrowth.map((g) => `${(g * 100).toFixed(1)}%`).join(" / +")} (FY27E–FY29E); opex ex-D&amp;A +
          {i.opexGrowth.map((g) => `${(g * 100).toFixed(0)}%`).join(" / +")}; D&amp;A ₹{i.da.join(" / ")} Cr; tax {p1(i.taxRate)}; MF / Issuer profit split{" "}
          {(i.mfShare * 100).toFixed(0)} / {(100 - i.mfShare * 100).toFixed(0)}; {i.peLow}–{i.peHigh}x P/E discounted at {p1(i.costOfEquity)}; net cash ₹
          {inr(i.netCashCr)} Cr; market cap ₹{inr(i.marketCapCr)} Cr on {i.sharesMn} mn shares.
        </p>
      )}
      <div className="nt-body">
        <b>Open items</b>
        <ul style={{ margin: "4px 0 0", paddingLeft: 20 }}>
          <li>
            <b>Net cash ₹{i ? inr(i.netCashCr) : "600"} Cr is a placeholder.</b> Other long-term liabilities rose to ₹814 Cr at FY26, possibly deferred
            consideration or a put on the rest of Ascent, which would be debt-like and cut the fair value.
          </li>
          <li>
            <b>{i ? `${i.peLow}–${i.peHigh}x` : "40–45x"} is at the top of the street:</b> above JPM (31.5x EV/NOPLAT) and in line with Nuvama (~40.7x FY28 P/E).
          </li>
          <li>
            The workbook prices KFintech at ₹{inr(v.KFin_Price)} (market-cap input); the live price is ₹{inr(price, 2)}, so its implied P/E and upside differ
            from the live rows above.
          </li>
          <li>
            Values are read from the workbook by named range and synced into the dashboard; they update when the workbook is re-synced, not live. Workbook:{" "}
            <a href={sotp.source.artifact} target="_blank" rel="noreferrer">
              {sotp.source.sheet}
            </a>
            .
          </li>
        </ul>
      </div>
    </section>
  );
}
