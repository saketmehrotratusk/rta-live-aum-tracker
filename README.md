# RTA Live AUM Tracker

Share price vs mutual fund industry AUM for the listed RTAs (CAMS now, KFintech next).
The RTA Analytics panel mirrors the AMC tracker's AMC Analytics tab: AUM Summary, AUM Predictor, Ratio, Regression and Valuation Model, with an Equity / Total AUM switch.

## Stack
- Next.js (App Router) + Recharts, deployed on Vercel
- Supabase (project `rta-live-aum-tracker`, ap-south-1) for prices and AUM; the page re-reads it every 5 minutes

## Data
| Table | What |
|---|---|
| `companies` | RTAs tracked (`CAMS`, `KFINTECH`) |
| `daily_prices` | Ace Equity daily close, market cap, consolidated TTM PE and Mcap/Sales, NIFTY |
| `industry_aum_anchors` | Reported industry AUM (Crisil/AMFI): monthly to Apr-26, fortnightly after |
| `industry_aum_daily` | Daily industry AUM modelled between anchors (equity indexed to NIFTY, non-equity linear) |
| `settings` | Shared saved defaults (server-side writes only) |

All tables are read-only to the public key (RLS). Writes need the secret key.

## Refreshing data
1. Update the two workbooks (`KFin Cams.xlsx`, `MF Industry AUM by Category.xlsx`).
2. `npm run data` – rebuilds `data/cams.json` (CAMS rows before listing on 2020-10-07 are dropped).
3. `node --env-file=.env.local scripts/load_supabase.mjs` with `SUPABASE_SECRET_KEY` set – upserts into Supabase.

## Local dev
```bash
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm install
npm run dev                  # http://localhost:3100
```

## Vercel env vars
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
