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
    if isinstance(x, _Fr):
        return _FRAC + (x.numerator.bit_length() + x.denominator.bit_length()) // 8
    return _INT + abs(int(x)).bit_length() // 8


def _row_bytes(r):
    """The charge of a row: a dict {column: number} or a list of numbers."""
    vals = r.values() if isinstance(r, dict) else r
    return sum(_SLOT + _nbytes(v) for v in vals)


def _bits(x):
    """The bits of a number: numerator and denominator for a Fraction."""
    if isinstance(x, _Fr):
        return x.numerator.bit_length() + x.denominator.bit_length()
    return abs(int(x)).bit_length()

def _maxbits(r):
    vals = r.values() if isinstance(r, dict) else r
    return max((_bits(v) for v in vals), default=0)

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
        w = self.k - 2
        out = {}
        # X^i Y^(w-i) -> (a X + b Y)^i (gc X + gd Y)^(w-i)
        for s in range(i + 1):
            cs = _comb(i, s) * a ** s * b ** (i - s)
            if not cs:
                continue
            for t in range(w - i + 1):
                v = cs * _comb(w - i, t) * gc ** t * gd ** (w - i - t)
                if v:
                    key = (s + t) * self._np + q
                    out[key] = out.get(key, 0) + v
        return {key: v for key, v in out.items() if v}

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

    def hecke_matrix(self, n):
        """T_n's matrix (rows: the images of the basis), entries Fractions;
        cached, the cache counted against the allowance with the space (the
        oldest matrices evicted to make room)."""
        if not self.basis:
            return []
        if n in self._hecke:
            return self._hecke[n]
        with self.work("The Hecke operator T_%d on modular symbols of level %d and weight %d (dimension %d)"
                       % (n, self.N, self.k, len(self.basis))) as ch:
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
                ch.take((self.k - 1) * 2 * entry)  # _act and its filtered copy
                M = []
                start = ch.used
                for i, (c, d) in self.basis:
                    vec = {}
                    for h in H:
                        for key, v in self._act(i, c, d, h).items():
                            if key not in vec:
                                ch.take(entry)
                            vec[key] = vec.get(key, 0) + v
                    M.append(self.coordinates(vec))
                    ch.give(len(vec) * entry)
        size = ch.used - start
        # (the cache: the oldest evicted while the space and its cache would
        # pass half the allowance with this one)
        self._evict(ch.limit // 2 - size)
        self._hecke[n] = M
        self._hecke_bytes[n] = size
        return M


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
    """_rref of dense rationals rows, by integer elimination: each row
    scaled to integers and kept primitive (divided by its content) as it
    is reduced, so the entries stay small; Fractions only at the end.  Each
    new row is reserved before it is computed (n entries of at most the
    bits a product and difference of its operands can have) and settled."""
    from math import lcm
    ch = _charge()
    A = []
    for r in rows:
        d = 1
        for x in r:
            d = lcm(d, _Fr(x).denominator)
        res = _reserve(ch, n, _maxbits(r) + d.bit_length(), frac=False)
        v = [int(_Fr(x) * d) for x in r]
        if any(v):
            v = _primitive(v)
            _settle(ch, res, v)
            A.append(v)
        else:
            ch.give(res)
    piv = []
    prow = 0
    for c in range(n):
        sel = next((i for i in range(prow, len(A)) if A[i][c]), None)
        if sel is None:
            continue
        A[prow], A[sel] = A[sel], A[prow]
        P = A[prow]
        pc = P[c]
        pb = _maxbits(P)
        for i in range(len(A)):
            if i != prow and A[i][c]:
                a = A[i][c]
                old = A[i]
                res = _reserve(ch, n, pc.bit_length() + _maxbits(old) + a.bit_length() + pb + 1, frac=False)
                new = _primitive([pc * x - a * y for x, y in zip(old, P)])
                _settle(ch, res, new)
                ch.give(_row_bytes(old))
                A[i] = new
        piv.append(c)
        prow += 1
    out = []
    for i, c in enumerate(piv):
        pc = A[i][c]
        res = _reserve(ch, n, _maxbits(A[i]) + pc.bit_length())
        row = {j: _Fr(x, pc) for j, x in enumerate(A[i]) if x}
        _settle(ch, res, row)
        out.append(row)
    return piv, out


def _primitive(v):
    g = 0
    for x in v:
        if x:
            g = _gcd(g, x)
            if g == 1:
                break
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
    n = len(B[0]) if B else 0
    ch = _charge()
    bmax = [_maxbits(r) for r in B]
    out = []
    for r in A:
        terms = [(_bits(a), bmax[t]) for t, a in enumerate(r) if a]
        res = _reserve(ch, n, _sum_bits(terms, len(terms)))
        row = [sum((a * B[t][j] for t, a in enumerate(r) if a), _Fr(0)) for j in range(n)]
        _settle(ch, res, row)
        out.append(row)
    return out


def _poly_at(coeffs, M):
    """A nonzero rational multiple of sum c_i M^i (coeffs constant first)
    for the square matrix M, computed in integers (Horner on the matrix
    scaled to integers): only its kernel and image are used.  Each row of
    each step is reserved before it is computed, from the bits of the
    operands, and settled; the previous step's matrix is let go."""
    n = len(M)
    from math import lcm
    ch = _charge()
    den = 1
    for r in M:
        for x in r:
            den = lcm(den, _Fr(x).denominator)
    A = []
    for r in M:
        res = _reserve(ch, n, _maxbits(r) + den.bit_length(), frac=False)
        row = [int(_Fr(x) * den) for x in r]
        _settle(ch, res, row)
        A.append(row)
    cden = 1
    for c in coeffs:
        cden = lcm(cden, _Fr(c).denominator)
    c = [int(_Fr(x) * cden) for x in coeffs]
    deg = len(c) - 1
    ab = max((_maxbits(r) for r in A), default=0) + n.bit_length() + 1
    # den^deg e(M) = sum c_i A^i den^(deg - i)
    res = _reserve(ch, n * n, abs(c[deg]).bit_length(), frac=False)
    R = [[c[deg] if i == j else 0 for j in range(n)] for i in range(n)]
    held = res
    for i in range(deg - 1, -1, -1):
        cols = list(zip(*A))
        rb = max((_maxbits(r) for r in R), default=0)
        new, size = [], 0
        for r in R:
            res = _reserve(ch, n, rb + ab, frac=False)
            row = [sum(x * y for x, y in zip(r, col)) for col in cols]
            _settle(ch, res, row)
            size += _row_bytes(row)
            new.append(row)
        # (the previous step's matrix is let go)
        ch.give(held)
        R, held = new, size
        # (the diagonal term, its bits reserved before it is formed)
        sb = abs(c[i]).bit_length() + (deg - i) * den.bit_length()
        ch.take(n * ((sb + rb + ab) // 8 + 16))
        s = c[i] * den ** (deg - i)
        for j in range(n):
            R[j][j] += s
    out = []
    for r in R:
        res = _reserve(ch, n, _maxbits(r))
        row = [_Fr(x) for x in r]
        _settle(ch, res, row)
        out.append(row)
    return out


def _restrict(B, M):
    """The matrix of M (acting on the right) on the subspace with echelon
    basis B (rows): rows of coordinates of b M in B."""
    if not B:
        return []
    n = len(B[0])
    _, piv = _echelon(B, n)
    ch = _charge()
    mmax = [_maxbits(r) for r in M]
    out = []
    for b in B:
        terms = [(_bits(b[t]), mmax[t]) for t in range(n) if b[t]]
        res = _reserve(ch, n, _sum_bits(terms, len(terms)))
        w = [sum((b[t] * M[t][j] for t in range(n) if b[t]), _Fr(0)) for j in range(n)]
        _settle(ch, res, w)
        # in an echelon basis, the coordinate on row i is w's entry at its pivot
        out.append([w[p] for p in piv])
    return out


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
        beta = None if cc == 0 else _Fr(t * a, cc)
        alpha = None if dd == 0 else _Fr(t * b, dd)
        vec = _symbols_of(target, Q, beta)
        for key, v in _symbols_of(target, Q, alpha).items():
            vec[key] = vec.get(key, 0) - v
        rows.append(target.coordinates({key: v for key, v in vec.items() if v}))
    return rows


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

from _sage_modular import (Gamma0, ModularSymbols, _factor, _gamma0_index, _divisors, _phi,
                           _positive_level)

def _is_infinite(x):
    """Whether x is oo or -oo (the same point of P^1(Q)), not text that says so."""
    return not isinstance(x, (int, str, float)) and str(x) in ("+Infinity", "-Infinity", "Infinity")


def _cusp_fraction(a, b=None):
    """Integers p, q with p/q the cusp a, or a/b (q = 0 for Infinity).

    a is a rational number, a cusp, oo, or a pair of integers if there is no b.
    A real number stands for the rational number QQ(a), so 0.1 is 1/10.  The
    denominator b must be an integer: it is never truncated."""
    if b is None:
        # (the usual arguments first)
        if isinstance(a, int):
            return int(a), 1
        if type(a).__name__ == "Rational":
            return int(a.numerator()), int(a.denominator())
    from sage_all import ZZ
    from _sage_modular import _to_qq
    if a is None:
        raise TypeError("unable to convert None to a cusp")
    if b is None and isinstance(a, (tuple, list)):
        if len(a) != 2 or None in a:
            raise TypeError("unable to convert %r to a cusp" % (a,))
        return int(ZZ(a[0])), int(ZZ(a[1]))
    if isinstance(a, _Cusp):
        p, q = a._a, a._b
    elif _is_infinite(a):
        p, q = 1, 0
    else:
        try:
            x = _to_qq(a)
        except TypeError:
            # (a residue class is its least representative, as in Sage; an element of GF(9) is no cusp, not even 2)
            P = a.parent() if callable(getattr(a, "parent", None)) else None
            if callable(getattr(P, "order", None)) and P.order() != P.characteristic():
                raise
            x = ZZ(a)
        p, q = int(x.numerator()), int(x.denominator())
    if b is None:
        return p, q
    if isinstance(b, _Cusp):
        if b._b != 1:
            raise TypeError("unable to convert (%r, %r) to a cusp" % (a, b))
        b = b._a
    if _is_infinite(b):
        if q == 0:
            raise TypeError("unable to convert (%r, %r) to a cusp" % (a, b))
        return 0, 1
    return (p, q * int(ZZ(b))) if q else (1, 0)


class _Cusp:
    """A cusp a/b of P^1(Q): b = 0 for Infinity.

    EXAMPLES::

        sage: Gamma0(12).cusps()
        [0, 1/6, 1/4, 1/3, 1/2, Infinity]
        sage: Gamma0(12).cusps()[0].parent()
        Set P^1(QQ) of all cusps
    """

    def __init__(self, a, b=None):
        if type(a) is not int or type(b) is not int:
            a, b = _cusp_fraction(a, b)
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
        from _sage_modular import Cusps
        return Cusps

    def _other(self, x):
        """x as a cusp for a comparison, or None: integers, rational numbers
        and oo only, as in Sage (Cusp(1/2) == 0.5 is False)."""
        if isinstance(x, _Cusp):
            return x
        if isinstance(x, (int, _Fr)) or type(x).__name__ == "Rational" or _is_infinite(x):
            return _Cusp(x)
        return None

    def __eq__(self, other):
        o = self._other(other)
        return o is not None and (self._a, self._b) == (o._a, o._b)

    def __ne__(self, other):
        return not self == other

    # (the order of QQ, and Infinity, which is -Infinity too, after all of it)
    def __lt__(self, other):
        o = self._other(other)
        if o is None:
            return NotImplemented
        return self._b != 0 and (o._b == 0 or self._a * o._b < o._a * self._b)

    def __gt__(self, other):
        o = self._other(other)
        return NotImplemented if o is None else o < self

    def __le__(self, other):
        o = self._other(other)
        return NotImplemented if o is None else not o < self

    def __ge__(self, other):
        o = self._other(other)
        return NotImplemented if o is None else not self < o

    def __neg__(self):
        return _Cusp(-self._a, self._b)

    def __pos__(self):
        return self

    def _rational_(self):
        if self._b == 0:
            raise TypeError("cusp Infinity is not a rational number")
        return _Fr(self._a, self._b)

    def _integer_(self, ZZ=None):
        from sage_all import Integer
        if self._b != 1:
            raise TypeError("cusp %r is not an integer" % (self,))
        return Integer(self._a)

    def _latex_(self):
        if self._b == 0:
            return "\\infty"
        return str(self._a) if self._b == 1 else "\\frac{%d}{%d}" % (self._a, self._b)

    def apply(self, g):
        """The image (a u + b v)/(c u + d v) of this cusp u/v under the
        matrix g = [a, b, c, d].

        EXAMPLES::

            sage: Cusp(1/2).apply([2, 1, 1, 1]), Cusp(oo).apply([1, 2, 3, 4]), Cusp(1/2).apply([1, 0, 2, -1])
            (4/3, 1/3, Infinity)
        """
        a, b, c, d = g
        return _Cusp(a * self._a + b * self._b, c * self._a + d * self._b)

    def galois_action(self, t, N):
        """The cusp on X_1(N) that the automorphism zeta_N -> zeta_N^t takes
        this cusp u/v to: u/(v t') with t t' = 1 mod N.  Where u and v t'
        have a common factor, the denominator is moved by a multiple k N,
        k the part of u that is prime to v t' (0/m is N/m).

        EXAMPLES::

            sage: Cusp(1/2).galois_action(3, 11), Cusp(2/3).galois_action(6, 11), Cusp(0).galois_action(3, 11)
            (1/8, 2/17, 11/4)

        In lowest terms, with a positive denominator (Sage 10.10 has -5/-7
        and 0/-1 here)::

            sage: Cusp(-5).galois_action(5, 12), Cusp(0).galois_action(11, 12)  # sagebrush only
            (5/7, 0)
        """
        from sage_all import ZZ
        t, N = int(ZZ(t)), abs(int(ZZ(N)))
        if self._b == 0:
            return self
        if N == 0 or _gcd(t, N) != 1:
            raise ZeroDivisionError("inverse of Mod(%d, %d) does not exist" % (t, N))
        u, v = self._a, self._b * (pow(t, -1, N) if N > 1 else 1)
        if u == 0:
            u = N if v not in (1, N - 1) else 0
        elif _gcd(u, v) != 1:
            k = u
            while (g := _gcd(k, v)) != 1:
                k //= g
            v += k * N  # (a prime of u divides exactly one of the two terms)
        return _Cusp(u, v)

    def is_gamma0_equiv(self, other, N):
        """Whether some matrix of Gamma0(N) takes this cusp to other: with
        s_i u_i = 1 mod v_i for the cusps u_i/v_i, s_1 v_2 = s_2 v_1 modulo
        gcd(v_1 v_2, N) (Cremona, Algorithms for Modular Elliptic Curves,
        Proposition 2.2.3).

        EXAMPLES::

            sage: Cusp(1/4).is_gamma0_equiv(3/4, 12), Cusp(1/2).is_gamma0_equiv(1/3, 6)
            (True, False)
        """
        from sage_all import ZZ
        o = other if isinstance(other, _Cusp) else _Cusp(other)
        N = int(ZZ(N))
        s1, s2 = (pow(c._a, -1, c._b) if c._b > 1 else c._a if c._b == 0 else 0 for c in (self, o))
        g = _gcd(self._b * o._b, N)
        d = s1 * o._b - s2 * self._b
        return d % g == 0 if g else d == 0

    def is_gamma1_equiv(self, other, N):
        """(True, s), s = 1 or -1, if some matrix of Gamma1(N) takes this
        cusp u_1/v_1 to the one other = u_2/v_2, v_2 = s v_1 mod N and
        u_2 = s u_1 mod gcd(v_1, N) (Diamond and Shurman, A First Course in
        Modular Forms, Proposition 3.8.3); else (False, 0).

        EXAMPLES::

            sage: Cusp(2/5).is_gamma1_equiv(3/5, 5), Cusp(1/5).is_gamma1_equiv(2/5, 5)
            ((True, -1), (False, 0))
        """
        from sage_all import ZZ, Integer
        o = other if isinstance(other, _Cusp) else _Cusp(other)
        N = abs(int(ZZ(N)))
        g = _gcd(self._b, N)
        for s in (1, -1):
            dv, du = o._b - s * self._b, o._a - s * self._a
            if (dv % N == 0 if N else dv == 0) and (du % g == 0 if g else du == 0):
                return True, Integer(s)
        return False, Integer(0)

    def __hash__(self):
        return hash((self._a, self._b))

    def __repr__(self):
        if self._b == 0:
            return "Infinity"
        if self._b == 1:
            return str(self._a)
        return "%d/%d" % (self._a, self._b)


def _cusp_rep(u, d, g):
    """a/d with the least a = u mod g prime to d, g dividing d."""
    while _gcd(u, d) != 1:
        u += g
    return _Cusp(u, d)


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


class _ModularSymbolsSubspace:
    """A Hecke-stable subspace of a space of modular symbols (the cuspidal
    or Eisenstein one), with its echelon basis, as Sage's.

    EXAMPLES::

        sage: S = ModularSymbols(33, 2).cuspidal_submodule(); S.dimension()
        6
        sage: S.hecke_matrix(2).charpoly()
        x^6 + 6*x^5 + 9*x^4 - 8*x^3 - 24*x^2 + 16
    """

    def __init__(self, ambient, basis, kind, new_at=1):
        self._A, self._basis, self._kind = ambient, basis, kind
        self._new_at = new_at  # divisibility by p records a p-new restriction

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
        """The sign of the ambient space."""
        return self._A.sign()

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

    def q_expansion_basis(self, prec=None):
        """Echelon q-expansions of the cuspidal forms, with each sign counted once."""
        from _sage_modular import _Basis, _prec_arg, _qbasis, _series
        from sage_all import PowerSeriesRing
        prec = 8 if prec is None else _prec_arg(prec)
        if prec == 0:
            raise ValueError("prec (=0) must be >= 1")
        if self._kind != "cuspidal":
            raise NotImplementedError("q_expansion_basis outside the full cuspidal submodule")
        # The zero module at sign zero fails before truncation in Sage
        # 10.10. A specified sign gives an empty basis instead.
        if not self.dimension():
            if self.sign() == 0:
                raise TypeError("other must be a free module")
            return _Basis()
        if prec == 1:
            return _Basis()
        if self._A._chi is None:
            if self._A._gamma1:
                rows = self._gamma1_rows(prec)
            else:
                rows = _qbasis(self.level(), self.weight(), "cusp", prec, new_at=self._new_at)
            if len(rows) * (2 if self.sign() == 0 else 1) != self.dimension():
                raise ArithmeticError("unexpected dimension of the cuspidal q-expansion basis")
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
        n = int(n)
        if n <= 0:
            raise IndexError("n must be positive.")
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
        T = sp.hecke_matrix(n)
        # (T stays pinned in the cache while it is used; the basis is live)
        with sp.work("T_%d on a subspace of dimension %d of %r" % (n, len(B), self._A),
                     pin=(n,), live=[sum(ms._row_bytes(r) for r in B)]):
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

    def _meet(self, other, kind, new_at=1):
        import _sage_modsym as ms
        with self._A._exact().work("The intersection of two subspaces of %r" % (self._A,),
                                   live=[sum(ms._row_bytes(r) for r in self._B + list(other))]):
            basis = ms._intersect(self._B, other, self._A.dimension())
            return _ModularSymbolsSubspace(self._A, basis, kind, _lcm(self._new_at, new_at))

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
        if self._new_at == self.level():
            return self
        new = self._A.new_submodule(p)
        return self._meet(new._B, self._kind, new._new_at)

    cuspidal_subspace = cuspidal_submodule
    eisenstein_subspace = eisenstein_submodule

    def __eq__(self, o):
        if self is o:
            return True
        if isinstance(o, ModularSymbols):
            return o == self._A and self.dimension() == o.dimension()
        if not isinstance(o, _ModularSymbolsSubspace) or o._A != self._A:
            return False
        # Full cuspidal spaces can be compared without a Manin basis.
        if self._basis is None and o._basis is None and self._kind == o._kind:
            return True
        return o._B == self._B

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
            out += [_cusp_rep(u, d, g) for u in range(1, g + 1) if _gcd(u, g) == 1]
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

    def are_equivalent(self, x, y):
        """Whether the cusps x and y are equivalent under Gamma0(N).

        EXAMPLES::

            sage: Gamma0(12).are_equivalent(1/2, 3/2), Gamma0(12).are_equivalent(1/2, 1/4)
            (True, False)
        """
        return _Cusp(x).is_gamma0_equiv(y, self._N)

    def reduce_cusp(self, c):
        """The cusp in cusps() that c is equivalent to.

        EXAMPLES::

            sage: [Gamma0(12).reduce_cusp(c) for c in (5/2, 7/8, 3, oo, 5/36)]
            [1/2, 1/4, 0, Infinity, Infinity]
        """
        c, N = _Cusp(c), self._N
        d = _gcd(c._b, N)
        if d == N:
            return _Cusp(1, 0)
        if d == 1:
            return _Cusp(0, 1)
        g = _gcd(d, N // d)
        return next(r for r in (_cusp_rep(u, d, g) for u in range(1, g + 1) if _gcd(u, g) == 1)
                    if r.is_gamma0_equiv(c, N))

    def is_regular_cusp(self, c):
        """True: every cusp of a group that contains -1 is regular."""
        _Cusp(c)
        return True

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
        n = int(n)
        if n <= 0:
            raise IndexError("n must be positive.")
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
        if not self._gamma1 and self._chi is None and self._k == 2:
            return _ModularSymbolsSubspace(self, None, "eisenstein")
        return _ModularSymbolsSubspace(self, self._split()[1], "eisenstein")

    def is_cuspidal(self):
        """Whether the whole space is cuspidal.

        EXAMPLES::

            sage: ModularSymbols(11).is_cuspidal(), ModularSymbols(1, 12).cuspidal_submodule().is_cuspidal()
            (False, True)
        """
        return len(self._split()[0]) == self.dimension()

    def is_eisenstein(self):
        """Whether the whole space is Eisenstein.

        EXAMPLES::

            sage: ModularSymbols(11).is_eisenstein()
            False
        """
        return len(self._split()[1]) == self.dimension()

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
        sp = self._exact()
        primes = [q for q, _ in _factor(self._N)] if p is None else [int(p)]
        cols = [[] for _ in sp.basis]
        qs = [q for q in primes if self._N % q == 0]
        with sp.work("The new subspace of %r" % (self,)) as ch:
            # (each lower level's space charged to the running total, the
            # ambient included, as it is built; held while the maps are built)
            # (each built inside this charge: one ledger for the ambient
            # space, the lower levels and the maps)
            lows = [ModularSymbols(self._N // q, self._k, sign=self._sign)._exact() for q in qs]
            for q, low in zip(qs, lows):
                for t in (1, q):
                    for r, row in zip(cols, ms._degeneracy_rows(sp, low, t)):
                        r.extend(row)
            ncols = len(cols[0]) if cols else 0
            new_at = self._N if p is None else (qs[0] if qs else 1)
            return _ModularSymbolsSubspace(self, ms._left_kernel(cols, ncols), "new", new_at)

    def old_submodule(self, p=None):
        """Not available yet (Sage's: the images of the degeneracy maps from
        lower levels).

        EXAMPLES::

            sage: ModularSymbols(33).old_submodule()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: the old subspace of modular symbols is not supported yet
        """
        raise NotImplementedError("the old subspace of modular symbols is not supported yet")

    cuspidal_subspace = cuspidal_submodule
    eisenstein_subspace = eisenstein_submodule
