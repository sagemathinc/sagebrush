"""Number fields, integers and integer matrices (sagebrush.nf): the Rust
engine engine/classgroup, clean-room and MIT/Apache-licensed.

Polynomials are integer coefficient lists, constant term first; a number
field is Q[x]/(f) for f monic irreducible.  GRH in assumes counts as proven:
https://www.math.uwaterloo.ca/~mrubinst/openai_erh/.

    from sagebrush import nf
    nf.factor_integer(2**64 + 1)          # [(274177, 1), (67280421310721, 1)]
    nf.dlog(9, 2, 23, 11)                 # 5: 2**5 == 9 modulo 23, 2 of order 11
    nf.nf_data([-11, 0, 0, 1])["disc"]    # -3267
    nf.primes_above([-11, 0, 0, 1], 5)    # [(5, e=1, f=1, pi), ...]
    nf.bnf([-11, 0, 0, 1])                # class group [2], regulator, w (GRH)
    nf.quadratic_class_group(-23)         # (3, [3], None)
    nf.lll([[1, 2, 3], [4, 5, 6], [7, 8, 10]])
"""

from ._engine import call


def _ints(f):
    # Reject fractional coefficients before encoding; int() would truncate them.
    from fractions import Fraction
    out = []
    for c in f:
        q = Fraction(c)
        if q.denominator != 1:
            raise TypeError("coefficients must be integers, not %s" % (c,))
        out.append(str(q.numerator))
    return out


def _mat(m):
    # (_ints refuses a fraction, which int() cut: nf.lll([[1/2]]) was [[0]])
    return [_ints(row) for row in m]


def factor_integer(n):
    """The factorization of n != 0 as [(p, e)], primes ascending (probable
    primes above 2**64). A known composite that cannot be split raises
    ValueError."""
    return [(int(p), e) for p, e in call("factor_integer", n=str(int(n)))]


def is_prime(n):
    """Test n for primality. Deterministic below 2**64, Baillie-PSW
    (probable prime) above it. False always proves non-primality."""
    return call("is_prime", n=str(int(n)))


def dlog(h, g, p, q):
    """The x in [0, q) with g**x == h modulo p, in the subgroup of prime
    order q of the integers modulo an odd prime p of at most 1024 bits.  h
    and g are any integers, taken modulo p.  g must have order q and h be
    a power of g: ValueError otherwise, and for a p or q that is not prime.
    The powers of g are tried in turn for q below 2**16.  For larger q,
    dlog tries a short prefix of powers first (so a small x takes about x
    multiplications) and then finds x by index calculus over an imaginary
    quadratic field (for p up to 208 bits when q is large enough) or by
    Pollard's rho."""
    return int(call("dlog", h=str(int(h)), g=str(int(g)), p=str(int(p)), q=str(int(q))))


def nf_data(f):
    """The maximal order of Q[x]/(f): dict with degree, r1, r2, disc,
    index [O_K : Z[x]], basis (rows over the power basis) and den (the
    basis is rows/den), w (the number of roots of unity) and w_proven
    (whether w is proven, else a lower bound). Miller's test under GRH
    proves large discriminant factors. assumes lists those left unproven
    by work or memory limits. poly.work is unlimited by default."""
    r = call("nf_data", f=_ints(f))
    r["disc"] = int(r["disc"])
    r["index"] = int(r["index"])
    r["den"] = int(r["den"])
    r["basis"] = [[int(c) for c in row] for row in r["basis"]]
    return r


def primes_above(f, p):
    """The prime ideals above p as dicts (p, e, f, pi, pi_den): P = (p, pi),
    pi = (pi numerators over the power basis) / pi_den."""
    out = []
    for q in call("primes_above", f=_ints(f), p=int(_ints([p])[0])):
        q["pi"] = [int(c) for c in q["pi"]]
        q["pi_den"] = int(q["pi_den"])
        out.append(q)
    return out


def bnf(f):
    """Class group and regulator of Q[x]/(f). Returns a dict with h,
    cyc (invariants, largest first), regulator (a decimal string with
    proven digits when certified), w, r1, r2, disc, certified and assumes (what the
    result depends on). GRH alone is covered, by the proofs at
    https://www.math.uwaterloo.ca/~mrubinst/openai_erh/.
    The analytic certificate proves h and R
    by placing h* R* below twice a proven lower bound for h R (Belabas and
    Friedman). An uncertified result also assumes the stopping estimate.
    Even when certified, assumes can additionally record incomplete roots
    of unity and any unproven factors reported by nf_data."""
    r = call("bnf", f=_ints(f))
    r["h"] = int(r["h"])
    r["disc"] = int(r["disc"])
    r["cyc"] = [int(c) for c in r["cyc"]]
    return r


def bnf_certify(f, norm_max=None, index_max=None):
    """Class group and regulator of Q[x]/(f) by the independent certificate
    selected by proof=True, unconditional=True in Sage mode, which does
    without the Riemann hypothesis for class groups. The maximal order
    still uses Miller's test under GRH and the certificate refuses if work
    or memory limits leave a required prime unproven.
    Returns a dict with h, cyc, regulator, w, r1, r2, disc and what the proof used
    (norm_bound and norm_bound_kind, Minkowski's or Zimmert's; fb_bound,
    primes_shown, reg_lower, index_bound, unit_primes, class_primes).
    norm_max and index_max are opt-in limits on norm_bound and index_bound
    (None: no limit; 10**6 each were the former defaults). Beyond them, or
    beyond the certificate's arithmetic range (primes below 2^24), it raises
    ValueError starting "beyond the limits of the unconditional
    certificate", saying which bound and by how much."""
    args = {"f": _ints(f)}
    if norm_max is not None:
        args["norm_max"] = int(norm_max)
    if index_max is not None:
        args["index_max"] = int(index_max)
    r = call("bnf_certify", **args)
    for k in ("h", "disc", "norm_bound"):
        r[k] = int(r[k])
    r["cyc"] = [int(c) for c in r["cyc"]]
    r["class_primes"] = [int(c) for c in r["class_primes"]]
    return r


def quadratic_class_group(d):
    """(h, cyc, regulator) for the quadratic field of fundamental
    discriminant d (regulator a decimal string for d > 0, else None);
    it uses GRH, as bnf does. quadratic_class_group_data(d) also says whether the
    result is certified (see bnf)."""
    r = call("quadratic_class_group", d=str(int(d)))
    return int(r["h"]), [int(c) for c in r["cyc"]], r["regulator"]


def quadratic_class_group_data(d, certify=True):
    """quadratic_class_group as a dict: h, cyc, regulator, certified,
    status and assumes.

    certify=False skips the analytic certificate (faster, much so for small
    |d|). The result can then depend on the stopping rule's
    estimate, like PARI's quadclassunit, and says so: certified False,
    status "conditional on GRH and the stopping rule's estimate, not
    certified" (except where h is proven without the certificate), and the
    estimate among the assumptions."""
    if certify is not True and certify is not False:
        raise TypeError("certify must be True or False")
    r = call("quadratic_class_group", d=str(int(d)), certify=certify)
    r["h"] = int(r["h"])
    r["cyc"] = [int(c) for c in r["cyc"]]
    return r


def hermite_form(m):
    """The Hermite normal form of an integer matrix (rows; zero rows dropped)."""
    return [[int(x) for x in row] for row in call("hermite_form", m=_mat(m))]


def elementary_divisors(m):
    """The elementary divisors of an integer matrix: min(rows, cols) numbers
    d_1 | d_2 | ..., zeros last."""
    return [int(x) for x in call("elementary_divisors", m=_mat(m))]


def lll(m):
    """An LLL-reduced basis (delta 0.99) of the lattice spanned by the rows;
    zero rows first for dependent rows."""
    return [[int(x) for x in row] for row in call("lll", m=_mat(m))]


def complex_roots(f, digits=15):
    """The complex roots of f with multiplicities: [(re, im, m)] as decimal
    strings, real roots first."""
    return [(re, im, m) for re, im, m in call("complex_roots", f=_ints(f), digits=int(digits))]


def factor_mod(f, p):
    """The factorization of f modulo a prime p < 2^32: [(g, e)], g monic
    (coefficients constant term first)."""
    return [(g, e) for g, e in call("factor_mod", f=_ints(f), p=int(p))]
