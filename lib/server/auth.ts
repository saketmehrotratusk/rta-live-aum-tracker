import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Admin routes: the browser sends the unlocked admin secret in x-admin-secret. */
export function requireAdmin(req: Request): NextResponse | null {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return NextResponse.json({ error: "ADMIN_SECRET is not set on the server" }, { status: 500 });
  const got = req.headers.get("x-admin-secret") ?? "";
  if (!same(got, secret)) return NextResponse.json({ error: "Wrong admin secret" }, { status: 401 });
  return null;
}

/** Vercel Cron sends Authorization: Bearer $CRON_SECRET. */
export function requireCron(req: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 500 });
  if (!same(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return null;
}

export const mask = (v: string | null) => (v ? "•".repeat(Math.max(0, v.length - 4)) + v.slice(-4) : null);
