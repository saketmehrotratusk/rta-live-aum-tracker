import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";
import { describeView, parseView } from "@/lib/view";

export const dynamic = "force-dynamic";

// Saves the site-wide default view. Open to every visitor (shared default by design);
// the payload is strictly validated so only known options can be stored.
let lastSave = 0;

export async function POST(req: Request) {
  if (Date.now() - lastSave < 2000) return NextResponse.json({ error: "Please wait a moment before saving again" }, { status: 429 });
  const body = await req.json().catch(() => null);
  const view = parseView(body);
  if (!view) return NextResponse.json({ error: "Invalid view" }, { status: 400 });
  try {
    const savedAt = new Date().toISOString();
    const { error } = await supabaseAdmin()
      .from("app_settings")
      .upsert({ key: "default_view", value: { ...view, savedAt }, updated_at: savedAt }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    lastSave = Date.now();
    await logOp("view", "ok", `Default view saved: ${describeView(view)} · ${view.section}`);
    revalidatePath("/");
    return NextResponse.json({ ...view, savedAt });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
