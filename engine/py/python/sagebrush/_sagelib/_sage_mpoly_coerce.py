"""Mixed operands of multivariate polynomials: the common parent.

An element of one ring meets an element of another in the ring over both
coefficient rings and in the larger of the two sets of variables, when one
set contains the other (or their join, x, y, z for x, y with y, z); otherwise the operation is a TypeError.  Conversion
(R(f)) is more liberal, and must not decide an arithmetic parent: x over
GF(7) plus x over QQ was 2*x over GF(7).

(In its own module, imported at the first mixed operation.)
"""

import _sage_mpoly as _m


class Undecided(Exception):
    """The coefficient rings are of a kind this module has no rule for."""


def _kind(B):
    k = _m._ring_kind(B)
    if k is not None:
        return k
    t = type(B).__name__
    if t == "_AlgebraicRealField":
        return "AA"
    if t == "_AlgebraicField":
        return "QQbar"
    if t == "pAdicFieldCappedRelative":
        return "Qp"
    if t == "pAdicRingCappedRelative":
        return "Zp"
    return None


def _prec(B):
    p = getattr(B, "precision", None) or getattr(B, "prec", None)
    return int(p()) if callable(p) else 53


def _double(B):
    return type(B).__name__ in ("RealDoubleField_", "ComplexDoubleField_")


def _numeric(A, B, ka, kb, up, down):
    """The common field of two real or complex fields: one of them when the
    other maps into it (from real to complex, to the same or a lower
    precision), A first; else a new one of the lower precision, complex if
    either is.  up, down: whether the ring over B, the one over A, has all
    the variables; otherwise it is not the common one (RealField(100)[x, y]
    and a scalar of RDF meet over RealField(53))."""
    pa, pb = _prec(A), _prec(B)
    if down and pb >= pa and (kb == "real" or ka == "complex"):
        return A
    if up and pa >= pb and (ka == "real" or kb == "complex"):
        return B
    sa = _m._sa()
    low = min(pa, pb)
    if "complex" in (ka, kb):
        return sa.CDF if _double(A) and _double(B) else sa.ComplexField(low)
    return sa.RealField(low)


def _embeds(K, B):
    """Whether the generator of the number field K has an image in B."""
    try:
        B(K.gen())
        return True
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError):
        return False


def common_base(A, B, op=None, up=True, down=True):
    """The common coefficient ring of A and B, None when there is none.
    op "*" and "/": B is a scalar's ring, and a finite field's elements act on
    polynomials over A = QQ.  up, down: see _numeric."""
    if A is B or A == B:
        return A
    ka, kb = _kind(A), _kind(B)
    if ka is None or kb is None:
        # ZZ maps into every ring
        if ka == "ZZ":
            return B
        if kb == "ZZ":
            return A
        raise Undecided
    sa = _m._sa()
    if ka == "float":
        return common_base(sa.RDF, B, op, up, down)
    if kb == "float":
        return common_base(A, sa.RDF, op, up, down)
    if ka == "ZZ":
        return B
    if kb == "ZZ":
        return A
    finite = ("mod", "ff")
    if ka in finite or kb in finite:
        if ka not in finite or kb not in finite:
            # characteristic 0 against characteristic n
            if op in ("*", "/") and ka == "QQ" and (kb == "ff" or B.is_field()):
                return B
            return None
        import math
        g = math.gcd(int(A.characteristic()), int(B.characteristic()))
        if g == 1:
            return None
        if ka == kb == "ff":
            return None  # (equal fields were taken above; no embeddings here)
        if ka == "ff" or kb == "ff":
            return A if ka == "ff" else B
        # (Zmod(7) and GF(7): the field)
        mod = [C for C in (A, B) if int(C.characteristic()) == g]
        return next((C for C in mod if _as_field(C)), mod[0]) if mod else sa.Zmod(g)
    if ka == "QQ" and kb == "Zp":
        return B.fraction_field()
    if kb == "QQ" and ka == "Zp":
        return A.fraction_field()
    if ka == "QQ":
        return B
    if kb == "QQ":
        return A
    if "Zp" in (ka, kb) or "Qp" in (ka, kb):
        if ka in ("Zp", "Qp") and kb in ("Zp", "Qp"):
            if A.prime() != B.prime():
                return None
            from _sage_padic import _series_pushout
            return _series_pushout(A, B)
        return None
    if ka == "nf" or kb == "nf":
        if ka == kb:
            return B if _embeds(A, B) else A if _embeds(B, A) else None
        K, F = (A, B) if ka == "nf" else (B, A)
        return F if _embeds(K, F) else None
    if ka in ("real", "complex") and kb in ("real", "complex"):
        return _numeric(A, B, ka, kb, up, down)
    # AA and QQbar against each other or a numeric field
    if ka in ("AA", "QQbar") and kb in ("AA", "QQbar"):
        return A if ka == "QQbar" else B
    alg, F, kf = (ka, B, kb) if ka in ("AA", "QQbar") else (kb, A, ka)
    if alg == "QQbar" and kf == "real":
        return sa.CDF if _double(F) else sa.ComplexField(_prec(F))
    return F


def _as_field(B):
    """Whether Z/p was made as GF(p)."""
    return repr(B).startswith("Finite Field")


def _common_names(A, B):
    """The larger of two tuples of variables (A if they are the same set), or
    the two joined where the end of one is the start of the other; else None."""
    a, b = set(A), set(B)
    if len(a) != len(A) or len(b) != len(B):
        # (a name given twice says nothing)
        if A == B:
            return A
        raise Undecided
    if b <= a:
        return A
    if a <= b:
        return B
    # x, y with y, z: overlapping at the ends, joined there
    for U, V in ((A, B), (B, A)):
        for k in range(min(len(U), len(V)) - 1, 0, -1):
            if U[-k:] == V[:k] and not set(U[:-k]) & set(V[k:]):
                return U + V[k:]
    return None


def _scalar_parent(o):
    if isinstance(o, bool):
        return None
    if type(o) is float:  # (a RealNumber is a float too)
        return float
    p = getattr(o, "parent", None)
    return p() if callable(p) else None


def _univariate(o):
    """(names, coefficient ring) of a univariate polynomial, else None."""
    P = o.parent() if callable(getattr(o, "parent", None)) else None
    if P is not None and type(P).__name__ in ("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact", "PolynomialRing_padic_"):
        return (str(P.variable_name()),), P.base_ring()
    return None


def common_pair(f, o, op=None):
    """(f, o) as elements of their common ring; None when they have no
    common parent; Undecided when that is not known here."""
    R = f._ring
    if isinstance(o, _m.MPolynomial):
        S = o._ring
        names = _common_names(R._names, S._names)
        if names is None:
            return None
        base = common_base(R._base, S._base, None, set(names) == set(S._names), set(names) == set(R._names))
        if base is None:
            return None
        if R._order != S._order and set(R._names) != set(S._names) and not (
                names == R._names and base == R._base or names == S._names and base == S._base):
            # (neither ring maps into the other: a new one is made only from
            # two of the same term order)
            return None
        if set(R._names) == set(S._names):
            # the same variables: the ring the other maps into, the left one first
            T = R if base == R._base else S if base == S._base else R
        else:
            T = R if names == R._names else S if names == S._names else R.change_ring(base, names)
        T = _ring_over(T, base)
        return _into(f, T), _into(o, T)
    u = _univariate(o)
    if u is not None:
        if u[0][0] not in R._names:
            # a polynomial in another variable, constants too (the caller's
            # rule stands where the coefficients are themselves polynomials)
            if _kind(R._base) is None:
                raise Undecided
            return None
        base = common_base(R._base, u[1], None, False)
    else:
        P = _scalar_parent(o)
        if P is None or _kind(P) is None:
            # (a series, a matrix, a vector ... : not a scalar)
            raise Undecided
        base = common_base(R._base, P, op, False)
    if base is None:
        return None
    T = _ring_over(R, base)
    return _into(f, T), T(o)


def _ring_over(T, base):
    if base is T._base:
        return T
    return T.change_ring(base)


def _into(f, T):
    R = f._ring
    if R is T:
        return f
    if R._names == T._names:
        conv, out, d = T._dom._conv, R._dom._out, {}
        for e, c in f._d.items():
            c = conv(out(c))
            if c != T._dom.zero or T._dom.generic and c:
                d[e] = c
        return _m.MPolynomial(T, d)
    return _m._map_vars(f, T)


# ---- a number field against RR, CC, AA or QQbar
# Its elements do not convert there yet, so arithmetic is refused (a
# TypeError).  Equality cannot be refused that way: False would be wrong for
# the x of both rings.

def _coefficients_of(o):
    """(coefficient ring, variables, {monomial as a set of (variable,
    exponent): coefficient}) of a polynomial or a scalar."""
    if isinstance(o, _m.MPolynomial):
        names = o._ring._names
        return o._ring._base, names, {frozenset((n, k) for n, k in zip(names, e) if k): c for e, c in o._d.items()}
    u = _univariate(o)
    if u is not None:
        (x,), B = u
        return B, u[0], {frozenset(((x, k),) if k else ()): c for k, c in enumerate(o.list()) if c}
    P = _scalar_parent(o)
    return P, None, {frozenset(): o} if o else {}


def through_embedding(f, o):
    """Whether f and o meet only through a number field's embedding."""
    A, na, _ = _coefficients_of(f)
    B, nb, _ = _coefficients_of(o)
    if B is None or nb is not None and _common_names(na, nb) is None:
        return False
    ka, kb = _kind(A), _kind(B)
    if kb == "nf":
        A, B, ka, kb = B, A, kb, ka
    if ka != "nf" or kb not in ("real", "complex", "float", "AA", "QQbar"):
        return False
    # (an imaginary quadratic field and RR meet in CC; with AA in nothing)
    emb = getattr(A, "_emb", None)
    return emb is not None and (kb != "AA" or "I" not in str(emb))


def equal_embedded(f, o):
    """f == o for such operands, when the number field's coefficients are
    rational; refused otherwise."""
    A, _, a = _coefficients_of(f)
    B, _, b = _coefficients_of(o)
    if a.keys() != b.keys():
        return False
    if _kind(B) == "nf":
        A, B, a, b = B, A, b, a
    out = True
    for e, c in a.items():
        v = c._c
        if any(v[1:]):
            raise NotImplementedError("comparing an irrational number field coefficient with one of %s is not available in sagebrush yet" % (B,))
        out = out and bool(b[e] == B(v[0]))
    return out
