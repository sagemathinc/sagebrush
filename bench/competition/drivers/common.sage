# The benchmark's problems in Sage's language, shared by sagebrush.sage and
# sage.sage (which set SYSTEM and load this file). Written in plain Python
# syntax so that it reads the same in both.
#
#   <system> drivers/<system>.sage INPUTS_DIR OUT_JSON [ID ...]
#
# For each problem: build the input (untimed), time the call alone with
# time.perf_counter, and keep the minimum of 3 runs (1 run when the first takes
# over 10 s; no further runs once the problem's runs add up to 300 s; a first
# run over 300 s is reported as a timeout). Each run builds its input afresh,
# so no answer cached on an object is reused. OUT_JSON is rewritten after every
# problem. Output formats are described in ../README.md.
#
# Environment: BENCH_CAP (seconds, default 300) replaces the 300 s above;
# LLL_ALGORITHM (Sage only; unset by default) is passed to M.LLL as
# algorithm=..., e.g. "pari" for PARI's qflll. Every id starting with "lll" is
# an LLL problem (the integer-relation lattices of relations/ too).
import json
import os
import sys
import time

CAP = float(os.environ.get("BENCH_CAP", "300"))
SLOW = 10.0
# Answers both systems may keep on a cached object (number fields and modular
# symbols spaces are cached by their definition): time the first run only.
ONE_RUN = ("classgroup", "classnum3", "s2_389", "unit94")


def _ints(xs):
    return [Integer(c) for c in xs]


def _coeffs(f):
    # ascending coefficient list as decimal strings
    return [str(c) for c in f.list()]


def _sign_lc(f):
    return -1 if f.leading_coefficient() < 0 else 1


def _uni_factors(F, positive=True):
    """A factorization over Z: (content, [[coeffs, e], ...]) sorted by (degree, coefficients),
    each factor with a positive leading coefficient, constants folded into the content."""
    content = Integer(F.unit())
    out = []
    for g, e in F:
        if g.degree() <= 0:
            content *= Integer(g.constant_coefficient()) ** e
            continue
        if _sign_lc(g) < 0:
            g = -g
            content *= (-1) ** e
        out.append([[Integer(c) for c in g.list()], int(e)])
    out.sort(key=lambda t: (len(t[0]), t[0]))
    return str(content), [[[str(c) for c in cs], e] for cs, e in out]


def _fp_factors(F):
    out = []
    for g, e in F:
        if g.degree() <= 0:
            continue
        g = g.monic()
        out.append([[int(c) for c in g.list()], int(e)])
    out.sort(key=lambda t: (len(t[0]), t[0]))
    return [[[str(c) for c in cs], e] for cs, e in out]


def _mpoly_ring(names, base=ZZ, order="degrevlex"):
    return PolynomialRing(base, names, order=order)


def _mpoly(R, js):
    gens = R.gens()
    f = R(0)
    for e, c in js["terms"]:
        m = R(Integer(c))
        for g, k in zip(gens, e):
            if k:
                m *= g ** int(k)
        f += m
    return f


def _mterms(f, nvars):
    """[[exponents, coefficient string], ...], exponents descending lexicographically."""
    d = f.dict()
    out = []
    for e, c in d.items():
        ex = [int(k) for k in (e if nvars > 1 else [e])]
        out.append((ex, c))
    out.sort(key=lambda t: t[0], reverse=True)
    return [[ex, str(c)] for ex, c in out]


def _mcanon_sign(f, nvars):
    t = _mterms(f, nvars)
    if t and t[0][1].startswith("-"):
        f = -f
        t = _mterms(f, nvars)
    return f, t


# ---- the problems: setup(input) -> args (untimed), run(args) -> answer (timed), canon(answer) -> JSON ----

def setup_zmul(inp):
    R = PolynomialRing(ZZ, "x")
    return R(_ints(inp["a"])), R(_ints(inp["b"]))


def setup_zgcd(inp):
    R = PolynomialRing(ZZ, "x")
    return R(_ints(inp["f"])), R(_ints(inp["g"]))


def canon_zgcd(g):
    if _sign_lc(g) < 0:
        g = -g
    return _coeffs(g)


def setup_zfactor(inp):
    return (PolynomialRing(ZZ, "x")(_ints(inp["f"])),)


def canon_zfactor(F):
    c, fs = _uni_factors(F)
    return {"content": c, "factors": fs}


def setup_fp(inp):
    p = Integer(inp["p"])
    R = PolynomialRing(GF(p), "x")
    if "f" in inp:
        return (R(_ints(inp["f"])),)
    return R(_ints(inp["a"])), R(_ints(inp["b"]))


def setup_mat(base):
    def s(inp):
        return (matrix(base, [_ints(r) for r in inp["m"]]),)
    return s


LLL_ALGORITHM = os.environ.get("LLL_ALGORITHM") or None


def run_lll(M):
    if SYSTEM == "sage" and LLL_ALGORITHM:
        return M.LLL(delta=0.99, algorithm=LLL_ALGORITHM)
    return M.LLL(delta=0.99)


def canon_lll(B):
    return [[str(c) for c in row] for row in B.rows()]


def setup_mgcd(inp):
    R = _mpoly_ring(inp["f"]["vars"])
    return _mpoly(R, inp["f"]), _mpoly(R, inp["g"])


def canon_mgcd(g):
    return _mcanon_sign(g, g.parent().ngens())[1]


def setup_mfactor(inp):
    R = _mpoly_ring(inp["f"]["vars"])
    return (_mpoly(R, inp["f"]),)


def canon_mfactor(F):
    n = None
    content = Integer(F.unit())
    out = []
    for g, e in F:
        n = g.parent().ngens()
        if g.degree() <= 0:
            content *= Integer(g.constant_coefficient()) ** e
            continue
        h, t = _mcanon_sign(g, n)
        if h != g:
            content *= (-1) ** e
        out.append((int(h.degree()), t, int(e)))
    out.sort(key=lambda t: (t[0], t[1]))
    return {"content": str(content), "factors": [[t, e] for _, t, e in out]}


def setup_cyclic(inp):
    n = int(inp["n"])
    R = _mpoly_ring(inp["vars"], QQ, "degrevlex")
    x = R.gens()
    eqs = []
    for d in range(1, n):
        eqs.append(sum(prod(x[(i + j) % n] for j in range(d)) for i in range(n)))
    eqs.append(prod(x) - 1)
    return (R.ideal(eqs),)


def run_cyclic(I):
    return I.groebner_basis()


def canon_cyclic(G):
    n = G[0].parent().ngens()
    return sorted(_mterms(g, n) for g in G)


def setup_integrate(inp):
    x = var(inp["var"])
    num = sum(Integer(c) * x ** i for i, c in enumerate(inp["num"]))
    den = sum(Integer(c) * x ** i for i, c in enumerate(inp["den"]))
    return num / den, x


def run_integrate(f, x):
    return integrate(f, x)


def setup_n(inp):
    return (Integer(inp["n"]),)


def canon_factorint(F):
    return [[str(p), int(e)] for p, e in sorted(F)]


def run_isprime(n):
    return is_prime(n, proof=True) if SYSTEM == "sagebrush" else n.is_prime(proof=True)


_fresh = [0]


def _fresh_name():
    # A new generator name each run: Sage caches number fields by their
    # definition, with their class groups and units on them.
    _fresh[0] += 1
    return "a%d" % _fresh[0]


def setup_classgroup(inp):
    return (Integer(inp["d"]),)


def run_classgroup(d):
    R = PolynomialRing(QQ, "t")
    K = NumberField(R.gen() ** 2 - d, _fresh_name())
    return K.class_group().invariants()


def setup_classnum3(inp):
    return (_ints(inp["f"]),)


def run_classnum3(f):
    K = NumberField(PolynomialRing(QQ, "t")(f), _fresh_name())
    return K.class_number()


def setup_s2(inp):
    return int(inp["level"]), int(inp["weight"])


def run_s2(N, k):
    if SYSTEM == "sagebrush":
        dim = CuspForms(Gamma0(N), k).dimension()
        orbits = [int(f.dimension()) for f in newform_orbits(N, k)]
    else:
        dim = CuspForms(Gamma0(N), k).dimension()
        orbits = [int(f.hecke_eigenvalue_field().degree()) for f in Newforms(N, k, names="c")]
    return dim, orbits


def canon_s2(r):
    dim, orbits = r
    return {"dim": int(dim), "newforms": int(sum(orbits)), "orbits": sorted(orbits)}


def setup_unit94(inp):
    return (Integer(inp["d"]),)


def run_unit94(d):
    R = PolynomialRing(QQ, "t")
    K = NumberField(R.gen() ** 2 - d, _fresh_name())
    u = K.units()[0]
    return d, K, u


def canon_unit94(r):
    d, K, u = r
    a, b = [QQ(c) for c in u.list()]  # u = a + b*t, t^2 = d
    if a < 0:
        a, b = -a, -b
    if b < 0:  # the conjugate a - b t = +-1/u; take the unit above 1
        b = -b
    return [str(a), str(b)]


PROBLEMS = {
    "zmul": (setup_zmul, lambda a, b: a * b, _coeffs),
    "zgcd": (setup_zgcd, lambda f, g: f.gcd(g), canon_zgcd),
    "zfactor.a": (setup_zfactor, lambda f: f.factor(), canon_zfactor),
    "zfactor.b": (setup_zfactor, lambda f: f.factor(), canon_zfactor),
    "zfactor.c": (setup_zfactor, lambda f: f.factor(), canon_zfactor),
    "fpfactor": (setup_fp, lambda f: f.factor(), lambda F: {"factors": _fp_factors(F)}),
    "fpmul": (setup_fp, lambda a, b: a * b, lambda f: [str(c) for c in f.list()]),
    "det": (setup_mat(ZZ), lambda M: M.det(), str),
    "rank": (setup_mat(QQ), lambda M: M.rank(), int),
    "snf": (setup_mat(ZZ), lambda M: M.elementary_divisors(), lambda d: [str(c) for c in d]),
    "lll40": (setup_mat(ZZ), run_lll, canon_lll),
    "lll80": (setup_mat(ZZ), run_lll, canon_lll),
    "mgcd": (setup_mgcd, lambda f, g: f.gcd(g), canon_mgcd),
    "mfactor": (setup_mfactor, lambda f: f.factor(), canon_mfactor),
    "cyclic5": (setup_cyclic, run_cyclic, canon_cyclic),
    "cyclic6": (setup_cyclic, run_cyclic, canon_cyclic),
    "integrate": (setup_integrate, run_integrate, str),
    "factorint": (setup_n, lambda n: factor(n), canon_factorint),
    "isprime": (setup_n, run_isprime, bool),
    "classgroup": (setup_classgroup, run_classgroup, lambda v: [int(c) for c in v]),
    "classnum3": (setup_classnum3, run_classnum3, int),
    "s2_389": (setup_s2, run_s2, canon_s2),
    "unit94": (setup_unit94, run_unit94, canon_unit94),
}


LLL = (setup_mat(ZZ), run_lll, canon_lll)


def handler(pid):
    """The (setup, run, canon) of a problem id, or None."""
    if pid in PROBLEMS:
        return PROBLEMS[pid]
    if pid.startswith("lll"):
        return LLL
    return None


def time_problem(pid, inp):
    setup, run, canon = handler(pid)
    times = []
    answer = None
    total = 0.0
    try:
        while True:
            args = setup(inp)
            t0 = time.perf_counter()
            answer = run(*args)
            dt = time.perf_counter() - t0
            times.append(dt)
            total += dt
            if dt > CAP:
                return {"status": "timeout", "time": dt, "times": times, "error": "one run took %.1f s, over the %d s cap" % (dt, CAP)}
            if len(times) >= 3 or times[0] > SLOW or total > CAP or pid in ONE_RUN:
                break
        out = canon(answer)
    except Exception as e:
        msg = "%s: %s" % (type(e).__name__, e)
        return {"status": "not supported", "error": msg[:1000], "times": times}
    return {"status": "ok", "time": min(times), "times": times, "output": out}


def system_version():
    if SYSTEM == "sage":
        try:
            from sage.version import version as v
            return "SageMath " + str(v) + (" (LLL algorithm=%s)" % LLL_ALGORITHM if LLL_ALGORITHM else "")
        except Exception:
            return "sage"
    return os.environ.get("SAGEBRUSH_REV", "sagebrush")


def main(argv):
    if len(argv) < 3:
        print("usage: %s INPUTS_DIR OUT_JSON [ID ...]" % argv[0])
        sys.exit(2)
    indir, outpath = argv[1], argv[2]
    ids = argv[3:] or json.load(open(os.path.join(indir, "problems.json")))
    doc = {"system": SYSTEM, "version": system_version(), "results": {}}
    for pid in ids:
        if handler(pid) is None:
            doc["results"][pid] = {"status": "not supported", "error": "no driver code for this problem"}
            continue
        inp = json.load(open(os.path.join(indir, pid + ".json")))
        r = time_problem(pid, inp)
        doc["results"][pid] = r
        shown = ("%.4f s" % r["time"]) if r.get("time") is not None else r.get("error", "")[:120]
        print("%-12s %-14s %s" % (pid, r["status"], shown))
        sys.stdout.flush()
        with open(outpath, "w") as fh:
            json.dump(doc, fh)
    return doc
