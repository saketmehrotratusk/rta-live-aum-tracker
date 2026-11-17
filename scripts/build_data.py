"""Build data/cams.json from the two source workbooks.

Sources
- ~/Desktop/KFin Cams.xlsx, sheet "CAMS Dump" (Ace Equity daily, adjusted).
  Rows before 2020-10-07 belong to another company and are dropped.
- ~/Desktop/MF Industry AUM by Category.xlsx, sheet "AUM Summary"
  (industry AUM anchors: monthly to Apr-26, fortnightly after).

Daily industry AUM between anchors is modelled:
- Equity: indexed to NIFTY between anchors, with the residual drift spread
  geometrically so each anchor is hit exactly.
- Non-equity (Total - Equity): linear between anchors.
After the last anchor, equity follows NIFTY and non-equity is held flat.
"""
import datetime as dt
import json
import os
import sys

import openpyxl

HOME = os.path.expanduser("~")
PRICE_XLSX = os.environ.get("PRICE_XLSX", f"{HOME}/Desktop/KFin Cams.xlsx")
AUM_XLSX = os.environ.get("AUM_XLSX", f"{HOME}/Desktop/MF Industry AUM by Category.xlsx")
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


def load_anchors():
    wb = openpyxl.load_workbook(AUM_XLSX, data_only=True, read_only=True)
    ws = wb["AUM Summary"]
    out = []
    for row in ws.iter_rows(min_row=4, values_only=True):
        if isinstance(row[0], dt.datetime) and row[3] is not None and row[7] is not None:
            out.append({"d": row[0].strftime("%Y-%m-%d"), "freq": row[1], "eq": float(row[3]), "tot": float(row[7])})
    out.sort(key=lambda x: x["d"])
    return out


def to_date(s):
    return dt.date.fromisoformat(s)


def build_daily(prices, anchors):
    nifty = [(to_date(p["d"]), p["nifty"]) for p in prices]

    def nifty_at(day):
        # last trading-day NIFTY on or before `day`
        best = None
        for d, n in nifty:
            if d <= day:
                best = n
            else:
                break
        return best

    anchor_dates = {a["d"] for a in anchors}
    daily = []
    first = to_date(anchors[0]["d"])
    for p in prices:
        day = to_date(p["d"])
        if day < first:
            continue
        nt = p["nifty"]
        # find bracketing anchors
        prev = max((a for a in anchors if to_date(a["d"]) <= day), key=lambda a: a["d"])
        nxt = next((a for a in anchors if to_date(a["d"]) > day), None)
        a0 = to_date(prev["d"])
        n0 = nifty_at(a0)
        ne0 = prev["tot"] - prev["eq"]
        if nxt is None:
            eq = prev["eq"] * nt / n0
            non_eq = ne0
        else:
            a1 = to_date(nxt["d"])
            n1 = nifty_at(a1)
            f = (day - a0).days / (a1 - a0).days
            drift = nxt["eq"] / (prev["eq"] * n1 / n0)
            eq = prev["eq"] * (nt / n0) * drift ** f
            non_eq = ne0 + (nxt["tot"] - nxt["eq"] - ne0) * f
        daily.append({
            "d": p["d"],
            "eq": round(eq, 2),
            "tot": round(eq + non_eq, 2),
            "rep": p["d"] in anchor_dates,
        })
    return daily


def main():
    prices = load_prices()
    anchors = load_anchors()
    daily = build_daily(prices, anchors)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    payload = {
        "company": {"key": "CAMS", "ticker": "CAMS", "name": "Computer Age Management Services Ltd."},
        "asOf": prices[-1]["d"],
        "prices": prices,
        "aum": daily,
        "anchors": anchors,
        "sources": {
            "prices": "Ace Equity (NSE, adjusted), CAMS Dump sheet, from listing 2020-10-07",
            "aum": "Industry AUM by asset class from Crisil/AMFI downloads; monthly to Apr-26, fortnightly after",
        },
    }
    with open(OUT, "w") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    # KFin: rows before listing (2022-12-29) are VBL in the Ace Equity dump
    kfin = load_prices("Kfin Dump", KFIN_LISTING)
    with open(os.path.join(os.path.dirname(OUT), "kfin.json"), "w") as fh:
        json.dump({"company": {"key": "KFINTECH", "ticker": "KFINTECH", "name": "KFin Technologies Ltd."}, "asOf": kfin[-1]["d"], "prices": kfin}, fh, separators=(",", ":"))
    print(f"kfin prices {len(kfin)} ({kfin[0]['d']} -> {kfin[-1]['d']})")
    print(f"prices {len(prices)} ({prices[0]['d']} -> {prices[-1]['d']}), aum {len(daily)} ({daily[0]['d']} -> {daily[-1]['d']}), anchors {len(anchors)}")


if __name__ == "__main__":
    sys.exit(main())
