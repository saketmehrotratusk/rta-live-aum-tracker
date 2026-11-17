"""Daily-only correlation study: RTA share price vs modelled daily industry AUM.

Every observation is a trading day (no month-end sampling). For each AUM series, look-back
window and averaging length n (days), five daily measures:
  L1  levels: price vs AUM MA n                     (dashboard Levels, AUM-only avg on)
  L2  levels: price MA n vs AUM MA n                (AUM-only avg off)
  D1  daily %chg: price vs AUM MA n                 (dashboard Daily % chg, AUM-only on)
  D2  daily %chg: price MA n vs AUM MA n            (AUM-only off)
  R   rolling n-day %chg: (P_t/P_t-n) vs (A_t/A_t-n), one observation per day
Usage: python3 scripts/correlation_daily.py <prices_db.json> [--company CAMS]
"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import correlation_study as cs  # model + helpers

MAS = [1, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120]
WINDOWS = [("1Y", 12), ("2Y", 24), ("3Y", 36), ("All", None)]
MEASURES = [("L1", "Levels: price vs AUM MA n"), ("L2", "Levels: price MA n vs AUM MA n"),
            ("D1", "Daily %chg: price vs AUM MA n"), ("D2", "Daily %chg: price MA n vs AUM MA n"),
            ("R", "Rolling n-day %chg (daily obs)")]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("prices"); ap.add_argument("--company", default="CAMS"); ap.add_argument("--rate", type=float, default=0.07)
    a = ap.parse_args()
    inp = json.load(open(os.path.join(os.path.dirname(__file__), "..", "data", "aum_inputs.json")))
    anchors = inp["anchors"]
    for x in anchors: x["ehs"] = x["equity"] + x["hybrid"] + x["solution_oriented"]
    nifty = {n["d"]: n["close"] for n in inp["nifty500"]}
    exd = cs.model_index(anchors, "ex_debt", nifty); debt = cs.model_debt(anchors, nifty, a.rate)
    series = {"TOTAL": {d: exd[d] + debt[d] for d in exd}, "EQ+HYB+SOL": cs.model_index(anchors, "ehs", nifty),
              "EQUITY": cs.model_index(anchors, "equity", nifty), "NIFTY 500 (ref)": dict(nifty)}
    px = {r["d"]: float(r["close"]) for r in json.load(open(a.prices))[a.company]}
    res = {}
    for name, s in series.items():
        days = sorted(d for d in s if d in px and d >= "2022-05-02")
        A0, P0 = [s[d] for d in days], [px[d] for d in days]
        for wname, m in WINDOWS:
            start = cs.months_back(days[-1], m) if m else days[0]
            for n in MAS:
                am, pm = cs.ma(A0, n), cs.ma(P0, n)
                idx = [i for i, d in enumerate(days) if d >= start and am[i] is not None]
                P, A, PM = [P0[i] for i in idx], [am[i] for i in idx], [pm[i] for i in idx]
                ch = lambda v: [v[i] / v[i - 1] - 1 for i in range(1, len(v))]
                ridx = [i for i, d in enumerate(days) if d >= start and i >= n]
                res[(name, wname, n)] = {
                    "L1": cs.corr(P, A), "L2": cs.corr(PM, A), "D1": cs.corr(ch(P), ch(A)), "D2": cs.corr(ch(PM), ch(A)),
                    "R": cs.corr([P0[i] / P0[i - n] - 1 for i in ridx], [A0[i] / A0[i - n] - 1 for i in ridx]) if n > 1 else cs.corr(ch(P), ch(A)),
                    "obs": len(idx),
                }
    f = lambda v: "   — " if v != v else f"{v * 100:+5.1f}"
    for name in series:
        print(f"\n=== {a.company} vs {name} (daily observations only) ===")
        for key, label in MEASURES:
            print(f"  {key}  {label}\n    n days " + " ".join(f"{n:>6}" for n in MAS))
            for wname, _ in WINDOWS:
                print(f"    {wname:<6} " + " ".join(f"{f(res[(name, wname, n)][key]):>6}" for n in MAS))
    print("\nBEST per series/window (excluding NIFTY ref):")
    for name in [k for k in series if "ref" not in k]:
        for wname, _ in WINDOWS:
            best = max(((k, n, res[(name, wname, n)][k]) for k, _ in MEASURES for n in MAS), key=lambda t: t[2] if t[2] == t[2] else -9)
            print(f"  {name:<11} {wname:<4} best {best[0]} n={best[1]:<3} r={best[2] * 100:+.1f}")
    out = os.path.join(os.path.dirname(__file__), "..", "output", f"correlation_daily_{a.company.lower()}.json")
    json.dump({f"{k[0]}|{k[1]}|{k[2]}": v for k, v in res.items()}, open(out, "w"), indent=0)
    print("saved", out)


if __name__ == "__main__":
    main()
