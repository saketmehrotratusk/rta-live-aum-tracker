import { NextResponse } from "next/server";
import { istNow, marketOpen } from "@/lib/model";
import { NIFTY, quotes, type Quote } from "@/lib/server/dhan";
import { supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

export interface LivePayload {
  ok: true;
  marketOpen: boolean;
  d: string; // IST trading date of the quotes
  fetchedAt: string;
  quotes: Record<string, Quote>; // by company key
  nifty: Quote | null;
}

// One Dhan call per ~15s per server instance, shared by every viewer.
let cache: { at: number; body: LivePayload | { ok: false; error: string } } | null = null;
const TTL = 15_000;

export async function GET() {
  if (cache && Date.now() - cache.at < TTL) return respond(cache.body);
  let body: LivePayload | { ok: false; error: string };
  try {
    const { data: cos, error } = await supabaseAdmin().from("companies").select("key,dhan_security_id,dhan_segment").not("dhan_security_id", "is", null);
    if (error) throw new Error(error.message);
    const req: Record<string, string[]> = { [NIFTY.segment]: [NIFTY.securityId] };
    for (const c of cos ?? []) (req[c.dhan_segment] ??= []).push(String(c.dhan_security_id));
    const q = await quotes(req);
    const byKey: Record<string, Quote> = {};
    for (const c of cos ?? []) {
      const v = q[c.dhan_segment]?.[String(c.dhan_security_id)];
      if (v) byKey[c.key] = v;
    }
    body = { ok: true, marketOpen: marketOpen(), d: istNow().d, fetchedAt: new Date().toISOString(), quotes: byKey, nifty: q[NIFTY.segment]?.[NIFTY.securityId] ?? null };
  } catch (e) {
    body = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  cache = { at: Date.now(), body };
  return respond(body);
}

function respond(body: unknown) {
  return NextResponse.json(body, { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=15" } });
}
