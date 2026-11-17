import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

/** Latest stored close per RTA and the latest industry AUM day. */
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await status());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

async function status() {
  const sb = supabaseAdmin();
  const { data: cos } = await sb.from("companies").select("key,ticker,yahoo_symbol,active").order("key");
  const rows = await Promise.all(
    (cos ?? []).map(async (c) => {
      const { data } = await sb.from("daily_prices").select("d,close,source,updated_at").eq("company_key", c.key).order("d", { ascending: false }).limit(1).maybeSingle();
      const { count } = await sb.from("daily_prices").select("d", { count: "exact", head: true }).eq("company_key", c.key);
      return { ...c, last: data, sessions: count ?? 0 };
    }),
  );
  const { data: aum } = await sb.from("industry_aum_daily").select("d,ex_debt,debt,total,is_anchor,is_provisional").order("d", { ascending: false }).limit(1).maybeSingle();
  return { companies: rows, aum };
}
