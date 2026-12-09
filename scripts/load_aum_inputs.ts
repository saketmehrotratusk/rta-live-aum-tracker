// Load data/aum_inputs.json (anchors + NIFTY 500) into Supabase and write the modelled daily series.
// Usage: node --env-file=.env.local scripts/load_aum_inputs.ts   (needs SUPABASE_SECRET_KEY for upserts)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { buildAumDaily } from "../lib/aumModel.ts";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const secret = process.env.SUPABASE_SECRET_KEY;
const sb = createClient(url, secret || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
const inp = JSON.parse(readFileSync(new URL("../data/aum_inputs.json", import.meta.url), "utf8"));

async function put(table: string, rows: object[], onConflict: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const { error } = secret ? await sb.from(table).upsert(chunk, { onConflict }) : await sb.from(table).insert(chunk);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  console.log(`${table}: ${rows.length}`);
}

await put("aum_anchors", inp.anchors, "month");
await put("index_closes", inp.nifty500.map((n: { d: string; close: number }) => ({ index_key: "NIFTY500", d: n.d, close: n.close, source: "nse" })), "index_key,d");
const b = buildAumDaily(inp.anchors.map((a: { debt_total: number }) => ({ ...a, debt: a.debt_total })), inp.nifty500, inp.debt_growth_rate);
const r2 = (x: number) => Math.round(x * 100) / 100;
await put(
  "industry_aum_daily",
  b.rows.map((r) => ({ ...r, equity: r2(r.equity), ehs: r2(r.ehs), ex_debt: r2(r.ex_debt), debt: r2(r.debt), total: r2(r.total), ex_debt_raw: r2(r.ex_debt_raw), debt_raw: r2(r.debt_raw) })),
  "d",
);
if (b.flags.length) console.log("flags:", b.flags);
