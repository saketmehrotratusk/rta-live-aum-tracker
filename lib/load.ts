import "server-only";
import { createClient } from "@supabase/supabase-js";
import raw from "@/data/cams.json";
import type { Dataset } from "./data";

const localCams = raw as unknown as Dataset;

const num = (v: unknown) => (v == null ? null : Number(v));

/** Page through a table (PostgREST caps responses at 1000 rows). */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Load one RTA's dataset from Supabase; falls back to the bundled JSON when env vars are missing. */
export async function loadDataset(companyKey = "CAMS"): Promise<Dataset & { source: "supabase" | "local" }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return { ...localCams, source: "local" };

  const sb = createClient(url, key, { auth: { persistSession: false } });
  const [{ data: company, error: cErr }, prices, aum, anchors] = await Promise.all([
    sb.from("companies").select("key,ticker,name").eq("key", companyKey).single(),
    fetchAll<Record<string, unknown>>((f, t) =>
      sb.from("daily_prices").select("d,close,mcap,pe,ps,nifty").eq("company_key", companyKey).order("d").range(f, t),
    ),
    fetchAll<Record<string, unknown>>((f, t) => sb.from("industry_aum_daily").select("d,equity,total,reported").order("d").range(f, t)),
    fetchAll<Record<string, unknown>>((f, t) => sb.from("industry_aum_anchors").select("d,freq,equity,total").order("d").range(f, t)),
  ]);
  if (cErr || !company) throw new Error(cErr?.message ?? `Unknown company ${companyKey}`);

  const p = prices.map((r) => ({
    d: String(r.d),
    c: Number(r.close),
    mcap: Number(r.mcap),
    pe: num(r.pe),
    ps: num(r.ps),
    nifty: Number(r.nifty),
  }));
  return {
    source: "supabase",
    company: company as Dataset["company"],
    asOf: p[p.length - 1].d,
    prices: p,
    aum: aum.map((r) => ({ d: String(r.d), eq: Number(r.equity), tot: Number(r.total), rep: Boolean(r.reported) })),
    anchors: anchors.map((r) => ({ d: String(r.d), freq: String(r.freq), eq: Number(r.equity), tot: Number(r.total) })),
  };
}

/** Latest stored close date (for the header on pages that don't load the full dataset). */
export async function latestDate(companyKey = "CAMS"): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return localCams.asOf;
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { data } = await sb.from("daily_prices").select("d").eq("company_key", companyKey).order("d", { ascending: false }).limit(1).maybeSingle();
  return data ? String(data.d) : localCams.asOf;
}
