"""Exact modular symbols for Gamma0(N) over QQ (loaded on
first use by lib/_sage_modular.py).

The space is the quotient of the Manin symbols [X^i Y^(k-2-i), (c, d)],
(c : d) in P^1(Z/N), by the relations x + x S = 0, x + x T + x T^2 = 0 and,
with a sign s, x - s x I = 0 (S = [0, -1; 1, 0], T = [0, -1; 1, -1],
I = [-1, 0; 0, 1]; a matrix g acts on the right: (c, d) g, and
P(X, Y) g = P(a X + b Y, c X + d Y)).  Sage's basis, as observed of Sage
10.10: the two-term relations (S, then I, symbol by symbol) merge classes
keeping the later one's representative; the three-term relations, written
on those representatives, are put in reduced echelon form; the basis is the
representatives whose columns are not pivots. In weight two the Farey
engine defaults to its generator basis in symbol order. With
sagemath_basis=True we obtain Sage's nonpivots by choosing independent
Farey paths from the right. T_n is Merel's sum over the integer matrices [a, b; c, d] of determinant n with a > b >= 0 and
d > c >= 0, and its matrix's rows are the images of the basis (Sage's
matrices act on the right)."""
from fractions import Fraction as _Fr
from math import gcd as _gcd, comb as _comb, lcm as _lcm

# ---- admission: every container this module builds is charged, in
# conservative bytes, before or as it is built, against one computation's
# allowance, 1/_SHARE of the heap figure (lib/_capacity.py), as
# lib/_sage_ffmat.py's _admit_size does for a matrix: the memory guard's
# SagebrushMemoryError at the point the running total would pass it, never
# a cutoff on the level, the weight, the dimension or n.
_SHARE = 4
_SLOT = 48     # a list slot or dict entry with its share of the container
_INT = 48      # a Python int, plus its bits / 8
_FRAC = 160    # a Fraction (the object and its two ints), plus their bits / 8


def _nbytes(x):
    # (exact types first: isinstance against Fraction's abstract base
    # dominated the ledger's cost on large matrices)
    t = type(x)
    if t is _Fr:
        return _FRAC + (x.numerator.bit_length() + x.denominator.bit_length()) // 8
    if t is int:
        return _INT + abs(x).bit_length() // 8
    if isinstance(x, _Fr):
        return _FRAC + (x.numerator.bit_length() + x.denominator.bit_length()) // 8
    return _INT + abs(int(x)).bit_length() // 8


def _row_bytes(r):
    """The charge of a row: a dict {column: number} or a list of numbers."""
    vals = r.values() if isinstance(r, dict) else r
    return _SLOT * len(vals) + sum(map(_nbytes, vals))


def _bits(x):
    """The bits of a number: numerator and denominator for a Fraction."""
    t = type(x)
    if t is _Fr:
        return x.numerator.bit_length() + x.denominator.bit_length()
    if t is int:
        return abs(x).bit_length()
    if isinstance(x, _Fr):
        return x.numerator.bit_length() + x.denominator.bit_length()
    return abs(int(x)).bit_length()

def _intbits(r):
    """The bits of the largest entry of a nonempty row of ints."""
    return max(max(r), -min(r)).bit_length()

def _int_row_bytes(r):
    """_row_bytes of a row of ints, or slightly more (one floor for the row)."""
    return len(r) * (_SLOT + _INT) + sum(map(int.bit_length, map(abs, r))) // 8

def _den(x):
    t = type(x)
    return x.denominator if t is _Fr else 1 if t is int else _Fr(x).denominator

def _maxbits(r):
    vals = r.values() if isinstance(r, dict) else r
    return max(map(_bits, vals), default=0)

def _sum_bits(terms, count):
    """A sound bound, in bits (numerator and denominator alike), for a sum
    of count products whose factors' bits are given in terms (pairs): the
    denominators multiply, so the bits add over the terms."""
    return 2 * (sum(a + b for a, b in terms) + max(count, 1).bit_length())


def _reserve(ch, entries, bits, frac=True):
    """Take, before a row is computed, a bound on what it will hold:
    entries numbers of at most bits bits; returns the bytes taken, to
    settle with _settle once the row exists."""
    b = entries * (_SLOT + (_FRAC if frac else _INT) + (bits + 7) // 8 + 8)
    ch.take(b)
    return b

def _settle(ch, reserved, row):
    """Release what a reservation took beyond the row it was for; a row
    larger than its reservation is admitted for the excess (refused past
    the allowance), never added silently."""
    _settle_bytes(ch, reserved, _row_bytes(row))


def _settle_bytes(ch, reserved, used):
    d = reserved - used
    if d >= 0:
        ch.give(d)
    else:
        ch.take(-d)


class _Charge:
    """The running charge of one computation's storage against its
    allowance: what (the operation, in the user's words) and the bytes it
    starts with (what it holds already)."""

    def __init__(self, what, held=0):
        import _capacity
        self.what = what
        self.limit = _capacity.heap_figure() // _SHARE
        self.used = held
        self.take(0)

    def take(self, nbytes):
        self.used += nbytes
        if self.used > self.limit:
            import _capacity
            import _memguard
            e = _memguard.memory_guard(self.what, self.used, self.limit, "one modular symbols computation")
            # (the memory observed free: recorded, it decides nothing)
            e.capacity = _capacity.capacity()
            raise e

    def give(self, nbytes):
        self.used -= nbytes


# the computation being charged: the helpers below charge it (or, called
# on their own, a charge of their own)
_CUR = [None]


class _Charging:
    def __init__(self, charge):
        self.charge = charge

    def __enter__(self):
        self.prev = _CUR[0]
        _CUR[0] = self.charge
        return self.charge

    def __exit__(self, *exc):
        _CUR[0] = self.prev
        return False


def _charge():
    c = _CUR[0]
    return c if c is not None else _Charge("A modular symbols computation")


def _gamma0_index(N):
    m = N
    p = 2
    n = N
    while p * p <= n:
        if n % p == 0:
            m = m // p * (p + 1)
            while n % p == 0:
                n //= p
        p += 1
    if n > 1:
        m = m // n * (n + 1)
    return m


def _normalizer(N):
    """Normalize a point without constructing the projective line."""
    if N == 1:
        return lambda c, d: (0, 0)
    # The units fixing g = gcd(c, N) are the units u = 1 (mod N/g): g
    # candidates 1 + t N/g, kept per g.  A unit u0 with u0 c = g (mod N)
    # is the inverse of c/g mod N/g, lifted to a unit mod N; which lift
    # does not matter, since the minimum runs over the units fixing g.
    fix = {}

    def norm(c, d):
        c, d = c % N, d % N
        g = _gcd(c, N)
        if g == 1:
            return (1, pow(c, -1, N) * d % N)
        if g == N:
            return (0, 1)
        M = N // g
        if g not in fix:
            fix[g] = [u for u in range(1, N, M) if _gcd(u, N) == 1]
        u0 = pow(c // g, -1, M) if M > 1 else 0
        while _gcd(u0, N) != 1:
            u0 += M
        d0 = (u0 * d) % N
        return (g, min((u * d0) % N for u in fix[g]))

    return norm


def _p1(N):
    """P^1(Z/N) in Sage order, with the normalizer. After (0, 1) the
    normalized points (c, d) are in increasing lexicographic order."""
    norm = _normalizer(N)
    if N == 1:
        return [(0, 0)], norm
    # every point has a representative (g, d) with g = gcd(c, N) dividing N
    pts = [(0, 1)] + [(1, d) for d in range(N)]
    for g in range(2, N):
        if N % g == 0:
            # Units fixing g are 1 modulo h. For each eligible residue
            # modulo h take its least lift coprime to g (as in P1List).
            h = N // g
            common = _gcd(g, h)
            lifts = []
            for d in range(h):
                if _gcd(d, common) == 1:
                    while _gcd(d, g) != 1:
                        d += h
                    lifts.append((g, d))
            pts.extend(sorted(lifts))
    return pts, norm


class _HeckeRows(list):
    """Dense rows for subspace arithmetic, with the nonzero columns
    saved for copying into an immutable Sage matrix."""


class Space:
    """The modular symbols of weight k >= 2 and sign 0, 1 or -1 for
    Gamma0(N), with a basis of Manin symbols.

    EXAMPLES::

        sage: import _sage_modsym as ms  # sagebrush only
        sage: S = ms.Space(33, 4, 0); n = S.dimension(); n  # sagebrush only
        24
        sage: ms._degeneracy_rows(S, S, 1) == [[int(i == j) for j in range(n)] for i in range(n)]  # sagebrush only
        True

    Admission: the tables are charged before they are built, a Hecke matrix
    as it is built, the cache with the space (the oldest matrices evicted
    to keep it within half the allowance); a refusal leaves the space as it
    was, ready for a smaller computation or the same one with more memory::

        sage: import sys  # sagebrush only
        sage: old = getattr(sys, "_sagebrush_heap_limit", None); sys._sagebrush_heap_limit = 4 * 10**6  # sagebrush only
        sage: try:  # sagebrush only
        ....:     ms.Space(10007, 2, 0)
        ....: except MemoryError as e:
        ....:     print(type(e).__name__, e.need_bytes > e.limit_bytes)
        SagebrushMemoryError True
        sage: S = ms.Space(11, 2, 0, sagemath_basis=True)  # sagebrush only
        sage: sys._sagebrush_heap_limit = 4 * (S.held() + 500)  # sagebrush only
        sage: try:  # sagebrush only
        ....:     S.hecke_matrix(997)
        ....: except MemoryError as e:
        ....:     print(e.need_bytes > e.limit_bytes, 997 in S._hecke)
        True False
        sage: sys._sagebrush_heap_limit = 4 * 10**6  # sagebrush only
        sage: S.hecke_matrix(2)[0]  # sagebrush only
        [Fraction(3, 1), Fraction(0, 1), Fraction(-1, 1)]
        sage: L = ms.Space(389, 2, 1, sagemath_basis=True); sys._sagebrush_heap_limit = 4 * 800000  # sagebrush only
        sage: for n in (2, 3, 5): _ = L.hecke_matrix(n)  # sagebrush only
        sage: sorted(L._hecke), sum(L._hecke_bytes.values()) <= 800000  # sagebrush only
        ([5], True)
        sage: sys._sagebrush_heap_limit = old; int(S.hecke_matrix(997)[0][0])  # sagebrush only
        998

    The bound of a row is reserved before the arithmetic that makes it: a
    refusal comes before any product is formed::

        sage: from fractions import Fraction  # sagebrush only
        sage: class F(Fraction):  # sagebrush only
        ....:     def __mul__(self, o):
        ....:         print("multiplied")
        ....:         return Fraction.__mul__(self, o)
        sage: ch = ms._Charge("A product"); ch.limit = ch.used + 10  # sagebrush only
        sage: with ms._Charging(ch):  # sagebrush only
        ....:     try:
        ....:         ms._mat_mul([[F(3)]], [[F(2)]])
        ....:     except MemoryError:
        ....:         print("refused")
        refused
        sage: ch = ms._Charge("A product")  # sagebrush only
        sage: with ms._Charging(ch):  # sagebrush only
        ....:     ms._mat_mul([[F(3)]], [[F(2)]])
        multiplied
        [[Fraction(6, 1)]]

    A sum of products with independent denominators is reserved with the
    bits of all its terms: 1/2 + 1/3 + ... + 1/541 (the first 100 primes)
    has a denominator of 730 bits::

        sage: P = [p for p in range(2, 542) if all(p % q for q in range(2, p))]; len(P)  # sagebrush only
        100
        sage: calls = []  # sagebrush only
        sage: class G(Fraction):  # sagebrush only
        ....:     def __mul__(self, o):
        ....:         calls.append(1)
        ....:         return Fraction.__mul__(self, o)
        sage: ch = ms._Charge("A sum"); ch.used, ch.limit = 0, 240  # sagebrush only
        sage: with ms._Charging(ch):  # sagebrush only
        ....:     try:
        ....:         ms._mat_mul([[G(1) for p in P]], [[Fraction(1, p)] for p in P])
        ....:     except MemoryError as e:
        ....:         print("refused", e.need_bytes > e.limit_bytes, len(calls))
        refused True 0
        sage: with ms._Charging(ms._Charge("A sum")):  # sagebrush only
        ....:     ms._mat_mul([[Fraction(1) for p in P]], [[Fraction(1, p)] for p in P])[0][0].denominator.bit_length()
        730

    One ledger: the lower levels' spaces a new subspace needs are built on
    the computation's charge, with the ambient space's::

        sage: sys._sagebrush_heap_limit = 300000; M = ModularSymbols(33); _ = M._exact()  # sagebrush only
        sage: try:  # sagebrush only
        ....:     M.new_submodule()
        ....: except MemoryError as e:
        ....:     print(e.what.split(" of ")[0])
        The new subspace
        sage: sys._sagebrush_heap_limit = old; M.new_submodule().dimension()  # sagebrush only
        3

    The ledger's edges: growth past a reservation is admitted (refused past
    the allowance); live inputs count; the allowance is inclusive; pinned
    matrices survive the trimming, which keeps the cache within half the
    allowance::

        sage: ch = ms._Charge("A row"); ch.limit = ch.used + 10  # sagebrush only
        sage: try:  # sagebrush only
        ....:     ms._settle(ch, 0, [Fraction(1, 3)] * 4)
        ....: except MemoryError:
        ....:     print("refused")
        refused
        sage: try:  # sagebrush only
        ....:     _ = ms.Space(11, 2, 0).work("A computation", live=[10**12])
        ....: except MemoryError:
        ....:     print("refused")
        refused
        sage: ch = ms._Charge("A computation"); ch.take(ch.limit - ch.used); ch.used == ch.limit  # sagebrush only
        True
        sage: try:  # sagebrush only
        ....:     ch.take(1)
        ....: except MemoryError:
        ....:     print("refused")
        refused
        sage: L = ms.Space(389, 2, 1, sagemath_basis=True); sys._sagebrush_heap_limit = 3200000; _ = L.hecke_matrix(2)  # sagebrush only
        sage: with L.work("A computation", pin=(2,)):  # sagebrush only
        ....:     print(2 in L._hecke)
        True
        sage: sys._sagebrush_heap_limit = old; L = ms.Space(389, 2, 1, sagemath_basis=True); sys._sagebrush_heap_limit = 3600000  # sagebrush only
        sage: _ = L.hecke_matrix(2); _ = L.hecke_matrix(3); sorted(L._hecke), L.held() <= 3600000 // 4 // 2  # sagebrush only
        ([3], True)
        sage: sys._sagebrush_heap_limit = old  # sagebrush only
    """

    def __init__(self, N, k, sign, *, sagemath_basis=False, _eliminate=False):
        self._farey = self._inverse = None
        self.N, self.k, self.sign = N, k, sign
        self._hecke, self._hecke_bytes, self._held = {}, {}, 0
        if k % 2:
            # (-I is in Gamma0(N) and acts by (-1)^k: odd weight gives 0)
            self.syms, self.basis = [], []
            return
        # the tables, admitted before they are built: P^1(Z/N) has index(N)
        # points (with its units and their stabilizers), and k - 1 symbols
        # each, with their union-find entries
        npts = _gamma0_index(N)
        m = (k - 1) * npts
        # (one ledger: a space built inside a charged computation draws on
        # its charge; only a space built at top level has a charge of its own)
        ch = _CUR[0] or _Charge("The modular symbols of level %d and weight %d" % (N, k))
        if k == 2 and not _eliminate:
            from _sagebrush_lib import modsym
            build = getattr(modsym, "_farey_sage" if sagemath_basis else "farey_coordinates", None)
            if build is not None:
                size = self._tables(N, k)
                ch.take(size)
                try:
                    f = build(N, sign)
                except NotImplementedError:
                    ch.give(size)
                else:
                    self._farey = f
                    self._np = npts
                    self._columns = None
                    if sagemath_basis:
                        # B is the view paths[kept] into the shared terms.
                        self._norm = _normalizer(N)
                        kept = f["kept"]
                    else:
                        f["points"], self._norm = _p1(N)
                        # Paths and Hecke rows use traversal order. Record
                        # the column of each generator in symbol order.
                        gens = f.pop("basis")
                        order = sorted(range(len(gens)), key=gens.__getitem__)
                        self._columns = [0] * len(gens)
                        for j, i in enumerate(order):
                            self._columns[i] = j
                        kept = [gens[i] for i in order]
                    self._pidx = {p: j for j, p in enumerate(f["points"])}
                    self.syms = [(0, p) for p in f["points"]]
                    self.basis = [self.syms[i] for i in kept]
                    # One retained index per basis vector (column or root).
                    self._held = npts * 512 + len(f["terms"]) * 144 + len(self.basis) * 112
                    _settle_bytes(ch, size, self._held)
                    return
        ch.take(Space._tables(N, k, True))
        with _Charging(ch):
            self._build(N, k, sign)
        # (what the space keeps: its tables and the pivot rows)
        self._held = npts * (4 * _SLOT + 2 * _INT) + m * (5 * _SLOT + 2 * _INT + _FRAC) + self._pivot_bytes

    @staticmethod
    def _tables(N, k, eliminate=False):
        """The bytes of a space's tables, before they are built: P^1(Z/N)
        has index(N) points (with its units and their stabilizers), and
        k - 1 symbols each, with their union-find entries."""
        npts = _gamma0_index(N)
        if k == 2 and not eliminate:
            # Points and index, symbols, path triples, term pairs,
            # basis indices, the generator permutation and temporary
            # lists for sorting or converting the wire reply.
            return npts * 896
        m = (k - 1) * npts
        return npts * (6 * _SLOT + 3 * _INT) + N * (2 * _SLOT + _INT) + m * (5 * _SLOT + 2 * _INT + _FRAC)

    def _build(self, N, k, sign):
        L, self._norm = _p1(N)
        self._pidx = {p: i for i, p in enumerate(L)}
        self._np = len(L)
        self.syms = [(i, p) for i in range(k - 1) for p in L]
        m = len(self.syms)
        # S and I are signed permutations of the monomials. Keep the
        # original symbol order for the unions (it determines the basis).
        parent, coef, zero = list(range(m)), [1] * m, [False] * m

        def find(x):
            r = x
            while parent[r] != r:
                r = parent[r]
            while parent[x] != r:
                y = parent[x]
                coef[x] *= coef[y]
                parent[x] = parent[y]
            return r

        def union(x, c, y):
            rx, ry = find(x), find(y)
            f = c * coef[y] * coef[x]  # all coefficients are their own inverse
            if rx == ry:
                if f != 1:
                    zero[rx] = True
                return
            parent[rx], coef[rx] = ry, f
            zero[ry] = zero[ry] or zero[rx]

        n, w = len(L), k - 2
        S = [self._pidx[self._norm(d, -c)] for c, d in L]
        if sign:
            I = [self._pidx[self._norm(-c, d)] for c, d in L]
        for i in range(w + 1):
            u = -1 if i % 2 else 1
            for j in range(n):
                x = i * n + j
                y = (w - i) * n + S[j]
                if sign:
                    union(x, -u, y)
                    union(x, sign * u, i * n + I[j])
                elif x < y:
                    # Without I these are disjoint pairs, S^2 = 1.
                    parent[x], coef[x] = y, -u
                elif x == y and u == 1:
                    zero[x] = True
        roots = [x for x in range(m) if parent[x] == x and not zero[x]]
        col = {r: j for j, r in enumerate(roots)}
        if sign:
            for x in range(m):
                find(x)
        self._cols = [col.get(r) for r in parent]
        self._coef = coef

        # T permutes the points in orbits of size 1 or 3. Since T^3 = 1
        # and the polynomial action is invertible, the relations at one
        # point of each orbit span those at all three. On the monomials
        # the two images are (-Y)^i (X-Y)^(w-i) and (Y-X)^i (-X)^(w-i).
        T = [self._pidx[self._norm(d, -c-d)] for c, d in L]
        ch = _charge()
        # Buckets and pivot index. Each row also reserves three slots
        # for its dictionary reference, bit bound and byte count.
        ch.take(len(roots) * 3 * _SLOT)
        buckets = [[] for _ in roots]
        for i in range(w + 1):
            # A binomial coefficient is at most 2^w. Allow also for
            # merging terms at the same representative.
            bits = w + (w + 3).bit_length() + 1
            temp = _reserve(ch, w + 3, bits, False)
            terms = [(0, i*n, 1)]
            for t in range(w - i + 1):
                terms.append((1, t*n, (-1)**t * _comb(w-i, t)))
            for t in range(i + 1):
                terms.append((2, (w-i+t)*n, (-1)**(i+t) * _comb(i, t)))
            for j, y in enumerate(T):
                z = T[y]
                if j > y or j > z:
                    continue
                points = (j, y, z)
                ch.take(3 * _SLOT)
                size = 3 * _SLOT + _reserve(ch, w + 3, bits, False)
                row = {}
                for h, offset, a in terms:
                    x = offset + points[h]
                    c = self._cols[x]
                    if c is not None:
                        v = row.get(c, 0) + a * coef[x]
                        if v:
                            row[c] = v
                        elif c in row:
                            del row[c]
                if row:
                    buckets[min(row)].append((row, bits, size))
                else:
                    ch.give(size)
            ch.give(temp)
        self._pivrow, self._pivot_bytes = _relations(buckets, ch)
        self._bcols = [c for c in range(len(roots)) if c not in self._pivrow]
        self._index = {c: j for j, c in enumerate(self._bcols)}
        self.basis = [self.syms[roots[c]] for c in self._bcols]

    def _act(self, i, c, d, g):
        a, b, gc, gd = g
        nc, nd = c * a + d * gc, c * b + d * gd
        N = self.N
        if N > 1 and _gcd(_gcd(nc, nd), N) != 1:
            return {}
        q = self._pidx[self._norm(nc, nd)]
        np = self._np
        return {e * np + q: v for e, v in _monomial_image(g, self.k - 2, i)}

    def _path(self, i, dest, scale):
        f = self._farey
        a, b, m = f["paths"][i]
        terms = f["terms"]
        for t in range(a, b):
            j, x = terms[t]
            dest[j] = dest.get(j, 0) + scale * m * x

    def _paths_sum(self, vec):
        """The generator coordinates of sum(v * symbol i), as a dict.
        Each symbol's path is an interval of the shared term array, so add
        the weights at the interval ends and sweep each covered stretch of
        terms once, however many paths overlap it."""
        f = self._farey
        paths, terms = f["paths"], f["terms"]
        ends = {}
        for i, v in vec.items():
            a, b, m = paths[i]
            if a < b and v and m:
                w = v * m
                ends[a] = ends.get(a, 0) + w
                ends[b] = ends.get(b, 0) - w
        g = {}
        keys = sorted(ends)
        w = 0
        for k in range(len(keys) - 1):
            w += ends[keys[k]]
            if w:
                for t in range(keys[k], keys[k + 1]):
                    j, x = terms[t]
                    g[j] = g.get(j, 0) + w * x
        return {j: x for j, x in g.items() if x}

    def _translation(self, ch):
        """Factor the sparse basis only on demand. The engine reduces
        [B | I] to [D | R] for diagonal D. Cache rows of R with a common
        denominator for the row products below."""
        if self._inverse is not None:
            return self._inverse
        from _sagebrush_lib import modsym
        start = ch.used
        kept = self._farey["kept"]
        ch.take(len(kept) * 8 * _SLOT)
        # The fill is known only after solving. Lend the engine the
        # remaining allowance for the reply, then settle to actual use.
        budget = ch.limit - ch.used
        ch.take(budget)
        result = modsym._farey_inverse(self.N, self.sign, kept, budget)
        ch.give(budget)
        if "need" in result:
            ch.take(result["need"])  # the engine refused to allocate the reply
        inv = result["rows"]
        den = 1
        for r in inv:
            den = _lcm(den, r[0][1])
        # Each retained pair contains an index and a signed integer.
        bits = den.bit_length() + 64
        ch.take(sum(map(len, inv)) * (3*_SLOT + (bits+7)//8))
        for r in inv:
            scale = den // r[0][1]
            del r[0]
            if scale != 1:
                for i, (j, x) in enumerate(r):
                    r[i] = j, scale*x
        B = []
        for i in kept:
            a, b, _ = self._farey["paths"][i]
            res = _reserve(ch, b-a, 4, False)
            row = {}
            self._path(i, row, 1)
            _settle(ch, res, row)
            B.append(row)
        self._inverse = B, inv, den
        self._held += ch.used - start
        return self._inverse

    def _farey_coordinates(self, vec, ch):
        if self._columns is None:
            _, inv, den = self._translation(ch)
        d = self.dimension()
        bits = sum(_bits(v) + 4 for v in vec.values()) + len(vec).bit_length()
        scratch = _reserve(ch, d, 2*bits)
        g = self._paths_sum(vec)
        zero = _Fr(0)
        if self._columns is not None:
            size = _reserve(ch, d, 2*(bits + d.bit_length()))
            row = [zero] * d
            for i, v in g.items():
                row[self._columns[i]] = _Fr(v)
        else:
            size = _reserve(ch, d, 2*(bits + den.bit_length() + 64 + d.bit_length()))
            row = [0] * d
            for i, v in g.items():
                for j, a in inv[i]:
                    row[j] += v*a
            for j, x in enumerate(row):
                row[j] = _Fr(x, den) if x else zero
        _settle(ch, size, row)
        ch.give(scratch)
        return row

    def coordinates(self, vec):
        """Reduce the symbols present in vec in the chosen basis.
        The elimination route clears denominators once, then accumulates
        on the free columns of the pivot rows."""
        if self._farey is not None:
            ch = _CUR[0] or _Charge("Modular symbol coordinates", self.held())
            return self._farey_coordinates(vec, ch)
        ch = _charge()
        bits = count = 0
        for x, v in vec.items():
            c = self._cols[x]
            if c is not None:
                count += 1
                bits += _bits(v) + (self._pivrow[c][1] if c in self._pivrow else 0)
        bits += count.bit_length() + 1
        size = _reserve(ch, len(self.basis), 2 * bits)
        den = 1
        for x in vec:
            c = self._cols[x]
            if c in self._pivrow:
                den = _lcm(den, self._pivrow[c][0][c])
        out = [0] * len(self.basis)
        index = self._index
        for x, v in vec.items():
            c = self._cols[x]
            if c is None:
                continue
            t = self._coef[x] * v
            if c in self._pivrow:
                row = self._pivrow[c][0]
                t *= den // row[c]
                for j, a in row.items():
                    if j != c:
                        out[index[j]] -= t * a
            else:
                out[index[c]] += t * den
        zero = _Fr(0)
        used = len(out) * (_SLOT + _FRAC)
        for i, v in enumerate(out):
            if v:
                f = _Fr(v, den)
                used += (f.numerator.bit_length() + f.denominator.bit_length()) // 8
                out[i] = f
            else:
                out[i] = zero
        _settle_bytes(ch, size, used)
        return out

    def dimension(self):
        return len(self.basis)

    def held(self):
        """The bytes the space holds: its tables and its cached matrices."""
        return self._held + sum(self._hecke_bytes.values())

    def _evict(self, limit, pin=()):
        # (the oldest cached matrices go while the space would pass limit;
        # the ones a computation is using (pin) stay)
        for old in [n for n in self._hecke if n not in pin]:
            if self.held() <= limit:
                break
            del self._hecke[old], self._hecke_bytes[old]

    def work(self, what, pin=(), live=()):
        """A charge for a computation on the space, starting from what the
        space holds, its cache first trimmed to half the allowance (except
        the cached matrices pin the computation uses), the other half the
        computation's; live: bytes it uses that the space does not hold
        (use: with sp.work(...): ...)."""
        import _capacity
        self._evict(_capacity.heap_figure() // _SHARE // 2, pin)
        return _Charging(_Charge(what, self.held() + sum(live)))

    def _generator_matrix(self, T, size, ch):
        """Reindex both axes by the same permutation. Consume integer
        rows as we go, sharing the few distinct Fraction entries."""
        from itertools import compress
        pos = self._columns
        d = len(pos)
        ch.take(d * 2 * _SLOT)
        out = _HeckeRows([None] * d)
        out.support = [None] * d
        values = {0: _Fr(0)}
        for i, j in enumerate(pos):
            ch.take(d * _SLOT)
            row = [values[0]] * d
            src = T[i]
            cols = []
            for k in compress(range(d), src):
                x = src[k]
                if x not in values:
                    ch.take(_FRAC + 2*_SLOT + abs(x).bit_length()//8 + 1)
                    values[x] = _Fr(x)
                col = pos[k]
                row[col] = values[x]
                ch.take(_SLOT)
                cols.append(col)
            out[j], out.support[j] = row, cols
            T[i] = None
            del src
            ch.give(size // d)
        return out

    def _farey_matrix(self, n, ch):
        from _sagebrush_lib import modsym
        d = self.dimension()
        if n == 1:
            _reserve(ch, d*d, 2)
            return [[_Fr(int(i == j)) for j in range(d)] for i in range(d)]
        # Every prime entry is below 2^53 (farey_hecke). A recurrence
        # step multiplies the bound by at most (d+1)*2^53, including
        # the correction p*T_(m/p). Hold P, T_m, T_(m/p) and their result.
        factors = _factor(n)
        steps = sum(e for _, e in factors)
        bits = (54 + d.bit_length()) * steps
        size = _reserve(ch, d*d, bits, False)
        if steps > 1:
            ch.take(3*size)
        T = None
        for p, e in factors:
            P = modsym.farey_hecke(self.N, self.sign, p)
            prev = None
            for power in range(e):
                if T is None:
                    T = P
                    continue
                U = []
                for i, r in enumerate(T):
                    row = [0] * d
                    for j, x in enumerate(r):
                        if x:
                            for k, y in enumerate(P[j]):
                                if y:
                                    row[k] += x*y
                    if power and self.N % p:
                        if prev is None:
                            row[i] -= p
                        else:
                            for k, v in enumerate(prev[i]):
                                row[k] -= p*v
                    U.append(row)
                prev, T = T, U
            prev = P = U = None
        if steps > 1:
            ch.give(3*size)
        if self._columns is not None:
            return self._generator_matrix(T, size, ch)
        B, inv, den = self._translation(ch)
        # Sparse products, with a separate exact check H B = B T.
        # T consists of integers. Compress each row after its last use
        # in the recurrence. Each retained pair also needs its index.
        from itertools import compress
        sparse = 0
        for i, r in enumerate(T):
            entries = d - r.count(0)
            pair_bytes = entries * (3*_SLOT + _INT + (bits+7)//8)
            ch.take(pair_bytes)
            sparse += pair_bytes
            T[i] = list(compress(enumerate(r), r))
            del r
            ch.give(size // d)
        ch.take(d * (d * _SLOT + 2 * _SLOT))
        scratch = _reserve(ch, 3*d, bits + den.bit_length() + 3*d.bit_length() + 72, False)
        out = _HeckeRows()
        out.support = []
        values = {0: _Fr(0)}
        ch.take(d * 2 * _SLOT)
        for r in B:
            g = {}
            for i, v in r.items():
                for j, x in T[i]:
                    g[j] = g.get(j, 0) + v*x
            h = {}
            for j, x in g.items():
                if x:
                    for k, y in inv[j]:
                        h[k] = h.get(k, 0) + x*y
            for j in g:
                g[j] *= den
            row = [values[0]] * d
            cols = []
            for j, x in h.items():
                if x:
                    for k, y in B[j].items():
                        g[k] = g.get(k, 0) - x*y
                    if x not in values:
                        ch.take(_FRAC + 2*_SLOT + (abs(x).bit_length()+den.bit_length())//8 + 1)
                        values[x] = _Fr(x, den)
                    row[j] = values[x]
                    ch.take(_SLOT + _INT)
                    cols.append(j)
            out.support.append(cols)
            if any(g.values()):
                raise ArithmeticError("Farey Hecke basis change failed")
            out.append(row)
        ch.give(scratch + sparse)
        return out

    def hecke_matrix(self, n, live=()):
        """T_n's matrix (rows: the images of the basis), entries Fractions;
        cached, the cache counted against the allowance with the space (the
        oldest matrices evicted to make room); live: as in work."""
        if not self.basis:
            return []
        if n in self._hecke:
            return self._hecke[n]
        with self.work("The Hecke operator T_%d on modular symbols of level %d and weight %d (dimension %d)"
                       % (n, self.N, self.k, len(self.basis)), live=live) as ch:
            if self._farey is not None:
                start = ch.used
                held = self._held
                M = self._farey_matrix(n, ch)
                start += self._held - held
            else:
                # (Merel's matrices: for b = 0, ad = n and every 0 <= c < d;
                # for b > 0, c = (ad - n) / b when it is an integer in [0, d))
                # (with b > 0, 0 <= ad - n < bd: n/a <= d < n/(a - b))
                H = []
                for a in range(1, n + 1):
                    if n % a == 0:
                        d = n // a
                        for c in range(d):
                            ch.take(_SLOT + 4 * _INT)
                            H.append((a, 0, c, d))
                    for b in range(1, a):
                        for d in range(-(-n // a), (n - 1) // (a - b) + 1):
                            e = a * d - n
                            if e % b == 0 and e // b < d:
                                ch.take(_SLOT + 4 * _INT)
                                H.append((a, b, e // b, d))
                # An entry of a polynomial image is bounded by (2n)^w
                # (the products of the row sums), summed over H for vec.
                bits = (self.k - 2) * (2*n).bit_length() + len(H).bit_length() + 1
                entry = _SLOT + _INT + (bits + 7) // 8
                # (each matrix's images of the monomials the basis uses, as
                # _act forms them, computed once rather than for every
                # symbol: at most w + 1 terms each)
                w, N, np = self.k - 2, self.N, self._np
                used = sorted({i for i, _ in self.basis})
                ch.take(len(H) * len(used) * (2 * _SLOT + (w + 1) * (2 * _SLOT + entry)))
                images = [_monomial_images(h, w, used) for h in H]
                # (the normalized point of each bottom row mod N met, or
                # None off P^1; charged as met, not to the matrix)
                points, extra = {}, 0
                M = []
                start = ch.used
                for i, (c, d) in self.basis:
                    vec = {}
                    for (a, b, gc, gd), rows in zip(H, images):
                        pair = ((c * a + d * gc) % N, (c * b + d * gd) % N)
                        q = points.get(pair, -1)
                        if q == -1:
                            ch.take(4 * _SLOT + 3 * _INT)
                            extra += 4 * _SLOT + 3 * _INT
                            q = None if N > 1 and _gcd(_gcd(*pair), N) != 1 else self._pidx[self._norm(*pair)]
                            points[pair] = q
                        if q is None:
                            continue
                        for e, v in rows[i]:
                            key = e * np + q
                            if key not in vec:
                                ch.take(entry)
                            vec[key] = vec.get(key, 0) + v
                    M.append(self.coordinates(vec))
                    ch.give(len(vec) * entry)
                start += extra
        size = ch.used - start
        # (the cache: the oldest evicted while the space and its cache would
        # pass half the allowance with this one)
        self._evict(ch.limit // 2 - size)
        self._hecke[n] = M
        self._hecke_bytes[n] = size
        return M


def _monomial_image(g, w, i):
    """For g = [a, b; c, d], the image (a X + b Y)^i (c X + d Y)^(w-i) of
    the monomial X^i Y^(w-i): a list of (power of X, nonzero coefficient)."""
    a, b, gc, gd = g
    out = {}
    for s in range(i + 1):
        cs = _comb(i, s) * a ** s * b ** (i - s)
        if not cs:
            continue
        for t in range(w - i + 1):
            v = cs * _comb(w - i, t) * gc ** t * gd ** (w - i - t)
            if v:
                out[s + t] = out.get(s + t, 0) + v
    return [(e, v) for e, v in out.items() if v]


def _monomial_images(g, w, used):
    """{i: _monomial_image(g, w, i)} for the exponents i in used."""
    return {i: _monomial_image(g, w, i) for i in used}


def _relations(buckets, ch):
    """Exact integer echelon form, with each pivot row divided implicitly
    by its pivot. No modular lift or rank guess. Each bucket holds the rows
    whose first nonzero is that column. A row carries its bit bound and
    byte reservation, so elimination never scans it for the ledger."""
    pivots = {}
    for c, group in enumerate(buckets):
        if not group:
            continue
        pivot = min(group, key=lambda item: len(item[0]))
        P, pb, _ = pivot
        pivots[c] = pivot
        pc = P[c]
        # Keep non-unit pivots primitive to limit coefficient growth.
        if abs(pc) > 1:
            g = abs(pc)
            for x in P.values():
                g = _gcd(g, x)
                if g == 1:
                    break
            if g > 1:
                for j in P:
                    P[j] //= g
                pc = P[c]
        while group:
            item = group.pop()
            if item is pivot:
                continue
            row, rb, old = item
            a = row[c]
            g = _gcd(pc, a)
            u, v = pc // g, a // g
            bits = max(rb + u.bit_length(), pb + v.bit_length()) + 1
            ch.take(3 * _SLOT)
            size = 3 * _SLOT + _reserve(ch, len(row) + len(P), bits, False)
            new = {j: u*x for j, x in row.items()}
            for j, x in P.items():
                y = new.get(j, 0) - v*x
                if y:
                    new[j] = y
                else:
                    del new[j]
            del item, row
            ch.give(old)
            if new:
                buckets[min(new)].append((new, bits, size))
            else:
                ch.give(size)

    # Back substitution. All later pivot rows already have only free
    # entries besides their pivot. Clear their denominators with one lcm.
    held = 0
    for c in range(len(buckets) - 1, -1, -1):
        if c not in pivots:
            continue
        row, rb, old = pivots[c]
        bits, entries = rb, len(row)
        for j in row:
            if j != c and j in pivots:
                P, pb, _ = pivots[j]
                bits += pb
                entries += len(P)
        bits += len(row).bit_length()
        # Include the keys used when removing zero entries.
        entries = min(entries, len(buckets))
        ch.take(entries * _SLOT)
        size = entries * _SLOT + _reserve(ch, entries, bits, False)
        den = 1
        for j in row:
            if j != c and j in pivots:
                den = _lcm(den, pivots[j][0][j])
        new = {}
        for j, x in row.items():
            if j != c and j in pivots:
                P = pivots[j][0]
                t = x * (den // P[j])
                for h, y in P.items():
                    if h != j:
                        new[h] = new.get(h, 0) - t*y
            else:
                new[j] = new.get(j, 0) + x*den
        # Remove content so shared factors do not accumulate down a chain.
        g = abs(new[c])
        if g > 1:
            for x in new.values():
                g = _gcd(g, x)
                if g == 1:
                    break
        for j in list(new):
            if not new[j]:
                del new[j]
            elif g > 1:
                new[j] //= g
        bits = max(x.bit_length() for x in new.values())
        used = 3 * _SLOT + len(new) * (_SLOT + _INT + (bits + 7) // 8)
        pivots[c] = (new, bits, used)
        del row
        _settle_bytes(ch, old + size, used)
        held += used
    return pivots, held


def _rref(rows, ncols):
    """Reduced echelon form of sparse rows ({column: Fraction}): (pivot
    columns, the pivot rows).  Each new row is reserved before it is
    computed (its entries at most those of the two rows it combines, its
    bits at most their sum and those of the multiplier, plus 2) and the
    reservation settled to it once it exists; the old row is let go."""
    ch = _charge()
    A = []
    for r in rows:
        ch.take(_row_bytes(r))
        A.append(dict(r))
    piv = []
    prow = 0
    for c in range(ncols):
        # (the sparsest row with an entry in column c: the reduced echelon
        # form does not depend on the choice, and short pivot rows keep the
        # fill-in, and so the work, small)
        sel = None
        for i in range(prow, len(A)):
            if A[i].get(c) and (sel is None or len(A[i]) < len(A[sel])):
                sel = i
        if sel is None:
            continue
        A[prow], A[sel] = A[sel], A[prow]
        pv = A[prow][c]
        old = A[prow]
        res = _reserve(ch, len(old), _maxbits(old) + _bits(pv))
        new = {j: w / pv for j, w in old.items()}
        _settle(ch, res, new)
        ch.give(_row_bytes(old))
        A[prow] = P = new
        pb = _maxbits(P)
        for i in range(len(A)):
            if i != prow and A[i].get(c):
                t = A[i][c]
                r = A[i]
                keys = set(r) | set(P)
                res = _reserve(ch, len(keys), 2 * (_maxbits(r) + _bits(t) + pb) + 2)
                new = dict(r)
                for j, w in P.items():
                    new[j] = new.get(j, 0) - t * w
                new = {j: w for j, w in new.items() if w}
                _settle(ch, res, new)
                ch.give(_row_bytes(r))
                A[i] = new
        piv.append(c)
        prow += 1
    return piv, A[:prow]


# ---- dense exact linear algebra on lists of Fractions (subspaces)

def _rref_int(rows, n):
    """_rref of dense rationals rows: each row scaled to integers and made
    primitive (divided by its content), each reserved before it is made;
    then the engine's exact elimination (_engine_rref)."""
    from math import lcm
    ch = _charge()
    A = []
    for r in rows:
        d = lcm(1, *map(_den, r))
        res = _reserve(ch, n, _maxbits(r) + d.bit_length(), frac=False)
        if d == 1:
            v = [x if type(x) is int else int(x) for x in r]
        else:
            v = [x.numerator * (d // x.denominator) if type(x) is _Fr else int(_Fr(x) * d) for x in r]
        if any(v):
            v = _primitive(v)
            _settle(ch, res, v)
            A.append(v)
        else:
            ch.give(res)
    if not A:
        return [], []
    return _engine_rref(A, n, ch)


def _engine_rref(A, n, ch):
    """The reduced echelon form of the integer rows A (n columns) by the
    engine's exact elimination: (pivot columns, rows {column: Fraction}),
    as _rref_int's. The request text is charged before it is written (a
    decimal digit per 3.3 bits, and a separator). The engine's working
    storage is outside this ledger and the reply has no cheap sharp bound
    beforehand, so the reply is charged as it arrives, before it is parsed
    (each entry at most the reply's digits over its common denominator),
    as _rref_exact's is."""
    from _sagebrush_lib import linalg
    from _sagebrush_lib._engine import call
    text = sum(len(r) * ((_intbits(r) * 78 >> 8) + 3) for r in A if r)
    ch.take(text)
    r = call("mat_rref", m=linalg._enc(A), wire="csv")
    ch.give(text)
    piv = [int(c) for c in r["pivots"]]
    den, body = int(r["den"]), r["rows"]
    res = len(piv) * n * (_SLOT + _FRAC + (den.bit_length() + 7) // 8) + 2 * len(body)
    ch.take(res)
    out = []
    used = 0
    for row in linalg._dec(body):
        d = {j: _Fr(x, den) for j, x in enumerate(row) if x}
        used += _row_bytes(d)
        out.append(d)
    del body, r
    if len(out) != len(piv):
        raise ArithmeticError("internal error: engine echelon form of rank %d with %d pivots" % (len(out), len(piv)))
    _settle_bytes(ch, res, used)
    return piv, out


def _primitive(v):
    g = _gcd(*v)
    return [x // g for x in v] if g > 1 else v


def _echelon(rows, n):
    """The reduced echelon basis (nonzero rows) of the span of rows."""
    piv, A = _rref_int(rows, n)
    _charge().take(len(piv) * n * _SLOT)
    return [[A[i].get(j, _Fr(0)) for j in range(n)] for i in range(len(piv))], piv


def _kernel(M, n):
    """An echelon basis of {v : v M = 0} for the square matrix M (rows)."""
    # v M = 0  <=>  M^T v^T = 0: the right kernel of the transpose
    ch = _charge()
    ch.take(n * n * _SLOT)
    Mt = [[M[i][j] for i in range(n)] for j in range(n)]
    piv, A = _rref_int(Mt, n)
    free = [j for j in range(n) if j not in set(piv)]
    ab = max((_maxbits(r) for r in A), default=0)
    basis = []
    for f in free:
        res = _reserve(ch, n, ab)
        v = [_Fr(0)] * n
        v[f] = _Fr(1)
        for i, p in enumerate(piv):
            v[p] = -A[i].get(f, _Fr(0))
        _settle(ch, res, v)
        basis.append(v)
    return _echelon(basis, n)[0] if basis else []


def _mat_mul(A, B):
    return _qq_product(A, B)


def _scaled(rows, ch):
    """Rows of rationals as integer rows over one denominator each, each
    reserved before it is made: (integer rows, denominators, numerator
    bits, bytes reserved)."""
    from math import lcm
    out, dens, bits, held = [], [], [], 0
    for r in rows:
        d = lcm(1, *map(_den, r))
        held += _reserve(ch, len(r), _maxbits(r) + d.bit_length(), False)
        v = [x.numerator * (d // x.denominator) if type(x) is _Fr else int(_Fr(x) * d) for x in r]
        out.append(v)
        dens.append(d)
        bits.append(_intbits(v) if v else 0)
    return out, dens, bits, held


def _engine_mul(A, B, ch, bits):
    """The product of integer matrices by the engine, as integer rows. The
    request and the reply's text (bits[i]: a bound on the bits of row i's
    entries) are charged before the call, at a decimal digit per 3.3 bits
    and a separator, and let go once the reply is parsed."""
    from _sagebrush_lib import linalg
    from _sagebrush_lib._engine import call
    m = len(B[0]) if B else 0
    text = sum(len(r) * ((_intbits(r) * 78 >> 8) + 3) for M in (A, B) for r in M if r)
    text += sum(m * ((b * 78 >> 8) + 3) for b in bits)
    ch.take(text)
    out = linalg._dec(call("mat_mul", a=linalg._enc(A), b=linalg._enc(B), wire="csv"))
    ch.give(text)
    return out


# (the multiply-adds below which a product stays in Python)
_SMALL_PRODUCT = 512


def _qq_product(A, B, cols=None):
    """The exact product A B of rational matrices (rows), or of A and the
    columns cols of B, as rows of Fractions, by one integer product in the
    engine: row i of A times D_i and B times E are integral, so entry
    (i, j) is an integer over D_i E, of at most the bits of row i's
    largest scaled entry plus B's plus those of the inner dimension. Each
    integer copy is reserved before it is made, and the result's rows,
    from those bounds, before the product is formed; then settled."""
    ch = _charge()
    if not A:
        return []
    k = len(B)
    m = (len(B[0]) if B else 0) if cols is None else len(cols)
    if not k or not m:
        _reserve(ch, len(A) * m, 1)
        return [[_Fr(0)] * m for _ in A]
    if len(A) * k * m <= _SMALL_PRODUCT:
        # (below an engine call's overhead: row by row, as Fractions)
        cols = range(m) if cols is None else cols
        bmax = [_maxbits(r) for r in B]
        out = []
        for r in A:
            terms = [(_bits(a), bmax[t]) for t, a in enumerate(r) if a]
            res = _reserve(ch, m, _sum_bits(terms, len(terms)))
            row = [sum((a * B[t][j] for t, a in enumerate(r) if a), _Fr(0)) for j in cols]
            _settle(ch, res, row)
            out.append(row)
        return out
    from math import lcm
    held = 0
    if cols is not None:
        held = k * (m + 2) * _SLOT
        ch.take(held)
        B = [[r[j] for j in cols] for r in B]
    E = 1
    for r in B:
        E = lcm(E, *map(_den, r))
    held += _reserve(ch, k * m, max(map(_maxbits, B)) + E.bit_length(), False)
    Bi = [[x.numerator * (E // x.denominator) if type(x) is _Fr else int(_Fr(x) * E) for x in r] for r in B]
    Ai, D, abits, more = _scaled(A, ch)
    held += more
    bb = max(_intbits(r) for r in Bi)
    wbits = [a + bb + k.bit_length() for a in abits]
    res = sum(_reserve(ch, m, w + d.bit_length() + E.bit_length()) for w, d in zip(wbits, D))
    W = _engine_mul(Ai, Bi, ch, wbits)
    del Ai, Bi
    out, used = [], 0
    for w, d in zip(W, D):
        q = d * E
        row = [_Fr(x, q) for x in w]
        used += _row_bytes(row)
        out.append(row)
    del W
    _settle_bytes(ch, res, used)
    ch.give(held)
    return out


def _poly_at(coeffs, M):
    """A nonzero rational multiple of sum c_i M^i (coeffs constant first)
    for the square matrix M, as integer rows (Horner on the matrix scaled
    to integers, the products in the engine): only its kernel and image
    are used.  Each step's rows are reserved before they are computed,
    from the bits of the operands, and settled; the previous step's matrix
    is let go."""
    n = len(M)
    from math import lcm
    ch = _charge()
    den = 1
    for r in M:
        den = lcm(den, *map(_den, r))
    A = []
    for r in M:
        res = _reserve(ch, n, _maxbits(r) + den.bit_length(), frac=False)
        row = [x.numerator * (den // x.denominator) if type(x) is _Fr else int(_Fr(x) * den) for x in r]
        _settle_bytes(ch, res, _int_row_bytes(row))
        A.append(row)
    cden = 1
    for c in coeffs:
        cden = lcm(cden, _Fr(c).denominator)
    c = [int(_Fr(x) * cden) for x in coeffs]
    deg = len(c) - 1
    ab = max((_intbits(r) for r in A if r), default=0) + n.bit_length() + 1
    # den^deg e(M) = sum c_i A^i den^(deg - i)
    res = _reserve(ch, n * n, abs(c[deg]).bit_length(), frac=False)
    R = [[c[deg] if i == j else 0 for j in range(n)] for i in range(n)]
    held = res
    for i in range(deg - 1, -1, -1):
        rb = max((_intbits(r) for r in R if r), default=0)
        # (every row of the product reserved before the engine forms it)
        res = _reserve(ch, n * n, rb + ab, frac=False)
        new = _engine_mul(R, A, ch, [rb + ab] * n)
        size = sum(map(_int_row_bytes, new))
        _settle_bytes(ch, res, size)
        # (the previous step's matrix is let go)
        ch.give(held)
        R, held = new, size
        # (the diagonal term, its bits reserved before it is formed)
        sb = abs(c[i]).bit_length() + (deg - i) * den.bit_length()
        ch.take(n * ((sb + rb + ab) // 8 + 16))
        s = c[i] * den ** (deg - i)
        for j in range(n):
            R[j][j] += s
    return R


def _restrict(B, M):
    """The matrix of M (acting on the right) on the subspace with echelon
    basis B (rows): rows of coordinates of b M in B."""
    if not B:
        return []
    n = len(B[0])
    piv = _reduced_pivots(B)
    if piv is None:
        _, piv = _echelon(B, n)
    # in an echelon basis, the coordinate on row i is b M's entry at its
    # pivot: only those columns of M are needed
    return _qq_product(B, M, piv)


def _reduced_pivots(B):
    """The pivot columns of B when its rows are already in reduced echelon
    form (else None): the leading columns, strictly increasing, with a 1
    there and zeros above and below."""
    piv = []
    for r in B:
        j = next((j for j, x in enumerate(r) if x), None)
        if j is None or (piv and j <= piv[-1]) or r[j] != 1:
            return None
        piv.append(j)
    for i, j in enumerate(piv):
        if any(B[h][j] for h in range(len(B)) if h != i):
            return None
    return piv


# ---- degeneracy maps and the new subspace

def _xgcd(a, b):
    if b == 0:
        return (a, 1, 0) if a >= 0 else (-a, -1, 0)
    g, x, y = _xgcd(b, a % b)
    return g, y, x - (a // b) * y


def _lift(c, d, N):
    """A matrix [a, b; c', d'] in SL(2, Z) whose bottom row is (c, d) mod N."""
    c, d = int(c), int(d)
    if N == 1:
        c, d = 0, 1
    while _gcd(c, d) != 1:
        d += N
    g, x, y = _xgcd(d, c)  # x d + y c = 1 -> a = x, b = -y
    return (x, -y, c, d)


def _poly_left(i, w, m):
    """X^i Y^(w-i) under the left action of m = [a, b; c, d]:
    P(adj(m) (X, Y)), as {power of X: coefficient}."""
    a, b, c, d = m
    # adj(m) (X, Y) = (d X - b Y, -c X + a Y)
    out = {}
    for s in range(i + 1):
        cs = _comb(i, s) * d ** s * (-b) ** (i - s)
        if not cs:
            continue
        for t in range(w - i + 1):
            v = cs * _comb(w - i, t) * (-c) ** t * a ** (w - i - t)
            if v:
                out[s + t] = out.get(s + t, 0) + v
    return out


def _convergent_matrices(p, q):
    """The matrices g_j in SL(2, Z) with {oo, p/q} = sum_j g_j {0, oo}
    (the convergents of p/q; q > 0, gcd(p, q) = 1)."""
    out = []
    pm2, qm2, pm1, qm1 = 0, 1, 1, 0
    a, b = p, q
    j = 0
    while True:
        n = a // b
        pj, qj = n * pm1 + pm2, n * qm1 + qm2
        s = -1 if j % 2 == 0 else 1  # (-1)^(j-1)
        out.append((s * pj, pm1, s * qj, qm1))
        pm2, qm2, pm1, qm1 = pm1, qm1, pj, qj
        a, b = b, a - n * b
        j += 1
        if b == 0:
            break
    return out


def _symbols_of(target, Q, x):
    """Q {oo, x} (x a Fraction, or None for oo) as Manin symbols of the
    space target: {symbol index: coefficient}."""
    w = target.k - 2
    out = {}
    if x is None:
        return out
    mats = _convergent_matrices(x.numerator, x.denominator)
    for g in mats:
        # g_j (R {0, oo}) with R = g_j^-1 . Q: R(X, Y) = Q(g_j (X, Y))
        a, b, c, d = g
        for e, v in Q.items():
            for s in range(e + 1):
                cs = _comb(e, s) * a ** s * b ** (e - s)
                if not cs:
                    continue
                for t in range(w - e + 1):
                    u = v * cs * _comb(w - e, t) * c ** t * d ** (w - e - t)
                    if u:
                        key = (s + t) * target._np + target._pidx[target._norm(c, d)]
                        if key not in out:
                            _charge().take(_SLOT + _INT + 64)
                        out[key] = out.get(key, 0) + u
    return out


def _degeneracy_rows(src, target, t):
    """The degeneracy map alpha_t from src (level N) to target (level M,
    t M | N) on src's basis: rows of target coordinates.  Only its kernel is
    used, so its normalization does not matter."""
    w = src.k - 2
    rows = []
    for i, (c, d) in src.basis:
        a, b, cc, dd = _lift(c, d, src.N)
        m = (t * a, t * b, cc, dd)  # [t, 0; 0, 1] g
        Q = _poly_left(i, w, m)
        rows.append(target.coordinates(_path_symbols(target, Q, (t*a, cc), (t*b, dd))))
    return rows


def _path_symbols(sp, Q, end, start):
    """Manin coordinates before reduction for Q {start, end}."""
    def path(pair):
        a, b = pair
        return _symbols_of(sp, Q, _Fr(a, b) if b else None)

    vec = path(end)
    for key, v in path(start).items():
        vec[key] = vec.get(key, 0) - v
    return {key: v for key, v in vec.items() if v}


def _old_rows(sp, low):
    """Transfer from M to N and its Fricke translate. Each lift of a
    projective point contributes the same monomial. W_N exchanges the
    two degeneracy images, up to W_M on the source and a scalar."""
    if not low.basis:
        return []
    ch = _charge()
    ch.take((sp._np + low._np) * (4*_SLOT + 2*_INT))
    lifts = {}
    for j, point in enumerate(sp.syms[:sp._np]):
        lifts.setdefault(low._norm(*point[1]), []).append(j)
    rows = []
    w = sp.k - 2
    for i, point in low.basis:
        fiber = lifts[point]
        rows.append(sp.coordinates({i*sp._np + j: 1 for j in fiber}))
        vec = {}
        # W_N g and its endpoint convergents have O(log N) bits.
        # Reserve temporary storage for the two paths of one lift.
        bits = 2 * sp.N.bit_length() + 2
        scratch = _reserve(ch, 4 * bits * (w + 1), 2 * (bits + 1) * (w + 1), False)
        for j in fiber:
            a, b, c, d = _lift(*sp.syms[j][1], sp.N)
            # W_N g = [-c,-d; Na,Nb].
            Q = _poly_left(i, w, (-c, -d, sp.N*a, sp.N*b))
            for key, v in _path_symbols(sp, Q, (-c, sp.N*a), (-d, sp.N*b)).items():
                vec[key] = vec.get(key, 0) + v
        rows.append(sp.coordinates(vec))
        ch.give(scratch)
    return rows


def _new_everywhere(new_at, N):
    """Whether new_at records newness at every prime dividing N."""
    return all(new_at % q == 0 for q, _ in _factor(N))


def _lower_primes(N, p):
    if p is None:
        return [q for q, _ in _factor(N)]
    from sage_all import ZZ
    p = int(ZZ(p))
    if N % p:
        raise ValueError("p must divide the level")
    if p < 0:
        raise ArithmeticError("negative lower level")
    return [p]


def _cuspidal_vectors(sp, want, new=False):
    """Echelon basis of the kernel of the boundary on plus symbols.
    Optionally impose both degeneracy maps at each prime as well.

    For g = [a,b;c,d], the cusp a/c has invariants h = gcd(c,N)
    and a(c/h) mod gcd(h,N/h), up to sign on the plus space. Since
    ad-bc = 1 we can use 1/d for a there. Swap c,d for the other
    endpoint. Only the value of the monomial at the endpoint survives
    in the coinvariants, i.e. its X^w or Y^w coefficient.
    """
    ch = _charge()
    n, N, w = sp.dimension(), sp.N, sp.k - 2
    ch.take(n * (12 * _SLOT + 6 * _INT + 2 * _FRAC))

    def cusp(c, d):
        h = _gcd(c, N)
        m = _gcd(h, N // h)
        x = (c // h * pow(d, -1, m)) % m if m > 1 else 0
        return h, min(x, m-x)

    # Pivot from the right so the free columns are precisely the leading
    # ones of the kernel. Keep vectors sparse for the Hecke action.
    boundary = {}
    one = _Fr(1)
    for j, (i, (c, d)) in enumerate(reversed(sp.basis)):
        if i == w:
            boundary.setdefault(cusp(c, d), {})[j] = one
        if i == 0:
            row = boundary.setdefault(cusp(d, c), {})
            if j in row:
                del row[j]
            else:
                row[j] = -one
    equations = list(boundary.values())
    if new:
        # Only the kernels matter. Omit the lower levels with no
        # cuspidal symbols, since degeneracy maps preserve cuspidality.
        for p, _ in _factor(N):
            if not Gamma0(N // p).dimension_cusp_forms(sp.k):
                continue
            low = Space(N // p, sp.k, 1, sagemath_basis=True)
            for t in (1, p):
                ch.take((n + 2) * low.dimension() * _SLOT)
                cols = [{} for _ in low.basis]
                for j, image in enumerate(_degeneracy_rows(sp, low, t)):
                    for l, a in enumerate(image):
                        if a:
                            cols[l][n-1-j] = a
                equations.extend(cols)
    piv, eq = _rref(equations, n)
    if n - len(piv) != want:
        raise ArithmeticError("unexpected dimension of the cuspidal symbols")
    ch.take(n * 3 * _SLOT)
    free = set(range(n)).difference(piv)
    out = []
    for j in reversed(range(n)):
        if j in free:
            v = {n-1-j: one}
            for p, r in zip(piv, eq):
                if j in r:
                    ch.take(_SLOT + _nbytes(r[j]))
                    v[n-1-p] = -r[j]
            out.append(v)
    return out


def _merel_images(sp, vector, prec):
    """The coordinates of T_n e for 1 <= n < prec, one vector e.
    Write a=b+u, d=c+v. Merel's determinant is uv+bv+cu, so enumerate
    all the matrices together, visiting each exactly once.
    """
    ch = _charge()
    N, w = sp.N, sp.k - 2
    # Clear the vector's denominators once. At most prec^4 matrices,
    # each monomial image bounded by (2 prec)^w in absolute value.
    bits = sum(_bits(a) for a in vector.values()) + 1
    _reserve(ch, len(vector)+1, 2*bits, False)
    den = 1
    for a in vector.values():
        den = _lcm(den, a.denominator)
    bits += (w+4)*(2*prec).bit_length() + len(vector).bit_length()
    _reserve(ch, prec*(len(sp.syms)+2) + 2*(w+1), bits, False)
    images = [{} for _ in range(prec)]
    if not w:
        # For each first coordinate r choose a unit taking r to
        # g=gcd(r,N), then look up the normalized second coordinate.
        # The table has one row per divisor, not per residue.
        _reserve(ch, N*(len(_divisors(N))+3), N.bit_length()+2, False)
        table, index, unit = {}, [], []
        for r in range(N):
            g = _gcd(r, N)
            m = N // g
            if g not in table:
                table[g] = [sp._pidx[sp._norm(r, t)] if _gcd(g, t) == 1 else None
                            for t in range(N)]
            z = pow(r//g, -1, m) if m > 1 else 1
            while _gcd(z, N) != 1:
                z += m
            index.append(table[g])
            unit.append(z)
    for j, coeff in vector.items():
        scale = int(coeff * den)
        i, (x, y) = sp.basis[j]
        for u in range(1, prec):
            for v in range(1, (prec-1)//u + 1):
                for b in range((prec-1-u*v)//v + 1):
                    a = u+b
                    c = 0
                    for n in range(a*v, prec, u):
                        row = images[n]
                        if not w:
                            r = (x*a + y*c) % N
                            s = index[r][(x*b + y*(c+v))*unit[r] % N]
                            if s is not None:
                                row[s] = row.get(s, 0) + scale
                        else:
                            for s, z in sp._act(i, x, y, (a, b, c, c+v)).items():
                                row[s] = row.get(s, 0) + scale*z
                        c += 1
    return [sp.coordinates(images[n]) for n in range(1, prec)]


def _symbol_basis(N, k, prec, dim, new):
    """Stein's Hecke pairing on the plus new cuspidal symbols. A
    functional psi gives the form with coefficients psi(T_n e). Test
    generation over QQ beyond the Sturm bound. A single symbol often
    suffices. Try a linear combination too before reverting to traces.
    """
    from _sage_modular import _cusp_echelon
    ch = _charge()
    # (Sage's choice of Manin symbols keeps the cuspidal vectors short,
    # which the Hecke images below depend on; the forms do not depend on it)
    sp = Space(N, k, 1, sagemath_basis=True)
    vectors = _cuspidal_vectors(sp, dim, new)
    # Prefer a short vector away from the endpoints of the Manin list.
    first = min(vectors, key=lambda v: (len(v), abs(2*min(v)-sp.dimension())))
    for retry in (False, True):
        e = first
        if retry:
            e = {}
            for j, v in enumerate(vectors):
                for i, x in v.items():
                    _reserve(ch, 1, 2*(_bits(e.get(i, 0)) + _bits(x) + (j+1).bit_length()+1))
                    e[i] = e.get(i, 0) + (j+1)*x
        start = ch.used
        cols = _merel_images(sp, e, prec)
        # The pivot coordinates restrict to a dual basis.
        ch.take(dim * (prec+1) * _SLOT)
        rows = [[0] + [c[j] for c in cols] for j in map(min, vectors)]
        basis = _cusp_echelon(rows)
        if len(basis) == dim:
            return basis
        del rows, cols, basis
        ch.give(ch.used - start)
    return None


def _left_kernel(rows, ncols):
    """An echelon basis of {v : v A = 0}, A given by its rows."""
    n = len(rows)
    if not ncols:
        return _echelon([[_Fr(int(i == j)) for j in range(n)] for i in range(n)], n)[0] if n else []
    ch = _charge()
    cols = []
    for j in range(ncols):
        ch.take(_SLOT * sum(1 for i in range(n) if rows[i][j]))
        cols.append({i: rows[i][j] for i in range(n) if rows[i][j]})
    piv, A = _rref(cols, n)
    pset = set(piv)
    ab = max((_maxbits(r) for r in A), default=0)
    basis = []
    for f in range(n):
        if f in pset:
            continue
        res = _reserve(ch, n, ab)
        v = [_Fr(0)] * n
        v[f] = _Fr(1)
        for r, p in enumerate(piv):
            v[p] = -A[r].get(f, _Fr(0))
        _settle(ch, res, v)
        basis.append(v)
    return _echelon(basis, n)[0] if basis else []


def _intersect(B1, B2, n):
    """An echelon basis of the intersection of the row spaces of B1 and B2."""
    if not B1 or not B2:
        return []
    ch = _charge()
    # v = x B1 = y B2  <=>  (x, y) [B1; -B2] = 0
    ch.take(sum(_row_bytes(r) for r in B2) + len(B1) * n * _SLOT)
    rows = [list(r) for r in B1] + [[-x for x in r] for r in B2]
    K = _left_kernel(rows, n)
    b1max = [_maxbits(r) for r in B1]
    vecs = []
    for k in K:
        terms = [(_bits(k[i]), b1max[i]) for i in range(len(B1)) if k[i]]
        res = _reserve(ch, n, _sum_bits(terms, len(terms)))
        v = [sum((k[i] * B1[i][j] for i in range(len(B1)) if k[i]), _Fr(0)) for j in range(n)]
        _settle(ch, res, v)
        vecs.append(v)
    return _echelon([v for v in vecs if any(v)], n)[0] if vecs else []


# ---- the Sage-mode surface loaded on first use (lib/_sage_modular.py's
# Gamma0 and ModularSymbols resolve these names here; Cusp is built here)

from _sage_modular import (Gamma0, ModularSymbols, _factor, _gamma0_index, _divisors, _hecke_index, _phi,
                           _positive_level)

class _Cusp:
    """A cusp a/b of P^1(Q): b = 0 for Infinity.

    EXAMPLES::

        sage: Gamma0(12).cusps()
        [0, 1/6, 1/4, 1/3, 1/2, Infinity]
        sage: Gamma0(12).cusps()[0].parent()
        Set P^1(QQ) of all cusps
    """

    def __init__(self, a, b=None):
        if b is None:
            if isinstance(a, _Cusp):
                a, b = a._a, a._b
            elif str(a) in ("Infinity", "+Infinity"):
                a, b = 1, 0
            else:
                q = _Fr(str(a)) if not isinstance(a, int) else _Fr(a)
                a, b = q.numerator, q.denominator
        a, b = int(a), int(b)
        if b == 0:
            if a == 0:
                raise TypeError("unable to convert (0, 0) to a cusp")
            a = 1
        else:
            g = _gcd(a, b)
            a, b = a // g, b // g
            if b < 0:
                a, b = -a, -b
        self._a, self._b = a, b

    def numerator(self):
        """The numerator (1 for Infinity)."""
        from sage_all import Integer
        return Integer(self._a)

    def denominator(self):
        """The denominator (0 for Infinity)."""
        from sage_all import Integer
        return Integer(self._b)

    def is_infinity(self):
        """Whether the cusp is Infinity."""
        return self._b == 0

    def parent(self):
        return _CuspsSet()

    def __eq__(self, other):
        try:
            o = other if isinstance(other, _Cusp) else _Cusp(other)
        except (TypeError, ValueError, ZeroDivisionError):
            return False
        return (self._a, self._b) == (o._a, o._b)

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash((self._a, self._b))

    def __repr__(self):
        if self._b == 0:
            return "Infinity"
        if self._b == 1:
            return str(self._a)
        return "%d/%d" % (self._a, self._b)


class _CuspsSet:
    def __repr__(self):
        return "Set P^1(QQ) of all cusps"


class _ManinSymbol:
    """A Manin symbol [X^i Y^(k-2-i), (c, d)], printed as Sage prints it."""

    def __init__(self, i, c, d, k, frozen=False):
        self.i, self.u, self.v, self._k = i, c, d, k
        # (the symbols of a space's cached basis are frozen, so changing one
        # cannot change the space; manin_symbols_basis() hands out fresh,
        # mutable copies, as Sage does)
        self.__dict__["_frozen"] = frozen

    def __setattr__(self, name, value):
        if self.__dict__.get("_frozen"):
            raise AttributeError("the symbols of a space's basis are immutable; use manin_symbols_basis() for copies")
        object.__setattr__(self, name, value)

    def __repr__(self):
        if self._k == 2:
            return "(%d,%d)" % (self.u, self.v)
        j = self._k - 2 - self.i
        mono = [m for m in (("X^%d" % self.i if self.i > 1 else "X" if self.i == 1 else ""),
                            ("Y^%d" % j if j > 1 else "Y" if j == 1 else "")) if m]
        return "[%s,(%d,%d)]" % ("*".join(mono) or "1", self.u, self.v)

    def __eq__(self, o):
        return isinstance(o, _ManinSymbol) and (self.i, self.u, self.v, self._k) == (o.i, o.u, o.v, o._k)

    def __hash__(self):
        return hash((self.i, self.u, self.v, self._k))


class _ManinSymbols:
    """All Manin generators before imposing relations, in projective-line order."""

    def __init__(self, N, k):
        self._N, self._k = N, k
        _Charge("The Manin generators").take(Space._tables(N, k, True))
        self._pts, self._norm = _p1(N)

    def level(self):
        return self._N

    def weight(self):
        return self._k

    def __len__(self):
        return (self._k - 1) * len(self._pts)

    def __getitem__(self, j):
        if isinstance(j, slice):
            return [self[t] for t in range(*j.indices(len(self)))]
        if j < 0:
            j += len(self)
        if not 0 <= j < len(self):
            raise IndexError("Manin symbol index out of range")
        i, t = divmod(j, len(self._pts))
        return _ManinSymbol(i, *self._pts[t], self._k)

    def list(self):
        return list(self)

    def index(self, x):
        i, c, d = x[0], x[1], x[2]
        if not 0 <= i < self._k - 1 or _gcd(_gcd(c, d), self._N) != 1:
            return -1
        return i * len(self._pts) + self._pts.index(self._norm(int(c), int(d)))

    def symbol_list(self):
        return [(i, c, d) for i in range(self._k - 1) for c, d in self._pts]

    def __repr__(self):
        return "Manin Symbol List of weight %d for Gamma0(%d)" % (self._k, self._N)


class _SymbolElement:
    """A path reduced to the ambient Manin basis."""

    def __init__(self, M, row):
        from sage_all import QQ, Rational, vector
        self._M = M
        self._v = vector(QQ, [Rational._from_coprime_ints(x.numerator, x.denominator) for x in row])

    def parent(self):
        return self._M

    ambient_module = parent

    def list(self):
        return list(self._v)

    def element(self):
        return self._v

    def is_zero(self):
        return not any(self._v)

    def __eq__(self, other):
        if isinstance(other, _SymbolElement):
            return self._M == other._M and self._v == other._v
        return other == 0 and self.is_zero()

    def __repr__(self):
        terms = []
        for a, sym in zip(self._v, self._M.basis()):
            if a:
                sign = (" - " if terms else "-") if a < 0 else (" + " if terms else "")
                terms.append(sign + ("" if abs(a) == 1 else "%s*" % abs(a)) + repr(sym))
        return "".join(terms) or "0"


class _BoundarySpace:
    """The boundary symbols (cusps) of a space. Its rank is that of the
    whole boundary, whether or not the cusps were computed yet."""

    def __init__(self, M):
        self._M = M

    def __eq__(self, other):
        # The sign affects the rank, but is not part of the comparison.
        return (isinstance(other, _BoundarySpace) and self.group() == other.group()
                and self.weight() == other.weight() and self.base_ring() == other.base_ring())

    def __ne__(self, other):
        return not self == other

    # Keep recently used parents alive between independent expressions,
    # including those visited during descent. The weak parent lookup still
    # finds live spaces after eviction from this part of the cache.
    _recent = {}

    def _discover(self):
        # (now only keeps the parent alive: the rank does not depend on it)
        M = self._M
        recent = self._recent
        if not M._use_cache or M in recent:
            return
        import _capacity
        recent[M] = None
        budget = _capacity.heap_figure() // _SHARE // 2
        for A in reversed(list(recent)):
            sp = getattr(A, "_space", None)
            budget -= (32 + len(getattr(A, "_hecke_ops", {}))) * _SLOT
            budget -= sum(_row_bytes(r) for rows in A._polys.values() for r in rows)
            if sp is not None:
                budget -= sp.held()
            if budget < 0:
                del recent[A]

    def group(self):
        return Gamma0(self.level())

    def level(self):
        return self._M.level()

    def weight(self):
        return self._M.weight()

    def sign(self):
        return self._M.sign()

    def base_ring(self):
        return self._M.base_ring()

    def dimension(self):
        # Sage 10.10 reports only the cusps met so far, so a fresh space
        # has rank 0 there. Here the rank is always that of the full space:
        # the image of the boundary map has dimension dim M - dim S, and in
        # weight two the plus part also has the degree relation. (At level
        # one in weight two the symbols are zero, but the cusp is not: rank 1.)
        cusp = (1 if self.sign() else 2) * self.group().dimension_cusp_forms(self.weight())
        return self._M.dimension() - cusp + int(self.weight() == 2 and self.sign() != -1)

    rank = dimension

    def __repr__(self):
        return "Space of Boundary Modular Symbols for %s of weight %d over %s" % (
            self.group(), self.weight(), self.base_ring())


class _Star:
    """Complex conjugation induced by diag(-1, 1) on Manin symbols."""

    def __init__(self, M):
        self._M = M
        A = M.ambient()
        sp = A._exact()
        B = None if A is M else M._B
        with sp.work("Star involution", live=[sum(_row_bytes(r) for r in B or ())]) as ch:
            if M.sign():
                d = M.dimension()
                _reserve(ch, d*d, 1)
                rows = [[_Fr(M.sign() if i == j else 0) for j in range(d)] for i in range(d)]
            else:
                rows = [sp.coordinates(sp._act(i, c, d, (-1, 0, 0, 1))) for i, (c, d) in sp.basis]
                if B is not None:
                    rows = _restrict(B, rows)
            self._matrix = _qq_matrix(rows)
            self._matrix.set_immutable()

    def __call__(self, x):
        from _sage_modular import _qfrac
        if not isinstance(x, _SymbolElement) or x.parent() != self._M:
            raise TypeError("expected a symbol in the domain of the involution")
        return _SymbolElement(self._M, [_qfrac(a) for a in x.element() * self._matrix])

    def domain(self):
        return self._M

    codomain = domain

    def image(self):
        """Star is invertible. Its image is the full domain in ambient coordinates."""
        M = self._M
        A = M.ambient()
        B = M._B if M is not A else _ambient_basis(A._exact())
        return _ModularSymbolsSubspace(A, B, "image")

    def matrix(self):
        return self._matrix

    def charpoly(self, var="x"):
        return self._matrix.charpoly(var)

    characteristic_polynomial = charpoly

    def __repr__(self):
        M = self._M
        name = " Star involution on %s" % M if M is M.ambient() else ""
        short = " ".join(str(M).split()[:10]) + " ..."
        return "Hecke module morphism%s defined by the matrix\n%s\nDomain: %s\nCodomain: %s" % (
            name, self._matrix, short, short)


class _Decomposition(list):
    # (printed as a column, shown as a list at the prompt, as Sage's
    # sequences: sage_all._pretty_sequences)
    _display_as_list = True

    def __repr__(self):
        return "[\n" + ",\n".join(map(repr, self)) + "\n]"


def _factor_key(D):
    # Smaller factors first. Within a level and sign compare Hecke traces.
    # Sage 10.10 orders blocks of equal dimension by its own computation:
    # its sweep rows fit no key of dimension, level, sign and Hecke
    # eigenvalues (at level 20, weight 6 the T_3 roots of its dimension
    # two blocks come in the order -26, 24, -12, 6). The blocks agree; only
    # their positions can differ.
    return D.dimension(), -D.level(), D.sign(), -D.hecke_polynomial(2).list()[-2]


def _ambient_basis(sp):
    d = sp.dimension()
    with sp.work("The ambient basis") as ch:
        _reserve(ch, d*d, 1)
        return [[_Fr(int(i == j)) for j in range(d)] for i in range(d)]


def _solve_left(O, w):
    """The x with x O = w, for rows O of full rank, or None."""
    r, d = len(O), len(w)
    _charge().take(d * (r + 1) * (_SLOT + _FRAC))
    rows = [[O[i][j] for i in range(r)] + [w[j]] for j in range(d)]
    for c in range(r):
        pr = next((i for i in range(c, d) if rows[i][c]), None)
        if pr is None:
            return None
        rows[c], rows[pr] = rows[pr], rows[c]
        inv = 1 / rows[c][c]
        rows[c] = [a * inv for a in rows[c]]
        for i in range(d):
            if i != c and rows[i][c]:
                f = rows[i][c]
                rows[i] = [a - f * b for a, b in zip(rows[i], rows[c])]
    if any(rows[i][r] for i in range(r, d)):
        return None
    return [rows[i][r] for i in range(r)]


class _Prim:
    """A primitive element t of the algebra generated so far on a block:
    a matrix in block coordinates whose minimal polynomial is irreducible
    of degree r, with Q[t] equal to that algebra (a field K). The block
    is a K-vector space of dimension len(t) / r."""

    def __init__(self, t, r):
        self.t, self.r = t, r
        self._orbits = None

    def orbits(self):
        # K-module generators v_j with their orbits v_j, v_j t, ...,
        # v_j t^(r-1). K v is simple, so a vector outside the span so far
        # adds r dimensions.
        if self._orbits is None:
            d, span, orbits = len(self.t), [], []
            ch = _charge()
            for i in range(d):
                if len(span) == d:
                    break
                orb = [[_Fr(int(j == i)) for j in range(d)]]
                for _ in range(self.r - 1):
                    orb.append(_mat_mul([orb[-1]], self.t)[0])
                ch.take(sum(_row_bytes(x) for x in orb))
                grown = _echelon(span + orb, d)[0]
                if len(grown) > len(span):
                    span = grown
                    orbits.append(orb)
            if len(span) != d:
                raise ArithmeticError("internal error: the Hecke algebra is not a field on a block")
            self._orbits = orbits
        return self._orbits

    def contains(self, H):
        """Whether H, which commutes with t, lies in Q[t]. Write v_1 H in
        the basis v_1 t^i, giving the only candidate P with H = P(t), and
        check v_j H = v_j P(t) on the other generators: H - P(t) commutes
        with t, so vanishing on generators means vanishing on the block."""
        orbits = self.orbits()
        x = _solve_left(orbits[0], _mat_mul([orbits[0][0]], H)[0])
        if x is None:
            return False
        for orb in orbits[1:]:
            w = _mat_mul([orb[0]], H)[0]
            if any(sum((c * o[j] for c, o in zip(x, orb)), _Fr(0)) != w[j] for j in range(len(w))):
                return False
        return True


def _primary_parts(X):
    """The primary components of a semisimple X (block coordinates): a list
    of (K, degree of the irreducible factor), K an echelon basis of the
    kernel of g(X), or the degree alone when X is primary."""
    factors = list(_qq_matrix(X).charpoly().factor())
    if len(factors) == 1:
        return None, factors[0][0].degree()
    parts = []
    for g, e in factors:
        K = _kernel(_poly_at([_Fr(str(x)) for x in g.list()], X), len(X))
        if len(K) != g.degree() * e:
            raise ArithmeticError("incomplete Hecke eigenspace")
        parts.append((K, g.degree()))
    return parts, None


def _refine(B, prim, H, d):
    """Refine a block (rows B, in ambient coordinates of dimension d) with
    a primitive element prim for the operators applied so far (or None)
    by one more operator H in block coordinates. Returns blocks with
    primitive elements of the enlarged algebra.

    If H is in Q[t] nothing changes. Otherwise Q[t, H] is a product of
    fields, and t + c H is a primitive element of it for all but finitely
    many c. Its primary parts are the blocks of the enlarged algebra.
    A single part is a field when both t and H lie in Q[t + c H].
    """
    out, todo = [], [(B, prim, H)]
    while todo:
        B, prim, H = todo.pop()
        if len(B) == 1:
            out.append((B, _Prim(H, 1)))
            continue
        if prim is not None and prim.contains(H):
            out.append((B, prim))
            continue
        c = 0 if prim is None else 1
        while True:
            X = H if prim is None else [[a + c * b for a, b in zip(r1, r2)] for r1, r2 in zip(prim.t, H)]
            parts, r = _primary_parts(X)
            if parts is None:
                P = _Prim(X, r)
                if prim is None or (P.contains(prim.t) and P.contains(H)):
                    out.append((B, P))
                    break
                c += 1
                continue
            for K, r in parts:
                # Both bases are echelon, so their product is too.
                child = K if len(B) == d else _mat_mul(K, B)
                if prim is None:
                    out.append((child, _Prim(_restrict(K, X), r)))
                else:
                    todo.append((child, _Prim(_restrict(K, prim.t), prim.r), _restrict(K, H)))
            break
    return out


def _unfinished(block):
    B, prim, _ = block
    return len(B) > 1 and (prim is None or prim.r < len(B))


def _split_blocks(A, blocks, p, stop):
    """Apply T_q for the primes q from p to stop not dividing the level to
    the unfinished blocks [B, prim, last prime applied]. A finished block
    has an irreducible primitive element of full degree: every further
    operator commutes with it, so lies in Q[t], and cannot split it."""
    from sage_all import is_prime
    sp = A._exact()
    d = sp.dimension()
    q = p
    # (as Sage 10.10: each q <= stop applies the first prime >= q prime
    # to the level, even past stop)
    while q <= stop and any(_unfinished(b) for b in blocks):
        while A.level() % q == 0 or not is_prime(q):
            q += 1
        T = sp.hecke_matrix(q)
        refined = []
        with sp.work("Hecke decomposition", pin=(q,),
                     live=[sum(_row_bytes(r) for B, _, _ in blocks for r in B)]):
            for blk in blocks:
                if not _unfinished(blk):
                    refined.append(blk)
                    continue
                B, prim, _ = blk
                H = T if len(B) == d else _restrict(B, T)
                refined.extend([B2, P2, q] for B2, P2 in _refine(B, prim, H, d))
        blocks = refined
        q += 1
    return blocks


def _block_space(A, blk):
    B, prim, last = blk
    D = _ModularSymbolsSubspace(A, B, "factor")
    D._prim, D._last_p = prim, last
    return D


def _decompose(M, bound):
    """The primary components of M under the algebra of the T_p with p
    not dividing the level and p <= bound (the Sturm bound plus one by
    default, as Sage). Each block is isotypic for that algebra; that
    distinct newforms are separated is proved only in simple_factors."""
    A = M.ambient()
    sp = A._exact()
    if not M.dimension():
        return _Decomposition()
    B = _ambient_basis(sp) if A is M else M._B
    if bound is None:
        A.boundary_space()._discover()
        bound = int(A.sturm_bound()) + 1
    blocks = _split_blocks(A, [[B, None, 1]], 2, bound)
    result = _Decomposition(_block_space(A, blk) for blk in blocks)
    if len(result) > 1:
        result.sort(key=_factor_key)
        # Ordering equal-dimensional blocks also tests cuspidality.
        if any(x.dimension() == y.dimension() for x, y in zip(result, result[1:])):
            A.boundary_space()._discover()
    return result


def _proof_bound(A):
    """A bound past which the T_p, p prime to N, separate any two distinct
    eigensystems of level N. Removing the coefficients a_n with n not
    prime to N from a newform (or Eisenstein eigenform) of level M | N
    gives a form of level dividing N' = N * prod(p : p || N): level M p^2
    if p does not divide M, M p if p || M, and M itself if p^2 | M, where
    a_p = 0. A depleted Eisenstein series also has constant term 0: its
    constant term is a_0 (1 - a_p + p^(k-1)), and a_0 = 0 unless the
    character is trivial, where a_p = 1 + p^(k-1). So the difference of two
    depleted forms has a_0 = 0 and Sturm's bound for modular forms applies.
    (With N = 1 nothing is depleted; then there is one Eisenstein system,
    and |a_p| <= 2 p^((k-1)/2) separates it from cusp forms.) Two such forms
    with equal a_p for p <= the Sturm bound of N',
    p prime to N, have equal coefficients up to that bound, so are equal
    (Sturm), and the eigensystems agree at every p prime to N: by strong
    multiplicity one they are equal."""
    N, k = A.level(), A.weight()
    Np = N
    for p, e in _factor(N):
        if e == 1:
            Np *= p
    return int(Gamma0(Np).sturm_bound(k)) + 1


def _minimal_level(D):
    """Descend one cuspidal isotypic component. At its minimal level
    both degeneracy maps to each proper predecessor vanish."""
    A = D.ambient()
    for q, _ in _factor(A.level()):
        low = ModularSymbols(A.level() // q, A.weight(), A.sign(), sagemath_basis=A._sagemath_basis)
        if not Gamma0(low.level()).dimension_cusp_forms(A.weight()):
            continue
        sp = A._exact()
        with sp.work("Descent of a cuspidal factor", live=[sum(_row_bytes(r) for r in D._B)]) as ch:
            # A fresh target charges this ledger as it is built.
            if getattr(low, "_space", None) is not None:
                ch.take(low._space.held())
            target = low._exact()
            for t in (1, q):
                rows = _mat_mul(D._B, _degeneracy_rows(sp, target, t))
                if any(any(r) for r in rows):
                    B = _echelon(rows, target.dimension())[0]
                    break
            else:
                continue
        return _minimal_level(_ModularSymbolsSubspace(low, B, "cuspidal"))
    return D


def _discover_levels(A):
    # Minimal-level tests visit the cached spaces at *all* divisors,
    # including the original level even when A bypassed the cache.
    for d in _divisors(A.level()):
        parent = ModularSymbols(d, A.weight(), A.sign(), sagemath_basis=A._sagemath_basis)
        parent.boundary_space()._discover()


def _primes_generate(N, last):
    """Whether the primes up to last prime to N generate (Z/R)^*, where
    R = prod p^floor(v_p(N)/2): the moduli of the characters chi with
    cond(chi)^2 | N of the Eisenstein eigensystems
    a_p = chi(p) + chi(p)^-1 p^(k-1) of Gamma0(N)."""
    from sage_all import prime_range
    R = 1
    for p, e in _factor(N):
        R *= p ** (e // 2)
    if R <= 2:
        return True
    group = {1}
    for p in prime_range(last + 1):
        if N % p:
            frontier = list(group)
            while frontier:
                y = frontier.pop() * p % R
                if y not in group:
                    group.add(y)
                    frontier.append(y)
    phi = R
    for p, _ in _factor(R):
        phi = phi // p * (p - 1)
    return len(group) == phi


def _next_block_prime(D):
    """Refine an uncertified block by the next prime prime to the level,
    or return None when every such prime up to the bound of _proof_bound
    has been applied: the block is then one Galois orbit."""
    from sage_all import next_prime
    A = D.ambient()
    q = next_prime(D._last_p)
    while A.level() % q == 0:
        q = next_prime(q)
    if q > _proof_bound(A):
        return None
    return [_block_space(A, blk) for blk in _split_blocks(A, [[D._B, D._prim, D._last_p]], q, q)]


def _prim_degree(D):
    if D._prim is not None:
        return D._prim.r
    return 1 if D.dimension() == 1 else None


def _certified_eisenstein(A):
    """The Eisenstein blocks, each one Galois orbit of eigensystems. The
    algebra on a block is a field. Once the primes applied generate
    (Z/R)^*, an orbit of its eigensystems determines chi up to Galois
    conjugacy (chi(p) + conj(chi(p)) p^(k-1) determines chi(p)), so the
    block is a single orbit."""
    out, todo = [], list(A.eisenstein_subspace().decomposition())
    while todo:
        E = todo.pop()
        r = _prim_degree(E)
        if r is not None and (r == E.dimension() or _primes_generate(A.level(), E._last_p)):
            out.append(E)
            continue
        finer = _next_block_prime(E)
        if finer is None:
            out.append(E)
        else:
            todo.extend(finer)
    return sorted(out, key=_factor_key)


def _certified_cuspidal(A):
    """Pairs (D, D at its minimal level) for the cuspidal blocks of A, each
    one Galois orbit of newforms. An eigensystem of level M has
    multiplicity c sigma_0(N/M) in the cuspidal symbols of level N, c = 1
    with a sign and 2 without. A block D whose algebra is a field K of
    degree r descends to D' in the new symbols of level L. If dim D' = c r
    then each embedding of K carries exactly one eigensystem of D', so D'
    is one orbit; and if dim D = sigma_0(N/L) dim D', D contains nothing
    else. Otherwise the block is refined by further primes: past the bound
    of _proof_bound the blocks are orbits, and the test must succeed."""
    N, c = A.level(), (1 if A.sign() else 2)
    out, todo = [], list(A.cuspidal_subspace().decomposition())
    while todo:
        D = todo.pop()
        r = _prim_degree(D)
        low = _minimal_level(D) if r is not None else None
        if low is not None and low.dimension() == c * r and \
                D.dimension() == len(_divisors(N // low.level())) * low.dimension():
            out.append((D, low))
            continue
        finer = _next_block_prime(D)
        if finer is None:
            # One orbit by the proof bound: its multiplicity must agree.
            low = low or _minimal_level(D)
            if D.dimension() != len(_divisors(N // low.level())) * low.dimension():
                raise ArithmeticError("internal error: inconsistent multiplicity of a cuspidal Hecke block")
            out.append((D, low))
        else:
            todo.extend(finer)
    return out


def _certified_part(M):
    """Pairs (D, D at its minimal level) for the cuspidal blocks of a
    subspace M, each the part of M in one Galois orbit O of newforms,
    without decomposing the ambient space A; or None to fall back to A.

    As in _certified_cuspidal, a block D whose algebra is a field K of
    degree r, with descent D' of dimension c r, gives one orbit O in D'.
    For primes q prime to N let g_q be the minimal polynomial of T_q on D
    (irreducible, or the block is not isotypic and we fall back). The
    intersection W of the kernels of g_q(T_q) on A contains D and the
    whole O-isotypic part of A, of dimension c r sigma_0(N/L). Once dim W
    is that, W is the O-isotypic part, so D contains no other orbit. Past
    the bound of _proof_bound, W is the O-isotypic part."""
    from sage_all import next_prime
    A = M.ambient()
    sp = A._exact()
    N, c = A.level(), (1 if A.sign() else 2)
    bound = _proof_bound(A)
    out = []
    for D in M.cuspidal_subspace().decomposition():
        r = _prim_degree(D)
        if r is None:
            return None
        low = _minimal_level(D)
        if low.dimension() != c * r:
            return None
        target = len(_divisors(N // low.level())) * low.dimension()
        W, q = None, 1
        while W is None or len(W) > target:
            q = next_prime(q)
            while N % q == 0:
                q = next_prime(q)
            if q > bound:
                return None
            T = sp.hecke_matrix(q)
            with sp.work("Isotypic part of a block", pin=(q,),
                         live=[sum(_row_bytes(x) for rows in (D._B, W or ()) for x in rows)]):
                factors = list(_qq_matrix(_restrict(D._B, T)).charpoly().factor())
                if len(factors) != 1:
                    return None
                g = [_Fr(str(x)) for x in factors[0][0].list()]
                H = T if W is None else _restrict(W, T)
                K = _kernel(_poly_at(g, H), len(H))
                W = K if W is None else _mat_mul(K, W)
        if len(W) < target:
            raise ArithmeticError("internal error: an isotypic part below its multiplicity")
        out.append((D, low))
    return out


def _simple_factors(M):
    A = M.ambient()
    A.boundary_space()._discover()
    if not M.dimension():
        return []
    factors = []
    # The Eisenstein blocks are kept at this level, including repeated
    # copies with identical eigenvalues away from the level.
    for E in _certified_eisenstein(A):
        if M is not A:
            n = M._meet(E._B, "eisenstein").dimension()
            if not n:
                continue
            if n != E.dimension():
                _discover_levels(A)
                raise AssertionError("partial Eisenstein block in the subspace")
        factors.append(E)
    descend = bool(factors)
    whole = M is A or (M._kind == "cuspidal" and M.dimension() == A.cuspidal_submodule().dimension())
    pairs = None if whole else _certified_part(M)
    for X, D in pairs if pairs is not None else _certified_cuspidal(A):
        if not whole and pairs is None:
            # M is Hecke stable, so its cuspidal part is the sum of its
            # intersections with the isotypic blocks.
            part = M._meet(X._B, "cuspidal")
            if not part.dimension():
                continue
            if part.dimension() < X.dimension():
                D = _minimal_level(part)
        descend = descend or D.level() != M.level()
        if D.sign():
            D._orbit = True
            factors.append(D)
            continue
        A = D.ambient()
        star = D.star_involution().matrix()
        d = D.dimension()
        with A._exact().work("Star eigenspaces", live=[sum(_row_bytes(r) for r in D._B)]) as ch:
            for sign in (-1, 1):
                _reserve(ch, d*d, 1)
                rows = [[_Fr(str(star[i,j])) - (sign if i == j else 0) for j in range(d)] for i in range(d)]
                K = _kernel(rows, d)
                if K:
                    F = _ModularSymbolsSubspace(A, _mat_mul(K, D._B), "cuspidal", sign)
                    F._orbit = True
                    factors.append(F)
    if descend:
        _discover_levels(M.ambient())
    return sorted(factors, key=_factor_key)


def _new_dual(M):
    """Find the embedded dual of a subspace with a partial
    Eisenstein block. Away from the level the block need not split.
    For each prime, the quotient characteristic polynomial evaluated
    at T_p maps the ambient space into M by Cayley-Hamilton. The rows
    of its transpose give dual vectors. Check that they pair perfectly
    with M before using their span as the dual."""
    from sage_all import is_prime
    A = M.ambient()
    sp = A._exact()
    d = sp.dimension()
    B = []
    for p in range(2, int(A.sturm_bound()) + 1):
        if not is_prime(p):
            continue
        T = sp.hecke_matrix(p)
        with sp.work("The embedded new dual", pin=(p,),
                     live=[sum(_row_bytes(r) for rows in (M._B, B) for r in rows)]) as ch:
            q = _qq_matrix(T).charpoly() // _qq_matrix(_restrict(M._B, T)).charpoly()
            P = _poly_at([_Fr(str(x)) for x in q.list()], T)
            ch.take(d * (d + M.dimension()) * _SLOT)
            B = _echelon(B + list(zip(*P)), d)[0]
            if len(B) >= M.dimension():
                if len(B) == M.dimension() and not _kernel(_mat_mul(B, list(zip(*M._B))), len(B)):
                    return B
                break
    raise RuntimeError("no complementary Hecke subspace")


def _gamma1_hecke(M, p):
    """Multiply the character summands of Gamma1 over a common cyclotomic field."""
    from _sage_modular import DirichletGroup, _Cyc
    G = DirichletGroup(M.level())
    m = G.zeta_order()
    # Allow for the product, summand and convolution in the power basis.
    bound = (M.weight() - 1) * M._gamma1.index() // 6 + 2
    ch = _Charge("Gamma1 Hecke polynomial")
    _reserve(ch, 3 * (bound + 1) * _phi(m), bound * (M.weight() * p.bit_length() + 2), False)
    product = [_Cyc.zeta_power(m, 0)]
    for chi in G:
        if chi.is_odd() != bool(M.weight() % 2):
            continue
        part = ModularSymbols(chi, M.weight(), M.sign())
        order = part._m()
        coeffs = [_Cyc(order, row).to_field(m) for row in part._hecke(p)]
        product = _poly_mul(product, coeffs)
    if any(any(c.c[1:]) for c in product):
        raise ArithmeticError("Gamma1 Hecke polynomial did not descend to QQ")
    return [[int(c.c[0])] for c in product]


_QEXP_SCOPE = ("q_expansion_basis is available for the cuspidal submodule, "
               "its p-new parts for primes p and its simple factors")


class _ModularSymbolsSubspace:
    """A Hecke-stable subspace of a space of modular symbols (the cuspidal
    or Eisenstein one), with its echelon basis, as Sage's.

    EXAMPLES::

        sage: S = ModularSymbols(33, 2).cuspidal_submodule(); S.dimension()
        6
        sage: S.hecke_matrix(2).charpoly()
        x^6 + 6*x^5 + 9*x^4 - 8*x^3 - 24*x^2 + 16
    """

    def __init__(self, parent, basis, kind, sign=None, *, new_at=1):
        # Coordinates always belong to the ambient module. A restriction
        # inherits its parent's star sign, even when its basis is empty.
        self._A, self._basis, self._kind = parent.ambient(), basis, kind
        self._sign = parent.sign() if sign is None else sign
        # The product of the primes p at which the subspace is known to be
        # p-new (or the level, for the new subspace). A composite p in
        # new_submodule(p) proves nothing about its prime factors and is
        # not recorded. The subspace lies in the p-new part for the primes
        # recorded, so q_expansion_basis, which compares dimensions with
        # that part, refuses exactly the subspaces it cannot describe.
        self._new_at = new_at
        self._orbit = False  # a simple cuspidal factor: one newform orbit

    @property
    def _B(self):
        if self._basis is None:
            if self._kind == "cuspidal":
                self._basis = self._A._cuspidal_basis()
            else:
                self._basis = self._A._split()[1]
        return self._basis

    def ambient(self):
        """The ambient space."""
        return self._A

    ambient_module = ambient

    def dimension(self):
        """The dimension."""
        if self._basis is None:
            # Eichler-Shimura: each sign has one copy of the cusp forms.
            d = (2 if self.sign() == 0 else 1) * self._cusp_dimension()
            return d if self._kind == "cuspidal" else self._A.dimension() - d
        return len(self._B)

    rank = dimension

    def sign(self):
        """The selected star sign, or the ambient sign before splitting."""
        return self._sign

    def weight(self):
        """The weight."""
        return self._A.weight()

    def level(self):
        """The level."""
        return self._A.level()

    def _cusp_dimension(self):
        from _sage_modular import _dims
        if self._A._gamma1:
            return self._A._gamma1.dimension_cusp_forms(self.weight())
        return _dims(self.level(), self.weight(), self._A._chi)["cusp"]

    def base_ring(self):
        """The coefficient field of the ambient space."""
        return self._A.base_ring()

    def _gamma1_parts(self):
        """One nontrivial cuspidal summand for each Galois orbit."""
        from _sage_modular import DirichletGroup, _dims
        N = self.level()
        _reserve(_charge(), N * (8 + N.bit_length()), N.bit_length(), False)
        for c in DirichletGroup(N).galois_orbits(reps_only=True):
            if not c.is_trivial() and _dims(N, self.weight(), c)["cusp"]:
                yield ModularSymbols(c, self.weight(), self.sign()).cuspidal_submodule()

    def _gamma1_rows(self, prec):
        from _sage_modular import _qbasis, _cusp_echelon, _qfrac
        from sage_all import QQ
        # The coordinates in a power basis span the same space over QQ
        # as the traces against the dual basis. Echelonize before truncation.
        work = max(prec, self._A.sturm_bound() + 1)
        with _Charging(_Charge("Gamma1 cuspidal q-expansions")) as ch:
            _reserve(ch, 3 * work * self._cusp_dimension(), self.weight() * work.bit_length())
            rows = _qbasis(self.level(), self.weight(), "cusp", work)
            for part in self._gamma1_parts():
                K, values = part._eigenvalues(range(1, work))
                coords = [[a] if K is QQ else a.list() for a in values]
                for column in zip(*coords):
                    rows.append([_Fr(0)] + [_qfrac(a) for a in column])
            return _cusp_echelon(rows)

    def _gamma0_cusps(self):
        # The pullback from Gamma0 is injective and commutes with Hecke.
        if self._A._gamma1 and self._cusp_dimension() != Gamma0(self.level()).dimension_cusp_forms(self.weight()):
            raise NotImplementedError("Gamma1 cuspidal operators outside the Gamma0 subspace")

    def _eigenvalues(self, indices):
        """Normalized coefficients when the cuspidal forms have dimension one."""
        chi = self._A._chi
        if self._cusp_dimension() != 1:
            raise NotImplementedError("character q-expansions and matrices in higher cuspidal dimension")
        minus = ModularSymbols(chi, self.weight(), -1)
        K = self.base_ring()
        cache = {1: K(1)}

        def coeff(n):
            if n not in cache:
                p, e = _factor(n)[0]
                if n == p:
                    # Each sign contains a copy of the cusp forms. Only
                    # use the minus space when it has no boundary part.
                    f = minus.hecke_polynomial(p)
                    if f.degree() != 1:
                        f = ModularSymbols(chi, self.weight(), 1).hecke_polynomial(p)
                    if f.degree() != 1:
                        raise NotImplementedError("cuspidal Hecke eigenvalues with boundary in both signs")
                    cache[n] = -f.list()[0]
                else:
                    a = coeff(p) * coeff(n // p)
                    if e > 1 and self.level() % p:
                        # T_p T_r = T_(pr) + chi(p) p^(k-1) T_(r/p) for p | r.
                        eps = chi._space_value(p)
                        a -= eps * p ** (self.weight() - 1) * coeff(n // (p * p))
                    cache[n] = a
            return cache[n]

        return K, [coeff(n) for n in indices]

    def _orbit_rows(self, prec):
        """Echelon coefficient rows of a simple cuspidal factor's newforms.

        The factor D is new at its level L and irreducible: the Hecke
        algebra acts on it through a field K of degree d = dim D, and D is
        one-dimensional over K. So v -> v rho(t) is a bijection K -> D for
        the first basis vector v, and the coordinates of v rho(T_n) are d
        linear functionals on K that span its dual. Their series
        sum_n (v rho(T_n))_j q^n therefore span the forms of the Galois
        orbit. Rows are computed past the Sturm bound, where d independent
        forms stay independent, then echelonized and truncated."""
        from _sage_modular import _cusp_echelon
        from sage_all import prime_range
        d = self.dimension()
        L, k = self.level(), self.weight()
        work = max(prec, int(self._A.sturm_bound()) + 2)
        ch = _charge()
        rho = {}  # rho(T_(p^r)) for the prime powers below work, in basis rows
        for p in prime_range(work):
            H = self.hecke_matrix(p)
            Tp = [[_Fr(str(H[i, j])) for j in range(d)] for i in range(d)]
            ch.take(sum(_row_bytes(r) for r in Tp))
            prev, cur, q = [[_Fr(int(i == j)) for j in range(d)] for i in range(d)], Tp, p
            rho[p] = Tp
            while q * p < work:
                nxt = _mat_mul(cur, Tp)
                if L % p:
                    # T_(p^(r+1)) = T_p T_(p^r) - p^(k-1) T_(p^(r-1)) away from L.
                    c = p ** (k - 1)
                    nxt = [[a - c * b for a, b in zip(r1, r2)] for r1, r2 in zip(nxt, prev)]
                q *= p
                rho[q] = nxt
                prev, cur = cur, nxt
        rows = [[_Fr(0)] * work for _ in range(d)]
        for n in range(1, work):
            v = [_Fr(int(j == 0)) for j in range(d)]
            m = n
            for p, _ in (_factor(n) if n > 1 else []):
                q = 1
                while m % p == 0:
                    m //= p
                    q *= p
                v = _mat_mul([v], rho[q])[0]
            for j in range(d):
                rows[j][n] = v[j]
        basis = _cusp_echelon(rows)
        if len(basis) != d:
            raise ArithmeticError("internal error: a simple factor gave %d forms, expected %d" % (len(basis), d))
        return [r[:prec] for r in basis]

    def q_expansion_basis(self, prec=None):
        """Echelon q-expansions of the cuspidal forms, with each sign counted once."""
        from _sage_modular import _Basis, _prec_arg, _qbasis, _series
        from sage_all import PowerSeriesRing
        prec = 8 if prec is None else _prec_arg(prec)
        if prec == 0:
            raise ValueError("prec (=0) must be >= 1")
        if self._kind != "cuspidal" and not self._orbit:
            raise NotImplementedError("q_expansion_basis outside the full cuspidal submodule")
        # The zero module has the empty basis at every sign. (Sage 10.10
        # raises TypeError at sign zero: design/sage-deviations.md.)
        if not self.dimension():
            return _Basis()
        if prec == 1:
            return _Basis()
        if self._orbit:
            return _Basis(_series(r, prec) for r in self._orbit_rows(prec)[:prec-1])
        if self._A._chi is None:
            if self._A._gamma1:
                rows = self._gamma1_rows(prec)
            else:
                rows = _qbasis(self.level(), self.weight(), "cusp", prec, new_at=self._new_at)
            if len(rows) * (2 if self.sign() == 0 else 1) != self.dimension():
                raise NotImplementedError(_QEXP_SCOPE)
            # Sage truncates the list to prec - 1, retaining any zero
            # series caused by gaps in the pivot exponents.
            return _Basis(_series(r, prec) for r in rows[:prec-1])
        _reserve(_Charge("Character q-expansion basis"), 3 * prec * _phi(self._A._m()),
                 self.weight() * prec.bit_length())
        K, coeffs = self._eigenvalues(range(1, prec))
        return _Basis([PowerSeriesRing(K, "q")([0] + coeffs, prec=prec)])

    hecke_operator = T = ModularSymbols.hecke_operator

    def hecke_matrix(self, n):
        """T_n on the subspace's echelon basis.

        EXAMPLES::

            sage: ModularSymbols(1, 12).cuspidal_submodule().hecke_matrix(2)
            [-24   0]
            [  0 -24]
        """
        n = _hecke_index(n)
        if self._A._gamma1:
            self._gamma0_cusps()
            if self._cusp_dimension() > 1:
                raise NotImplementedError("Gamma1 cuspidal Hecke matrix in a non-scalar basis")
            return ModularSymbols(self.level(), self.weight(), self.sign()).cuspidal_submodule().hecke_matrix(n)
        if self._A._chi is not None:
            from sage_all import identity_matrix
            K, values = self._eigenvalues([n])
            M = identity_matrix(K, self.dimension()) * values[0]
            M.set_immutable()
            return M
        import _sage_modsym as ms
        sp = self._A._exact()
        # (a deferred basis is made first: making it may trim the cache,
        # which must not drop T while T is in use)
        B = self._B
        live = [sum(ms._row_bytes(r) for r in B)]
        T = sp.hecke_matrix(n, live)
        # (T stays pinned in the cache while it is used; the basis is live)
        with sp.work("T_%d on a subspace of dimension %d of %r" % (n, len(B), self._A),
                     pin=(n,), live=live):
            M = _qq_matrix(ms._restrict(B, T))
        M.set_immutable()
        return M

    def hecke_polynomial(self, n, var="x"):
        """The characteristic polynomial of T_n on the subspace."""
        from sage_all import PolynomialRing, QQ
        n = self.hecke_operator(n)._n
        if n <= 0:
            raise IndexError("n must be positive.")
        if self._A._gamma1:
            # Restriction of scalars needs the characteristic polynomial
            # of multiplication by the eigenvalue, once per sign.
            R = PolynomialRing(QQ, var)
            with _Charging(_Charge("Gamma1 cuspidal Hecke polynomial")) as ch:
                d = self.dimension()
                _reserve(ch, 4 * (d + 1)**2, d * self.weight() * n.bit_length())
                S = ModularSymbols(self.level(), self.weight(), self.sign()).cuspidal_submodule()
                f = S.hecke_polynomial(n, var) if S.dimension() else R(1)
                for part in self._gamma1_parts():
                    K, (a,) = part._eigenvalues([n])
                    g = R.gen() - a if K is QQ else a.charpoly(var)
                    f *= g ** (1 if self.sign() else 2)
                if f.degree() != d:
                    raise ArithmeticError("unexpected Gamma1 cuspidal Hecke degree")
                return f
        if self._A._chi is not None:
            K, values = self._eigenvalues([n])
            return (PolynomialRing(K, var).gen() - values[0]) ** self.dimension()
        return self.hecke_matrix(n).charpoly(var)

    def decomposition(self, bound=None):
        """Decompose under Hecke operators away from the level.

        The blocks agree with Sage 10.10's, but blocks of equal dimension
        can come in a different order.

        EXAMPLES::

            sage: [D.dimension() for D in ModularSymbols(37).decomposition()]
            [1, 2, 2]
            sage: ModularSymbols(11).cuspidal_submodule().decomposition()
            [Modular Symbols subspace of dimension 2 of Modular Symbols space of dimension 3 for Gamma_0(11) of weight 2 with sign 0 over Rational Field]

        Blocks are primary for the algebra generated by the operators,
        not for each operator alone. Two orbits with eigenvalues
        (sqrt2, sqrt2) and (sqrt2, -sqrt2) for two operators have
        characteristic polynomial (x^2 - 2)^2 for each operator, and
        together they split::

            sage: import _sage_modsym as ms  # sagebrush only
            sage: from fractions import Fraction as Fr  # sagebrush only
            sage: z = [Fr(0)] * 2  # sagebrush only
            sage: diag = lambda a, b: [r + z for r in a] + [z + r for r in b]  # sagebrush only
            sage: r = [[Fr(0), Fr(2)], [Fr(1), Fr(0)]]  # sagebrush only
            sage: m = [[-x for x in row] for row in r]  # sagebrush only
            sage: one = [[Fr(int(i == j)) for j in range(4)] for i in range(4)]  # sagebrush only
            sage: sorted((len(B), P.r) for B, P in ms._refine(one, ms._Prim(diag(r, r), 2), diag(r, m), 4))  # sagebrush only
            [(2, 2), (2, 2)]
        """
        return _decompose(self, bound)

    def simple_factors(self):
        """Return distinct simple factors, descending old cusp forms."""
        return _simple_factors(self)

    def is_simple(self):
        """Whether this module is a single simple factor, or zero."""
        factors = self.simple_factors()
        return not self.dimension() or (len(factors) == 1 and factors[0].dimension() == self.dimension())

    def star_involution(self):
        """The involution induced by reflection of the cusps."""
        return _Star(self)

    def dual_hecke_matrix(self, n):
        """The dual action, using the embedded dual for the cusp kernel."""
        if self is self.ambient():
            return self.hecke_matrix(n).transpose()
        if not self.dimension():
            # The zero module's dual is zero. (Sage 10.10 raises TypeError on
            # a fresh space: design/sage-deviations.md.)
            if int(n) <= 0:
                raise IndexError("n must be positive.")
            return _qq_matrix([])
        # Only a proper nonzero submodule needs a complementary space.
        # Finding it tests cuspidality, even when the action below can
        # be obtained directly by transposing the restricted matrix.
        B = None
        if self.dimension() < self._A.dimension() and not self.is_cuspidal():
            for E in self._A.eisenstein_subspace().decomposition():
                if 0 < self._meet(E._B, "intersection").dimension() < E.dimension():
                    # Mixed unsigned spaces also have both star copies
                    # of the cuspidal factors. Keep the complement refusal.
                    if not self.sign() and not self.is_eisenstein():
                        raise RuntimeError("no complementary Hecke subspace")
                    B = _new_dual(self)
                    break
        # For the full cuspidal part use the echelon basis of the
        # annihilator of E in the ambient dual (also for its q-series).
        E = None
        if self._kind == "cuspidal" and self.dimension() == self._A.cuspidal_submodule().dimension():
            E = self._A._split()[1]
        if B is not None or E:
            sp = self._A._exact()
            n = int(n)
            if n <= 0:
                raise IndexError("n must be positive.")
            T = sp.hecke_matrix(n)
            with sp.work("Dual Hecke action", pin=(n,), live=[sum(_row_bytes(r) for r in B or ())]) as ch:
                if B is None:
                    ch.take(sp.dimension() * len(E) * _SLOT)
                    B = _left_kernel(list(zip(*E)), len(E))
                ch.take(sp.dimension() ** 2 * _SLOT)
                return _qq_matrix(_restrict(B, list(zip(*T))))
        return self.hecke_matrix(n).transpose()

    def q_expansion_cuspforms(self, prec=8):
        """Return the function giving entry (i,j) of the dual Hecke series."""
        from _sage_modular import _prec_arg, _series, _qfrac
        if not self.is_cuspidal():
            raise ArithmeticError("self must be cuspidal")
        if not self.dimension():
            raise TypeError("empty cuspidal module")
        prec = _prec_arg(prec)

        def expansion(i, j):
            ch = _Charge("The dual Hecke series")
            ch.take(prec * (_SLOT + _FRAC))
            coeffs = [_Fr(0)]
            for n in range(1, prec):
                x = _qfrac(self.dual_hecke_matrix(n)[i, j])
                ch.take(_nbytes(x))
                coeffs.append(x)
            return _series(coeffs, prec)
        return expansion

    def intersection(self, other):
        """The intersection in a common ambient space."""
        if not isinstance(other, (ModularSymbols, _ModularSymbolsSubspace)) or self.ambient() != other.ambient():
            raise ArithmeticError("intersection only defined for subspaces of a common ambient modular symbols space")
        if self is self.ambient():
            return other
        if other is other.ambient():
            return self
        if other.sign() and not self.sign():
            return other._meet(self._B, "intersection")
        return self._meet(other._B, "intersection")

    def __add__(self, other):
        if not isinstance(other, (ModularSymbols, _ModularSymbolsSubspace)):
            return NotImplemented
        if self._A != other.ambient():
            raise ArithmeticError("sum only defined for submodules of a common ambient space")
        if other is other.ambient():
            return other
        B, C = self._B, other._B
        with self._A._exact().work("The sum of two subspaces",
                                   live=[sum(_row_bytes(r) for rows in (B, C) for r in rows)]) as ch:
            ch.take((len(B) + len(C)) * _SLOT)
            basis = _echelon(B + C, self._A.dimension())[0]
            return _ModularSymbolsSubspace(self._A, basis, "sum")

    __radd__ = __add__

    def _meet(self, other, kind, new_at=1):
        import _sage_modsym as ms
        with self._A._exact().work("The intersection of two subspaces of %r" % (self._A,),
                                   live=[sum(ms._row_bytes(r) for r in self._B + list(other))]):
            basis = ms._intersect(self._B, other, self._A.dimension())
            return _ModularSymbolsSubspace(self, basis, kind, new_at=_lcm(self._new_at, new_at))

    def is_cuspidal(self):
        """Whether the subspace is cuspidal.

        EXAMPLES::

            sage: M = ModularSymbols(11); M.cuspidal_submodule().is_cuspidal(), M.eisenstein_submodule().is_cuspidal()
            (True, False)
        """
        return self._kind == "cuspidal" or self.cuspidal_submodule().dimension() == self.dimension()

    def is_eisenstein(self):
        """Whether the subspace is Eisenstein."""
        return self._kind == "eisenstein" or self.eisenstein_submodule().dimension() == self.dimension()

    def cuspidal_submodule(self):
        """The cuspidal part of the subspace.

        EXAMPLES::

            sage: ModularSymbols(33).new_submodule().cuspidal_submodule().dimension()
            2
        """
        if self._kind == "cuspidal":
            return self
        return self._meet(self._A._split()[0], "cuspidal")

    def eisenstein_submodule(self):
        """The Eisenstein part of the subspace."""
        if self._kind == "eisenstein":
            return self
        return self._meet(self._A._split()[1], "eisenstein")

    def new_submodule(self, p=None):
        """The new part of the subspace.

        EXAMPLES::

            sage: ModularSymbols(33).cuspidal_submodule().new_submodule().dimension()
            2
        """
        if _new_everywhere(self._new_at, self.level()):
            return self
        other = self._A.new_submodule(p)
        if other is self._A:
            return self
        return self._meet(other._B, self._kind, other._new_at)

    def old_submodule(self, p=None):
        """Intersection with the degeneracy images from lower levels."""
        other = self._A.old_submodule(p)
        return self if other is self._A else self._meet(other._B, "old")

    def is_new(self, p=None):
        """Whether all symbols lie in the new part (optionally at p)."""
        if p is not None and self is self.ambient() and self.dimension():
            _lower_primes(self.level(), p)
        return self.new_submodule(p).dimension() == self.dimension()

    old_subspace = old_submodule
    new_subspace = new_submodule

    cuspidal_subspace = cuspidal_submodule
    eisenstein_subspace = eisenstein_submodule

    def __eq__(self, o):
        """Equal ambient space, equal subspace and equal sign.

        The sign is part of a subspace's identity, as in Sage 10.10: a
        star eigenspace D of a sign-zero space has sign 1 or -1, while
        D + D and the star image of D have sign 0, so they compare unequal
        to D although they span the same vectors."""
        if self is o:
            return True
        if isinstance(o, ModularSymbols):
            return self._A == o and self.sign() == o.sign() and self.dimension() == o.dimension()
        if not isinstance(o, _ModularSymbolsSubspace) or self._A != o._A or self.sign() != o.sign():
            return False
        # Full cuspidal spaces can be compared without a Manin basis.
        if self._basis is None and o._basis is None and self._kind == o._kind:
            return True
        # Each basis is in reduced echelon form in the ambient coordinates,
        # including deferred cuspidal and Eisenstein bases.
        return self.dimension() == o.dimension() and self._B == o._B

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        # (equal subspaces have equal ambient spaces, and a subspace equal to an ambient space is that space:
        # the ambient's hash is consistent with every equality above, and never forces a Manin basis)
        return hash(self._A)

    def __repr__(self):
        return "Modular Symbols subspace of dimension %d of %r" % (self.dimension(), self._A)


def _qq_matrix(rows):
    # These are already rectangular rows of reduced Fractions. Copy into
    # Matrix's normal form directly, keeping mutable rows off the cache.
    from sage_all import QQ, Rational
    from _sage_matrix import Matrix, _shape
    n = len(rows[0]) if rows else 0
    _shape(len(rows), n)
    M = Matrix(QQ, [], n)
    if isinstance(rows, _HeckeRows):
        for src, cols in zip(rows, rows.support):
            r = [0] * n
            for j in cols:
                x = src[j]
                r[j] = x.numerator if x.denominator == 1 else Rational._from_coprime_ints(x.numerator, x.denominator)
            M._rows.append(r)
        return M
    M._rows = [[x.numerator if x.denominator == 1 else Rational._from_coprime_ints(x.numerator, x.denominator)
                for x in row] for row in rows]
    return M


def _poly_mul(a, b):
    out = [_Fr(0)] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                out[i + j] += x * y
    return out


class Gamma0Methods:
    """Gamma0's methods loaded on first use (copied onto Gamma0 by
    _sage_modular._load_modsym; not instantiated)."""

    def index(self):
        """The index in SL(2, Z): N prod_{p | N} (1 + 1/p).

        EXAMPLES::

            sage: Gamma0(11).index(), Gamma0(36).index(), Gamma0(1).index()
            (12, 72, 1)
        """
        from sage_all import Integer
        return Integer(_gamma0_index(self._N))

    def nu2(self):
        """The number of elliptic points of order 2: 0 if 4 | N, else the
        product over p | N of 1 + (-4/p).

        EXAMPLES::

            sage: Gamma0(13).nu2(), Gamma0(4).nu2(), Gamma0(1).nu2()
            (2, 0, 1)
        """
        from sage_all import Integer
        N = self._N
        if N % 4 == 0:
            return Integer(0)
        r = 1
        for p, _ in _factor(N):
            if p != 2:
                r *= 2 if p % 4 == 1 else 0
        return Integer(r)

    def nu3(self):
        """The number of elliptic points of order 3: 0 if 9 | N, else the
        product over p | N of 1 + (-3/p).

        EXAMPLES::

            sage: Gamma0(13).nu3(), Gamma0(9).nu3(), Gamma0(1).nu3()
            (2, 0, 1)
        """
        from sage_all import Integer
        N = self._N
        if N % 9 == 0:
            return Integer(0)
        r = 1
        for p, _ in _factor(N):
            if p != 3:
                r *= 2 if p % 3 == 1 else 0
        return Integer(r)

    def ncusps(self):
        """The number of cusps: the sum over d | N of phi(gcd(d, N/d)).

        EXAMPLES::

            sage: Gamma0(11).ncusps(), Gamma0(36).ncusps()
            (2, 12)
        """
        from sage_all import Integer
        N = self._N
        return Integer(sum(_phi(_gcd(d, N // d)) for d in _divisors(N)))

    def genus(self):
        """The genus of X_0(N): 1 + index/12 - nu2/4 - nu3/3 - ncusps/2.

        EXAMPLES::

            sage: Gamma0(11).genus(), Gamma0(389).genus(), Gamma0(1).genus()
            (1, 32, 0)
        """
        from sage_all import Integer
        g = 12 + _gamma0_index(self._N) - 3 * int(self.nu2()) - 4 * int(self.nu3()) - 6 * int(self.ncusps())
        return Integer(g // 12)

    def cusps(self):
        """Representatives of the cusps, as Sage's: for each d | N, d < N, and
        each unit class u mod gcd(d, N/d), the least a = u mod gcd(d, N/d)
        prime to d gives a/d (0 for d = 1); sorted, then Infinity.

        EXAMPLES::

            sage: Gamma0(36).cusps()
            [0, 1/18, 1/12, 1/9, 1/6, 1/4, 1/3, 5/12, 1/2, 2/3, 5/6, Infinity]
        """
        N = self._N
        out = []
        for d in _divisors(N):
            if d == N:
                continue
            if d == 1:
                out.append(_Cusp(0, 1))
                continue
            g = _gcd(d, N // d)
            for u in range(1, g + 1):
                if g > 1 and _gcd(u, g) != 1:
                    continue
                if g == 1 and u > 1:
                    break
                a = u
                while _gcd(a, d) != 1 or a % g != u % g:
                    a += 1
                out.append(_Cusp(a, d))
        out.sort(key=lambda c: _Fr(c._a, c._b))
        return out + [_Cusp(1, 0)]

    def cusp_width(self, c):
        """The width of the cusp c: N / gcd(d^2, N) for c = a/d in lowest
        terms (1 at Infinity).

        EXAMPLES::

            sage: [Gamma0(36).cusp_width(c) for c in Gamma0(36).cusps()]
            [36, 1, 1, 4, 1, 9, 4, 1, 9, 4, 1, 1]
        """
        from sage_all import Integer
        c = c if isinstance(c, _Cusp) else _Cusp(c)
        if c._b == 0:
            return Integer(1)
        return Integer(self._N // _gcd(c._b * c._b, self._N))

    def is_even(self):
        """True: -1 is in Gamma0(N).

        EXAMPLES::

            sage: Gamma0(11).is_even(), Gamma0(11).is_odd()
            (True, False)
        """
        return True

    def is_odd(self):
        """False: -1 is in Gamma0(N)."""
        return False

    def is_congruence(self):
        """True.

        EXAMPLES::

            sage: Gamma0(11).is_congruence()
            True
        """
        return True

    def sturm_bound(self, weight=2):
        """The Sturm bound for weight k: ceil(k index / 12).

        EXAMPLES::

            sage: Gamma0(11).sturm_bound(2), Gamma0(36).sturm_bound(4), Gamma0(37).sturm_bound()
            (2, 24, 7)
        """
        from sage_all import Integer
        return Integer(-(-int(weight) * _gamma0_index(self._N) // 12))

    projective_index = index


class ModularSymbolsMethods:
    """ModularSymbols' methods loaded on first use (copied onto
    ModularSymbols by _sage_modular._load_modsym; not instantiated)."""

    def ambient(self):
        """The ambient module of this space."""
        return self

    ambient_module = ambient
    intersection = _ModularSymbolsSubspace.intersection
    is_new = _ModularSymbolsSubspace.is_new
    decomposition = _ModularSymbolsSubspace.decomposition
    simple_factors = _ModularSymbolsSubspace.simple_factors
    is_simple = _ModularSymbolsSubspace.is_simple
    star_involution = _ModularSymbolsSubspace.star_involution
    dual_hecke_matrix = _ModularSymbolsSubspace.dual_hecke_matrix
    q_expansion_cuspforms = _ModularSymbolsSubspace.q_expansion_cuspforms

    def boundary_space(self):
        """The space generated by cusps encountered in the boundary map."""
        if self._gamma1 or self._chi is not None:
            self._exact()
        if getattr(self, "_boundary", None) is None:
            self._boundary = _BoundarySpace(self)
        return self._boundary

    def manin_symbols(self):
        """The full list of Manin symbols before quotienting by relations."""
        if self._gamma1 or self._chi is not None:
            self._exact()
        return _ManinSymbols(self._N, self._k)

    def modular_symbol(self, x, check=True):
        """Reduce [i, alpha, beta] or [alpha, beta] (i=0) to the chosen basis."""
        from sage_all import ZZ
        if not check:
            i, a, b = x[0], x[1], x[2]
        elif len(x) == 2:
            i, a, b = 0, x[0], x[1]
        elif len(x) == 3:
            i, a, b = x
            i = int(ZZ(i))
        else:
            raise ValueError("expected two cusps and an optional exponent")
        if not 0 <= i <= self._k - 2:
            raise ValueError("exponent outside the coefficient module")

        def endpoint(c):
            if check:
                c = _Cusp(c)
            return (1, 0) if c.is_infinity() else (int(c.numerator()), int(c.denominator()))

        a, b = endpoint(a), endpoint(b)
        sp = self._exact()
        with sp.work("Reduction of a modular symbol") as ch:
            if not sp.basis:
                return _SymbolElement(self, [])
            bits = max(abs(v).bit_length() for v in a + b) + 1
            # Convergents have at most the endpoint bit size, and at
            # most two steps per bit, by the Euclidean algorithm.
            _reserve(ch, 4*bits*(sp.k - 1), 2*bits*sp.k, False)
            vec = _path_symbols(sp, {i: 1}, b, a)
            return _SymbolElement(self, sp.coordinates(vec))

    def _exact(self):
        if self._gamma1:
            raise NotImplementedError("Manin basis and ambient Hecke matrices for Gamma1")
        if self._chi is not None:
            raise NotImplementedError("Manin basis and ambient Hecke matrices with a nontrivial character")
        if getattr(self, "_space", None) is None:
            import _sage_modsym
            self._space = _sage_modsym.Space(self._N, self._k, self._sign, sagemath_basis=self._sagemath_basis)
        return self._space

    def hecke_matrix(self, n):
        """The matrix of T_n on the chosen basis (rows: the images of the basis
        vectors, as Sage's matrices act on the right).

        EXAMPLES::

            sage: ModularSymbols(11, 2, sagemath_basis=True).hecke_matrix(2)  # sagebrush only
            [ 3  0 -1]
            [ 0 -2  0]
            [ 0  0 -2]
            sage: ModularSymbols(37, 2, sign=1, sagemath_basis=True).hecke_matrix(2)  # sagebrush only
            [ 3  2 -2]
            [ 0 -2  0]
            [ 0 -2  0]

        As in Sage, the matrix is immutable::

            sage: H = ModularSymbols(11, 2).hecke_matrix(2)
            sage: H.is_immutable(), hash(H) == hash(ModularSymbols(11, 2).hecke_matrix(2))
            (True, True)
            sage: H[0, 0] = 5
            Traceback (most recent call last):
            ...
            ValueError: matrix is immutable; please change a copy instead (i.e., use copy(M) to change a copy of M).
        """
        n = _hecke_index(n)
        M = _qq_matrix(self._exact().hecke_matrix(n))
        M.set_immutable()
        return M

    def basis(self):
        """The chosen Manin symbols. The weight-two Farey generators differ
        from Sage's basis. Use sagemath_basis=True for Sage's order and
        choice of representatives.

        EXAMPLES::

            sage: ModularSymbols(11, 2, sagemath_basis=True).basis()  # sagebrush only
            ((1,0), (1,8), (1,9))
            sage: ModularSymbols(1, 12).basis()
            ([X^8*Y^2,(0,0)], [X^9*Y,(0,0)], [X^10,(0,0)])
        """
        b = self.__dict__.get("_basis_syms")
        if b is None:
            sp = self._exact()
            b = self._basis_syms = tuple(_ManinSymbol(i, c, d, self._k, True) for i, (c, d) in sp.basis)
        return b

    def manin_symbols_basis(self):
        """The Manin symbols of the basis.

        EXAMPLES::

            sage: ModularSymbols(11, 2, sign=-1, sagemath_basis=True).manin_symbols_basis()  # sagebrush only
            [(1,8)]

        The symbols are fresh copies: changing one leaves the space as it
        was, as in Sage::

            sage: m = ModularSymbols(11, sagemath_basis=True); s = m.manin_symbols_basis()[0]; s.u = 2  # sagebrush only
            sage: s, m.basis(), m.manin_symbols_basis()  # sagebrush only
            ((2,0), ((1,0), (1,8), (1,9)), [(1,0), (1,8), (1,9)])
        """
        return [_ManinSymbol(x.i, x.u, x.v, x._k) for x in self.basis()]

    def sturm_bound(self):
        """The Sturm bound of the space: ceil(k index / 12).

        EXAMPLES::

            sage: ModularSymbols(11).sturm_bound(), ModularSymbols(37, sign=1).sturm_bound()
            (2, 7)
        """
        if self._gamma1:
            return -(-self._k * self._gamma1.index() // 12)
        return Gamma0(self._N).sturm_bound(self._k)

    def _split(self):
        self.boundary_space()._discover()
        # the cuspidal and Eisenstein subspaces: the generalized eigenspaces
        # of T_p for its cuspidal and Eisenstein factors; an irreducible
        # factor g of degree d is cuspidal iff g(0)^2 <= 4^d p^((k-1) d)
        # (|a_p| <= 2 p^((k-1)/2), while an Eisenstein eigenvalue has
        # |.| >= p^(k-1) - 1, larger for the p chosen)
        if getattr(self, "_parts", None) is None:
            import _sage_modsym as ms
            from sage_all import is_prime
            sp = self._exact()
            D = sp.dimension()
            if D == 0:
                self._parts = ([], [])
                return self._parts
            # (the least prime p not dividing N where they separate:
            # p^(k-1) - 1 > 2 p^((k-1)/2), i.e. (p^(k-1) - 1)^2 > 4 p^(k-1))
            p = 2
            while self._N % p == 0 or not is_prime(p) or (p ** (self._k - 1) - 1) ** 2 <= 4 * p ** (self._k - 1):
                p += 1
            Tm = sp.hecke_matrix(p)
            # (T_p, p not dividing N, is semisimple: the product of the
            # distinct Eisenstein factors kills E and is invertible on S, so
            # E is its kernel and S its image; with the multiplicities, as a
            # check's fallback, should that ever not hold)
            facs = []
            for g, e in _qq_matrix(Tm).charpoly().factor():
                c = [_Fr(str(x)) for x in g.list()]
                d = len(c) - 1
                facs.append((c, int(e), c[0] ** 2 > 4 ** d * p ** ((self._k - 1) * d)))
            want = (2 if self._sign == 0 else 1) * Gamma0(self._N).dimension_cusp_forms(self._k)
            with sp.work("The cuspidal and Eisenstein subspaces of %r" % (self,), pin=(p,)):
                for mult in (False, True):
                    eis = [_Fr(1)]
                    for c, e, is_eis in facs:
                        if is_eis:
                            for _ in range(e if mult else 1):
                                eis = _poly_mul(eis, c)
                    P = ms._poly_at(eis, Tm)
                    E, S = ms._kernel(P, D), ms._echelon(P, D)[0]
                    if len(S) == want and len(S) + len(E) == D:
                        break
                else:
                    raise ArithmeticError("internal error: cuspidal subspace of dimension %d, expected %d (space of dimension %d)" % (len(S), want, D))
            # (kept with the space, and counted with what it holds)
            sp._held += sum(ms._row_bytes(r) for r in S + E)
            self._parts = (S, E)
        return self._parts

    def cuspidal_submodule(self):
        """The cuspidal subspace.

        EXAMPLES::

            sage: ModularSymbols(11, 2).cuspidal_submodule()
            Modular Symbols subspace of dimension 2 of Modular Symbols space of dimension 3 for Gamma_0(11) of weight 2 with sign 0 over Rational Field
        """
        if not self._gamma1 and self._chi is None:
            self.boundary_space()._discover()
        if self._gamma1 or self._chi is not None or self._k == 2:
            return _ModularSymbolsSubspace(self, None, "cuspidal")
        return _ModularSymbolsSubspace(self, self._cuspidal_basis(), "cuspidal")

    def _cuspidal_basis(self):
        # (sign 1: from the cuspidal vectors directly; otherwise the split)
        if self._sign != 1 or self._k % 2 or getattr(self, "_parts", None) is not None:
            return self._split()[0]
        import _sage_modsym as ms
        sp = self._exact()
        want = Gamma0(self._N).dimension_cusp_forms(self._k)
        with sp.work("The cuspidal subspace of %r" % (self,)) as ch:
            vectors = ms._cuspidal_vectors(sp, want)
            ch.take(want * (1 + sp.dimension()) * ms._SLOT)
            zero = _Fr(0)
            return [[v.get(j, zero) for j in range(sp.dimension())] for v in vectors]

    def eisenstein_submodule(self):
        """The Eisenstein subspace.

        EXAMPLES::

            sage: ModularSymbols(33, 2).eisenstein_submodule().dimension()
            3
        """
        self.boundary_space()._discover()
        if not Gamma0(self._N).dimension_cusp_forms(self._k):
            return self
        if self._k == 2:
            return _ModularSymbolsSubspace(self, None, "eisenstein")
        return _ModularSymbolsSubspace(self, self._split()[1], "eisenstein")

    def is_cuspidal(self):
        """Whether the whole space is cuspidal.

        EXAMPLES::

            sage: ModularSymbols(11).is_cuspidal(), ModularSymbols(1, 12).cuspidal_submodule().is_cuspidal()
            (False, True)
        """
        return self.cuspidal_submodule().dimension() == self.dimension()

    def is_eisenstein(self):
        """Whether the whole space is Eisenstein.

        EXAMPLES::

            sage: ModularSymbols(11).is_eisenstein()
            False
        """
        return self.eisenstein_submodule().dimension() == self.dimension()

    def new_submodule(self, p=None):
        """The new subspace: the intersection of the kernels of the
        degeneracy maps alpha_1 and alpha_q to level N/q, q | N prime (only
        q = p with p given).  Its Eisenstein part can meet the old one.

        EXAMPLES::

            sage: M = ModularSymbols(33); M.new_submodule()
            Modular Symbols subspace of dimension 3 of Modular Symbols space of dimension 9 for Gamma_0(33) of weight 2 with sign 0 over Rational Field
            sage: M.new_submodule().hecke_matrix(2).charpoly()
            x^3 - 5*x^2 + 7*x - 3
        """
        import _sage_modsym as ms
        from sage_all import is_prime
        sp = self._exact()
        if not sp.basis or (self._k == 2 and is_prime(self._N)):
            return self
        qs = _lower_primes(self._N, p)
        cols = [[] for _ in sp.basis]
        with sp.work("The new subspace of %r" % (self,)) as ch:
            # (each lower level's space charged to the running total, the
            # ambient included, as it is built; held while the maps are built)
            # (each built inside this charge: one ledger for the ambient
            # space, the lower levels and the maps)
            lows = [Space(self._N // q, self._k, self._sign) for q in qs]
            for q, low in zip(qs, lows):
                for t in (1, q):
                    for r, row in zip(cols, ms._degeneracy_rows(sp, low, t)):
                        r.extend(row)
            ncols = len(cols[0]) if cols else 0
            if not ncols:
                return self
            # Only a prime records newness: a composite q proves nothing
            # about its prime factors.
            new_at = self._N if p is None else (qs[0] if is_prime(qs[0]) else 1)
            return _ModularSymbolsSubspace(self, ms._left_kernel(cols, ncols), "new", new_at=new_at)

    def old_submodule(self, p=None):
        """The span of both degeneracy images from each level N/q.

        EXAMPLES::

            sage: ModularSymbols(33).old_submodule().dimension()
            7
        """
        sp = self._exact()
        if not sp.basis:
            return self
        with sp.work("The old subspace of %r" % self):
            rows = []
            for q in _lower_primes(self._N, p):
                low = Space(self._N // q, self._k, self._sign)
                rows.extend(_old_rows(sp, low))
            return _ModularSymbolsSubspace(self, _echelon(rows, sp.dimension())[0], "old")

    old_subspace = old_submodule
    new_subspace = new_submodule
    cuspidal_subspace = cuspidal_submodule
    eisenstein_subspace = eisenstein_submodule
