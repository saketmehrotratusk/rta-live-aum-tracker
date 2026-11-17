import { NextResponse } from "next/server";
import { rebuildAum } from "@/lib/server/rebuildAum";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Sets the debt growth rate for everyone (open to all visitors by design) and rebuilds the AUM series.
let lastSave = 0;

export async function POST(req: Request) {
  if (Date.now() - lastSave < 5000) return NextResponse.json({ error: "Please wait a few seconds before changing the rate again" }, { status: 429 });
  const body = (await req.json().catch(() => null)) as { rate?: unknown } | null;
  const rate = Number(body?.rate);
  // decimal, e.g. 0.07 = 7% a year; -20% to +30% covers any realistic debt-fund return
  if (!Number.isFinite(rate) || rate < -0.2 || rate > 0.3) return NextResponse.json({ error: "Rate must be between -20% and 30% a year" }, { status: 400 });
  const r = Math.round(rate * 10000) / 10000; // basis-point precision
  try {
    lastSave = Date.now();
    const { error } = await supabaseAdmin().from("app_settings").upsert({ key: "debt_growth_rate", value: r, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw new Error(error.message);
    await logOp("view", "ok", `Debt growth rate set to ${(r * 100).toFixed(2)}% from the dashboard`);
    const rebuilt = await rebuildAum("dashboard-rate");
    return NextResponse.json({ rate: r, days: rebuilt.days, to: rebuilt.to });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
