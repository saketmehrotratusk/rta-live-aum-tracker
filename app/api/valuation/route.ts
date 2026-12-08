import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";
import { parseSd, parseValuation, parseWeightsDefault, sdLevelsText } from "@/lib/valuation";

export const dynamic = "force-dynamic";

// Saves the Valuation Model inputs for everyone (open to all visitors by design);
// every field is strictly validated before it is stored.
const COMPANIES = ["CAMS", "KFINTECH"];
let lastSave = 0;

export async function POST(req: Request) {
  if (Date.now() - lastSave < 2000) return NextResponse.json({ error: "Please wait a moment before saving again" }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { company?: unknown; config?: unknown; sdDefault?: unknown; weightsDefault?: unknown } | null;
  const company = typeof body?.company === "string" && COMPANIES.includes(body.company) ? body.company : null;
  const config = parseValuation(body?.config);
  if (!company || !config) return NextResponse.json({ error: "Invalid valuation inputs" }, { status: 400 });
  const sdDefault = body?.sdDefault === undefined ? undefined : parseSd(body.sdDefault);
  if (sdDefault === null) return NextResponse.json({ error: "Invalid SD levels" }, { status: 400 });
  const weightsDefault = body?.weightsDefault === undefined ? undefined : parseWeightsDefault(body.weightsDefault);
  if (weightsDefault === null) return NextResponse.json({ error: "Invalid default weights" }, { status: 400 });
  try {
    const savedAt = new Date().toISOString();
    const { error } = await supabaseAdmin()
      .from("app_settings")
      .upsert({ key: `valuation.${company}`, value: { ...config, savedAt }, updated_at: savedAt }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    if (sdDefault) {
      const r = await supabaseAdmin().from("app_settings").upsert({ key: "valuation.sd_default", value: sdDefault, updated_at: savedAt }, { onConflict: "key" });
      if (r.error) throw new Error(r.error.message);
    }
    if (weightsDefault) {
      const r = await supabaseAdmin().from("app_settings").upsert({ key: "valuation.weights_default", value: weightsDefault, updated_at: savedAt }, { onConflict: "key" });
      if (r.error) throw new Error(r.error.message);
    }
    lastSave = Date.now();
    const pe = config.inputs.pe.map((x) => (x == null ? "band" : `${x}x`)).join("/");
    const ps = config.inputs.ps.map((x) => (x == null ? "band" : `${x}x`)).join("/");
    await logOp("view", "ok", `${company} valuation saved: PE ${pe}, Mcap/Sales ${ps}, PAT base ${config.inputs.pat[1] ?? "default"}, SD ${config.sdOwn ? sdLevelsText(config.sdOwn) : "default"}${sdDefault ? `, default SD ${sdLevelsText(sdDefault)}` : ""}, weights ${config.weightsOwn ? "own" : "default"}${weightsDefault ? `, default weights ${Object.values(weightsDefault).join("/")}` : ""}, revenue base ${config.inputs.rev[1] ?? "default"}`);
    revalidatePath("/");
    return NextResponse.json({ ...config, savedAt, sdDefault: sdDefault ?? null, weightsDefault: weightsDefault ?? null });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
