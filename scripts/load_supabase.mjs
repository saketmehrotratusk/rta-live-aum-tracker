// Upsert data/cams.json into Supabase.
// Usage: node --env-file=.env.local scripts/load_supabase.mjs
// Needs SUPABASE_SECRET_KEY (secret/service key) for writes; RLS blocks the publishable key.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY");
const sb = createClient(url, key, { auth: { persistSession: false } });
const ds = JSON.parse(readFileSync(new URL("../data/cams.json", import.meta.url)));
const company = ds.company.key;
const upsertMode = !!process.env.SUPABASE_SECRET_KEY;

async function put(table, rows, onConflict) {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const q = upsertMode ? sb.from(table).upsert(chunk, { onConflict }) : sb.from(table).insert(chunk);
    const { error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  console.log(`${table}: ${rows.length} rows`);
}

await put(
  "daily_prices",
  ds.prices.map((p) => ({ company_key: company, d: p.d, close: p.c, mcap: p.mcap, pe: p.pe, ps: p.ps, nifty: p.nifty })),
  "company_key,d",
);
const kfinPath = new URL("../data/kfin.json", import.meta.url);
try {
  const kf = JSON.parse(readFileSync(kfinPath));
  await put(
    "daily_prices",
    kf.prices.map((p) => ({ company_key: kf.company.key, d: p.d, close: p.c, mcap: p.mcap, pe: p.pe, ps: p.ps, nifty: p.nifty })),
    "company_key,d",
  );
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
await put("industry_aum_anchors", ds.anchors.map((a) => ({ d: a.d, freq: a.freq, equity: a.eq, total: a.tot })), "d");
await put("industry_aum_daily", ds.aum.map((a) => ({ d: a.d, equity: a.eq, total: a.tot, reported: a.rep })), "d");
