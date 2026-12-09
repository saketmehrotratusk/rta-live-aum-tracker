import { NextResponse } from "next/server";
import { requireCron } from "@/lib/server/auth";
import { runEod } from "@/lib/server/eod";
import { pullAmcAum } from "@/lib/server/amcAum";
import { pullAmfiAaum } from "@/lib/server/amfiAaum";
import { pullIndustryFlows } from "@/lib/server/industryFlows";
import { pullAmcHistory } from "@/lib/server/amcHistory";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Scheduled in vercel.json: 17:00 IST, Mon–Fri.
export async function GET(req: Request) {
  const denied = requireCron(req);
  if (denied) return denied;
  try {
    // AMC-wise daily equity AUM history from the AMC tracker's public endpoint (AMC-wise AUM section and basis).
    const amcHist = await pullAmcHistory("cron").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    const eod = await runEod({ trigger: "cron" });
    // Per-AMC equity AUM from the public AMC tracker page; a failure here doesn't fail the price job.
    const amc = await pullAmcAum("cron").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    // AMC-wise total AAUM (quarterly) from AMFI; upserts the latest quarter, harmless if unchanged.
    const aaum = await pullAmfiAaum("cron").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    // AMFI monthly SIP / net flows from the AMC tracker's public endpoint, for the Industry SIP section.
    const flows = await pullIndustryFlows("cron").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    return NextResponse.json({ ...eod, amc, aaum, flows, amcHist });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
