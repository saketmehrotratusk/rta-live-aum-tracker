"""Quarterly RTA P&L lines for the AUM Predictor (data/rta_quarterly.json).

Source: "<date> Kfintech and CAMS Final file.xlsx", sheets "CAMS Quarterly" and "Kfintech Quarterly".
Columns are quarter-ends (Mar-25 = Q4 FY25 ...). Rows are found by their label; blanks stop the series.
Usage: python3 scripts/build_quarterly.py "<path to workbook>"
"""
import json
import os
import sys

import openpyxl

wb = openpyxl.load_workbook(sys.argv[1], data_only=True, read_only=True)


def sheet(name):
    rows = [list(r) for r in wb[name].iter_rows(values_only=True)]
    head = next(r for r in rows if r and str(r[0] or "").strip().startswith("Particulars"))
    dates = [c for c in head[1:] if c is not None]
    return rows, dates


def row(rows, label, nth=1):
    hits = [r for r in rows if r and str(r[0] or "").strip() == label]
    return hits[nth - 1][1:]


QN = {3: "Mar", 6: "Jun", 9: "Sep", 12: "Dec"}

c_rows, c_dates = sheet("CAMS Quarterly")
k_rows, k_dates = sheet("Kfintech Quarterly")
cams_share = row(c_rows, "Market Share")
c = {
    "mfAsset": row(c_rows, "MF Revenue"),
    "mfNonAsset": row(c_rows, "MF Revenue Non Asset Based", 2),
    "nonMf": row(c_rows, "Non - MF Revenue"),
    "total": row(c_rows, "Total Revenue"),
    "opex": row(c_rows, "Opex"),
    "ebitda": row(c_rows, "EBITDA"),
}
k = {
    "mf": row(k_rows, "MF Solutions"),
    "issuer": row(k_rows, "Issuer Solutions"),
    "intl": row(k_rows, "International Business"),
    "total": row(k_rows, "Total Revenue"),
    "pbit": row(k_rows, "Total PBIT"),
    "pat": row(k_rows, "PAT"),
}

r2 = lambda v: None if v is None else round(float(v), 2)
out = []
for i, d in enumerate(c_dates):
    if c["mfAsset"][i] is None or k["mf"][i] is None:
        break
    month = (d.month - 1) // 3 * 3 + 3  # quarter-end month (some headers drift a few days)
    out.append(
        {
            "q": f"{QN[month]}-{str(d.year)[2:]}",
            "end": f"{d.year}-{month:02d}",
            "camsShare": r2(cams_share[i] * 100),
            "CAMS": {key: r2(v[i]) for key, v in c.items()},
            "KFINTECH": {key: r2(v[i]) for key, v in k.items()},
        }
    )

path = os.path.join(os.path.dirname(__file__), "..", "data", "rta_quarterly.json")
json.dump({"source": os.path.basename(sys.argv[1]), "quarters": out}, open(path, "w"), indent=1)
print(json.dumps(out, indent=None)[:3000])
