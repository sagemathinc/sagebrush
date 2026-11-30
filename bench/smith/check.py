"""The independent checker for Smith forms with transforms, written apart from the engine.

    python3 bench/smith/check.py CORPUSDIR RESULTDIR [ORACLE.json]   # check every RESULTDIR/<case>.json
    python3 bench/smith/check.py --selftest CORPUSDIR RESULTDIR       # results must pass, corruptions must fail

A result is {"id", "D", "U", "V"} with full matrices as lists of rows.  For A (r x c) it checks, exactly:
the shapes (U r x r, V c x c, D r x c); U*A*V == D; |det U| == |det V| == 1; D diagonal; the diagonal
nonnegative, its nonzero entries first, each dividing the next; and the diagonal equal to FLINT's
fmpz_mat.snf() of A and, when given, to Sage's elementary_divisors() from the oracle file.  FLINT
(python-flint) is a dependency of this benchmark only, never of Sagebrush.
"""

import json
import os
import sys

from flint import fmpz_mat

sys.set_int_max_str_digits(0)


def _mat(rows, r, c):
    return fmpz_mat(r, c, [x for row in rows for x in row])


def check(case, res, oracle_divisors=None):
    """The list of failed checks; empty means certified."""
    r, c = case["rows"], case["cols"]
    D, U, V = res["D"], res["U"], res["V"]
    fails = []
    shapes = [("U", U, r, r), ("V", V, c, c), ("D", D, r, c)]
    for name, m, nr, nc in shapes:
        if len(m) != nr or any(len(row) != nc for row in m):
            fails.append("shape of %s" % name)
    if fails:
        return fails
    A, Dm, Um, Vm = _mat(case["m"], r, c), _mat(D, r, c), _mat(U, r, r), _mat(V, c, c)
    if Um * A * Vm != Dm:
        fails.append("U*A*V != D")
    if r and abs(Um.det()) != 1:
        fails.append("|det U| != 1")
    if c and abs(Vm.det()) != 1:
        fails.append("|det V| != 1")
    if any(D[i][j] for i in range(r) for j in range(c) if i != j):
        fails.append("D not diagonal")
    k = min(r, c)
    diag = [D[i][i] for i in range(k)]
    if any(d < 0 for d in diag):
        fails.append("negative diagonal entry")
    for i in range(k - 1):
        a, b = diag[i], diag[i + 1]
        if (a == 0 and b != 0) or (a != 0 and b % a):
            fails.append("diagonal entry %d does not divide entry %d" % (i, i + 1))
            break
    S = A.snf()
    if [int(S[i, i]) for i in range(k)] != diag:
        fails.append("diagonal != FLINT snf")
    # (Sage lists one divisor per row for some tall matrices: compared
    # without the trailing zeros)
    if oracle_divisors is not None and _strip(
        [int(x) for x in oracle_divisors]
    ) != _strip(diag):
        fails.append("diagonal != Sage elementary_divisors")
    return fails


def _strip(v):
    v = list(v)
    while v and v[-1] == 0:
        v.pop()
    return v


def _cp(m):
    return [list(row) for row in m]


def _corruptions(case, res):
    """Copies of a certified result, each broken in one way that a check above must catch.  Most keep
    U*A*V == D, so a different check than the product has to refuse them."""
    r, c = case["rows"], case["cols"]
    D, U, V = res["D"], res["U"], res["V"]
    out = []
    if r and c:
        d = _cp(D)
        d[0][0] += 1
        out.append(("D entry changed", {"D": d, "U": U, "V": V}))
        u, d = _cp(U), _cp(D)
        u[0] = [2 * x for x in u[0]]
        d[0] = [2 * x for x in d[0]]
        out.append(("U row doubled (det 2) with D", {"D": d, "U": u, "V": V}))
        u, d = _cp(U), _cp(D)
        u[0] = [-x for x in u[0]]
        d[0] = [-x for x in d[0]]
        if any(d[0]):
            out.append(("U row negated with D", {"D": d, "U": u, "V": V}))
        if c > 1:
            v, d = _cp(V), _cp(D)
            for row in v:
                row[1] += row[0]
            for row in d:
                row[1] += row[0]
            if any(d[i][1] for i in range(r) if i != 1):
                out.append(("column operation on V and D", {"D": d, "U": U, "V": v}))
        k = min(r, c)
        diag = [D[i][i] for i in range(k)]
        for i in range(k - 1):
            if diag[i] != diag[i + 1]:
                # swap i and i+1 by the same permutation on both sides
                u, v, d = _cp(U), _cp(V), _cp(D)
                u[i], u[i + 1] = u[i + 1], u[i]
                for row in v:
                    row[i], row[i + 1] = row[i + 1], row[i]
                d[i][i], d[i + 1][i + 1] = diag[i + 1], diag[i]
                out.append(("diagonal order swapped", {"D": d, "U": u, "V": v}))
                break
    out.append(("U missing a row", {"D": D, "U": U[:-1] if U else [[0]], "V": V}))
    return out


def _load(path):
    with open(path) as f:
        return json.load(f)


def main(argv):
    selftest = argv[:1] == ["--selftest"]
    if selftest:
        argv = argv[1:]
    corpus, resdir = argv[0], argv[1]
    oracle = _load(argv[2])["cases"] if len(argv) > 2 else {}
    bad = 0
    n = 0
    for name in sorted(os.listdir(resdir)):
        if not name.endswith(".json"):
            continue
        res = _load(os.path.join(resdir, name))
        case = _load(os.path.join(corpus, res["id"] + ".json"))
        divs = oracle.get(res["id"], {}).get("elementary_divisors")
        fails = check(case, res, divs)
        n += 1
        if fails:
            bad += 1
            print("FAIL %s: %s" % (res["id"], "; ".join(fails)))
        if selftest:
            for what, broken in _corruptions(case, res):
                n += 1
                f = check(case, broken, divs)
                if not f:
                    bad += 1
                    print("ACCEPTED corruption %s: %s" % (res["id"], what))
    print("%d checks, %d bad" % (n, bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
