import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";

export async function POST(req: Request) {
  return requireAdmin(req) ?? NextResponse.json({ ok: true });
}
