"""Modelled DAILY Total MF industry AUM excluding debt, Apr 2022 -> today.

Same method as the AMC tab's pre-2026 modelled history:
  - Anchors: month-end exit AUM (one per month, March 2022 = seed).
  - Anchor date: last NIFTY 500 date on or before the calendar month-end.
  - Within a month: raw_k = A0 * I_k / I_0 ; s = A1 / raw_N ;
    modelled_k = raw_k * (1 + (s - 1) * k / N)  -> lands exactly on A1.
  - After the last anchor: index-only path, flagged provisional.

Standalone: reads two files, writes three. Does not touch any database or the AMC dashboard.

Usage
  python3 scripts/model_aum_ex_debt.py --monthly <file> --nifty <file> [--out output/aum_ex_debt]

  --monthly  .csv or .xlsx; first date-like column = month, the value column = exit AUM excl. debt (Rs Cr).
             Use --value-col to name the column. Day-1 labels (2022-04-01) mean that month's exit.
             Or --from-breakup <AUM Breakup.xlsx> to derive Total - Debt from the Crisil snapshot file.
  --nifty    NIFTY 500 price index daily closes: one or more NSE Indices CSV exports (Date, ..., Close), or any CSV with date + close.
             Or --nifty-yahoo to fetch ^CRSLDX from Yahoo Finance (has known gaps; for dry runs only).
"""
import argparse
import calendar
import csv
import datetime as dt
import json
import math
import os
import re
import sys
import urllib.request

# ---------------------------------------------------------------- parsing


def parse_date(v):
    if v is None:
        return None
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    s = str(v).strip()
    for fmt in ("%Y-%m-%d", "%d-%b-%Y", "%d %b %Y", "%d-%m-%Y", "%d/%m/%Y", "%b-%y", "%b %Y", "%Y-%m", "%d-%b-%y", "%B %Y", "%m/%d/%Y"):
        try:
            return dt.datetime.strptime(s.title() if "%b" in fmt or "%B" in fmt else s, fmt).date()
        except ValueError:
            pass
    return None


def parse_num(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return None if (isinstance(v, float) and math.isnan(v)) else float(v)
    s = re.sub(r"[,\s₹]", "", str(v))
    try:
        return float(s)
    except ValueError:
        return None


def read_table(path, sheet=None):
    if path.lower().endswith((".xlsx", ".xlsm")):
        import openpyxl

        wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
        ws = wb[sheet] if sheet else wb.worksheets[0]
        return [list(r) for r in ws.iter_rows(values_only=True)]
    with open(path, newline="", encoding="utf-8-sig") as fh:
        return [row for row in csv.reader(fh)]


def header_index(rows, want):
    """Find the header row and the index of a column whose name matches `want` (regex)."""
    for i, r in enumerate(rows[:15]):
        for j, c in enumerate(r):
            if c is not None and re.search(want, str(c), re.I):
                return i, j
    return None, None


def load_monthly(path, sheet=None, value_col=None):
    rows = read_table(path, sheet)
    hi, vj = header_index(rows, value_col) if value_col else (None, None)
    out = {}
    for r in rows[(hi + 1) if hi is not None else 0 :]:
        if not r:
            continue
        d = next((parse_date(c) for c in r if parse_date(c)), None)
        if vj is not None:
            v = parse_num(r[vj]) if vj < len(r) else None
        else:  # first numeric cell that isn't the date
            v = next((parse_num(c) for c in r if not parse_date(c) and parse_num(c) is not None), None)
        if d and v:
            out[(d.year, d.month)] = v
    return out


def load_monthly_from_breakup(path):
    """Ex-debt exit AUM = Equity + Hybrid + Solution Oriented + Others (month-end snapshots only).
    Also checks the sum equals Total - Debt on every row."""
    rows = read_table(path)
    hi, _ = header_index(rows, r"^Debt$")
    hdr = [str(c).strip() if c else "" for c in rows[hi]]
    cols = [hdr.index(c) for c in ("Equity", "Hybrid", "Solution Oriented", "Others")]
    di, ti = hdr.index("Debt"), hdr.index("Total")
    out = {}
    for r in rows[hi + 1 :]:
        d = parse_date(r[0])
        if not d:
            continue
        last = calendar.monthrange(d.year, d.month)[1]
        if d.day < last - 4:  # mid-month fortnightly snapshot -> not a month-end anchor
            continue
        v = sum(float(r[c]) for c in cols)
        if abs(v - (float(r[ti]) - float(r[di]))) > 1:
            raise SystemExit(f"{d}: Equity+Hybrid+Solution+Others ({v:,.0f}) != Total-Debt")
        out[(d.year, d.month)] = v
    return out


def load_nifty(path):
    rows = read_table(path)
    hi, cj = header_index(rows, r"^\s*close")
    _, dj = header_index(rows, r"date")
    out = {}
    for r in rows[hi + 1 :]:
        if not r or len(r) <= max(cj, dj):
            continue
        d, c = parse_date(r[dj]), parse_num(r[cj])
        if d and c:
            if d in out and abs(out[d] - c) > 1e-6:
                raise SystemExit(f"NIFTY 500 file has two different closes for {d}")
            out[d] = c
    return out


def fetch_nifty_yahoo(start):
    p1 = int(dt.datetime.combine(start - dt.timedelta(days=7), dt.time(), tzinfo=dt.timezone(dt.timedelta(hours=5, minutes=30))).timestamp())
    p2 = int(dt.datetime.now(dt.timezone.utc).timestamp())
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/%5ECRSLDX?interval=1d&period1={p1}&period2={p2}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    r = json.load(urllib.request.urlopen(req, timeout=30))["chart"]["result"][0]
    off = r["meta"]["gmtoffset"]
    q = r["indicators"]["quote"][0]
    out = {}
    for i, t in enumerate(r["timestamp"]):
        if q["close"][i] is not None:
            out[dt.datetime.utcfromtimestamp(t + off).date()] = float(q["close"][i])
    return out


# ---------------------------------------------------------------- model


def month_key(d):
    return (d.year, d.month)


def anchor_date(cal, y, m):
    """Last calendar date with a NIFTY 500 close on or before the month-end."""
    end = dt.date(y, m, calendar.monthrange(y, m)[1])
    cands = [d for d in cal if d <= end and (d.year, d.month) == (y, m)]
    return max(cands) if cands else None


def model(monthly, nifty, start_month=(2022, 3)):
    cal = sorted(nifty)
    months = sorted(k for k in monthly if k >= start_month)
    if not months or months[0] != start_month:
        raise SystemExit(f"Seed month {start_month[0]}-{start_month[1]:02d} exit AUM is missing from the monthly input")

    flags, qa, daily = [], [], []
    anchors = []
    for (y, m) in months:
        ad = anchor_date(cal, y, m)
        if ad is None:
            flags.append(f"{y}-{m:02d}: no NIFTY 500 date in the month — month skipped")
            continue
        anchors.append(((y, m), ad, monthly[(y, m)]))

    # consecutive months only; a missing month breaks the chain
    for (prev, cur) in zip(anchors, anchors[1:]):
        (pm, d0, a0), (cm, dn, a1) = prev, cur
        py, pmo = pm
        ny, nmo = (py + 1, 1) if pmo == 12 else (py, pmo + 1)
        if cm != (ny, nmo):
            flags.append(f"{cm[0]}-{cm[1]:02d}: previous month's exit AUM missing (gap after {pm[0]}-{pm[1]:02d}) — segment skipped")
            continue
        if d0 not in nifty or dn not in nifty:
            flags.append(f"{cm[0]}-{cm[1]:02d}: NIFTY 500 close missing on d0 or dN — month stopped, not guessed")
            continue
        days = [d for d in cal if d0 < d <= dn]
        n = len(days)
        i0 = nifty[d0]
        raw = [a0 * nifty[d] / i0 for d in days]
        s = a1 / raw[-1]
        mod = [raw[k] * (1 + (s - 1) * (k + 1) / n) for k in range(n)]
        eq_rs = [raw[k] + (a1 - raw[-1]) * (k + 1) / n for k in range(n)]  # optional comparison
        prev_val = a0
        max_chg = 0.0
        for k, d in enumerate(days):
            daily.append(
                {
                    "date": d.isoformat(),
                    "modelled_aum_cr": mod[k],
                    "raw_index_aum_cr": raw[k],
                    "nifty500_close": nifty[d],
                    "segment_month": f"{cm[0]}-{cm[1]:02d}",
                    "is_provisional": False,
                    "_eq_rs": eq_rs[k],
                }
            )
            max_chg = max(max_chg, abs(mod[k] / prev_val - 1))
            prev_val = mod[k]
        qa.append(
            {
                "month": f"{cm[0]}-{cm[1]:02d}",
                "anchor_date": dn.isoformat(),
                "exit_aum_cr": a1,
                "raw_index_end_cr": raw[-1],
                "gap_pct": s - 1,
                "trading_days": n,
                "max_daily_change_pct": max_chg,
                "_d0": d0.isoformat(),
                "_a0": a0,
            }
        )

    # provisional tail from the last anchor
    last_m, last_d, last_a = anchors[-1]
    tail = [d for d in cal if d > last_d]
    prov = (None, None)
    if tail:
        i0 = nifty[last_d]
        for d in tail:
            raw = last_a * nifty[d] / i0
            daily.append(
                {
                    "date": d.isoformat(),
                    "modelled_aum_cr": raw,
                    "raw_index_aum_cr": raw,
                    "nifty500_close": nifty[d],
                    "segment_month": f"{d.year}-{d.month:02d}",
                    "is_provisional": True,
                    "_eq_rs": raw,
                }
            )
        prov = (tail[0].isoformat(), tail[-1].isoformat())
    return daily, qa, flags, prov, anchors


# ---------------------------------------------------------------- checks


def checks(daily, qa, nifty, monthly, anchors):
    issues = []
    dates = [r["date"] for r in daily]
    if len(dates) != len(set(dates)):
        issues.append("duplicate dates in daily output")
    for r in daily:
        for k in ("modelled_aum_cr", "raw_index_aum_cr", "nifty500_close"):
            if r[k] is None or not math.isfinite(r[k]):
                issues.append(f"{r['date']}: {k} blank/NaN")
    if daily:
        lo, hi = daily[0]["date"], daily[-1]["date"]
        expected = sorted(d.isoformat() for d in nifty if lo <= d.isoformat() <= hi)
        missing = sorted(set(expected) - set(dates))
        if missing:
            issues.append(f"{len(missing)} NIFTY 500 dates without a row (inside skipped months?): {missing[:8]}")
    by_date = {r["date"]: r for r in daily}
    for q in qa:
        r = by_date[q["anchor_date"]]
        if abs(r["modelled_aum_cr"] - q["exit_aum_cr"]) > 0.5:
            issues.append(f"{q['month']}: month-end {r['modelled_aum_cr']:.2f} != exit {q['exit_aum_cr']:.2f}")
    big = [q for q in qa if abs(q["gap_pct"]) > 0.05]
    return issues, big


def worked_example():
    nifty = {dt.date(2000, 1, 31): 100.0, dt.date(2000, 2, 1): 101.0, dt.date(2000, 2, 2): 99.0, dt.date(2000, 2, 29): 102.0}
    daily, qa, *_ = model({(2000, 1): 1000.0, (2000, 2): 1050.0}, nifty, start_month=(2000, 1))
    got = [round(r["modelled_aum_cr"], 2) for r in daily]
    eq = [round(r["_eq_rs"], 2) for r in daily]
    assert got == [1019.90, 1009.41, 1050.00], got
    assert eq == [1020.00, 1010.00, 1050.00], eq
    assert round(qa[0]["gap_pct"] + 1, 6) == 1.029412
    return got, eq


# ---------------------------------------------------------------- main


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--monthly")
    ap.add_argument("--sheet")
    ap.add_argument("--value-col")
    ap.add_argument("--from-breakup")
    ap.add_argument("--nifty", nargs="+", help="one or more NIFTY 500 CSV exports (NSE Indices caps each download at ~1 year)")
    ap.add_argument("--nifty-yahoo", action="store_true")
    ap.add_argument("--start", default="2022-03", help="seed month (YYYY-MM), default 2022-03")
    ap.add_argument("--out", default="output/aum_ex_debt")
    a = ap.parse_args()

    got, eq = worked_example()
    print(f"Worked example OK: % method {got}, equal-Rs {eq}")

    sy, sm = map(int, a.start.split("-"))
    if a.from_breakup:
        monthly = load_monthly_from_breakup(a.from_breakup)
        msrc = f"{os.path.basename(a.from_breakup)} (Equity + Hybrid + Solution Oriented + Others, month-end snapshots)"
    elif a.monthly:
        monthly = load_monthly(a.monthly, a.sheet, a.value_col)
        msrc = os.path.basename(a.monthly)
    else:
        sys.exit("Give --monthly <file> or --from-breakup <file>")

    if a.nifty:
        nifty = {}
        for f in a.nifty:
            for d, c in load_nifty(f).items():
                if d in nifty and abs(nifty[d] - c) > 1e-6:
                    sys.exit(f"Conflicting NIFTY 500 closes for {d} across files")
                nifty[d] = c
        nsrc = ", ".join(os.path.basename(f) for f in a.nifty)
    elif a.nifty_yahoo:
        nifty, nsrc = fetch_nifty_yahoo(dt.date(sy, sm, 1)), "Yahoo Finance ^CRSLDX (NIFTY 500 price index) — has known gaps, dry run only"
    else:
        sys.exit("Give --nifty <file> or --nifty-yahoo")
    nifty = {d: c for d, c in nifty.items() if d >= dt.date(sy, sm, 1) - dt.timedelta(days=10)}

    daily, qa, flags, prov, anchors = model(monthly, nifty, (sy, sm))
    issues, big = checks(daily, qa, nifty, monthly, anchors)
    max_method_gap = max((abs(r["modelled_aum_cr"] - r["_eq_rs"]) for r in daily), default=0)
    worst = max(daily, key=lambda r: abs(r["modelled_aum_cr"] - r["_eq_rs"]))

    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, "daily_aum_ex_debt.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["date", "modelled_aum_cr", "raw_index_aum_cr", "nifty500_close", "segment_month", "is_provisional"])
        for r in daily:
            w.writerow([r["date"], f"{r['modelled_aum_cr']:.2f}", f"{r['raw_index_aum_cr']:.2f}", f"{r['nifty500_close']:.2f}", r["segment_month"], str(r["is_provisional"]).lower()])
    with open(os.path.join(a.out, "monthly_qa.csv"), "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["month", "anchor_date", "exit_aum_cr", "raw_index_end_cr", "gap_pct", "trading_days", "max_daily_change_pct"])
        for q in qa:
            w.writerow([q["month"], q["anchor_date"], f"{q['exit_aum_cr']:.2f}", f"{q['raw_index_end_cr']:.2f}", f"{q['gap_pct'] * 100:.3f}", q["trading_days"], f"{q['max_daily_change_pct'] * 100:.3f}"])

    # hand spot-check: the median-gap month
    sc = sorted(qa, key=lambda q: abs(q["gap_pct"]))[len(qa) // 2] if qa else None
    spot = ""
    if sc:
        rows = [r for r in daily if r["segment_month"] == sc["month"] and not r["is_provisional"]]
        d0, a0 = sc["_d0"], sc["_a0"]
        i0 = nifty[dt.date.fromisoformat(d0)]
        n, s = sc["trading_days"], sc["gap_pct"] + 1
        k = 1
        r1 = rows[0]
        raw1 = a0 * r1["nifty500_close"] / i0
        mod1 = raw1 * (1 + (s - 1) * k / n)
        spot = (
            f"Spot check {sc['month']}: A0 {a0:,.2f} on {d0} (NIFTY 500 {i0:,.2f}); N = {n}; s = {sc['exit_aum_cr']:,.2f} / {sc['raw_index_end_cr']:,.2f} = {s:.6f}.\n"
            f"  Day 1 {r1['date']}: raw = {a0:,.2f} x {r1['nifty500_close']:,.2f} / {i0:,.2f} = {raw1:,.2f}; "
            f"modelled = raw x (1 + {s - 1:.6f} x 1/{n}) = {mod1:,.2f}  (file: {r1['modelled_aum_cr']:,.2f})\n"
            f"  Day N {rows[-1]['date']}: file {rows[-1]['modelled_aum_cr']:,.2f} vs exit {sc['exit_aum_cr']:,.2f}"
        )

    note = [
        "# Modelled daily industry AUM excl. debt — run note",
        f"- Generated: {dt.datetime.now().strftime('%Y-%m-%d %H:%M')}",
        f"- Monthly input: {msrc}; months found {min(monthly)[0]}-{min(monthly)[1]:02d} to {max(monthly)[0]}-{max(monthly)[1]:02d}",
        f"- NIFTY 500 source: {nsrc}; {len(nifty)} closes",
        f"- Daily rows: {len(daily)} ({daily[0]['date'] if daily else '—'} to {daily[-1]['date'] if daily else '—'})",
        f"- Provisional (index-only, after the last anchor): {prov[0]} to {prov[1]}" if prov[0] else "- Provisional: none",
        f"- Months skipped / flagged: {'; '.join(flags) if flags else 'none'}",
        "- Gap above 5%: " + (", ".join("{} {:+.2f}%".format(q["month"], q["gap_pct"] * 100) for q in big) if big else "none"),
        f"- Integrity: {'all checks passed' if not issues else '; '.join(issues)}",
        f"- % method vs equal-Rs method: largest daily difference Rs {max_method_gap:,.2f} Cr on {worst['date']}",
        "",
        spot,
    ]
    with open(os.path.join(a.out, "NOTE.md"), "w") as fh:
        fh.write("\n".join(note) + "\n")
    print("\n".join(note))
    return 1 if issues else 0


if __name__ == "__main__":
    sys.exit(main())
