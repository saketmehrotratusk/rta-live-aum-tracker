import { NextResponse } from "next/server";
import { requireCron } from "@/lib/server/auth";
import { runEod } from "@/lib/server/eod";
import { pullAmcAum } from "@/lib/server/amcAum";
import { pullAmfiAaum } from "@/lib/server/amfiAaum";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Scheduled in vercel.json: 17:00 IST, Mon–Fri.
export async function GET(req: Request) {
  const denied = requireCron(req);
  if (denied) return denied;
  try {
    const eod = await runEod({ trigger: "cron" });
    // Per-AMC equity AUM from the public AMC tracker page; a failure here doesn't fail the price job.
    const amc = await pullAmcAum("cron").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    // AMC-wise total AAUM (quarterly) from AMFI; upserts the latest quarter, harmless if unchanged.
    const aaum = await pullAmfiAaum("cron").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    return NextResponse.json({ ...eod, amc, aaum });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
