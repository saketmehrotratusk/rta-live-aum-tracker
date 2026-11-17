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
| `aum_anchors` | Month-end industry AUM (AUM Breakup.xlsx): equity, hybrid, solution-oriented, others → `ex_debt`; debt, liquid, overnight → `debt_core` = debt − liquid − overnight |
| `index_closes` | NIFTY 500 price-index closes (`NIFTY500`): NSE file (`source = 'nse'`) plus Yahoo `^CRSLDX` from the EOD job |
| `app_settings` | `debt_growth_rate` (decimal, default 0.07), set on the Admin page |
| `industry_aum_daily` | Modelled daily series rebuilt by the server: `ex_debt`, `debt`, `total`, raw paths, `is_anchor`, `is_provisional` |
| `settings` | Shared saved defaults (server-side writes only) |

All tables are read-only to the public key (RLS). Writes need the secret key.

## Industry AUM model
- **Excl. debt**: month-end anchors; anchor date = last NIFTY 500 date in the month. `raw_k = A0·I_k/I_0`, `s = A1/raw_N`, `modelled_k = raw_k·(1 + (s−1)·k/N)` — lands exactly on each month-end.
- **Debt (core)**: `raw_k = D0·(1+g)^(calendar days/365)` with the Admin-set rate `g`; the month-end gap (net flows) is phased in the same way.
- After the last anchor both are provisional (index / growth only). Series starts 2 May 2022 (Apr-2022 exit is the seed).
- Code: `lib/aumModel.ts` (shared), `lib/server/rebuildAum.ts`. QA export: `python3 scripts/model_aum_ex_debt.py --from-breakup "AUM Breakup.xlsx" --start 2022-04 --nifty NIFTY_500_Close_Price_ALL.csv` → `output/aum_ex_debt/`.

## Refreshing data
1. Update the workbooks (`KFin Cams.xlsx`, `AUM Breakup.xlsx`, `MF Industry AUM by Category.xlsx`) and the NSE NIFTY 500 CSV.
2. `npm run data` – rebuilds `data/cams.json`, `data/kfin.json` and `data/aum_inputs.json`.
3. With `SUPABASE_SECRET_KEY` in `.env.local`: `node --env-file=.env.local scripts/load_supabase.mjs` (prices) and `node --env-file=.env.local scripts/load_aum_inputs.ts` (anchors, NIFTY 500, modelled series).

## Local dev
```bash
cp .env.example .env.local   # fill in the Supabase URL and publishable key
npm install
npm run dev                  # http://localhost:3100
```

## Live prices (Yahoo Finance) and Admin
- Prices come from the Yahoo Finance chart API: `CAMS.NS`, `KFINTECH.NS` (stored in `companies.yahoo_symbol`) and `^NSEI` for NIFTY 50. No key or token.
- `/admin` (header link) unlocks with `ADMIN_SECRET`. Cards: Agent Ops (run log), Live share prices (connection test), End-of-day closes.
- `/api/live` returns the quotes (cached 15s). The dashboard polls it every 30s; in market hours the analytics run on the live price, with industry equity AUM moved by NIFTY from the latest anchor.
- EOD: Vercel Cron calls `/api/cron/eod` at 17:00 IST Mon–Fri (`vercel.json`). It stores Yahoo daily candles in `daily_prices` (`source = 'yahoo'`), extends `industry_aum_daily`, and logs to `ops_log`. TTM EPS, sales and shares are held at the last Ace Equity row. Ace Equity rows are never overwritten. Sessions Yahoo leaves blank are skipped and logged as a warning. "Store closes now" on the Admin page backfills missed days (up to 30).

## Vercel env vars
| Name | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public read key |
| `SUPABASE_SECRET_KEY` | server-only; ops log and EOD writes |
| `ADMIN_SECRET` | unlocks `/admin` |
| `CRON_SECRET` | Vercel Cron sends it to `/api/cron/eod` |
