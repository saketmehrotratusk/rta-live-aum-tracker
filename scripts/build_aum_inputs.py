"""Build the industry AUM model inputs (data/aum_inputs.json).

- Month-end anchors from AUM Breakup.xlsx (mid-month fortnightly snapshots dropped):
    ex_debt   = Equity + Hybrid + Solution Oriented + Others
    debt_core = Debt - Liquid - Overnight   (Liquid/Overnight from the Sub-category sheet of
                MF Industry AUM by Category.xlsx; they lag a month in the source, so they're excluded)
- NIFTY 500 price-index closes from the NSE export (NIFTY_500_Close_Price_ALL.csv).

The daily series itself is computed by lib/aumModel.ts (dashboard + EOD job), so the debt growth
rate can be changed on the Admin page without rerunning this.
"""
import calendar
import csv
import datetime as dt
import json
import os

import openpyxl

HOME = os.path.expanduser("~")
BREAKUP = os.environ.get("BREAKUP_XLSX", f"{HOME}/Desktop/AUM Breakup.xlsx")
CATEGORY = os.environ.get("CATEGORY_XLSX", f"{HOME}/Desktop/MF Industry AUM by Category.xlsx")
NIFTY500 = os.environ.get("NIFTY500_CSV", f"{HOME}/Downloads/NIFTY_500_Close_Price_ALL.csv")
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "aum_inputs.json")


def main():
    ws = openpyxl.load_workbook(BREAKUP, data_only=True, read_only=True).worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    hdr = [str(c).strip() if c else "" for c in rows[0]]
    ix = {k: hdr.index(k) for k in ("Date", "Debt", "Equity", "Hybrid", "Solution Oriented", "Others", "Total")}

    sub = openpyxl.load_workbook(CATEGORY, data_only=True, read_only=True)["Sub-category Detail"]
    srows = list(sub.iter_rows(values_only=True))
    sh = list(srows[0])
    li, oi = sh.index("Liquid"), sh.index("Overnight")
    lo = {r[0].date(): (float(r[li] or 0), float(r[oi] or 0)) for r in srows[2:] if isinstance(r[0], dt.datetime)}

    anchors = []
    for r in rows[1:]:
        if not isinstance(r[ix["Date"]], dt.datetime):
            continue
        d = r[ix["Date"]].date()
        if d.day < calendar.monthrange(d.year, d.month)[1] - 4:
            continue  # fortnightly mid-month snapshot
        eq, hy, so, ot = (float(r[ix[k]]) for k in ("Equity", "Hybrid", "Solution Oriented", "Others"))
        debt = float(r[ix["Debt"]])
        ex = eq + hy + so + ot
        assert abs(ex - (float(r[ix["Total"]]) - debt)) <= 1, d
        if d not in lo:
            raise SystemExit(f"No Liquid/Overnight split for {d}")
        liq, ovn = lo[d]
        anchors.append({
            "month": f"{d.year}-{d.month:02d}", "snapshot_date": d.isoformat(),
            "equity": eq, "hybrid": hy, "solution_oriented": so, "others": ot, "ex_debt": ex,
            "debt_total": debt, "liquid": liq, "overnight": ovn, "debt_core": debt - liq - ovn,
        })

    nifty = []
    with open(NIFTY500, encoding="utf-8-sig") as fh:
        for r in csv.DictReader(fh):
            c = (r.get("Close Price") or r.get("Close") or "").strip()
            if c:
                nifty.append({"d": dt.datetime.strptime(r["Date"].strip(), "%d %b %Y").date().isoformat(), "close": float(c)})
    nifty.sort(key=lambda x: x["d"])

    with open(OUT, "w") as fh:
        json.dump({"anchors": anchors, "nifty500": nifty, "debt_growth_rate": 0.07}, fh, separators=(",", ":"))
    print(f"anchors {len(anchors)} ({anchors[0]['month']} -> {anchors[-1]['month']}), nifty500 {len(nifty)} ({nifty[0]['d']} -> {nifty[-1]['d']})")


if __name__ == "__main__":
    main()
