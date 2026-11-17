import { NextResponse } from "next/server";
import { mask, requireAdmin } from "@/lib/server/auth";
import { dhanCreds } from "@/lib/server/dhan";
import { logOp, setSecret } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  try {
    const c = await dhanCreds();
    return NextResponse.json({
      dhanClientId: { value: c.clientId, source: c.clientIdSource },
      dhanToken: { configured: !!c.token, masked: mask(c.token), updatedAt: c.tokenUpdatedAt },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const { clientId, token } = (await req.json()) as { clientId?: string; token?: string };
  try {
    if (clientId?.trim()) await setSecret("dhan_client_id", clientId.trim());
    if (token?.trim()) await setSecret("dhan_access_token", token.trim());
    await logOp("admin", "ok", `DHAN ${[clientId?.trim() && "client ID", token?.trim() && "access token"].filter(Boolean).join(" and ")} updated`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
