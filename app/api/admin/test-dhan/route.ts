import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { GET as live } from "@/app/api/live/route";
import { logOp } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const res = await live();
  const body = await res.json();
  await logOp("dhan", body.ok ? "ok" : "error", body.ok ? "Live quote test succeeded" : `Live quote test failed: ${body.error}`);
  return NextResponse.json(body);
}
