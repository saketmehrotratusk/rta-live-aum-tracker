import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { pullAmcAum } from "@/lib/server/amcAum";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Admin: read today's per-AMC equity AUM from the public AMC tracker page now.
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await pullAmcAum("admin"));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
