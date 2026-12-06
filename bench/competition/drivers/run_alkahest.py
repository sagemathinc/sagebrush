#!/usr/bin/env python3
"""Alkahest's driver (pip alkahest==3.15.1, which bundles FLINT 3.6.0).

    RAYON_NUM_THREADS=1 python drivers/run_alkahest.py INPUTS_DIR OUT_JSON ID [ID ...]

Same problems, timing rule and output as the other drivers (README.md). The
inputs are built untimed, from Python ints or by parsing (ak.parse reads big
integer literals exactly); only the call is timed. (Not named alkahest.py: a
script of that name would import itself instead of the package.)
"""
import gc
import json
import os
import sys
import time

os.environ.setdefault("RAYON_NUM_THREADS", "1")  # before the import: the Groebner engines use Rayon

import alkahest as ak  # noqa: E402
import alkahest.experimental  # noqa: E402,F401  (a submodule the package doesn't import itself: Lattice)

CAP, SLOW = float(os.environ.get("BENCH_CAP", "300")), 10.0
if hasattr(sys, "set_int_max_str_digits"):
    sys.set_int_max_str_digits(0)  # the integer-relation lattices have entries of up to 5100 digits


class NotSupported(Exception):
    pass


def poly_text(coeffs, var="x"):
    return " + ".join("(%s)*%s^%d" % (c, var, i) for i, c in enumerate(coeffs) if int(c) != 0) or "0"


def unipoly(coeffs):
    """A UniPoly with big coefficients: from_coefficients takes only i64, so parse."""
    pool = ak.ExprPool()
    x = pool.symbol("x")
    if all(abs(int(c)) < 2 ** 63 for c in coeffs):
        return ak.UniPoly.from_coefficients([int(c) for c in coeffs], x)
    e = ak.parse(poly_text(coeffs), pool, {"x": x})
    return ak.UniPoly.from_symbolic(ak.poly_normal(e, [x]), x)


def uni_coeffs(p):
    return [str(c) for c in p.coefficients()]  # ascending, exact ints


def mpoly_text(js):
    names = js["vars"]
    parts = []
    for e, c in js["terms"]:
        mono = "*".join("%s^%d" % (v, k) for v, k in zip(names, e) if k)
        parts.append("(%s)*%s" % (c, mono) if mono else "(%s)" % c)
    return " + ".join(parts)


def mpoly_input(js):
    pool = ak.ExprPool()
    syms = {v: pool.symbol(v) for v in js["vars"]}
    e = ak.parse(mpoly_text(js), pool, syms)
    return pool, syms, e


def printed_terms(s, names):
    """[[exponents, coefficient], ...] of a printed MultiPoly: terms such as
    -2y^2z^2 or 3xy, the variables written with no * between them, by the
    input's names or positionally (x0, x1, ... in the order of names, as
    factor_list()'s factors and gcds print)."""
    import re
    s = s.strip().replace(" ", "")
    if s.startswith("MultiPoly(") and s.endswith(")"):
        s = s[len("MultiPoly("):-1]
    if re.search(r"x\d", s):
        var = re.compile(r"x(\d+)(?:\^(\d+))?")
        index = lambda m: int(m.group(1))
    else:
        var = re.compile("(%s)(?:\\^(\\d+))?" % "|".join(re.escape(n) for n in sorted(names, key=len, reverse=True)))
        index = lambda m: names.index(m.group(1))
    out = []
    for sign, body in re.findall(r"([+-]?)([^+-]+)", s):
        coeff = re.match(r"\d*", body).group(0)
        exps, pos = [0] * len(names), len(coeff)
        while pos < len(body):
            v = var.match(body, pos)
            if v is None:
                raise NotSupported("can't read the term %r of %r" % (body, s))
            exps[index(v)] += int(v.group(2)) if v.group(2) else 1
            pos = v.end()
        c = int(coeff) if coeff else 1
        out.append([exps, str(-c if sign == "-" else c)])
    return out


def int_of_expr(d):
    node = d.node()
    if node[0] != "integer":
        raise NotSupported("det came back as %r, not an integer" % (node[0],))
    return str(int(node[1]))


# ---- the problems: setup(input) -> args (untimed), run(*args) -> answer, canon(answer) -> JSON ----

def p_zmul(inp):
    return (unipoly(inp["a"]), unipoly(inp["b"])), (lambda a, b: a * b), uni_coeffs


def p_zgcd(inp):
    return (unipoly(inp["f"]), unipoly(inp["g"])), (lambda a, b: a.gcd(b)), uni_coeffs


def p_zfactor(inp):
    def canon(F):
        fs = [[uni_coeffs(g), int(e)] for g, e in F.factor_list()]
        return {"content": str(int(F.unit)), "factors": fs}
    return (unipoly(inp["f"]),), (lambda f: f.factor_z()), canon


def p_fpfactor(inp):
    p = int(inp["p"])
    cs = [int(c) for c in inp["f"]]  # ascending; residues below p fit i64

    def canon(F):
        fs = []
        for g, e in F.factor_list():
            g = [int(c) for c in g]
            if g and g[0] == 1 and g[-1] != 1:  # the factors are monic: ascending ends in 1
                g = g[::-1]
            fs.append([[str(c) for c in g], int(e)])
        return {"factors": fs}
    return (cs, p), ak.factor_univariate_mod_p, canon


def p_det(inp):
    rows = [[int(c) for c in r] for r in inp["m"]]
    return (ak.Matrix(rows),), (lambda M: M.det()), int_of_expr


def p_rank(inp):
    rows = [[int(c) for c in r] for r in inp["m"]]
    return (ak.Matrix(rows),), (lambda M: M.rank()), int


def p_lll(inp):
    if inp["delta"] != "99/100":
        raise NotSupported("delta %s" % inp["delta"])
    rows = [[int(c) for c in r] for r in inp["m"]]
    if all(abs(c) < 2 ** 63 for r in rows for c in r):
        from alkahest.lattice import lll_reduce_rows
        return (rows,), (lambda B: lll_reduce_rows(B, delta_num=99, delta_den=100)), \
            (lambda B: [[str(c) for c in r] for r in B])
    # Entries over 64 bits: only Lattice.lll_reduced(), which takes no delta.
    # check.py tests the result against delta = 0.99, so a weaker reduction shows as wrong.
    lat = ak.experimental.Lattice.from_basis(rows)
    return (lat,), (lambda L: L.lll_reduced()), (lambda L: [[str(int(c)) for c in r] for r in L.basis()])


def p_mgcd(inp):
    pool, syms, f = mpoly_input(inp["f"])
    g = ak.parse(mpoly_text(inp["g"]), pool, syms)
    vs = [syms[v] for v in inp["f"]["vars"]]
    F = ak.MultiPoly.from_symbolic(f, vs)
    G = ak.MultiPoly.from_symbolic(g, vs)
    # (a MultiPoly has no way to read its terms back but str(): read that, untimed)
    names = inp["f"]["vars"]
    return (F, G), (lambda a, b: a.gcd(b)), (lambda h: printed_terms(str(h), names))


def p_mfactor(inp):
    pool, syms, f = mpoly_input(inp["f"])
    vs = [syms[v] for v in inp["f"]["vars"]]
    F = ak.MultiPoly.from_symbolic(f, vs)

    names = inp["f"]["vars"]

    def canon(fac):
        out = [[printed_terms(str(g), names), int(e)] for g, e in fac.factor_list()]
        return {"content": str(int(fac.unit)), "factors": out}
    return (F,), (lambda h: h.factor_z()), canon


def p_cyclic(inp):
    n = int(inp["n"])
    xs = inp["vars"]
    eqs = [" + ".join("*".join(xs[(i + j) % n] for j in range(d)) for i in range(n)) for d in range(1, n)]
    eqs.append("*".join(xs) + " - 1")
    pool = ak.ExprPool()
    S = {v: pool.symbol(v) for v in xs}
    es = [ak.parse(e, pool, S) for e in eqs]
    vs = [S[v] for v in xs]  # vs[0] is the largest variable

    def canon(gb):
        return [[[list(ex), str(c)] for ex, c in g.terms()] for g in gb.polynomials()]
    return (es, vs), (lambda es, vs: ak.GroebnerBasis.compute(es, vs, order="grevlex")), canon


def p_integrate(inp):
    pool = ak.ExprPool()
    x = pool.symbol(inp["var"])
    f = ak.parse("(%s)/(%s)" % (poly_text(inp["num"], inp["var"]), poly_text(inp["den"], inp["var"])), pool,
                 {inp["var"]: x})
    return (f, x), (lambda f, x: ak.integrate(f, x)), (lambda r: str(r.value))


def p_factorint(inp):
    from alkahest.number_theory import factorint
    return (int(inp["n"]),), factorint, (lambda d: [[str(p), int(e)] for p, e in sorted(d.items())])


def p_isprime(inp):
    from alkahest.number_theory import isprime  # FLINT fmpz_is_prime: a proof
    return (int(inp["n"]),), isprime, bool


PROBLEMS = {
    "zmul": p_zmul, "zgcd": p_zgcd, "zfactor.a": p_zfactor, "zfactor.b": p_zfactor, "zfactor.c": p_zfactor,
    "fpfactor": p_fpfactor, "det": p_det, "rank": p_rank, "lll40": p_lll, "lll80": p_lll, "mgcd": p_mgcd,
    "mfactor": p_mfactor, "cyclic5": p_cyclic, "cyclic6": p_cyclic, "integrate": p_integrate,
    "factorint": p_factorint, "isprime": p_isprime,
}
ABSENT = {
    "fpmul": "no GF(p)[x] type with arithmetic in the Python API",
    "snf": "Smith normal form is in the Rust crate only (no Python binding)",
    "classgroup": "class groups only through the optional PARI bridge (not Alkahest's own)",
    "classnum3": "class groups only through the optional PARI bridge (not Alkahest's own)",
    "s2_389": "modular forms only through the optional PARI bridge (not Alkahest's own)",
    "unit94": "unit groups only through the optional PARI bridge (not Alkahest's own)",
}


def problem(pid):
    """PROBLEMS[pid]; every other id starting with "lll" is an LLL problem too."""
    return PROBLEMS.get(pid) or (p_lll if pid.startswith("lll") else None)


def time_problem(pid, inp):
    times, total, answer = [], 0.0, None
    try:
        while True:
            args, run, canon = problem(pid)(inp)  # a fresh input (and pool) each run
            gc.collect()
            t0 = time.perf_counter()
            answer = run(*args)
            dt = time.perf_counter() - t0
            times.append(dt)
            total += dt
            if dt > CAP:
                return {"status": "timeout", "time": dt, "times": times, "error": "one run took over %d s" % CAP}
            if len(times) >= 3 or times[0] > SLOW or total > CAP:
                break
        return {"status": "ok", "time": min(times), "times": times, "output": canon(answer)}
    except Exception as e:  # noqa: BLE001
        return {"status": "not supported", "times": times, "error": ("%s: %s" % (type(e).__name__, e))[:1000]}


def main():
    indir, outpath, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
    if not ids:
        ids = json.load(open(os.path.join(indir, "problems.json")))
    doc = {"system": "alkahest", "version": "alkahest %s" % getattr(ak, "__version__", "?"), "results": {}}
    for pid in ids:
        if pid in ABSENT or problem(pid) is None:
            doc["results"][pid] = {"status": "not supported", "error": ABSENT.get(pid, "no driver code")}
        else:
            inp = json.load(open(os.path.join(indir, pid + ".json")))
            doc["results"][pid] = time_problem(pid, inp)
        r = doc["results"][pid]
        print("%-12s %-14s %s" % (pid, r["status"], ("%.4f s" % r["time"]) if "time" in r else r.get("error", "")[:100]))
        with open(outpath, "w") as fh:
            json.dump(doc, fh)


if __name__ == "__main__":
    main()
