import { NextResponse } from "next/server";
import { istNow, marketOpen } from "@/lib/model";
import { supabasePublic } from "@/lib/server/supabase";
import { NIFTY500_SYMBOL, NIFTY_SYMBOL, quotes, type Quote } from "@/lib/server/yahoo";

export const dynamic = "force-dynamic";

export interface LivePayload {
  ok: true;
  marketOpen: boolean;
  d: string; // IST trading date of the quotes
  fetchedAt: string;
  quotes: Record<string, Quote>; // by company key
  nifty: Quote | null;
  nifty500: Quote | null;
}

// One Yahoo Finance round per ~15s per server instance, shared by every viewer.
let cache: { at: number; body: LivePayload | { ok: false; error: string } } | null = null;
const TTL = 15_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL) return respond(cache.body);
  let body: LivePayload | { ok: false; error: string };
  try {
    const { data: cos, error } = await supabasePublic().from("companies").select("key,yahoo_symbol").not("yahoo_symbol", "is", null);
    if (error) throw new Error(error.message);
    const symbols = [...(cos ?? []).map((c) => String(c.yahoo_symbol)), NIFTY_SYMBOL, NIFTY500_SYMBOL];
    const q = await quotes(symbols);
    const byKey: Record<string, Quote> = {};
    for (const c of cos ?? []) if (q[c.yahoo_symbol]) byKey[c.key] = q[c.yahoo_symbol];
    const nifty = q[NIFTY_SYMBOL] ?? null;
    // Trading date of the quotes (IST), from the last trade time
    const d = nifty?.time ? istNow(new Date(nifty.time)).d : istNow().d;
    body = { ok: true, marketOpen: marketOpen(), d, fetchedAt: new Date().toISOString(), quotes: byKey, nifty, nifty500: q[NIFTY500_SYMBOL] ?? null };
  } catch (e) {
    body = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  cache = { at: Date.now(), body };
  return respond(body);
}

function respond(body: unknown) {
  return NextResponse.json(body, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=15" } });
}
