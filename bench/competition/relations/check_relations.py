#!/usr/bin/env python3
"""Score the integer-relation runs and write the table.

    python3 check_relations.py RESULTS_DIR [--inputs DIR]

RESULTS_DIR holds one <engine>.json per engine (run-relations.sh merges them
from parts/<engine>/ with ../check.py --merge); the inputs default to inputs/
beside this file (python3 gen_relations.py makes them). Writes
RESULTS_DIR/table.md and RESULTS_DIR/checks.json.

Scoring, trusting no engine:
- P, S, E (a relation r was planted): solved when some row of the returned
  basis is +-(r, r.a), a = the last column of the input lattice, i.e. its
  first n+1 coordinates are +-r and it is that lattice vector; for
  pari-lindep, when the returned vector is +-r. Since the log p_k are
  linearly independent over Q, the relations are exactly the multiples of r,
  and r is primitive (gen_relations.py), so nothing else counts.
- N (no relation): the excluded height. With b_i* the Gram-Schmidt vectors of
  the returned basis, every nonzero lattice vector has norm >= min_i |b_i*|.
  An integer relation x of the exact values with max-norm H gives the
  lattice vector (x, x.a) with |x.a| = |x.(a - 10^D v)| <= |x|_1 / 2 (each
  entry of a is 10^D v_i rounded), so its norm is at most
  H sqrt((n+1) (1 + (n+1)/4)). Hence no relation with
      H < min_i |b_i*| / sqrt((n+1) (1 + (n+1)/4))
  exists, and the cell shows that H as [10^x]. The b_i* come from a Cholesky
  factorization of the exact Gram matrix in mpmath at 128 bits (mpf has an
  unbounded exponent): a floating estimate, as in the issue's gs_bound.
  The bound needs the rows to be a basis of the lattice: each row must be
  (x, x.a) for its own x, and prod |b_i*| must equal the lattice's
  determinant sqrt(1 + |a|^2) (|det U| = 1; |det U| >= 2 would be off by
  log 2 or more, far above the 128-bit error).
  For pari-lindep, which always returns a vector: "returned a vector", and
  whether it is spurious, i.e. fails r.v ~ 0 recomputed at 2D + 20 digits
  (|x.v| > |x|_1 10^(-3D/2); a true relation gives about 10^(-2D)).
"""
import json
import math
import os
import sys

import mpmath

if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(0)

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINES = ["sagebrush", "sage-fplll", "pari-qflll", "pari-lindep", "fplll", "flatter", "hex", "alkahest"]
TITLES = {"sagebrush": "Sagebrush", "sage-fplll": "Sage (fplll)", "pari-qflll": "PARI qflll",
          "pari-lindep": "PARI lindep(v,D)", "fplll": "fplll -a lll", "flatter": "flatter", "hex": "Hex",
          "alkahest": "Alkahest"}
GS_BITS = 128


def gs_norms_sq(B):
    """|b_i*|^2 of the rows of B, from the exact Gram matrix, in mpmath at GS_BITS bits;
    None when the rows are dependent (a zero or negative |b_j*|^2)."""
    k = len(B)
    G = [[sum(x * y for x, y in zip(B[i], B[j])) for j in range(i + 1)] for i in range(k)]
    with mpmath.workprec(GS_BITS):
        # Cholesky G = L D L^T without square roots: d_i = |b_i*|^2, L[i][j] = mu_ij
        L = [[mpmath.mpf(0)] * k for _ in range(k)]
        d = [mpmath.mpf(0)] * k
        for i in range(k):
            for j in range(i + 1):
                s = mpmath.mpf(G[i][j]) - mpmath.fsum(L[i][t] * L[j][t] * d[t] for t in range(j))
                if j == i:
                    if s <= 0:
                        return None
                    d[i] = s
                else:
                    L[i][j] = s / d[j]
        return d


def lattice_check(inp, rows):
    """None if every row is (x, x.a) for its x, else the reason."""
    a = [int(r[-1]) for r in inp["m"]]
    m = len(a)
    if len(rows) != m or any(len(r) != m + 1 for r in rows):
        return "%d rows of lengths %s, not %d of %d" % (len(rows), sorted({len(r) for r in rows}), m, m + 1)
    for r in rows:
        if sum(x * y for x, y in zip(r[:m], a)) != r[m]:
            return "a row is not in the lattice"
    return None


def basis_check(inp, rows):
    """(None, |b_i*|^2) when rows are a basis of the lattice: n+1 rows in it,
    independent, with prod |b_i*| = det (a sublattice has a det at least
    twice as large); else (the reason, None)."""
    why = lattice_check(inp, rows)
    if why:
        return why, None
    d = gs_norms_sq(rows)
    if d is None:
        return "not a basis (dependent rows)", None
    with mpmath.workprec(GS_BITS):
        a = [int(q[-1]) for q in inp["m"]]
        logdet = mpmath.log(1 + sum(c * c for c in a)) / 2
        logprod = mpmath.fsum(mpmath.log(x) for x in d) / 2
        if abs(logprod - logdet) > mpmath.log(2) / 2:
            return "not a basis of the lattice (prod |b_i*| != det)", None
    return None, d


def high_values(inp, dps):
    """The exact values v at dps digits (for the spurious test)."""
    with mpmath.workdps(dps + inp["h"] + 20):
        logs = [mpmath.log(p) for p in inp["primes"]]
        if inp["kind"] == "N":
            return logs
        r = [int(c) for c in inp["planted"]]
        t = -mpmath.fsum(ck * lk for ck, lk in zip(r[1:], logs)) / r[0]
        return [t] + logs


def check(engine, inp, res):
    """(cell, record) for one engine's answer to one case."""
    st = (res or {}).get("status", "missing")
    rec = {"status": st}
    if st == "skip":
        return "skip", rec
    if st == "timeout":
        return "timeout", rec
    if st != "ok":
        rec["error"] = (res or {}).get("error", "")
        return {"not supported": "n/s", "missing": "", "not run": "n/r"}.get(st, "error"), rec
    t = res["time"]
    rec["time"] = t
    out = res["output"]
    kind = inp["kind"]
    m = inp["cols"]
    tm = fmt_time(t)
    if engine == "pari-lindep":
        x = [int(c) for c in out]
        if kind != "N":
            r = [int(c) for c in inp["planted"]]
            ok = x == r or x == [-c for c in r]
            rec["solved"] = ok
            return (tm + " ✓") if ok else "✗ (not found)", rec
        D = inp["digits"]
        dps = 2 * D + 20
        v = high_values(inp, dps)
        with mpmath.workdps(dps + 20):
            s = abs(mpmath.fdot(x, v))
            l1 = sum(abs(c) for c in x)
            spurious = l1 == 0 or s > l1 * mpmath.mpf(10) ** (-(3 * D) // 2)
        rec["spurious"] = bool(spurious)
        rec["log10max"] = round(math.log10(max(1, max(abs(c) for c in x))), 1)
        return "%s (returned a vector%s, log10 max=%.1f)" % (tm, ", spurious" if spurious else ", NOT spurious", rec["log10max"]), rec
    rows = [[int(c) for c in r] for r in out]
    why, d = basis_check(inp, rows)
    if kind != "N":
        r = [int(c) for c in inp["planted"]]
        a = [int(q[-1]) for q in inp["m"]]
        full = r + [sum(x * y for x, y in zip(r, a))]
        neg = [-c for c in full]
        found = any(q == full or q == neg for q in rows)
        # (solved: the relation is a row of a basis of the lattice, not of
        # any set of rows that contains it)
        rec["solved"] = found and why is None
        if rec["solved"]:
            return tm + " ✓", rec
        if found:
            rec["error"] = why
            return "✗ (not a basis)", rec
        if any(q[:m] == r or q[:m] == neg[:m] for q in rows):
            rec["error"] = "a row has +-r but the wrong last coordinate"
            return "✗ (wrong row)", rec
        if why:
            rec["error"] = why
        return "✗ (not found)", rec
    if why:
        rec["error"] = why
        return "✗ (not a basis)", rec
    with mpmath.workprec(GS_BITS):
        gmin = mpmath.sqrt(min(d))
        H = gmin / mpmath.sqrt(m * (1 + mpmath.mpf(m) / 4))
        x = float(mpmath.log10(H))
    rec["log10_min_gs"] = round(float(mpmath.log10(gmin)), 2)
    rec["log10_excluded"] = round(x, 2)
    rec["excludes_10^h"] = x >= inp["h"]
    return "%s [10^%.1f]" % (tm, x), rec


def fmt_time(t):
    if t < 0.01:
        return "%.4f" % t
    if t < 1:
        return "%.3f" % t
    if t < 100:
        return "%.3g" % t
    return "%.0f" % t


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(2)
    resdir = args[0]
    indir = os.path.join(HERE, "inputs")
    if "--inputs" in args:
        indir = args[args.index("--inputs") + 1]
    ids = json.load(open(os.path.join(indir, "problems.json")))
    docs = {}
    for e in ENGINES:
        p = os.path.join(resdir, e + ".json")
        if os.path.exists(p):
            docs[e] = json.load(open(p))
    engines = [e for e in ENGINES if e in docs]
    cells, checks = {}, {}
    for pid in ids:
        inp = json.load(open(os.path.join(indir, pid + ".json")))
        cells[pid], checks[pid] = {"_": inp}, {}
        for e in engines:
            res = docs[e]["results"].get(pid)
            if res is None:
                cells[pid][e], checks[pid][e] = "", {"status": "missing"}
                continue
            c, rec = check(e, inp, res)
            cells[pid][e], checks[pid][e] = c, rec
            print("%-8s %-12s %s" % (pid, e, c))
            sys.stdout.flush()
    with open(os.path.join(resdir, "checks.json"), "w") as fh:
        json.dump(checks, fh, indent=1, sort_keys=True)
    ran = [pid for pid in ids if any(checks[pid][e].get("status") != "missing" for e in engines)]
    write_table(resdir, ran, engines, docs, cells, checks)


def write_table(resdir, ids, engines, docs, cells, checks):
    L = ["# Integer relations and LLL: results", ""]
    L.append("Seconds for the call (the whole process for fplll and flatter). Planted (P, S, E): "
             "\"✓\" = the planted relation is a row of the reduced basis (lindep: the returned vector); "
             "\"✗ (not found)\" = it is not. No relation (N): [10^x] = the max-norm height excluded "
             "by min |b_i*| (see check_relations.py); lindep: whether its vector is spurious at 2D+20 digits. "
             "\"timeout\" = over the cap; \"skip\" = not run, a case no larger in both columns and digits "
             "timed out; n/s = not supported. cols = n+1, the number of values.")
    L.append("")
    L.append("Versions: " + "; ".join("%s: %s" % (TITLES[e], docs[e].get("version")) for e in engines))
    L.append("")
    L.append("| case | kind | cols | digits | h | " + " | ".join(TITLES[e] for e in engines) + " |")
    L.append("|---|---|---|---|---|" + "---|" * len(engines))
    for pid in ids:
        inp = cells[pid]["_"]
        L.append("| %s | %s | %d | %d | %d | %s |" % (pid[3:], inp["kind"], inp["cols"], inp["digits"], inp["h"],
                                                   " | ".join(cells[pid].get(e, "") for e in engines)))
    L.append("")
    L.append("## Sagebrush vs flatter on the ~200-column cases")
    L.append("")
    big = [pid for pid in ids if cells[pid]["_"]["cols"] >= 190]
    if "sagebrush" in engines and "flatter" in engines and big:
        L.append("| case | cols | digits | Sagebrush | flatter | Sagebrush / flatter |")
        L.append("|---|---|---|---|---|---|")
        for pid in big:
            inp = cells[pid]["_"]
            a, b = checks[pid].get("sagebrush", {}), checks[pid].get("flatter", {})
            good = lambda r: r.get("status") == "ok" and (r.get("solved") or "log10_excluded" in r)
            ratio = "%.1fx" % (a["time"] / b["time"]) if good(a) and good(b) and b["time"] > 0 else "-"
            L.append("| %s | %d | %d | %s | %s | %s |" % (pid[3:], inp["cols"], inp["digits"], cells[pid]["sagebrush"],
                                                        cells[pid]["flatter"], ratio))
        L.append("")
        L.append("For reference, the public issue reports flatter at 117 s on its real 196-column, "
                 "2900-digit case (R02, not reproduced here), where every PSLQ engine exceeded 1800 s.")
    else:
        L.append("(needs both Sagebrush's and flatter's results on the cases with 190 or more columns)")
    L.append("")
    notes = []
    for e in engines:
        seen = {}
        for pid in ids:
            err = checks[pid].get(e, {}).get("error")
            if err and checks[pid][e].get("status") not in ("skip",):
                seen.setdefault(err[:200], []).append(pid[3:])
        for err, which in seen.items():
            notes.append("- %s, %s: %s" % (TITLES[e], ", ".join(which), err))
    if notes:
        L.append("## Notes (errors and refusals, as the engines reported them)")
        L.append("")
        L.extend(notes)
        L.append("")
    with open(os.path.join(resdir, "table.md"), "w") as fh:
        fh.write("\n".join(L))
    print("wrote %s" % os.path.join(resdir, "table.md"))


if __name__ == "__main__":
    main()
