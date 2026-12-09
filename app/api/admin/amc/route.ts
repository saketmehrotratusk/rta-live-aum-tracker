import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { pullAmcAum } from "@/lib/server/amcAum";
import { pullAmfiAaum } from "@/lib/server/amfiAaum";
import { pullIndustryFlows } from "@/lib/server/industryFlows";
import { pullAmcHistory } from "@/lib/server/amcHistory";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin: read today's per-AMC equity AUM from the public AMC tracker page now.
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const amc = await pullAmcAum("admin");
    const aaum = await pullAmfiAaum("admin").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    const flows = await pullIndustryFlows("admin").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    const amcHist = await pullAmcHistory("admin").catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
    return NextResponse.json({ ...amc, aaum, flows, amcHist });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
