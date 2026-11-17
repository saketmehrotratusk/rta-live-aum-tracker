import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { NIFTY500_KEY, rebuildAum } from "@/lib/server/rebuildAum";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Upload NSE NIFTY 500 closes ({ rows: [{ d: 'YYYY-MM-DD', close }] }); they replace Yahoo values. */
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const { rows } = (await req.json()) as { rows: { d: string; close: number }[] };
    const clean = (rows ?? []).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.d) && Number(r.close) > 0);
    if (!clean.length) throw new Error("No valid rows (need Date and Close)");
    const now = new Date().toISOString();
    const recs = clean.map((r) => ({ index_key: NIFTY500_KEY, d: r.d, close: Number(r.close), source: "nse", updated_at: now }));
    const sb = supabaseAdmin();
    for (let i = 0; i < recs.length; i += 500) {
      const { error } = await sb.from("index_closes").upsert(recs.slice(i, i + 500), { onConflict: "index_key,d" });
      if (error) throw new Error(error.message);
    }
    const ds = clean.map((r) => r.d).sort();
    await logOp("admin", "ok", `NIFTY 500 upload: ${clean.length} closes ${ds[0]} → ${ds[ds.length - 1]}`);
    const rebuilt = await rebuildAum("nifty500-upload");
    return NextResponse.json({ uploaded: clean.length, from: ds[0], to: ds[ds.length - 1], rebuilt });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
