import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { parseMarketShare } from "@/lib/marketShare";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

// Saves the RTA market share and TTM revenues for everyone (open to all visitors, like the other Saves);
// strictly validated before it is stored.
let lastSave = 0;

export async function POST(req: Request) {
  if (Date.now() - lastSave < 2000) return NextResponse.json({ error: "Please wait a moment before saving again" }, { status: 429 });
  const body = await req.json().catch(() => null);
  const m = parseMarketShare(body);
  if (!m) return NextResponse.json({ error: "Invalid market share or revenue" }, { status: 400 });
  try {
    const savedAt = new Date().toISOString();
    const { error } = await supabaseAdmin().from("app_settings").upsert({ key: "market_share", value: { ...m, savedAt }, updated_at: savedAt }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    lastSave = Date.now();
    await logOp("view", "ok", `Market share saved: CAMS ${m.camsShare}% / KFintech ${100 - m.camsShare}%, TTM MF revenue CAMS ₹${m.rev.CAMS} Cr, KFintech ₹${m.rev.KFINTECH} Cr; quarterly opex CAMS ₹${m.opexQ.CAMS} Cr, KFintech ₹${m.opexQ.KFINTECH} Cr`);
    revalidatePath("/");
    return NextResponse.json({ ...m, savedAt });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
