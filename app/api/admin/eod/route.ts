import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { runEod } from "@/lib/server/eod";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const { from, to } = (await req.json().catch(() => ({}))) as { from?: string; to?: string };
  try {
    return NextResponse.json(await runEod({ from: from || undefined, to: to || undefined, trigger: "admin" }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
