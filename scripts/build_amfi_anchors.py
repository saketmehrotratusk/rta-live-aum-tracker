"""Build month-end industry AUM anchors from AMFI's monthly reports (data/amfi_anchors.json).

Input: a folder of AMFI monthly reports, portal.amfiindia.com/spages/am{mon}{yyyy}repo.xls
(older ones are really .xlsx; newer ones old-style .xls). Needs xlrd and openpyxl.

Usage: python scripts/build_amfi_anchors.py <folder>

Per month, from "Net Assets Under Management as on <month-end>" (₹ Cr), open + close-ended + interval:
  debt      = Income/Debt oriented schemes, incl. liquid and overnight funds
  equity    = Growth/Equity oriented schemes (incl. closed-end ELSS)
  hybrid    = Hybrid schemes
  solution  = Solution oriented + Life cycle funds
  others    = Index funds, ETFs (incl. gold / silver), fund of funds investing overseas
  total     = AMFI Grand Total (domestic fund of funds are excluded, as AMFI does)
Every month must add up to the Grand Total (to ₹1 Cr) or the script stops.
"""
import calendar
import datetime as dt
import json
import os
import re
import sys

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
FIRST_MONTH = "2022-04"  # the daily series starts after the Apr-22 month-end
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "amfi_anchors.json")


def rows_of(path):
    with open(path, "rb") as fh:
        is_xlsx = fh.read(4) == b"PK\x03\x04"  # old .xls files can carry an embedded zip, so check the header
    if is_xlsx:
        import openpyxl

        ws = openpyxl.load_workbook(open(path, "rb"), data_only=True, read_only=True).worksheets[0]
        return [list(r) for r in ws.iter_rows(values_only=True)]
    import xlrd

    sh = xlrd.open_workbook(path).sheet_by_index(0)
    return [[c.value for c in sh.row(r)] for r in range(sh.nrows)]


def cat_of(label):
    l = label.lower()
    if "debt" in l or "income" in l:
        return "debt"
    if "equity" in l or "growth" in l:
        return "equity"
    if "hybrid" in l:
        return "hybrid"
    if "solution" in l or "life cycle" in l:
        return "solution_oriented"
    if "other" in l or "index" in l or "exchange traded" in l or "fund of funds" in l:
        return "others"
    return None


def num(v):
    if v is None or v == "":
        return None
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        return None


ROMAN_UP = re.compile(r"^(I|II|III|IV|V|VI|VII|VIII|IX|X)$")


def parse(path):
    rows = rows_of(path)
    hdr = next(r for r in rows if any(isinstance(c, str) and "Net Assets Under Management as on" in c for c in r))
    col = next(i for i, c in enumerate(hdr) if isinstance(c, str) and c.strip().startswith("Net Assets Under Management as on"))
    agg = dict(equity=0.0, hybrid=0.0, solution_oriented=0.0, others=0.0, debt=0.0, liquid=0.0, overnight=0.0)
    cat, grand, section = None, None, ""
    for r in rows:
        tag = str(r[0] or "").strip()
        label = str(r[1] or "").strip()
        v = num(r[col]) if len(r) > col else None
        if "grand total" in label.lower():
            grand = v
            break
        if "total" in label.lower() or "total" in tag.lower():
            continue
        if tag in ("A", "B", "C"):
            section, cat = tag, None
            continue
        if section == "C" and v is not None:  # interval schemes: one row per type, labelled by the type itself
            c = cat_of(label)
            if c:
                agg[c] += v
            continue
        if ROMAN_UP.match(tag):
            cat = cat_of(label)
            if v is not None and cat:  # interval-scheme rows carry their own figure
                agg[cat] += v
            continue
        # a scheme row: any non-total row with a figure under a category header (AMFI's serial column has typos)
        if label and v is not None and cat:
            agg[cat] += v
            if cat == "debt" and label.lower().startswith("liquid"):
                agg["liquid"] += v
            if cat == "debt" and label.lower().startswith("overnight"):
                agg["overnight"] += v
    parts = agg["equity"] + agg["hybrid"] + agg["solution_oriented"] + agg["others"] + agg["debt"]
    if grand is None or abs(parts - grand) > 1:
        raise SystemExit(f"{os.path.basename(path)}: categories add to {parts:,.0f}, Grand Total {grand}")
    return agg, grand


def main():
    folder = sys.argv[1]
    anchors = []
    for f in sorted(os.listdir(folder)):
        m = re.match(r"am([a-z]{3})(\d{4})repo\.xls$", f)
        if not m:
            continue
        y, mo = int(m.group(2)), MONTHS.index(m.group(1)) + 1
        a, grand = parse(os.path.join(folder, f))
        r0 = lambda x: round(x, 2)
        ex = a["equity"] + a["hybrid"] + a["solution_oriented"] + a["others"]
        anchors.append({
            "month": f"{y}-{mo:02d}",
            "snapshot_date": dt.date(y, mo, calendar.monthrange(y, mo)[1]).isoformat(),
            "equity": r0(a["equity"]), "hybrid": r0(a["hybrid"]), "solution_oriented": r0(a["solution_oriented"]),
            "others": r0(a["others"]), "ex_debt": r0(ex), "debt_total": r0(a["debt"]),
            "liquid": r0(a["liquid"]), "overnight": r0(a["overnight"]),
            "debt_core": r0(a["debt"] - a["liquid"] - a["overnight"]), "grand_total": r0(grand),
            "source": f"https://portal.amfiindia.com/spages/{f}",
        })
    anchors = sorted((a for a in anchors if a["month"] >= FIRST_MONTH), key=lambda a: a["month"])
    with open(OUT, "w") as fh:
        json.dump({"source": "AMFI monthly reports (Net AUM as on month-end)", "anchors": anchors}, fh, indent=1)
    print(f"{len(anchors)} months {anchors[0]['month']} → {anchors[-1]['month']} → {OUT}")


if __name__ == "__main__":
    main()
