#!/usr/bin/env python3
"""Check every system's answers and write the results table.

    python3 check.py RESULTS_DIR [--inputs DIR] [--oracle SAGE_JSON]
                                                      check, write RESULTS_DIR/table.md and checks.json
    python3 check.py --merge RESULTS_DIR SYSTEM       join RESULTS_DIR/parts/SYSTEM/* into RESULTS_DIR/SYSTEM.json

Each answer is checked two ways where it can be:
- against Sage's answer (RESULTS_DIR/sage.json), after both are put in the
  same canonical form here;
- by an exact check in Python that does not trust any system: the product of
  the factors, the determinant by Chinese remaindering, the rank modulo
  primes, the LLL conditions with exact fractions, the derivative of the
  antiderivative with sympy, and so on (see check_* below).
An answer is "wrong" when either check fails. Sage's own answers get the exact
checks too.
"""
import json
import os
import random
import sys
from fractions import Fraction
from math import gcd, isqrt

SYSTEMS = ["sagebrush", "hex", "symplex", "alkahest", "sage", "fplll"]
TITLES = {"sagebrush": "Sagebrush", "hex": "Hex", "symplex": "Symplex", "alkahest": "Alkahest", "sage": "Sage",
          "fplll": "fplll"}
HERE = os.path.dirname(os.path.abspath(__file__))


# ---------------------------------------------------------------- merging parts

def merge(resdir, system):
    """parts/SYSTEM/ID.json is the driver's output for one problem and
    parts/SYSTEM/ID.exit its exit status (written by vm-run.sh)."""
    pdir = os.path.join(resdir, "parts", system)
    doc = {"system": system, "version": None, "results": {}}
    ids = sorted({f.rsplit(".", 1)[0] for f in os.listdir(pdir)}) if os.path.isdir(pdir) else []
    for pid in ids:
        part = os.path.join(pdir, pid + ".json")
        code = None
        if os.path.exists(os.path.join(pdir, pid + ".exit")):
            code = open(os.path.join(pdir, pid + ".exit")).read().strip()
        r = None
        if os.path.exists(part):
            try:
                d = json.load(open(part))
                doc["version"] = doc["version"] or d.get("version")
                r = d.get("results", {}).get(pid)
            except ValueError:
                r = None
        if r is None:
            if code == "124":
                r = {"status": "timeout", "error": "killed by the per-problem time limit"}
            else:
                r = {"status": "error", "error": "the driver exited with status %s and wrote no answer" % code}
        doc["results"][pid] = r
    with open(os.path.join(resdir, system + ".json"), "w") as fh:
        json.dump(doc, fh)
    print("merged %d problems into %s.json" % (len(ids), system))


# ---------------------------------------------------------------- arithmetic helpers

def ints(xs):
    return [int(c) for c in xs]


def strip(c):
    c = list(c)
    while c and c[-1] == 0:
        c.pop()
    return c


def pmul(a, b, p=None):
    if not a or not b:
        return []
    out = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                out[i + j] += x * y
    if p:
        out = [v % p for v in out]
    return strip(out)


def ppow(a, e, p=None):
    r = [1]
    for _ in range(e):
        r = pmul(r, a, p)
    return r


def pdivides(g, f):
    """Whether g divides f in Z[x] (exact division with integer quotients)."""
    f = strip(f)
    g = strip(g)
    if not g:
        return not f
    r = list(f)
    lg = g[-1]
    while len(r) >= len(g):
        if r[-1] % lg:
            return False
        q = r[-1] // lg
        k = len(r) - len(g)
        for i, c in enumerate(g):
            r[k + i] -= q * c
        r.pop()
        r = strip(r)
    return not r


def pquo(f, g):
    """f / g in Z[x] when g divides f exactly (ascending coefficients)."""
    r, q = list(strip(f)), [0] * max(0, len(strip(f)) - len(strip(g)) + 1)
    g = strip(g)
    while len(r) >= len(g):
        k = len(r) - len(g)
        q[k] = r[-1] // g[-1]
        for i, c in enumerate(g):
            r[k + i] -= q[k] * c
        r.pop()
        r = strip(r)
    return strip(q)


def gcd_mod(a, b, p):
    """The monic gcd of a mod p and b mod p (Euclid over GF(p)); [] when both are 0."""
    a, b = strip([v % p for v in a]), strip([v % p for v in b])
    while b:
        inv = pow(b[-1], -1, p)
        while len(a) >= len(b):
            k, q = len(a) - len(b), a[-1] * inv % p
            for i, c in enumerate(b):
                a[k + i] = (a[k + i] - q * c) % p
            a = strip(a)
        a, b = b, a
    if a:
        inv = pow(a[-1], -1, p)
        a = [v * inv % p for v in a]
    return a


def coprime_over_q(a, b):
    """Whether a and b in Z[x] are coprime over Q, exactly. A zero polynomial is
    coprime only to a nonzero constant. Otherwise, for a prime p dividing
    neither leading coefficient, the resultant of a and b reduces mod p to
    the resultant of their reductions, so a and b share a factor mod p
    exactly when p divides Res(a, b). One such prime where they are coprime
    shows they are coprime over Q; once the primes where they aren't multiply
    past Hadamard's bound on |Res(a, b)| (the product of the Sylvester
    matrix's row norms), Res(a, b) = 0 and they share a factor. Before that,
    a shared factor is usually found directly, as in Brown's modular gcd
    (J. ACM 18, 1971): the gcds mod p of the least degree, times the gcd of
    the leading coefficients, are images of a multiple of the gcd over Z, and
    the primitive part of their Chinese remainder, once it stops changing,
    is tried by exact division."""
    a, b = strip(a), strip(b)
    if not a or not b:
        return len(a) + len(b) == 1
    if len(a) == 1 or len(b) == 1:
        return True
    na = isqrt(sum(v * v for v in a)) + 1
    nb = isqrt(sum(v * v for v in b)) + 1
    bound = na ** (len(b) - 1) * nb ** (len(a) - 1)
    c = gcd(a[-1], b[-1])
    mod, img, m = 1, None, 1

    def sym(v, n):
        # (the residue v mod n in (-n/2, n/2])
        return v - n if v > n // 2 else v

    for p in primes_below(2 ** 61):
        if a[-1] % p == 0 or b[-1] % p == 0:
            continue
        h = gcd_mod(a, b, p)
        if len(h) == 1:
            return True
        mod *= p
        if mod > bound:
            return False
        if img is None or len(h) < len(img):
            img, m = [0] * len(h), 1
        elif len(h) > len(img):
            continue
        t = pow(m, -1, p)
        new = [x + m * ((y * c - x) * t % p) for x, y in zip(img, h)]
        stable = m > 1 and all(sym(x, m) == sym(y, m * p) for x, y in zip(img, new))
        img, m = new, m * p
        if stable:
            H = [sym(v, m) for v in img]
            content = 0
            for v in H:
                content = gcd(content, v)
            H = [v // content for v in H]
            if pdivides(H, a) and pdivides(H, b):
                return False


def peval(c, x, p):
    v = 0
    for a in reversed(c):
        v = (v * x + a) % p
    return v


def det_mod(M, p):
    A = [[v % p for v in row] for row in M]
    n = len(A)
    d = 1
    for c in range(n):
        piv = next((r for r in range(c, n) if A[r][c]), None)
        if piv is None:
            return 0
        if piv != c:
            A[c], A[piv] = A[piv], A[c]
            d = -d
        d = d * A[c][c] % p
        inv = pow(A[c][c], p - 2, p)
        for r in range(c + 1, n):
            if A[r][c]:
                f = A[r][c] * inv % p
                Ar, Ac = A[r], A[c]
                for k in range(c, n):
                    Ar[k] = (Ar[k] - f * Ac[k]) % p
    return d % p


def rank_mod(M, p):
    A = [[v % p for v in row] for row in M]
    rows, cols = len(A), len(A[0])
    r = 0
    for c in range(cols):
        piv = next((i for i in range(r, rows) if A[i][c]), None)
        if piv is None:
            continue
        A[r], A[piv] = A[piv], A[r]
        inv = pow(A[r][c], p - 2, p)
        for i in range(r + 1, rows):
            if A[i][c]:
                f = A[i][c] * inv % p
                Ai, Ar = A[i], A[r]
                for k in range(c, cols):
                    Ai[k] = (Ai[k] - f * Ar[k]) % p
        r += 1
        if r == rows:
            break
    return r


def primes_below(start):
    """The primes below start, descending (a generator)."""
    import sympy
    p = start
    while True:
        p = sympy.prevprime(p)
        yield p


def exact_det(M):
    """The determinant by Chinese remaindering over enough primes to pass twice Hadamard's bound."""
    bound2 = 1
    for row in M:
        bound2 *= sum(v * v for v in row)
    bound = isqrt(bound2) + 1
    mod, res = 1, 0
    for p in primes_below(2 ** 62):
        r = det_mod(M, p)
        # CRT: res mod mod, r mod p
        t = (r - res) * pow(mod, -1, p) % p
        res += mod * t
        mod *= p
        if mod > 2 * bound:
            break
    return res if res <= mod // 2 else res - mod


def same_lattice(B, A):
    """Whether the rows of B and of A (both n independent rows) span the same
    lattice, exactly: B = U A with U integral and det U = +-1. U is found from
    n columns of A that form a nonsingular square block (over Q, with
    fractions); then U A = B is checked entry by entry and det U by Chinese
    remaindering. Returns None or the reason it fails."""
    n, m = len(A), len(A[0])
    if len(B) != n or any(len(r) != m for r in B):
        return "wrong shape"
    # Columns of A with a nonsingular n x n block, by elimination over Q.
    R = [[Fraction(v) for v in row] for row in A]
    cols, r = [], 0
    for c in range(m):
        p = next((i for i in range(r, n) if R[i][c]), None)
        if p is None:
            continue
        R[r], R[p] = R[p], R[r]
        for i in range(n):
            if i != r and R[i][c]:
                f = R[i][c] / R[r][c]
                R[i] = [a - f * b for a, b in zip(R[i], R[r])]
        cols.append(c)
        r += 1
        if r == n:
            break
    if r < n:
        return "the input rows are dependent"
    S = [[Fraction(A[i][c]) for c in cols] for i in range(n)]
    T = [[Fraction(B[i][c]) for c in cols] for i in range(n)]
    # U = T S^{-1}: solve U S = T, i.e. S^T U^T = T^T, by Gauss-Jordan on [S^T | T^T].
    aug = [[S[j][i] for j in range(n)] + [T[k][i] for k in range(n)] for i in range(n)]
    for c in range(n):
        p = next(i for i in range(c, n) if aug[i][c])
        aug[c], aug[p] = aug[p], aug[c]
        pv = aug[c][c]
        aug[c] = [v / pv for v in aug[c]]
        for i in range(n):
            if i != c and aug[i][c]:
                f = aug[i][c]
                aug[i] = [a - f * b for a, b in zip(aug[i], aug[c])]
    U = [[aug[j][n + k] for j in range(n)] for k in range(n)]  # U[k][j]
    if any(v.denominator != 1 for row in U for v in row):
        return "B is not an integral combination of the input rows"
    U = [[int(v) for v in row] for row in U]
    for k in range(n):
        for c in range(m):
            if sum(U[k][j] * A[j][c] for j in range(n)) != B[k][c]:
                return "B is not U times the input"
    if abs(exact_det(U)) != 1:
        return "the change of basis is not unimodular"
    return None


def lll_conditions(B, delta, eta=Fraction(51, 100)):
    """Exact: rows independent, |mu_ij| <= eta, and Lovasz with delta. Integral
    Gram-Schmidt (d_i, lambda_ij), compared as fractions."""
    n = len(B)
    dot = lambda u, v: sum(a * b for a, b in zip(u, v))
    d = [1] + [0] * n  # d[k+1] = d_k, d[0] = d_{-1} = 1
    lam = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1):
            u = dot(B[i], B[j])
            for k in range(j):
                u = (d[k + 1] * u - lam[i][k] * lam[j][k]) // d[k]
            if j < i:
                lam[i][j] = u
            else:
                d[i + 1] = u
        if d[i + 1] == 0:
            return "rows are dependent"
    for i in range(n):
        for j in range(i):
            if Fraction(abs(lam[i][j]), d[j + 1]) > eta:
                return "not size-reduced at (%d, %d)" % (i, j)
    for k in range(1, n):
        # |b*_k|^2 = d_k/d_{k-1}; mu = lam[k][k-1]/d_{k-1}
        bk1 = Fraction(d[k], d[k - 1])
        bk = Fraction(d[k + 1], d[k])
        mu = Fraction(lam[k][k - 1], d[k])
        if delta * bk1 > bk + mu * mu * bk1:
            return "Lovasz condition fails at %d" % k
    return None


# ---------------------------------------------------------------- canonical forms

def canon_uni(c):
    c = strip(ints(c))
    if c and c[-1] < 0:
        c = [-v for v in c]
    return c


def canon_zfactors(out):
    content = int(out.get("content", "1"))
    fs = []
    for cs, e in out["factors"]:
        c = strip(ints(cs))
        if len(c) <= 1:
            content *= (c[0] if c else 0) ** int(e)
            continue
        if c[-1] < 0:
            c = [-v for v in c]
            content *= (-1) ** int(e)
        fs.append((c, int(e)))
    return content, merge_repeats(fs)


def merge_repeats(fs):
    """Factors listed more than once (as Hex lists them) become one with the summed multiplicity."""
    acc = {}
    for c, e in fs:
        acc[tuple(c)] = acc.get(tuple(c), 0) + e
    return sorted(((list(k), e) for k, e in acc.items()), key=lambda t: (len(t[0]), t[0]))


def canon_fpfactors(out, p):
    fs = []
    for cs, e in out["factors"]:
        c = strip([v % p for v in ints(cs)])
        if len(c) <= 1:
            continue
        inv = pow(c[-1], p - 2, p)
        fs.append(([v * inv % p for v in c], int(e)))
    return merge_repeats(fs)


def mpoly(terms, field=int):
    out = {}
    for e, c in terms:
        e = tuple(int(k) for k in e)
        out[e] = out.get(e, 0) + field(c)
    return {e: c for e, c in out.items() if c}


def mmul(a, b):
    out = {}
    for ea, ca in a.items():
        for eb, cb in b.items():
            e = tuple(x + y for x, y in zip(ea, eb))
            out[e] = out.get(e, 0) + ca * cb
    return {e: c for e, c in out.items() if c}


def mcanon_sign(p):
    if p and p[max(p)] < 0:
        return {e: -c for e, c in p.items()}
    return p


def mfreeze(p):
    return tuple(sorted(p.items(), reverse=True))


def grevlex_key(e):
    return (sum(e), tuple(-k for k in reversed(e)))


def canon_gb(polys):
    out = []
    for terms in polys:
        p = mpoly(terms, Fraction)
        if not p:
            continue
        lc = p[max(p, key=grevlex_key)]
        out.append(tuple(sorted(((e, c / lc) for e, c in p.items()), reverse=True)))
    return sorted(out)


# ---------------------------------------------------------------- the checks
# Each takes (input, answer, sage's answer or None) and returns None when the
# answer passes, or a reason when it doesn't.

def check_zmul(inp, out, ref):
    want = pmul(ints(inp["a"]), ints(inp["b"]))
    return None if strip(ints(out)) == want else "the product differs from Python's"


def check_fpmul(inp, out, ref):
    p = int(inp["p"])
    a, b, c = ints(inp["a"]), ints(inp["b"]), strip([v % p for v in ints(out)])
    if len(c) != len(a) + len(b) - 1:
        return "degree %d, not %d" % (len(c) - 1, len(a) + len(b) - 2)
    r = random.Random(1)
    for _ in range(4):
        x = r.randrange(p)
        if peval(a, x, p) * peval(b, x, p) % p != peval(c, x, p):
            return "differs from a*b at a random point"
    if ref is not None and c != strip([v % p for v in ints(ref)]):
        return "differs from Sage's"
    return None


def check_zgcd(inp, out, ref):
    g = canon_uni(out)
    f1, f2 = ints(inp["f"]), ints(inp["g"])
    if not (pdivides(g, f1) and pdivides(g, f2)):
        return "does not divide both inputs"
    # (the greatest common divisor: the cofactors are coprime over Q, which
    # coprime_over_q decides exactly, and g is primitive, so no integer is
    # missing)
    content = 0
    for c in g:
        content = gcd(content, c)
    if content != 1:
        return "not primitive"
    a, b = pquo(f1, g), pquo(f2, g)
    if not coprime_over_q(a, b):
        return "a common divisor is left in the cofactors"
    if ref is not None and g != canon_uni(ref):
        return "differs from Sage's gcd (up to sign)"
    return None


def check_zfactor(inp, out, ref):
    f = strip(ints(inp["f"]))
    content, fs = canon_zfactors(out)
    prod = [content]
    for c, e in fs:
        prod = pmul(prod, ppow(c, e))
    if prod != f:
        return "the factors' product is not the input"
    if ref is not None:
        rc, rfs = canon_zfactors(ref)
        if sum(e for _, e in fs) != sum(e for _, e in rfs):
            return "%d irreducible factors, Sage finds %d" % (sum(e for _, e in fs), sum(e for _, e in rfs))
        if (content, fs) != (rc, rfs):
            return "differs from Sage's factorization"
    return None


def check_fpfactor(inp, out, ref):
    p = int(inp["p"])
    f = strip([v % p for v in ints(inp["f"])])
    fs = canon_fpfactors(out, p)
    prod = [1]
    for c, e in fs:
        prod = pmul(prod, ppow(c, e, p), p)
    if prod != f:
        return "the factors' product is not the input"
    if ref is not None:
        rfs = canon_fpfactors(ref, p)
        if sum(e for _, e in fs) != sum(e for _, e in rfs):
            return "%d irreducible factors, Sage finds %d" % (sum(e for _, e in fs), sum(e for _, e in rfs))
        if fs != rfs:
            return "differs from Sage's factorization"
    return None


_det_cache = {}


def det_of(inp):
    # (keyed by the matrix itself: an id() may be reused once an input is freed)
    key = tuple(tuple(r) for r in inp["m"])
    if key not in _det_cache:
        _det_cache[key] = exact_det([ints(r) for r in inp["m"]])
    return _det_cache[key]


def check_det(inp, out, ref):
    return None if int(out) == det_of(inp) else "differs from the determinant by Chinese remaindering"


def check_rank(inp, out, ref):
    M = [ints(r) for r in inp["m"]]
    gen = primes_below(2 ** 61)
    r = max(rank_mod(M, next(gen)) for _ in range(2))
    # rank mod p <= rank over Q <= the inner dimension of the product
    if r != int(inp["inner"]):
        return "inconclusive: rank mod p is %d" % r
    return None if int(out) == r else "rank %s, but it is %d" % (out, r)


def check_snf(inp, out, ref):
    d = ints(out)
    n = len(inp["m"])
    if len(d) != n or any(v < 0 for v in d):
        return "not %d non-negative entries" % n
    for a, b in zip(d, d[1:]):
        if (a == 0 and b != 0) or (a and b % a):
            return "the divisibility chain fails"
    prod = 1
    for v in d:
        prod *= v
    if prod != abs(det_of(inp)):
        return "the product of the diagonal is not |det|"
    if ref is not None and d != ints(ref):
        return "differs from Sage's"
    return None


def check_lll(inp, out, ref):
    B = [ints(r) for r in out]
    M = [ints(r) for r in inp["m"]]
    why = same_lattice(B, M)
    if why is not None:
        return "not the same lattice: " + why
    num, den = inp["delta"].split("/")
    why = lll_conditions(B, Fraction(int(num), int(den)))
    return None if why is None else why


def check_mgcd(inp, out, ref):
    g = mcanon_sign(mpoly(out))
    if not g:
        return "zero"
    if ref is not None and mfreeze(g) != mfreeze(mcanon_sign(mpoly(ref))):
        return "differs from Sage's gcd (up to sign)"
    f1, f2 = mpoly(inp["f"]["terms"]), mpoly(inp["g"]["terms"])
    r = random.Random(2)
    for _ in range(5):
        pt = [r.randint(-50, 50) for _ in inp["f"]["vars"]]
        ev = lambda p: sum(c * prodpow(pt, e) for e, c in p.items())
        gv = ev(g)
        if gv and (ev(f1) % gv or ev(f2) % gv):
            return "does not divide the inputs at a random point"
    return None


def prodpow(pt, e):
    v = 1
    for x, k in zip(pt, e):
        v *= x ** k
    return v


def check_mfactor(inp, out, ref):
    f = mpoly(inp["f"]["terms"])
    nv = len(inp["f"]["vars"])

    def canon(o):
        content = int(o.get("content", "1"))
        fs = []
        for terms, e in o["factors"]:
            p = mpoly(terms)
            if list(p) == [(0,) * nv]:
                content *= p[(0,) * nv] ** int(e)
                continue
            q = mcanon_sign(p)
            if q is not p:
                content *= (-1) ** int(e)
            fs.append((mfreeze(q), int(e)))
        acc = {}
        for q, e in fs:
            acc[q] = acc.get(q, 0) + e
        return content, sorted(acc.items())

    content, fs = canon(out)
    prod = {(0,) * nv: content}
    for q, e in fs:
        for _ in range(e):
            prod = mmul(prod, dict(q))
    if prod != f:
        return "the factors' product is not the input"
    if ref is not None:
        rc, rfs = canon(ref)
        if sum(e for _, e in fs) != sum(e for _, e in rfs):
            return "%d irreducible factors, Sage finds %d" % (sum(e for _, e in fs), sum(e for _, e in rfs))
        if (content, fs) != (rc, rfs):
            return "differs from Sage's factorization"
    return None


def check_cyclic(inp, out, ref):
    if ref is None:
        return "unchecked: no Sage answer"
    want = canon_gb(ref)
    if canon_gb(out) == want:
        return None
    # The cyclic ideal is invariant under reversing the variables, so a basis
    # computed with x{n-1} > ... > x0 is Sage's with the exponents reversed.
    if canon_gb([[[list(reversed(e)), c] for e, c in g] for g in out]) == want:
        return None
    return "differs from Sage's reduced basis"


def check_integrate(inp, out, ref):
    import sympy
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations, convert_xor
    x = sympy.Symbol(inp["var"], real=True)
    f = sum(int(c) * x ** i for i, c in enumerate(inp["num"])) / sum(int(c) * x ** i for i, c in enumerate(inp["den"]))
    loc = {inp["var"]: x, "arctan": sympy.atan, "atan": sympy.atan, "ln": sympy.log, "log": sympy.log,
           "sqrt": sympy.sqrt, "I": sympy.I, "abs": sympy.Abs, "Abs": sympy.Abs, "pi": sympy.pi}
    try:
        F = parse_expr(str(out).replace("√", "sqrt"), local_dict=loc,
                       transformations=standard_transformations + (convert_xor,))
    except Exception as e:  # noqa: BLE001
        return "can't read the answer: %s" % e
    if F.has(sympy.Integral) or F.has(sympy.Function("Integral")):
        return "unevaluated integral"
    # On the real line d/dx log|u| = u'/u, as for log u: drop the absolute values.
    F = F.replace(sympy.Abs, lambda u: u)
    d = sympy.diff(F, x) - f
    # Numerically first, at points on both sides of the real poles (1, -2, 3, -4).
    for v in ["-7/2", "-3", "-1", "1/3", "2", "7/2", "5"]:
        val = sympy.N(d.subs(x, sympy.Rational(v)), 60)
        if abs(complex(val)) > 1e-40:
            return "its derivative is not the integrand (at x = %s)" % v
    # Then exactly, by rational simplification (the answer has only rational
    # functions of x and square roots of integers).
    try:
        if sympy.cancel(sympy.radsimp(sympy.together(sympy.expand(d)))) == 0:
            return None
    except Exception:  # noqa: BLE001
        pass
    return None if NUMERIC_OK else "unchecked: the derivative agrees at 7 points but didn't simplify to the integrand"


NUMERIC_OK = True  # 7 points at 60 digits; the exact simplification is tried first


def check_factorint(inp, out, ref):
    import sympy
    n = int(inp["n"])
    prod = 1
    for p, e in out:
        if not sympy.isprime(int(p)):
            return "%s is not prime" % p
        prod *= int(p) ** int(e)
    return None if prod == n else "the product is not n"


def check_isprime(inp, out, ref):
    import sympy
    return None if bool(out) == sympy.isprime(int(inp["n"])) else "wrong"


def check_by_sage(inp, out, ref):
    if ref is None:
        return "unchecked: no Sage answer"
    return None if out == ref else "differs from Sage's (%s)" % (json.dumps(ref)[:80],)


CHECKS = {
    "zmul": check_zmul, "zgcd": check_zgcd, "zfactor.a": check_zfactor, "zfactor.b": check_zfactor,
    "zfactor.c": check_zfactor, "fpfactor": check_fpfactor, "fpmul": check_fpmul, "det": check_det,
    "rank": check_rank, "snf": check_snf, "lll40": check_lll, "lll80": check_lll, "mgcd": check_mgcd,
    "mfactor": check_mfactor, "cyclic5": check_cyclic, "cyclic6": check_cyclic, "integrate": check_integrate,
    "factorint": check_factorint, "isprime": check_isprime, "classgroup": check_by_sage,
    "classnum3": check_by_sage, "s2_389": check_by_sage, "unit94": check_by_sage,
}

# Known answers that don't need Sage: the unit is checked by its norm, below.


def check_unit94(inp, out, ref):
    d = int(inp["d"])
    a, b = (Fraction(v) for v in out)
    if a.denominator != 1 or b.denominator != 1 or a * a - d * b * b not in (1, -1):
        return "not a unit of Z[sqrt(%d)]" % d
    return check_by_sage(inp, out, ref)


CHECKS["unit94"] = check_unit94


# ---------------------------------------------------------------- the table

def fmt_time(t):
    if t < 1e-3:
        return "%.2f ms" % (t * 1e3)
    if t < 1:
        return "%.0f ms" % (t * 1e3) if t >= 0.1 else "%.1f ms" % (t * 1e3)
    return "%.2f s" % t


def main():
    args = sys.argv[1:]
    if args and args[0] == "--merge":
        merge(args[1], args[2])
        return
    if not args:
        print(__doc__)
        sys.exit(2)
    resdir = args[0]
    indir = os.path.join(HERE, "inputs")
    if "--inputs" in args:
        indir = args[args.index("--inputs") + 1]
    order = json.load(open(os.path.join(indir, "problems.json")))
    docs = {}
    for s in SYSTEMS:
        p = os.path.join(resdir, s + ".json")
        if os.path.exists(p):
            docs[s] = json.load(open(p))
    # (--oracle: Sage's answers from another run on the same inputs, e.g. a newer
    # Sage than the timed one; then the timed Sage is checked against it too)
    oracle = None
    if "--oracle" in args:
        oracle = json.load(open(args[args.index("--oracle") + 1]))
    sage = (oracle or docs.get("sage", {})).get("results", {})
    checks = {}
    notes = []
    for pid in order:
        inp = json.load(open(os.path.join(indir, pid + ".json")))
        ref_r = sage.get(pid)
        ref = ref_r.get("output") if ref_r and ref_r.get("status") == "ok" else None
        for s, doc in docs.items():
            r = doc.get("results", {}).get(pid)
            if r is None:
                continue
            cell = {"status": r.get("status")}
            if r.get("status") == "ok":
                try:
                    why = CHECKS[pid](inp, r["output"], ref if s != "sage" or oracle else None)
                except Exception as e:  # noqa: BLE001
                    why = "the check failed: %s: %s" % (type(e).__name__, e)
                cell["time"] = r.get("time")
                if why is None:
                    cell["verdict"] = "ok"
                elif s == "sage" and why.startswith("unchecked: no Sage answer"):
                    cell["verdict"] = "ref"
                elif why.startswith("unchecked") or why.startswith("inconclusive"):
                    cell["verdict"] = "unchecked"
                    notes.append("%s, %s: %s" % (pid, TITLES[s], why))
                else:
                    cell["verdict"] = "wrong"
                    notes.append("%s, %s: wrong: %s" % (pid, TITLES[s], why))
            elif r.get("error") and r.get("status") != "not run":
                notes.append("%s, %s: %s: %s" % (pid, TITLES[s], r.get("status"), r["error"].splitlines()[0][:200]))
            checks.setdefault(pid, {})[s] = cell
    cols = [s for s in SYSTEMS if s in docs]
    lines = ["| problem | " + " | ".join(TITLES[s] for s in cols) + " |",
             "|---|" + "---|" * len(cols)]
    for pid in order:
        row = []
        for s in cols:
            c = checks.get(pid, {}).get(s)
            if c is None:
                row.append("")
            elif c["status"] == "ok":
                mark = {"ok": "✓", "ref": "(ref)", "unchecked": "?", "wrong": "wrong"}[c["verdict"]]
                row.append(mark if mark == "wrong" else "%s %s" % (fmt_time(c["time"]), mark))
            elif c["status"] == "timeout":
                row.append("timeout")
            elif c["status"] == "not supported":
                row.append("not supported")
            elif c["status"] == "not run":
                row.append("-")
            else:
                row.append("error")
        lines.append("| %s | %s |" % (pid, " | ".join(row)))
    versions = ["- %s: %s" % (TITLES[s], docs[s].get("version")) for s in cols]
    text = ("# Results\n\nTimes are the minimum of the runs (see README.md); ✓ passed the checks in check.py, "
            "? could not be checked; (ref) is Sage's answer where it is the only reference.\n\n" + "\n".join(lines) + "\n\n## Versions\n\n" + "\n".join(versions) +
            "\n\n## Notes\n\n" + ("\n".join("- " + n for n in notes) if notes else "- none") + "\n")
    with open(os.path.join(resdir, "table.md"), "w") as fh:
        fh.write(text)
    with open(os.path.join(resdir, "checks.json"), "w") as fh:
        json.dump(checks, fh, indent=1)
    print(text)


if __name__ == "__main__":
    main()
