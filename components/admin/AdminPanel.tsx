"use client";
// Admin page, laid out like the AMC tracker's: unlock with the admin secret, then cards.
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

// ---------------- DHAN credentials ----------------
interface Settings {
  dhanClientId: { value: string | null; source: "saved" | "env" | null };
  dhanToken: { configured: boolean; masked: string | null; updatedAt: string | null };
}

function DhanCredentials({ secret, onSaved }: { secret: string; onSaved: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [clientId, setClientId] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);

  const load = useCallback(() => {
    api<Settings>("/api/admin/settings", secret)
      .then((j) => {
        setS(j);
        setClientId(j.dhanClientId.value ?? "");
      })
      .catch((e) => setMsg({ kind: "err", text: e.message }));
  }, [secret]);
  useEffect(load, [load]);

  const idChanged = !!s?.dhanClientId.value && clientId.trim() !== s.dhanClientId.value;
  async function save(force = false) {
    if (idChanged && !token.trim() && !force) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    setMsg(null);
    setConfirm(false);
    try {
      await api("/api/admin/settings", secret, { method: "POST", body: JSON.stringify({ clientId, token }) });
      setToken("");
      setMsg({ kind: "ok", text: "DHAN settings saved." });
      load();
      onSaved();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "Failed to save DHAN settings" });
    } finally {
      setBusy(false);
    }
  }

  const tokenAge = s?.dhanToken.updatedAt ? Date.now() - Date.parse(s.dhanToken.updatedAt) : null;
  return (
    <Card title="DHAN credentials">
      <p className="text-sm text-muted-foreground">
        {s
          ? s.dhanToken.configured
            ? `Token configured${s.dhanToken.updatedAt ? ` — last updated ${rel(s.dhanToken.updatedAt)}` : " (from environment)"}. DHAN tokens expire every ~24h.`
            : "No access token saved yet. Generate one in Dhan (web.dhan.co › My Profile › DhanHQ Trading APIs) and paste it below."
          : "Loading status..."}
      </p>
      {tokenAge != null && tokenAge > 22 * 3600 * 1000 && (
        <p className="text-sm text-amber-600 dark:text-amber-400">This token is over 22 hours old and has probably expired — paste a fresh one.</p>
      )}
      <div className="adm-field">
        <label htmlFor="dhan-client" className="text-xs font-medium text-muted-foreground">
          Client ID
        </label>
        <input id="dhan-client" className="adm-input" placeholder="DHAN client ID" value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
        {s?.dhanClientId.source === "env" && <p className="text-xs text-muted-foreground">Using DHAN_CLIENT_ID from environment (not yet saved here).</p>}
      </div>
      <div className="adm-field">
        <label htmlFor="dhan-token" className="text-xs font-medium text-muted-foreground">
          Access token {s?.dhanToken.masked && <span className="font-mono">(current {s.dhanToken.masked})</span>}
        </label>
        <input
          id="dhan-token"
          className="adm-input"
          type="password"
          placeholder="Paste a new access token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          autoComplete="off"
        />
      </div>
      {confirm && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          You changed the Client ID without a new token — the existing token was generated for a different account and will likely be rejected. Paste a token
          generated under the new Client ID, or{" "}
          <button type="button" className="underline" onClick={() => save(true)}>
            Save anyway
          </button>
          .
        </p>
      )}
      <div>
        <Btn onClick={() => save()} disabled={busy || (!token.trim() && clientId.trim() === (s?.dhanClientId.value ?? ""))}>
          {busy ? "Saving..." : "Save"}
        </Btn>
      </div>
      <Msg m={msg} />
    </Card>
  );
}

// ---------------- Live prices ----------------
interface LiveBody {
  ok: boolean;
  error?: string;
  marketOpen?: boolean;
  d?: string;
  fetchedAt?: string;
  quotes?: Record<string, { last: number; prevClose: number | null; open: number | null; high: number | null; low: number | null }>;
  nifty?: { last: number; prevClose: number | null; high: number | null; low: number | null } | null;
}

function LiveTest({ secret, nonce }: { secret: string; nonce: number }) {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<LiveBody | null>(null);
  const run = useCallback(async () => {
    setBusy(true);
    try {
      setRes(await api<LiveBody>("/api/admin/test-dhan", secret, { method: "POST" }));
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
          {busy ? "Fetching..." : "Test DHAN connection"}
        </Btn>
      }
    >
      <p className="text-sm text-muted-foreground">
        The dashboard polls DHAN every 30 seconds (shared server cache of 15s) for CAMS, KFINTECH and NIFTY 50. During market hours (09:15–15:30 IST) the
        analytics use these live prices; live industry equity AUM moves with NIFTY from the latest reported anchor.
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
            {res.marketOpen ? "Market open" : "Market closed"} · fetched {res.fetchedAt ? new Date(res.fetchedAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }) : ""} IST
          </p>
        </>
      )}
    </Card>
  );
}

// ---------------- EOD close ----------------
interface Status {
  companies: { key: string; ticker: string; dhan_security_id: string | null; active: boolean; sessions: number; last: { d: string; close: number; source: string; updated_at: string } | null }[];
  aum: { d: string; equity: number; total: number; reported: boolean } | null;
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
        Runs automatically at <b>16:15 IST, Monday–Friday</b>: pulls the day&apos;s DHAN daily candle (open, high, low, close, volume) for each RTA and NIFTY
        50, stores it in Supabase, and extends the modelled industry AUM to that day. TTM EPS, sales and share count are held at the last Ace Equity file, so PE
        and Mcap / Sales move with price until the next upload. Ace Equity rows are never overwritten.
      </p>
      {st && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>RTA</th>
                <th>DHAN ID</th>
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
                  <td className="font-mono">{c.dhan_security_id ?? "—"}</td>
                  <td className="num">{c.sessions.toLocaleString("en-IN")}</td>
                  <td>{c.last ? fmtLong(c.last.d) : "—"}</td>
                  <td className="num">{c.last ? inr(Number(c.last.close), 2) : "—"}</td>
                  <td>{c.last?.source === "dhan" ? "DHAN" : c.last ? "Ace Equity" : "—"}</td>
                </tr>
              ))}
              {st.aum && (
                <tr>
                  <td className="font-medium">Industry AUM</td>
                  <td className="font-mono">—</td>
                  <td className="num">—</td>
                  <td>{fmtLong(st.aum.d)}</td>
                  <td className="num">₹{inr(Number(st.aum.equity))} cr eq</td>
                  <td>{st.aum.reported ? "Reported" : "Modelled"}</td>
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
      <DhanCredentials secret={secret} onSaved={() => setNonce((n) => n + 1)} />
      <LiveTest secret={secret} nonce={nonce} />
      <EodCard secret={secret} onRan={() => setNonce((n) => n + 1)} />
    </div>
  );
}
