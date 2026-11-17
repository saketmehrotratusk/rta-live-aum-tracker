"use client";
// Admin page, laid out like the AMC tracker's: unlock with the admin secret, then cards.
// Prices: Yahoo Finance (no credentials).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { fmtLong, inr } from "@/lib/stats";

const KEY = "rta.admin.secret";

async function api<T = unknown>(path: string, secret: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, {
    ...init,
    headers: { "x-admin-secret": secret, "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j as T;
}

function Card({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="adm-card">
      <div className="adm-card-head">
        <h3 className="adm-card-title">{title}</h3>
        {action}
      </div>
      <div className="adm-card-body">{children}</div>
    </section>
  );
}

function Btn({ children, variant = "primary", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "outline" }) {
  return (
    <button type="button" className={`adm-btn adm-btn--${variant}`} {...p}>
      {children}
    </button>
  );
}

function Msg({ m }: { m: { kind: "ok" | "err" | "warn"; text: string } | null }) {
  if (!m) return null;
  const cls = m.kind === "ok" ? "text-emerald-600 dark:text-emerald-400" : m.kind === "warn" ? "text-amber-600 dark:text-amber-400" : "text-sm text-destructive";
  return <p className={`text-sm ${cls}`}>{m.text}</p>;
}

function rel(iso: string) {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

// ---------------- Live prices ----------------
interface LiveBody {
  ok: boolean;
  error?: string;
  marketOpen?: boolean;
  d?: string;
  fetchedAt?: string;
  quotes?: Record<string, { last: number; prevClose: number | null; open: number | null; high: number | null; low: number | null }>;
  nifty?: { last: number; prevClose: number | null; high: number | null; low: number | null; time?: string | null } | null;
}

function LiveTest({ secret, nonce }: { secret: string; nonce: number }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<LiveBody | null>(null);
  const run = useCallback(async () => {
    setBusy(true);
    try {
      setRes(await api<LiveBody>("/api/admin/test-prices", secret, { method: "POST" }));
    } catch (e) {
      setRes({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }, [secret]);
  useEffect(() => {
    if (nonce > 0) run();
  }, [nonce, run]);

  const rows = res?.ok ? [...Object.entries(res.quotes ?? {}), ...(res.nifty ? [["NIFTY 50", res.nifty] as const] : [])] : [];
  return (
    <Card
      title="Live share prices"
      action={
        <Btn variant="outline" onClick={run} disabled={busy}>
          {busy ? "Fetching..." : "Test Yahoo Finance"}
        </Btn>
      }
    >
      <p className="text-sm text-muted-foreground">
        Prices come from Yahoo Finance (CAMS.NS, KFINTECH.NS, ^NSEI) — no login or token needed. The dashboard polls every 30 seconds (shared server cache
        of 15s). During market hours (09:15–15:30 IST) the analytics use these live prices; live industry AUM excl. debt moves with NIFTY 500 and debt accrues at the
        debt growth rate.
      </p>
      {res && !res.ok && <Msg m={{ kind: "err", text: res.error ?? "Failed" }} />}
      {res?.ok && (
        <>
          <div className="adm-table-wrap">
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Instrument</th>
                  <th className="num">Last</th>
                  <th className="num">Prev close</th>
                  <th className="num">Change</th>
                  <th className="num">Day range</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, q]) => {
                  const chg = q.prevClose ? q.last / q.prevClose - 1 : null;
                  return (
                    <tr key={k}>
                      <td className="font-medium">{k}</td>
                      <td className="num">{inr(q.last, 2)}</td>
                      <td className="num">{inr(q.prevClose, 2)}</td>
                      <td className={`num ${chg == null ? "" : chg >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                        {chg == null ? "—" : `${(chg * 100).toFixed(2)}%`}
                      </td>
                      <td className="num">{q.low && q.high ? `${inr(q.low, 2)} – ${inr(q.high, 2)}` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            {res.marketOpen ? "Market open" : "Market closed"} · last trade{" "}
            {res.nifty?.time ? new Date(res.nifty.time).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }) : "—"} IST · fetched{" "}
            {res.fetchedAt ? new Date(res.fetchedAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }) : ""} IST
          </p>
        </>
      )}
    </Card>
  );
}

// ---------------- EOD close ----------------
interface Status {
  companies: { key: string; ticker: string; yahoo_symbol: string | null; active: boolean; sessions: number; last: { d: string; close: number; source: string; updated_at: string } | null }[];
  aum: { d: string; ex_debt: number; debt: number; total: number; is_anchor: boolean; is_provisional: boolean } | null;
}
interface EodRes {
  from: string;
  to: string;
  dates: string[];
  prices: { company: string; d: string; close: number }[];
  aumDays: number;
  skipped: string[];
  error?: string;
}

function EodCard({ secret, onRan }: { secret: string; onRan: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<EodRes | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const load = useCallback(() => {
    api<Status>("/api/admin/status", secret).then(setSt).catch((e) => setMsg({ kind: "err", text: e.message }));
  }, [secret]);
  useEffect(load, [load]);

  async function run() {
    setBusy(true);
    setMsg(null);
    setRes(null);
    try {
      const r = await api<EodRes>("/api/admin/eod", secret, { method: "POST", body: JSON.stringify({ from, to }) });
      setRes(r);
      setMsg(
        r.prices.length
          ? { kind: "ok", text: `Stored ${r.prices.length} close${r.prices.length === 1 ? "" : "s"} for ${r.dates.join(", ")}` }
          : { kind: "warn", text: `No new trading days between ${r.from} and ${r.to}` },
      );
      load();
      onRan();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "EOD run failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="End-of-day closes">
      <p className="text-sm text-muted-foreground">
        Runs automatically at <b>16:15 IST, Monday–Friday</b>: pulls the day&apos;s Yahoo Finance daily candle (open, high, low, close, volume) for each RTA,
        NIFTY 50 and NIFTY 500, stores it in Supabase, and rebuilds the modelled industry AUM. TTM EPS, sales and share count are held at the last Ace Equity file, so PE
        and Mcap / Sales move with price until the next upload. Ace Equity rows are never overwritten.
      </p>
      {st && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>RTA</th>
                <th>Yahoo symbol</th>
                <th className="num">Sessions</th>
                <th>Latest close</th>
                <th className="num">Close</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {st.companies.map((c) => (
                <tr key={c.key}>
                  <td className="font-medium">
                    {c.key}
                    {!c.active && <span className="text-xs text-muted-foreground"> (tab off)</span>}
                  </td>
                  <td className="font-mono">{c.yahoo_symbol ?? "—"}</td>
                  <td className="num">{c.sessions.toLocaleString("en-IN")}</td>
                  <td>{c.last ? fmtLong(c.last.d) : "—"}</td>
                  <td className="num">{c.last ? inr(Number(c.last.close), 2) : "—"}</td>
                  <td>{c.last?.source === "yahoo" ? "Yahoo Finance" : c.last ? "Ace Equity" : "—"}</td>
                </tr>
              ))}
              {st.aum && (
                <tr>
                  <td className="font-medium">Industry AUM</td>
                  <td className="font-mono">—</td>
                  <td className="num">—</td>
                  <td>{fmtLong(st.aum.d)}</td>
                  <td className="num">₹{inr(Number(st.aum.total))} cr total</td>
                  <td>{st.aum.is_anchor ? "Month-end actual" : st.aum.is_provisional ? "Provisional" : "Modelled"}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <div className="adm-row">
        <label className="adm-field">
          <span className="text-xs font-medium text-muted-foreground">From (optional)</span>
          <input type="date" className="adm-input adm-input--date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="adm-field">
          <span className="text-xs font-medium text-muted-foreground">To (optional)</span>
          <input type="date" className="adm-input adm-input--date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Btn onClick={run} disabled={busy}>
          {busy ? "Storing..." : "Store closes now"}
        </Btn>
      </div>
      <p className="text-xs text-muted-foreground">Leave the dates blank to fill every missing trading day since the last stored close (up to 30 days). Today is only stored after 15:40 IST.</p>
      <Msg m={msg} />
      {res && res.prices.length > 0 && (
        <ul className="mt-1 list-disc pl-4 text-sm">
          {res.prices.map((p) => (
            <li key={`${p.company}-${p.d}`}>
              {p.company} {fmtLong(p.d)}: ₹{inr(p.close, 2)}
            </li>
          ))}
          {res.aumDays > 0 && <li>Industry AUM modelled for {res.aumDays} day{res.aumDays === 1 ? "" : "s"}</li>}
        </ul>
      )}
    </Card>
  );
}

// ---------------- Industry AUM model ----------------
interface AumInfo {
  rate: number;
  firstAnchor: { month: string } | null;
  lastAnchor: { month: string; ex_debt: number; debt_core: number; snapshot_date: string } | null;
  nifty500: { last: { d: string; close: number; source: string } | null; count: number };
  latest: { d: string; ex_debt: number; debt: number; total: number; is_provisional: boolean } | null;
}

function parseNifty500Csv(text: string): { d: string; close: number }[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const split = (l: string) => l.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
  const hdr = split(lines[0]).map((h) => h.toLowerCase());
  const di = hdr.findIndex((h) => h.includes("date"));
  const ci = hdr.findIndex((h) => /^close/.test(h));
  if (di < 0 || ci < 0) throw new Error("CSV needs a Date column and a Close column");
  const M: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
  const out: { d: string; close: number }[] = [];
  for (const l of lines.slice(1)) {
    const c = split(l);
    const raw = c[di];
    const close = Number((c[ci] ?? "").replace(/,/g, ""));
    if (!raw || !(close > 0)) continue;
    let d = "";
    let m: RegExpMatchArray | null;
    if ((m = raw.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{4})$/))) d = `${m[3]}-${M[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
    else if ((m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/))) d = raw;
    else if ((m = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) d = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (d) out.push({ d, close });
  }
  return out;
}

function AumModelCard({ secret, onChange }: { secret: string; onChange: () => void }) {
  const [info, setInfo] = useState<AumInfo | null>(null);
  const [rate, setRate] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const load = useCallback(() => {
    api<AumInfo>("/api/admin/aum", secret)
      .then((j) => {
        setInfo(j);
        setRate((j.rate * 100).toFixed(2));
      })
      .catch((e) => setMsg({ kind: "err", text: e.message }));
  }, [secret]);
  useEffect(load, [load]);

  async function post(body: object, label: string) {
    setBusy(label);
    setMsg(null);
    try {
      const r = await api<{ days: number; from: string; to: string; provisionalFrom: string | null; rate: number; flags: string[] }>("/api/admin/aum", secret, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMsg({
        kind: r.flags.length ? "warn" : "ok",
        text: `Rebuilt ${r.days} days (${fmtLong(r.from)} → ${fmtLong(r.to)}) at ${(r.rate * 100).toFixed(2)}% debt growth${r.flags.length ? ` · ${r.flags.join("; ")}` : ""}`,
      });
      load();
      onChange();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "Failed" });
    } finally {
      setBusy(null);
    }
  }

  async function upload(file: File) {
    setBusy("upload");
    setMsg(null);
    try {
      const rows = parseNifty500Csv(await file.text());
      if (!rows.length) throw new Error("No NIFTY 500 closes found in the file");
      const r = await api<{ uploaded: number; from: string; to: string }>("/api/admin/nifty500", secret, { method: "POST", body: JSON.stringify({ rows }) });
      setMsg({ kind: "ok", text: `Uploaded ${r.uploaded} NIFTY 500 closes (${fmtLong(r.from)} → ${fmtLong(r.to)}) and rebuilt the model.` });
      load();
      onChange();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "Upload failed" });
    } finally {
      setBusy(null);
    }
  }

  const rateNum = Number(rate) / 100;
  return (
    <Card title="Industry AUM model">
      <p className="text-sm text-muted-foreground">
        <b>Excl. debt</b> (equity + hybrid + solution-oriented + others) moves daily with NIFTY 500 between month-end anchors; the month&apos;s gap is phased in
        evenly by trading day. <b>Debt</b> (excl. liquid and overnight) grows at the annual rate below, compounded by calendar day; the month-end gap to actual
        debt AUM is the month&apos;s net flow, phased in the same way. <b>Total</b> = excl. debt + debt. After the last month-end, both are provisional.
      </p>
      {info && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <tbody>
              <tr>
                <td className="text-muted-foreground">Month-end anchors</td>
                <td>
                  {info.firstAnchor?.month} → {info.lastAnchor?.month}
                  {info.lastAnchor && (
                    <span className="text-muted-foreground">
                      {" "}
                      (latest: excl. debt ₹{inr(Number(info.lastAnchor.ex_debt))} cr, debt ₹{inr(Number(info.lastAnchor.debt_core))} cr)
                    </span>
                  )}
                </td>
              </tr>
              <tr>
                <td className="text-muted-foreground">NIFTY 500 closes</td>
                <td>
                  {info.nifty500.count.toLocaleString("en-IN")} · latest {info.nifty500.last ? `${fmtLong(info.nifty500.last.d)} (${info.nifty500.last.source === "nse" ? "NSE file" : "Yahoo"})` : "—"}
                </td>
              </tr>
              <tr>
                <td className="text-muted-foreground">Latest modelled day</td>
                <td>
                  {info.latest
                    ? `${fmtLong(info.latest.d)}${info.latest.is_provisional ? " (provisional)" : ""}: excl. debt ₹${inr(Number(info.latest.ex_debt))} cr + debt ₹${inr(Number(info.latest.debt))} cr = ₹${inr(Number(info.latest.total))} cr`
                    : "—"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="adm-row">
        <label className="adm-field">
          <span className="text-xs font-medium text-muted-foreground">Debt annual growth rate (%)</span>
          <input className="adm-input adm-input--date" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        </label>
        <Btn onClick={() => post({ rate: rateNum }, "rate")} disabled={!!busy || !Number.isFinite(rateNum) || rate.trim() === "" || (info != null && Math.abs(rateNum - info.rate) < 1e-9)}>
          {busy === "rate" ? "Saving..." : "Save rate & rebuild"}
        </Btn>
        <Btn variant="outline" onClick={() => post({}, "rebuild")} disabled={!!busy}>
          {busy === "rebuild" ? "Rebuilding..." : "Rebuild now"}
        </Btn>
      </div>
      <div className="adm-field">
        <span className="text-xs font-medium text-muted-foreground">Upload NSE NIFTY 500 CSV (Date, Close) — replaces Yahoo closes for those dates</span>
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={!!busy}
          className="text-sm"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
      </div>
      <Msg m={msg} />
    </Card>
  );
}

// ---------------- Ops log ----------------
interface OpsRow {
  id: number;
  created_at: string;
  node: string;
  status: "ok" | "warn" | "error";
  message: string;
}

function OpsLog({ secret, nonce }: { secret: string; nonce: number }) {
  const [rows, setRows] = useState<OpsRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      setRows((await api<{ rows: OpsRow[] }>("/api/admin/ops-log", secret)).rows);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load the ops log");
    } finally {
      setBusy(false);
    }
  }, [secret]);
  useEffect(() => {
    load();
  }, [load, nonce]);
  const badge = (s: OpsRow["status"]) => (
    <span className={`adm-badge adm-badge--${s}`}>{s === "ok" ? "OK" : s === "warn" ? "WARN" : "ERROR"}</span>
  );
  return (
    <Card
      title="Agent Ops"
      action={
        <Btn variant="outline" onClick={load} disabled={busy}>
          {busy ? "Refreshing..." : "Refresh"}
        </Btn>
      }
    >
      {err && <Msg m={{ kind: "err", text: err }} />}
      {rows && rows.length === 0 && <p className="text-sm text-muted-foreground">No runs yet.</p>}
      {rows && rows.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>When (IST)</th>
                <th>Job</th>
                <th>Status</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{new Date(r.created_at).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</td>
                  <td className="font-mono">{r.node}</td>
                  <td>{badge(r.status)}</td>
                  <td>{r.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------------- Page ----------------
export default function AdminPanel() {
  const [secret, setSecret] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    try {
      const s = localStorage.getItem(KEY);
      if (s) setSecret(s);
    } catch {
      /* storage unavailable */
    }
  }, []);

  async function unlock() {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/admin/verify", input, { method: "POST" });
      try {
        localStorage.setItem(KEY, input);
      } catch {
        /* storage unavailable */
      }
      setSecret(input);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Wrong admin secret");
    } finally {
      setBusy(false);
    }
  }

  if (!secret) {
    return (
      <div className="adm-lock">
        <h2 className="adm-lock-title">Admin</h2>
        <input
          type="password"
          className="adm-input"
          placeholder="Admin secret"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && input && unlock()}
        />
        {err && <p className="text-sm text-destructive">{err}</p>}
        <Btn onClick={unlock} disabled={busy || !input} className="adm-btn adm-btn--primary adm-btn--block">
          {busy ? "Checking..." : "Unlock"}
        </Btn>
      </div>
    );
  }

  return (
    <div className="adm-stack">
      <div className="adm-top">
        <h2 className="adm-lock-title">Admin</h2>
        <Btn
          variant="outline"
          onClick={() => {
            try {
              localStorage.removeItem(KEY);
            } catch {
              /* storage unavailable */
            }
            setSecret(null);
          }}
        >
          Lock
        </Btn>
      </div>
      <OpsLog secret={secret} nonce={nonce} />
      <LiveTest secret={secret} nonce={nonce} />
      <EodCard secret={secret} onRan={() => setNonce((n) => n + 1)} />
      <AumModelCard secret={secret} onChange={() => setNonce((n) => n + 1)} />
    </div>
  );
}
