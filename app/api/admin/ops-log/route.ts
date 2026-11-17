import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const { data, error } = await supabaseAdmin().from("ops_log").select("id,created_at,node,status,message").order("created_at", { ascending: false }).limit(40);
    if (error) throw new Error(error.message);
    return NextResponse.json({ rows: data });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
