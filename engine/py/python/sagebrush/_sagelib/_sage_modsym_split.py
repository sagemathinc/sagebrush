"""Decomposition of modular symbols spaces, their embedded duals and the boundary map (loaded on first use by
lib/_sage_modsym.py): the primary blocks under the Hecke operators away from the level, and the proof that each
simple factor is one Galois orbit."""
from fractions import Fraction as _Fr
from math import gcd as _gcd

from _sage_modular import Gamma0, ModularSymbols, _divisors, _factor
from _sage_modsym import (
    _FRAC, _SLOT, _ModularSymbolsSubspace, _ambient_basis, _charge, _degeneracy_rows, _echelon, _kernel, _left_kernel,
    _lift, _mat_mul, _poly_at, _qq_matrix, _reserve, _restrict, _row_bytes, _short,
)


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


def _dual_basis(D):
    """The echelon basis of the embedded dual of a proper Hecke submodule D
    of A: the functionals on A that vanish on D's Hecke complement.

    For a prime p let g_p be the characteristic polynomial of T_p on D. The
    common kernel K of the g_p(T_p^t) contains the dual of every eigensystem
    of D, with its full multiplicity in A, so dim K >= dim D. If the two
    are equal, D is the whole part of A at its eigensystems. The rest of A
    is then the complement, and K is its annihilator. K only shrinks with
    more primes, so it does not depend on which primes reached dim D. The
    T_p up to the Sturm bound generate the Hecke algebra; None if they do
    not reach dim D (A then holds more copies of an eigensystem of D). For a
    part D of one star eigenspace of A, the same holds in that eigenspace."""
    from sage_all import next_prime
    if D.__dict__.get("_dual") is not None:
        return D._dual
    A = D.ambient()
    sp = A._exact()
    d, want, K, p = sp.dimension(), D.dimension(), None, 2
    if D.sign() and not A.sign():
        # (A is the sum of its star eigenspaces, each a Hecke module: the
        # functionals that vanish on the other one)
        star = A.star_involution().matrix()
        with sp.work("The embedded dual", live=[]) as ch:
            _reserve(ch, d * d, 1)
            K = _kernel([[_Fr(str(star[j, i])) - (D.sign() if i == j else 0) for j in range(d)] for i in range(d)], d)
        if len(K) == want:
            D._dual = K
            return K
    while p <= int(A.sturm_bound()) + 1:
        T = sp.hecke_matrix(p)
        with sp.work("The embedded dual", pin=(p,),
                     live=[sum(_row_bytes(r) for rows in (D._B, K or ()) for r in rows)]) as ch:
            g = [_Fr(str(x)) for x in _qq_matrix(_restrict(D._B, T)).charpoly().list()]
            ch.take(d * d * _SLOT)
            H = list(zip(*T))
            if K is not None:
                H = _restrict(K, H)
            N = _kernel(_poly_at(g, H), len(H))
            K = N if K is None else _echelon(_mat_mul(N, K), d)[0]
        if len(K) < want:
            raise ArithmeticError("internal error: the embedded dual has dimension %d, below %d" % (len(K), want))
        if len(K) == want:
            D._dual = K
            return K
        p = int(next_prime(p))
    return None


class _BoundaryMap:
    """The boundary map from a space of modular symbols to its cusps.

    EXAMPLES::

        sage: ModularSymbols(11, sagemath_basis=True).boundary_map().matrix()  # sagebrush only
        [ 1 -1]
        [ 0  0]
        [ 0  0]
        sage: M = ModularSymbols(22, 4); d = M.boundary_map()
        sage: d.matrix().rank(), d.kernel() == M.cuspidal_submodule()
        (4, True)
    """

    def __init__(self, M):
        from sage_all import QQ, matrix
        self._M = M
        A = M.ambient()
        sp = A._exact()
        N, k, sign = sp.N, sp.k, A.sign()
        # Gamma0(N) moves u/v to u'/v' exactly when d = gcd(v, N) agrees
        # and u v/d is the same modulo m = gcd(d, N/d) (and -u/-v is u/v).
        # With a sign s, the cusp -u/v is s times u/v: a cusp equivalent
        # to its negative is 0 when s = -1.
        columns, rows = {}, []

        def term(row, x, u, v):
            d = _gcd(v, N)
            m = _gcd(d, N // d)
            w = u * (v // d) % m
            if sign == -1 and w == -w % m:
                return
            c = (d, w)
            if sign and (d, -w % m) in columns:
                x, c = x if w == -w % m else sign * x, (d, -w % m)
            j = columns.setdefault(c, len(columns))
            row[j] = row.get(j, 0) + x

        with sp.work("The boundary map", live=[sum(_row_bytes(r) for r in M._B)] if M is not A else []) as ch:
            for i, (c, d) in sp.basis:
                a, b, c, d = _lift(c, d, N)
                row = {}
                # (the symbol is the path from b/d to a/c, whose boundary Sage
                # takes as the start minus the end)
                if i == 0:
                    term(row, 1, b, d)
                if i == k - 2:
                    term(row, -1, a, c)
                rows.append(row)
            # (all cusps are met, except where there are no symbols: level 1)
            n = max(len(columns), self.codomain().dimension())
            _reserve(ch, len(rows) * n, 1)
            rows = [[_Fr(row.get(j, 0)) for j in range(n)] for row in rows]
            if M is not A:
                rows = _mat_mul(M._B, rows) if M._B and n else [[] for _ in M._B]
        self._matrix = matrix(QQ, len(rows), n, [x for r in rows for x in r])
        self._matrix.set_immutable()

    def matrix(self):
        return self._matrix

    def rank(self):
        return self._matrix.rank()

    def domain(self):
        return self._M

    def codomain(self):
        return self._M.ambient().boundary_space()

    def kernel(self):
        """The cuspidal submodule."""
        return self._M.cuspidal_submodule()

    def __call__(self, x):
        from _sage_modsym import _BoundaryElement, _apply
        return _BoundaryElement(self.codomain(), _apply(self._M, x, self._matrix))

    def __repr__(self):
        name = " boundary map" if self._M is self._M.ambient() else ""
        return "Hecke module morphism%s defined by the matrix\n%s\nDomain: %s\nCodomain: %s" % (
            name, self._matrix, _short(self._M), _short(self.codomain()))
