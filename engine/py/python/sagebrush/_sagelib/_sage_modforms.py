"""Modular form computations loaded on demand by _sage_modular.

Keep public entry points and shared caches in _sage_modular. In particular,
importing Magma's elliptic curve support need not load these algorithms.
"""

from _sage_modular import (
    _Fr, _FormBasis, _compose_hecke, _dims, _divisors, _eis_components, _eis_pairs,
    _eis_rows, _factor, _gcd, _mf_engine_dims, _part_dim, _phi, _prec_arg, _qbasis, _qfrac,
    _rref_exact, _solve_rows, _sturm_bound, _subs_qd, _unit_gens,
    EtaGroup, EtaProduct, ModularFormElement, Newform, _Subspace,
)


def _p_new_levels(N, k, p, chi=None):
    """The (M, dim S_k^new(M, chi)), M | N, of the newforms whose lifts to
    level N are p-new.

    S_k(N) is the direct sum of the spans of f(tz), f a newform of level
    M | N and t | N/M (Atkin and Lehner; Li with character), and the lifts
    from level N/p span those with M | N/p.  So the p-new complement comes
    from the M that contain the entire p-part of N."""
    levels = [M for M in _divisors(N) if _gcd(N // M, p) == 1]
    if chi is None:
        dims = [_dims(M, k)["new"] for M in levels]
    else:
        c = int(chi.conductor())
        levels = [M for M in levels if M % c == 0]
        dims = [_dims(M, k, chi.restrict(M))["new"] for M in levels]
    return [(M, d) for M, d in zip(levels, dims) if d]


def _p_new_dimension(N, k, p, chi=None):
    from sage_all import is_prime
    if not is_prime(p):
        raise ValueError("p must be prime, not %d" % p)
    return sum(d * len(_divisors(N // M)) for M, d in _p_new_levels(N, k, p, chi))


def _p_new_subspace(S, p):
    from sage_all import ZZ
    A = S._A
    if S._kind != "Cuspidal subspace":
        raise NotImplementedError("p-new subspaces of %s" % S)
    p = int(ZZ(p))
    if S.dimension() == 0:
        return _Subspace(A, "Modular Forms subspace", 0, "Cuspidal subspace")
    if p == 0 or A._N % p:
        raise ValueError("p must divide the level")
    return _Subspace(A, "Modular Forms subspace", _p_new_dimension(A._N, A._k, p, A._chi), "Cuspidal subspace", p)


def _new_eisenstein_dim(N, k, chi):
    """The dimension of the new Eisenstein subspace of M_k(N, chi): the
    series E_k^(a, b) with a, b primitive of conductors L and N/L and
    ab = chi, and in weight 2 with trivial character also
    E_2(q) - N E_2(q^N) for N prime.

    The pairs are counted prime by prime.  For p^e || N and chi's component
    at p of conductor p^f, conductors p^i and p^(e-i) with i < e - i force
    f = e - i, and then the character of conductor p^i is arbitrary (twice,
    for the two orders).  With i = e - i = m, one of the two avoids the
    characters mod p^(m-1) and chi's coset of them, which are the same
    exactly when f < m."""
    if k < 1 or (k % 2 if chi is None else chi.is_odd() != bool(k % 2)):
        return 0
    if k == 1:
        raise NotImplementedError("the new Eisenstein subspace of weight one")
    cond = int(chi.conductor()) if chi is not None else 1
    count = 1
    for p, e in _factor(N):
        f = 0
        while cond % p ** (f + 1) == 0:
            f += 1
        if 2 * f > e:
            i = e - f
            local = 2 * (_phi(p ** i) - (_phi(p ** (i - 1)) if i else 0))
        elif e % 2:
            local = 0
        else:
            m = e // 2
            local = _phi(p ** m) - (2 if f == m else 1) * _phi(p ** (m - 1))
        count *= local
    if k == 2 and chi is None:
        # (E_2 is not modular; E_2(q) - N E_2(q^N) is, and new for N prime)
        count = (count if N > 1 else 0) + (_factor(N) == [(N, 1)])
    return count


def _hecke_bound(S):
    """Sage 10.10's hecke_bound, a formula found from its values (N < 50 and
    k < 9 on Gamma0(N), all characters mod N <= 31, Gamma1(N) for N < 20)."""
    A = S._amb()
    b = S.sturm_bound()
    if not S.is_cuspidal():
        return _sturm_bound(A._N, A._k) + 2 * _mf_engine_dims(A._N, A._k)["eisenstein"] + 4
    # (Sage's value is one less for the zero ambient space)
    return b - 1 if S.is_ambient() else b


def _individual_rows(N, k, prec, new):
    # Order quadratic characters as characters modulo N. The first unit
    # generator varies fastest, regardless of conductor.
    pairs = []
    gens = _unit_gens(N)
    for L, m, j, ts in _eis_pairs(N, new):
        if m > 2:
            raise NotImplementedError("individual Eisenstein series over cyclotomic fields")
        comps = _eis_components(m, j, L, k, prec)
        key = tuple(j[g % L] for g, _ in reversed(gens))
        pairs.extend((key, t, _subs_qd(comps[0], t, prec)) for t in ts)
    return [r for _, _, r in sorted(pairs, reverse=True)]


def _series_space(what, entries, bits):
    import _sage_modsym as ms
    ms._reserve(ms._Charge(what), entries, bits)


def _eisenstein_series_qexp(k, prec, K, var, normalization):
    from sage_all import QQ, ZZ, bernoulli, PowerSeriesRing
    k, prec = int(ZZ(k)), _prec_arg(prec)
    if k <= 0 or k % 2:
        raise ValueError("expected a positive even weight")
    if normalization not in ("linear", "constant", "integral"):
        raise ValueError("unknown normalization")
    K = QQ if K is None else K
    R = PowerSeriesRing(K, var)
    _series_space("Eisenstein coefficients", 3 * prec + 1, 2 * k * (k + prec).bit_length())
    c = -_qfrac(bernoulli(k)) / (2 * k)
    scale = {"linear": _Fr(1), "constant": 1 / c, "integral": _Fr(c.denominator)}[normalization]
    char = int(K.characteristic())
    if char and _gcd(char, (c * scale).denominator * scale.denominator) > 1:
        raise ValueError("normalization requires an invertible denominator")
    # The series must lie in K[[q]] even when prec cuts off a coefficient
    # that shows it: the others are multiples of the coefficient of q.
    for x in (c * scale, scale):
        K(QQ(x))
    # Sieve the divisor sums sigma_(k-1).
    a = [0] * prec
    for d in range(1, prec):
        w = d ** (k - 1)
        for i in range(d, prec, d):
            a[i] += w
    if prec:
        a[0] = c
    return R([QQ(x * scale) for x in a], prec=prec)


def _eta_coeffs(prec, d=1):
    """Euler's pentagonal number theorem for product (1 - q^(dn))."""
    c = [0] * prec
    c[0] = 1
    j = 1
    while d * j * (3 * j - 1) // 2 < prec:
        for i in (-1, 1):
            n = d * j * (3 * j + i) // 2
            if n < prec:
                c[n] = -1 if j % 2 else 1
        j += 1
    return c


def _qexp_eta(ps_ring, prec):
    from _sage_series import SeriesRing_
    prec = _prec_arg(prec)
    if not prec:
        raise ValueError("positive precision required")
    _series_space("Euler product", 3 * prec, 1)
    x = ps_ring(_eta_coeffs(prec))
    return x.add_bigoh(prec) if isinstance(ps_ring, SeriesRing_) else x


class _EtaProduct:
    __module__ = "_sage_modular"  # Preserve the original pickle path.

    def __init__(self, N, dic):
        from sage_all import ZZ
        self._N = N
        self._r = {}
        for d, r in dic.items():
            d, r = int(ZZ(d)), int(ZZ(r))
            if d <= 0 or N % d:
                raise ValueError("expected a positive divisor of the level")
            if r:
                self._r[d] = r
        if sum(self._r.values()):
            raise ValueError("eta quotient must have weight zero")
        order = sum(d * r for d, r in self._r.items())
        if order % 24 or sum((N // d) * r for d, r in self._r.items()) % 24:
            raise ValueError("nonintegral cusp order")
        # The square class only depends on parity, even for negative powers.
        from math import isqrt
        a = 1
        for d, r in self._r.items():
            if r % 2:
                a *= d
        if isqrt(a) ** 2 != a:
            raise ValueError("nontrivial eta character")
        self._v = order // 24

    def __repr__(self):
        factors = " ".join("(eta_%d)^%d" % item for item in sorted(self._r.items()))
        return "Eta product of level %d : %s" % (self._N, factors or "1")

    def level(self):
        from sage_all import ZZ
        return ZZ(self._N)

    def parent(self):
        return EtaGroup(self._N)

    def r(self, d):
        from sage_all import ZZ
        return ZZ(self._r.get(d, 0))

    def degree(self):
        """Degree of the pole divisor, counting all cusps of each denominator."""
        from sage_all import QQ
        N, total = self._N, 0
        for c in _divisors(N):
            # Ligozat's order times phi(gcd(c,N/c)) cusps.
            h = _gcd(c, N // c)
            order = sum((N // d) * _gcd(d, c)**2 * r for d, r in self._r.items()) // (24 * c * h)
            total += _phi(h) * max(0, -order)
        return QQ(total)

    def __eq__(self, other):
        return isinstance(other, _EtaProduct) and self._N == other._N and self._r == other._r

    def __mul__(self, other):
        if not isinstance(other, _EtaProduct) or self._N != other._N:
            return NotImplemented
        return EtaProduct(self._N, {d: self.r(d) + other.r(d) for d in set(self._r) | set(other._r)})

    def __truediv__(self, other):
        return self * (other ** -1)

    def __invert__(self):
        return self ** -1

    def __pow__(self, n):
        from sage_all import ZZ
        n = ZZ(n)
        return EtaProduct(self._N, {d: r * n for d, r in self._r.items()})

    def q_expansion(self, n):
        """Relative precision in multiples of the smallest eta argument."""
        from sage_all import Rational
        step = min(self._r, default=1)
        if isinstance(n, Rational) and n % step:
            raise TypeError("nonintegral eta precision")
        n = _prec_arg(n) // step * step
        if not n:
            raise ValueError("positive precision required")
        return self._expand(n)

    qexp = q_expansion

    def _expand(self, n):
        from sage_all import ZZ, PowerSeriesRing, LaurentSeriesRing
        from _sage_series import Series
        # Majorize by the size-coloured partition function. At q=exp(-t)
        # its log is at most size*pi^2/(6t); take t=sqrt(size/n).
        # The binomial bound from (1-q)^(-n*size) helps for huge powers.
        from math import isqrt
        size = sum(abs(r) for r in self._r.values())
        bits = min(4 * (1 + isqrt(n * size)), n * (1 + n * (1 + size)).bit_length())
        _series_space("Eta quotient", 6 * n, bits)
        R = PowerSeriesRing(ZZ, "q")
        unit = R(1, prec=n)
        for d, r in self._r.items():
            if d < n:
                unit *= R(_eta_coeffs(n, d), prec=n) ** r
        if self._v < 0:
            R = LaurentSeriesRing(ZZ, "q")
        return Series(R, self._v, unit.list(), self._v + n)


def _eta_poly_relations(eta_elements, degree, labels, verbose):
    from _sagebrush_lib import linalg
    from sage_all import PolynomialRing, QQ, ZZ
    f, g = eta_elements
    if f.level() != g.level():
        raise ValueError("eta functions must have the same level")
    d = int(ZZ(degree))
    if d <= 1:
        return None
    if isinstance(labels, str) and "," not in labels:
        # As in Sage: 'xy' names x and y, and any other word w ('xx') names w0 and w1.
        labels = list(labels) if len(set(labels)) == len(labels) == 2 and labels.isalpha() else [labels + "0", labels + "1"]
    P = PolynomialRing(QQ, names=labels)
    if P.ngens() != 2:
        raise IndexError("two labels are needed, one for each eta function")
    constant = [x - 1 for x, h in zip(P.gens(), (f, g)) if not h._r]
    if constant:
        # The other function, if not 1 as well, is transcendental over QQ.
        return constant
    # The common pole divisor has degree at most D. Vanishing through
    # q^D at infinity proves a relation; no numerical rank decisions.
    D = (d - 1) * int(f.degree() + g.degree())
    _series_space("Eta relations", 4 * d * d * (2 * D + 1), (2 * D + 1) * (D + 1).bit_length())
    powers = sorted(((i, j) for i in range(d) for j in range(d)), key=lambda ij: (sum(ij), ij[0]))
    columns = []
    for i, j in powers:
        h = f ** i * g ** j
        q = h._expand(D + 1 - h._v)
        columns.append([q[n] for n in range(-D, D + 1)])
    R, pivots = linalg.rref([list(r) for r in zip(*columns)])
    # The first dependent monomial in graded order gives the monic
    # generator of the principal ideal of relations of two functions.
    j = next((i for i in range(len(powers)) if i not in pivots), None)
    if j is None:
        return None
    coefficients = {powers[i]: -R[i][j] for i in range(j)}
    coefficients[powers[j]] = 1
    return [P(coefficients)]


def _delta_qexp(prec, var, K):
    from sage_all import ZZ, PowerSeriesRing
    prec = _prec_arg(prec)
    if not prec:
        raise ValueError("positive precision required")
    _series_space("Delta coefficients", 6 * prec, 24 * prec.bit_length())
    R = PowerSeriesRing(ZZ, var)
    f = (R(_eta_coeffs(prec), prec=prec) ** 24).shift(1).add_bigoh(prec)
    return f if K is None else PowerSeriesRing(K, var)(f)


def _victor_miller_basis(k, prec, cusp_only, var):
    from sage_all import ZZ, PowerSeriesRing
    from _sage_series import Series
    k, prec = int(ZZ(k)), int(ZZ(prec))
    if k < 0:
        raise ValueError("negative weight")
    if k % 2 or k == 2:
        return []
    R = PowerSeriesRing(ZZ, var)
    d = k // 12 + (k % 12 != 2)
    if cusp_only and d == 1:
        return []  # (weight 0 included: the constants are not cusp forms)
    if k == 0:
        return _FormBasis([R(1).add_bigoh(prec)])
    if prec < d:
        # Row i of the echelon basis is q^i + O(q^d), so to this precision
        # it is q^i, or O(q^prec) when i >= prec.
        _series_space("Truncated Miller basis", d, 1)
        return _FormBasis(Series(R, i, [ZZ(1)], prec) for i in range(int(bool(cusp_only)), d))
    _series_space("Miller basis", 4 * d * prec, k * (prec.bit_length() + 8))
    # Delta^i E4^a E6^b, with b in {0,1}, has leading term q^i.
    # Row reduction over QQ therefore stays integral.
    e4 = _eisenstein_series_qexp(4, prec, ZZ, var, "constant")
    e6 = _eisenstein_series_qexp(6, prec, ZZ, var, "constant") if k % 4 else R(1)
    delta = _delta_qexp(prec, var, None)
    rows = []
    for i in range(int(bool(cusp_only)), d):
        a = (k - 12 * i - (6 if k % 4 else 0)) // 4
        f = delta ** i * e4 ** a * e6
        rows.append(f.padded_list(prec))
    return _FormBasis(R(r, prec=prec) for r in _rref_exact(rows))


def _form_slice(f, sl):
    """The slice of the coefficient list a_0, a_1, ... without its trailing
    zeros, as in Sage: f[2:3] is [] when a_2 = 0 ends the list."""
    # Include the stop exponent when determining the last nonzero term.
    # Negative bounds and strides are relative to this unpadded list.
    from sage_all import QQ
    prec = 6 if sl.stop is None else _prec_arg(sl.stop + 1)
    _series_space("Form slice", prec, 1)
    # A series over QQ keeps its integers as plain ones.
    K = f._field if isinstance(f, Newform) else QQ
    return [K(a) for a in f.q_expansion(prec).list()[sl]]


def _index(n):
    """A coefficient's index.  ZZ(n) alone would take None for 0, and the
    strings and lists '2', b'2' and [2] for 2."""
    from sage_all import ZZ
    if n is None or isinstance(n, (str, bytes, bytearray, list, tuple)):
        raise TypeError("a coefficient's index must be an integer, not %r" % (n,))
    return int(ZZ(n))


def _form_indices(X, *, newform=False):
    """Reserve sized requests up front and charge any streamed indices as we go.

    A one-shot iterator is read once, here, and its indices are kept. (Sage
    10.10 uses it up while validating, and then returns no coefficients.)
    """
    import _sage_modsym as ms
    from sage_all import Rational, ZZ
    if isinstance(X, int) or type(X).__name__ == "Integer":
        X = range(1, int(X) + 1)
    elif isinstance(X, Rational):
        X = [X]  # QQ(2) requests just a_2.
    if isinstance(X, range):
        # len(range(...)) can overflow before the memory check.
        count = max(0, -((X.start - X.stop) // X.step))
    else:
        try:
            count = len(X)
        except TypeError:
            count = 0
    ch = ms._Charge("Newform indices" if newform else "Form coefficients")
    ms._reserve(ch, count, 1)
    it = iter(X)
    indices = []
    for i, n in enumerate(it):
        if i >= count:
            ms._reserve(ch, 1, 1)
        # (Sage takes '2' and b'2' for a newform only)
        n = int(n) if newform and isinstance(n, (str, bytes)) else _index(n)
        if newform and n <= 0:
            raise IndexError("n must be a positive integer")
        indices.append(n)
    return indices


def _coefficients(self, X):
    from sage_all import QQ
    ns = _form_indices(X)
    if not ns:
        return []
    prec = _prec_arg(max(ns) + 1)
    # The expansion runs through the largest index, however few are asked for.
    _series_space("Form coefficients", prec, 1)
    c = self._coeffs(prec)
    return [QQ(c[n]) if n >= 0 else QQ(0) for n in ns]


def _eisenstein_series(self):
    self._check_trivial()
    if self.is_ambient():
        return self.eisenstein_subspace().eisenstein_series()
    if self._parts() != ["eis"]:
        raise NotImplementedError("individual series require the Eisenstein subspace")
    N, k = int(self.level()), int(self.weight())
    s = self.sturm_bound() + 2
    _series_space("Eisenstein basis", 4 * self.dimension() * s, k * s.bit_length())
    rows = _eis_rows(N, k, s, individual=True)
    return _FormBasis(ModularFormElement(self, v) for v in _solve_rows(self._qrows(s), rows))


def _generators(o, s):
    """Integer combinations [(n, r)] of Hecke operators T_n, to be tried in
    order as generators of the orbit's eigenvalue field."""
    # At a prime p | N an eigenvalue of a newform with trivial character is
    # 0 or +-p^(k/2-1), so it cannot generate a field of degree > 1.
    from itertools import islice
    for p in islice((p for p in range(2, s) if o._N % p and all(p % d for d in range(2, p))), 6):
        yield [(p, 1)]
    # T separates the orbits: its characteristic polynomial on this one is
    # irreducible of degree d, so its eigenvalue always generates the field.
    yield [(int(q), int(r)) for q, r in o._T]


def _new_hecke(N, k, n, prec):
    """(A, a): T_n, n > 1, on the new cusp forms' reduced echelon basis is
    A / a, A the rows of an integer matrix; from the engine's T_p."""
    from sage_all import ZZ, matrix
    from _sagebrush_lib import mf

    def at_prime(p):
        h = mf.cusp_hecke_matrix(N, k, p, prec, new_only=True)
        return matrix(ZZ, h["dim"], h["dim"], [x for row in h["matrix"] for x in row]), int(h["den"])
    A, a = _compose_hecke(n, k, N, at_prime)
    return [[int(x) for x in row] for row in A.rows()], a


def _generator_trace_rows(o, B, V, s):
    """Rows T^i Tr(f), 0 <= i < 2d - 1, and the first relation between them,
    for the first T whose eigenvalue generates the field.

    b -> Tr(b f) is injective on the field, because the trace form is
    nondegenerate and the a_n span it. So the rows for i < d are independent
    exactly when the eigenvalue of T has degree d."""
    from _sagebrush_lib.linalg import matmul_qq
    N, k, d = o._N, o._k, o.dimension()
    matrices = {}

    def apply(ts, v):
        out = [_Fr(0)] * len(v)
        for n, r in ts:
            if n not in matrices:
                matrices[n] = _new_hecke(N, k, n, s)
            T, den = matrices[n]
            for i, x in enumerate(matmul_qq([v], T)[0]):
                out[i] += _Fr(x) * r / den
        return out

    for ts in _generators(o, s):
        rows = [V]
        rows.append(apply(ts, V))
        if _is_multiple(rows[1], V):
            continue  # a rational eigenvalue
        while len(rows) <= d:
            rows.append(apply(ts, rows[-1]))
        try:
            rel = _solve_rows(rows[:d], [rows[d]])[0]
        except ValueError:
            continue
        while len(rows) < 2 * d - 1:
            rows.append(apply(ts, rows[-1]))
        return rows, rel
    raise RuntimeError("internal error: no Hecke operator generates the eigenvalue field of %s" % o.label())


def _is_multiple(v, w):
    i = next(i for i, x in enumerate(w) if x)
    return all(x * w[i] == y * v[i] for x, y in zip(v, w))


def _eigenbasis(o, name):
    """Recover the eigenform in the power basis of an eigenvalue from its trace form.

    Let t be the eigenvalue of the first operator T of _generators that
    generates the field: T_2 when a_2 does, as in Sage. Otherwise the
    generator of Sage 10.10 changes from run to run; here it is fixed.

    Write V_i = T^i Tr(f) in the echelon basis of the new space. Its
    q^n coefficient is Tr(t^i a_n). Thus the first dependence of the
    V_i gives the minimal polynomial, and inverting the trace pairing
    recovers all coordinates of f at once.
    """
    from sage_all import NumberField, PolynomialRing, QQ
    from _sage_series import _check_generated
    if "," in name:
        raise IndexError("expected one generator name")
    _check_generated(name)
    N, k, d = o._N, o._k, o.dimension()
    s = _sturm_bound(N, k) + 2
    m = _part_dim(N, k, "cusp_new")
    _series_space("Newform trace pairing", 6 * m * (s + m), 2 * k * d * (d + s).bit_length())
    B = _qbasis(N, k, "cusp_new", s)
    V, rel = _generator_trace_rows(o, B, _solve_rows(B, [[0] + o.traces(s - 1)])[0], s)
    # The q coefficient gives the power traces, since a_1 = 1.
    traces = [sum(x * b[1] for x, b in zip(v, B)) for v in V]
    H = [traces[i:i + d] for i in range(d)]
    coords = _solve_rows(H, list(zip(*V[:d])))
    polynomial = PolynomialRing(QQ, "x")([-x for x in rel] + [1])
    return NumberField(polynomial, name), [list(r) for r in zip(*coords)]


def _known(self, n):
    if n > len(self._coeffs):
        from _sagebrush_lib.linalg import matmul_qq
        N, k = self.level(), self.weight()
        _series_space("Newform coefficients", 3 * len(self._coords) * (n + 1), k * n.bit_length())
        rows = _qbasis(N, k, "cusp_new", n + 1)
        values = matmul_qq(self._coords, [r[1:] for r in rows])
        self._coeffs = [self._field(list(c)) for c in zip(*values)]
    return self._coeffs


def _restore_newform(self, state):
    # Pickles from before eigenvalue fields hold only a rational orbit.
    from sage_all import QQ
    self.__dict__.update(state)
    if "_field" not in state:
        if self._o.dimension() != 1:
            raise ValueError("this Newform pickle has no eigenvalue field: recompute it with Newforms")
        self._field, self._coords, self._coeffs = QQ, None, []


def _newform_coefficients(self, X):
    indices = _form_indices(X, newform=True)
    values = self._known(max(indices, default=0))
    return [self._field(values[i - 1]) for i in indices]


def _newforms(orbits, names):
    if any(o.dimension() != 1 for o in orbits):
        if any(o._chi is not None for o in orbits):
            raise NotImplementedError("non-rational newforms with character")
        if names is None:
            raise ValueError("a generator name is required for the eigenvalue field")
    return [Newform(o, None if names is None else names + str(i)) for i, o in enumerate(orbits)]
