import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server/auth";
import { getDebtRate, NIFTY500_KEY, rebuildAum } from "@/lib/server/rebuildAum";
import { logOp, supabaseAdmin } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Model status: debt rate, anchor range, NIFTY 500 coverage, latest modelled day. */
export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const sb = supabaseAdmin();
    const [rate, first, last, n500last, n500count, daily] = await Promise.all([
      getDebtRate(),
      sb.from("aum_anchors").select("month,ex_debt,debt_total").order("month").limit(1).maybeSingle(),
      sb.from("aum_anchors").select("month,ex_debt,debt_total,snapshot_date").order("month", { ascending: false }).limit(1).maybeSingle(),
      sb.from("index_closes").select("d,close,source").eq("index_key", NIFTY500_KEY).order("d", { ascending: false }).limit(1).maybeSingle(),
      sb.from("index_closes").select("d", { count: "exact", head: true }).eq("index_key", NIFTY500_KEY),
      sb.from("industry_aum_daily").select("d,ex_debt,debt,total,is_provisional").order("d", { ascending: false }).limit(1).maybeSingle(),
    ]);
    return NextResponse.json({
      rate,
      firstAnchor: first.data,
      lastAnchor: last.data,
      nifty500: { last: n500last.data, count: n500count.count ?? 0 },
      latest: daily.data,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** { rate } saves the annual debt growth rate (decimal, e.g. 0.07) and rebuilds; {} just rebuilds. */
export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { rate?: number };
  try {
    if (body.rate !== undefined) {
      const r = Number(body.rate);
      if (!Number.isFinite(r) || r < -0.5 || r > 0.5) throw new Error("Rate must be between -50% and 50%");
      const { error } = await supabaseAdmin().from("app_settings").upsert({ key: "debt_growth_rate", value: r, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (error) throw new Error(error.message);
      await logOp("admin", "ok", `Debt growth rate set to ${(r * 100).toFixed(2)}%`);
    }
    return NextResponse.json(await rebuildAum(body.rate !== undefined ? "rate-change" : "admin"));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
