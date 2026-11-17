import "server-only";
import { getSecret } from "./supabase";

// Dhan HQ API v2. Credentials live in Supabase app_secrets (set from /admin),
// falling back to DHAN_CLIENT_ID / DHAN_ACCESS_TOKEN env vars.
const BASE = "https://api.dhan.co/v2";
export const NIFTY = { securityId: "13", segment: "IDX_I" } as const;

export class DhanError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export async function dhanCreds() {
  const [cid, tok] = await Promise.all([getSecret("dhan_client_id"), getSecret("dhan_access_token")]);
  const clientId = cid?.value ?? process.env.DHAN_CLIENT_ID ?? null;
  const token = tok?.value ?? process.env.DHAN_ACCESS_TOKEN ?? null;
  return {
    clientId,
    token,
    clientIdSource: cid ? "saved" : process.env.DHAN_CLIENT_ID ? "env" : null,
    tokenUpdatedAt: tok?.updatedAt ?? null,
  };
}

async function call<T>(path: string, body: unknown): Promise<T> {
  const { clientId, token } = await dhanCreds();
  if (!clientId || !token) throw new DhanError("DHAN credentials are not set. Add them on the Admin page.");
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "access-token": token, "client-id": clientId, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      msg = j.errorMessage ?? j.remarks?.error_message ?? j.message ?? msg;
    } catch {
      /* keep raw */
    }
    if (res.status === 401 || /token|expired|invalid/i.test(msg)) msg = `DHAN rejected the credentials (${msg}). Tokens expire every ~24h; paste a fresh one on the Admin page.`;
    throw new DhanError(msg, res.status);
  }
  return JSON.parse(text) as T;
}

export interface Quote {
  last: number;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
}

/** Live quote (last traded price + day OHLC) for several instruments in one call. */
export async function quotes(req: Record<string, string[]>): Promise<Record<string, Record<string, Quote>>> {
  const body: Record<string, number[]> = {};
  for (const [seg, ids] of Object.entries(req)) body[seg] = ids.map(Number);
  const j = await call<{ data: Record<string, Record<string, { last_price: number; ohlc?: { open: number; high: number; low: number; close: number } }>> }>(
    "/marketfeed/ohlc",
    body,
  );
  const out: Record<string, Record<string, Quote>> = {};
  for (const [seg, rows] of Object.entries(j.data ?? {})) {
    out[seg] = {};
    for (const [id, q] of Object.entries(rows)) {
      // During the session Dhan's ohlc.close is the previous session's close.
      out[seg][id] = {
        last: q.last_price,
        open: q.ohlc?.open || null,
        high: q.ohlc?.high || null,
        low: q.ohlc?.low || null,
        prevClose: q.ohlc?.close || null,
      };
    }
  }
  return out;
}

export interface Candle {
  d: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Daily candles between two dates (inclusive). */
export async function dailyCandles(securityId: string, segment: string, from: string, to: string): Promise<Candle[]> {
  const toExcl = new Date(Date.parse(to + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  const j = await call<{ open: number[]; high: number[]; low: number[]; close: number[]; volume: number[]; timestamp: number[] }>("/charts/historical", {
    securityId,
    exchangeSegment: segment,
    instrument: segment === "IDX_I" ? "INDEX" : "EQUITY",
    expiryCode: 0,
    oi: false,
    fromDate: from,
    toDate: toExcl,
  });
  return (j.timestamp ?? []).map((ts, i) => ({
    // Dhan timestamps are epoch seconds at IST midnight
    d: new Date((ts + 5.5 * 3600) * 1000).toISOString().slice(0, 10),
    open: j.open[i],
    high: j.high[i],
    low: j.low[i],
    close: j.close[i],
    volume: j.volume?.[i] ?? 0,
  }));
}
