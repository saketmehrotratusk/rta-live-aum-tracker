"""Build data/cams.json (prices) and data/kfin.json from the Ace Equity workbook.

Sources
- ~/Desktop/KFin Cams.xlsx, sheet "CAMS Dump" (Ace Equity daily, adjusted).
  Rows before 2020-10-07 belong to another company and are dropped.
Industry AUM inputs are built separately by scripts/build_aum_inputs.py; the daily
AUM series is computed by lib/aumModel.ts.
"""
import datetime as dt
import json
import os
import sys

import openpyxl

HOME = os.path.expanduser("~")
PRICE_XLSX = os.environ.get("PRICE_XLSX", f"{HOME}/Desktop/KFin Cams.xlsx")
LISTING = dt.datetime(2020, 10, 7)
KFIN_LISTING = dt.datetime(2022, 12, 29)
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "cams.json")


def r(x, n=4):
    return None if x is None else round(float(x), n)


def load_prices(sheet="CAMS Dump", listing=LISTING):
    wb = openpyxl.load_workbook(PRICE_XLSX, data_only=True, read_only=True)
    ws = wb[sheet]
    rows = []
    for row in ws.iter_rows(min_row=4, values_only=True):
        d = row[0]
        if not isinstance(d, dt.datetime) or d < listing or row[4] is None:
            continue
        rows.append({
            "d": d.strftime("%Y-%m-%d"),
            "c": r(row[4], 2),
            "mcap": r(row[8], 2),
            # consolidated multiples, standalone as fallback
            "pe": r(row[10] if row[10] else row[9]),
            "ps": r(row[17] if row[17] else row[16]),
            "nifty": r(row[11], 2),
        })
    rows.sort(key=lambda x: x["d"])
    return rows


def main():
    prices = load_prices()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    payload = {
        "company": {"key": "CAMS", "ticker": "CAMS", "name": "Computer Age Management Services Ltd."},
        "asOf": prices[-1]["d"],
        "prices": prices,
        "sources": {
            "prices": "Ace Equity (NSE, adjusted), CAMS Dump sheet, from listing 2020-10-07",
        },
    }
    with open(OUT, "w") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    # KFin: rows before listing (2022-12-29) are VBL in the Ace Equity dump
    kfin = load_prices("Kfin Dump", KFIN_LISTING)
    with open(os.path.join(os.path.dirname(OUT), "kfin.json"), "w") as fh:
        json.dump({"company": {"key": "KFINTECH", "ticker": "KFINTECH", "name": "KFin Technologies Ltd."}, "asOf": kfin[-1]["d"], "prices": kfin}, fh, separators=(",", ":"))
    print(f"kfin prices {len(kfin)} ({kfin[0]['d']} -> {kfin[-1]['d']})")
    print(f"prices {len(prices)} ({prices[0]['d']} -> {prices[-1]['d']})")


if __name__ == "__main__":
    sys.exit(main())
