import { NextResponse } from "next/server";
import { requireCron } from "@/lib/server/auth";
import { runEod } from "@/lib/server/eod";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Scheduled in vercel.json: 16:15 IST, Mon–Fri.
export async function GET(req: Request) {
  const denied = requireCron(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await runEod({ trigger: "cron" }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
