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

## Live prices (DHAN) and Admin
- `/admin` (header link) unlocks with `ADMIN_SECRET`. Cards: Agent Ops (run log), DHAN credentials, Live share prices (connection test), End-of-day closes.
- DHAN client ID and access token are saved from the Admin page into Supabase `app_secrets` (server-only). This project uses its own DHAN account, separate from the AMC tracker. Tokens expire every ~24h.
- `/api/live` returns CAMS, KFINTECH and NIFTY 50 quotes (cached 15s). The dashboard polls it every 30s; in market hours the analytics run on the live price, with industry equity AUM moved by NIFTY from the latest anchor.
- EOD: Vercel Cron calls `/api/cron/eod` at 16:15 IST Mon–Fri (`vercel.json`). It stores DHAN daily candles in `daily_prices` (`source = 'dhan'`), extends `industry_aum_daily`, and logs to `ops_log`. TTM EPS, sales and shares are held at the last Ace Equity row. Ace Equity rows are never overwritten. "Store closes now" on the Admin page backfills missed days (up to 30).
- DHAN security IDs: CAMS 342, KFINTECH 13359 (NSE_EQ), NIFTY 50 13 (IDX_I) — stored in `companies`.

## Vercel env vars
| Name | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public read key |
| `SUPABASE_SECRET_KEY` | server-only; secrets, ops log and EOD writes |
| `ADMIN_SECRET` | unlocks `/admin` |
| `CRON_SECRET` | Vercel Cron sends it to `/api/cron/eod` |
