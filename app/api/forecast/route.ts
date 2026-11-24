import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { parseForecast } from "@/lib/forecast";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

// Saves the Quarter Predictor assumptions for everyone (open to all visitors, like the other Saves);
// strictly validated before it is stored.
let lastSave = 0;

export async function POST(req: Request) {
  if (Date.now() - lastSave < 2000) return NextResponse.json({ error: "Please wait a moment before saving again" }, { status: 429 });
  const f = parseForecast(await req.json().catch(() => null));
  if (!f) return NextResponse.json({ error: "Invalid forecast inputs" }, { status: 400 });
  try {
    const savedAt = new Date().toISOString();
    const { error } = await supabaseAdmin().from("app_settings").upsert({ key: "quarter_forecast", value: { ...f, savedAt }, updated_at: savedAt }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    lastSave = Date.now();
    await logOp("view", "ok", `Quarter forecast saved: AUM ${f.aumGrowth}% p.a., yield ${f.yieldChgQ}%/qtr, other revenue CAMS ${f.otherGrowthQ.CAMS}% / KFin ${f.otherGrowthQ.KFINTECH}% per qtr, opex CAMS ${f.opexGrowthQ.CAMS}% / KFin ${f.opexGrowthQ.KFINTECH}%`);
    revalidatePath("/");
    return NextResponse.json({ ...f, savedAt });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
