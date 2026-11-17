"""Which AUM measure and which averaging window correlate best with the RTA share price?

Series (same method as the dashboard, lib/aumModel.ts):
  TOTAL  = (equity+hybrid+solution+others) on NIFTY 500  +  debt core at the debt growth rate
  EHS    = equity + hybrid + solution-oriented on NIFTY 500
  EQUITY = equity on NIFTY 500
Each: month-end anchors, raw = A0*I_k/I_0, gap phased in evenly by trading day.

Metrics, per AUM moving-average length n and look-back window:
  levels   corr(close_t, AUM_MA_n,t)                       <- AMC dashboard default ("Levels", AUM-only avg)
  pct      corr(daily %chg close, daily %chg AUM_MA_n)     <- dashboard with "Levels" unticked
  horizon  corr(n-day %chg close, n-day %chg AUM), non-overlapping n-day blocks
Plus month-end (Excel-style): one point per month, levels and monthly %chg, with month-end AUM and month-average AUM.

Usage: python3 scripts/correlation_study.py <prices_db.json> [--company CAMS] [--rate 0.07]
"""
import argparse
import json
import math
import os

HERE = os.path.dirname(__file__)
MAS = [1, 5, 10, 20, 30, 45, 60, 90, 120, 180, 250]
WINDOWS = [("1Y", 12), ("2Y", 24), ("3Y", 36), ("All", None)]


def d2(s):
    import datetime as dt

    return dt.date.fromisoformat(s)


def model_index(anchors, field, nifty):
    """NIFTY 500-linked daily path with even gap phasing; provisional tail after last anchor."""
    cal = sorted(nifty)
    out = {}
    dated = []
    for a in anchors:
        days = [d for d in cal if d.startswith(a["month"])]
        dated.append((a, days[-1]))
    for (p, d0), (c, dn) in zip(dated, dated[1:]):
        seg = [d for d in cal if d0 < d <= dn]
        n = len(seg)
        raw = [p[field] * nifty[d] / nifty[d0] for d in seg]
        s = c[field] / raw[-1]
        for k, d in enumerate(seg):
            out[d] = raw[k] * (1 + (s - 1) * (k + 1) / n)
    a, d0 = dated[-1]
    for d in cal:
        if d > d0:
            out[d] = a[field] * nifty[d] / nifty[d0]
    return out


def model_debt(anchors, nifty, rate):
    cal = sorted(nifty)
    out = {}
    dated = [(a, [d for d in cal if d.startswith(a["month"])][-1]) for a in anchors]
    grow = lambda v, d0, d: v * (1 + rate) ** ((d2(d) - d2(d0)).days / 365)
    for (p, d0), (c, dn) in zip(dated, dated[1:]):
        seg = [d for d in cal if d0 < d <= dn]
        n = len(seg)
        raw = [grow(p["debt_core"], d0, d) for d in seg]
        s = c["debt_core"] / raw[-1]
        for k, d in enumerate(seg):
            out[d] = raw[k] * (1 + (s - 1) * (k + 1) / n)
    a, d0 = dated[-1]
    for d in cal:
        if d > d0:
            out[d] = grow(a["debt_core"], d0, d)
    return out


def corr(x, y):
    n = len(x)
    if n < 8:
        return float("nan")
    mx, my = sum(x) / n, sum(y) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    return sxy / math.sqrt(sxx * syy) if sxx and syy else float("nan")


def ma(vals, n):
    out, s = [], 0.0
    for i, v in enumerate(vals):
        s += v
        if i >= n:
            s -= vals[i - n]
        out.append(s / n if i >= n - 1 else None)
    return out


def months_back(last, m):
    y, mo = int(last[:4]), int(last[5:7]) - m
    while mo <= 0:
        mo += 12
        y -= 1
    return f"{y}-{mo:02d}{last[7:]}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("prices")
    ap.add_argument("--company", default="CAMS")
    ap.add_argument("--rate", type=float, default=0.07)
    a = ap.parse_args()

    inp = json.load(open(os.path.join(HERE, "..", "data", "aum_inputs.json")))
    anchors = inp["anchors"]
    for x in anchors:
        x["ehs"] = x["equity"] + x["hybrid"] + x["solution_oriented"]
    nifty = {n["d"]: n["close"] for n in inp["nifty500"]}
    exd = model_index(anchors, "ex_debt", nifty)
    debt = model_debt(anchors, nifty, a.rate)
    series = {
        "TOTAL": {d: exd[d] + debt[d] for d in exd},
        "EQ+HYB+SOL": model_index(anchors, "ehs", nifty),
        "EQUITY": model_index(anchors, "equity", nifty),
    }
    # sanity: anchors hit exactly
    for name, fld in (("EQUITY", "equity"), ("EQ+HYB+SOL", "ehs")):
        cal = sorted(nifty)
        for x in anchors[1:]:
            ad = [d for d in cal if d.startswith(x["month"])][-1]
            assert abs(series[name][ad] - x[fld]) < 0.01, (name, x["month"])

    px = {r["d"]: float(r["close"]) for r in json.load(open(a.prices))[a.company]}
    report = {"company": a.company, "rate": a.rate, "grid": {}, "monthly": {}}

    for name, s in series.items():
        days = sorted(d for d in s if d in px)
        aum_all = [s[d] for d in days]
        price_all = [px[d] for d in days]
        last = days[-1]
        grid = {}
        for wname, m in WINDOWS:
            start = months_back(last, m) if m else days[0]
            for n in MAS:
                am = ma(aum_all, n)
                idx = [i for i, d in enumerate(days) if d >= start and am[i] is not None]
                P = [price_all[i] for i in idx]
                A = [am[i] for i in idx]
                lev = corr(P, A)
                pc = corr([P[i] / P[i - 1] - 1 for i in range(1, len(P))], [A[i] / A[i - 1] - 1 for i in range(1, len(A))])
                # n-day horizon changes, non-overlapping, on raw AUM
                idx2 = [i for i, d in enumerate(days) if d >= start]
                blocks = idx2[::n] if n > 1 else idx2
                hz = corr(
                    [price_all[blocks[i]] / price_all[blocks[i - 1]] - 1 for i in range(1, len(blocks))],
                    [aum_all[blocks[i]] / aum_all[blocks[i - 1]] - 1 for i in range(1, len(blocks))],
                ) if len(blocks) > 9 else float("nan")
                grid[f"{wname}|{n}"] = {"levels": lev, "pct": pc, "horizon": hz, "n": len(idx), "blocks": max(0, len(blocks) - 1)}
        report["grid"][name] = grid

        # Excel-style month-end points
        by_m = {}
        for d in days:
            by_m.setdefault(d[:7], []).append(d)
        mon = sorted(by_m)
        me_p = [px[by_m[m][-1]] for m in mon]
        me_a = [s[by_m[m][-1]] for m in mon]
        avg_a = [sum(s[d] for d in by_m[m]) / len(by_m[m]) for m in mon]
        avg_p = [sum(px[d] for d in by_m[m]) / len(by_m[m]) for m in mon]
        ch = lambda v: [v[i] / v[i - 1] - 1 for i in range(1, len(v))]
        mres = {}
        for wname, mm in WINDOWS:
            k = mm if mm else len(mon)
            sl = slice(-k, None)
            mres[wname] = {
                "months": len(mon[sl]),
                "levels_monthend": corr(me_p[sl], me_a[sl]),
                "levels_monthavg_aum": corr(me_p[sl], avg_a[sl]),
                "levels_both_monthavg": corr(avg_p[sl], avg_a[sl]),
                "chg_monthend": corr(ch(me_p[sl]), ch(me_a[sl])),
                "chg_both_monthavg": corr(ch(avg_p[sl]), ch(avg_a[sl])),
            }
        report["monthly"][name] = mres

    out = os.path.join(HERE, "..", "output", f"correlation_{a.company.lower()}.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(report, open(out, "w"), indent=1)

    # ---- print
    f = lambda v: "  —  " if v != v else f"{v * 100:+5.1f}"
    for name in series:
        print(f"\n=== {a.company} vs {name} ===")
        for metric, label in (("levels", "LEVELS  corr(price, AUM MA n)"), ("pct", "DAILY %CHG  corr(%chg price, %chg AUM MA n)"), ("horizon", "n-DAY %CHG, non-overlapping blocks")):
            print(f"  {label}")
            print("    window " + " ".join(f"{n:>6}" for n in MAS))
            for wname, _ in WINDOWS:
                print(f"    {wname:<6} " + " ".join(f"{f(report['grid'][name][f'{wname}|{n}'][metric]):>6}" for n in MAS))
        print("  MONTH-END POINTS (Excel-style)")
        for wname, _ in WINDOWS:
            r = report["monthly"][name][wname]
            print(
                f"    {wname:<4} {r['months']:>3} mths  levels: month-end {f(r['levels_monthend'])}  month-avg AUM {f(r['levels_monthavg_aum'])}  both avg {f(r['levels_both_monthavg'])}"
                f"   |  monthly %chg: month-end {f(r['chg_monthend'])}  both avg {f(r['chg_both_monthavg'])}"
            )
    print(f"\nSaved {out}")


if __name__ == "__main__":
    main()
