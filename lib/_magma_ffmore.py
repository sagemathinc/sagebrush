"""Finite fields in Magma mode: parts that few sessions need, loaded on first use."""

from array import array as _array

import _magma as _m
from _magma import (MRange, MSeq, MagmaError, _FFRefusal, _MFFMat, _MFFVec, _ff_into, _ff_size, _ffm_new, _ffsub,
                    _ffwrap, _int, _is_ff, _sff)


def _ext_polynomial(F, f, where, pos):
    """An explicit power basis over a prime field. The backend makes the
    modulus monic and checks irreducibility before caching the field."""
    n = f.p.degree()
    if F.n == 1 and f.R.F is not F:
        raise MagmaError("Argument is not a polynomial over LHS", where, True, pos)
    if F.n == 1 and n > 0 and int(f.p.leading_coefficient()) != 1:
        raise MagmaError("Argument 1 is not monic", where, True, pos)
    if F.n != 1 or n < 2:
        raise MagmaError("ext< ... > by this polynomial is not supported yet", where, True, pos)
    q = _ff_size(F.p, n, where)
    # Admit the polynomial check before copying any coefficients. Rabin's
    # test uses at most n Frobenius steps per pass, one pass for n and
    # one for each distinct prime divisor, with a gcd after each extra pass.
    M = _ffsub.mn(F.p, n)
    cost = n.bit_length() * (n * _ffsub.pow_cost(F.p, M) + 2 * M)
    refuse = lambda: MagmaError("ext< ... > by this polynomial is not supported yet (work)", where, True, pos)
    _ffsub.charge([_ffsub.WORK], cost, refuse)
    # GF checks an explicit modulus in Python even at small primes. Apply
    # the same polynomial work allowance as the Python path in _ffp_factor.
    _ffsub.charge([_m._FFPOLY_WORK], n ** 3 * F.p.bit_length(), refuse)
    try:
        # A distinct cache key even when GF(p, 2) uses the same polynomial
        # privately. Its choice of generator must stay hidden.
        K = _sff.GF(q, name="modulus", modulus=f.p)
    except ValueError:
        raise MagmaError("Argument is not irreducible", where, True, pos)
    return _ffwrap(K, tower_base=F)


def _ff_tower_image(F, K, work):
    """Fix the explicit root once, then transport that same choice to every
    higher step. Never put a presentation-specific root in the Conway cache."""
    if not F.explicit or _ffsub.conway_ok(F.K):
        # An explicit Conway modulus still has a distinct parent, but
        # its root must map to the compatible power, not a conjugate.
        root = F.K.gen() if F.explicit else F.tower_image
        if root is None:
            return None
        cost = _ffsub.up_cost(F.K, F.p, int(K.degree()), set())
        if cost > _ffsub.WORK:
            return None
        return _ffsub.up(root, K, work, ValueError)
    P = F.tower_base.K
    cost, _ = _ffsub.split_cost(P, int(K.degree()), [(F.n, 1)], False)
    if cost > _ffsub.WORK:
        return None
    work[0] -= cost
    factors = [([P(c) for c in F.K._f], 1)]
    return _ffsub.split_roots(factors, P, K, [cost], ValueError, False)[0][0]


def _ff_tower_generator(F, K, img, work):
    """The named relative generator need not be the primitive element of
    the underlying Conway field. Use the simple relative equations for
    the two GF(9) presentations checked with Magma 2.18-5."""
    if F.q != 9:
        return None
    d = int(K.degree()) // F.n
    if not (d == 2 and _ffsub.conway_ok(F.K) or d == 3 and F.K._f == [1, 0, 1]):
        return None
    cost, _ = _ffsub.split_cost(K, int(K.degree()), [(d, 1)], False)
    if img is None or cost > work[0]:
        raise MagmaError("the tower generator is not supported yet (work)", "ext< ... >")
    # Magma 2.18-5's defining polynomials: X^2 + v over the primitive
    # root v, and X^3 + X + 2*s + 2 over the root s of y^2 + 1.
    coeffs = [img, K(0), K(1)] if d == 2 else [2 * img + 2, K(1), K(0), K(1)]
    P = _sff.PolynomialRing_ff(K, "x")
    return -_sff._edf(P(coeffs), 1, int(K.order()))[0]._c[0]


def _ffm_from_sequence(M, Q, pos):
    """M!Q for a sequence Q and a KMatrixSpace M (Magma 2.18-5's rules and
    words): m*n entries, or else m rows of n entries.  An entry is what F!
    takes, a sequence too ([1, 0] is 1 in GF(4), [a] is a); never a triple."""
    F, m, n = M.F, M.m, M.n
    err = lambda text: MagmaError(text, "'!'", True, pos)
    budget = [_ffsub.WORK]  # (one allowance for all entries)

    def entry(x):
        if isinstance(x, MSeq) and len(x) == 1:
            # (an integer, or an element of F or of a subfield; one of a larger field isn't taken from a sequence)
            x = list(x)[0]
            if not (_int(x) or _is_ff(x) and _ffwrap(x.parent()).p == F.p and _ffwrap(x.parent()).n <= F.n):
                return None
        if _is_ff(x):
            return _ff_into(F, x, budget, "'!'")
        try:
            return F._magma_coerce(x, budget)
        except _FFRefusal:
            raise
        except MagmaError as e:
            if "choice of generator" in str(e):
                raise
            return None

    size = lambda r: r.size() if isinstance(r, MRange) else len(r)
    k = size(Q)
    if m == 0 or n == 0:
        raise MagmaError("a matrix with no rows or no columns is not supported yet", "'!'", True, pos)
    if not isinstance(Q, MRange) and any(isinstance(r, _MFFMat) for r in Q):
        raise MagmaError("a sequence of matrices as a matrix's rows is not supported yet", "'!'", True, pos)
    row_like = (MSeq, MRange, _MFFVec)
    by_rows = k != m * n and k and not isinstance(Q, MRange) and all(isinstance(r, row_like) for r in Q)
    if k != (m if by_rows else m * n):
        raise err("Sequence argument length (%d) should be %d to be coerced into a matrix or vector" % (k, m if by_rows else m * n))
    if by_rows:
        rows = [r.v if isinstance(r, _MFFVec) else r for r in Q]
        if any(size(r) != n for r in rows):
            raise err("All sequences in sequence must have %d elements for coercion into this matrix" % n)
        where = lambda i, j: "Cannot coerce element %d of sequence %d into the coefficient ring" % (j + 1, i + 1)
    else:
        items = list(Q)
        rows = [items[i * n:(i + 1) * n] for i in range(m)]
        where = lambda i, j: "Cannot coerce sequence element %d into the coefficient ring" % (i * n + j + 1)
    out = []
    for i, r in enumerate(rows):
        out.append([])
        for j, x in enumerate(r):
            y = entry(x)
            if y is None:
                raise err(where(i, j))
            out[-1].append(y)
    y = _ffm_new(F, out)
    return _MFFMat(F, y.M, M.mod) if M.mod else y


# ---- long polynomials over a finite field, where the engine has no call for them: an extension field, a prime of
# 2^63 or more, or a prime field's past the engine's length.  Written from public sources: a product of packed
# polynomials (Kronecker's substitution: J. von zur Gathen and J. Gerhard, Modern Computer Algebra, section 8.4),
# division by Newton's iteration (the same book, section 9.1) and step by step (D. E. Knuth, The Art of Computer
# Programming 2, 4.6.1, Algorithm D).  Every loop here is Python's, over pieces of at most _PIECE coefficients, so
# that an interrupt is seen between them.

_PIECE = 1 << 13


class FFPolyArith:
    """The arithmetic of R = GF(p^n)[x] on lists of coefficients, the constant first, each the tuple of its n
    coordinates 0 .. p - 1."""

    def __init__(self, R):
        self.P, self.K, self.p, self.n = R.P, R.F.K, R.F.p, R.F.n
        self.zero, self.one = (0,) * self.n, (1,) + (0,) * (self.n - 1)
        self.high = []  # y^n, ..., y^(2n - 2) modulo the field's polynomial
        if self.n > 1:
            r = [-c % self.p for c in self.K._f[:-1]]
            for _ in range(self.n - 1):
                self.high.append(r)
                r = [(a - r[-1] * c) % self.p for a, c in zip([0] + r[:-1], self.K._f)]

    def take(self, f):
        return [c._c for c in f._c] if self.n > 1 else [(int(c._v),) for c in f._c]

    def give(self, A):
        K = self.K
        return _sff.Polynomial_ff(self.P, [_sff.FiniteFieldElement(K, c) for c in A] if self.n > 1 else [_sff._elt(K, c[0]) for c in A])

    def rows(self, c):
        """c, c*y, ..., c*y^(n - 1): the matrix of the multiplication by c."""
        out = [c]
        for _ in range(self.n - 1):
            t = c[-1]
            c = tuple((a + t * b) % self.p for a, b in zip((0,) + c[:-1], self.high[0]))
            out.append(c)
        return out

    def add_multiple(self, A, k, M, terms):
        """A += x^k * c * (the terms (j, b), b*x^j), M the rows of c."""
        p = self.p
        if self.n == 1:
            c = M[0][0]
            for j, (b,) in terms:
                A[k + j] = ((A[k + j][0] + b * c) % p,)
        elif self.n == 2:
            (c, d), (e, f) = M
            for j, (a, b) in terms:
                u, v = A[k + j]
                A[k + j] = ((u + a * c + b * e) % p, (v + a * d + b * f) % p)
        else:
            cols = list(zip(*M))
            for j, b in terms:
                A[k + j] = tuple([(u + sum([x * y for x, y in zip(b, col)])) % p for u, col in zip(A[k + j], cols)])

    def times(self, A, B):
        if not A or not B:
            return []
        out = [self.zero] * (len(A) + len(B) - 1)
        S, T = ([(i, c) for i, c in enumerate(X) if any(c)] for X in (A, B))
        if len(S) > len(T):
            S, T = T, S
        if len(S) * len(T) <= 2 * len(out):
            # (few terms: each pair once)
            for i, c in S:
                self.add_multiple(out, i, self.rows(c), T)
            return out
        # the coefficients as polynomials in y at y = 2^(8*size), then those at x = y^(2n - 1): no sum of products
        # reaches 2^(8*size)
        w = 2 * self.n - 1
        size = ((min(len(S), len(T)) * self.n * (self.p - 1) ** 2).bit_length() + 7) // 8
        size = 4 if size <= 4 else 8 if size <= 8 else size
        X, Y = self._packed(A, size), self._packed(B, size)
        for k in range(len(X) + len(Y) - 1):
            N = sum([X[i] * Y[k - i] for i in range(max(0, k - len(Y) + 1), min(k + 1, len(X)))])
            at = k * _PIECE
            C = self._unpacked(N, size, min(2 * _PIECE - 1, len(out) - at), w)
            for i in range(at, min(at + _PIECE - 1, len(out))) if k else ():
                # (this piece and the last one meet in _PIECE - 1 places)
                C[i - at] = tuple([(a + b) % self.p for a, b in zip(C[i - at], out[i])])
            out[at:at + len(C)] = C
        return out

    def _packed(self, A, size):
        code, pad, out = {4: "I", 8: "Q"}.get(size) if _sff._SBW1_LE else None, (0,) * (self.n - 1), []
        for i in range(0, len(A), _PIECE):
            flat = [x for c in A[i:i + _PIECE] for x in c + pad]
            raw = _array(code, flat).tobytes() if code else b"".join([x.to_bytes(size, "little") for x in flat])
            out.append(int.from_bytes(raw, "little"))
        return out

    def _unpacked(self, N, size, count, w):
        raw = N.to_bytes(count * w * size, "little")
        if size in (4, 8) and _sff._SBW1_LE:
            v = _array("I" if size == 4 else "Q")
            v.frombytes(raw)
        else:
            v = [int.from_bytes(raw[i:i + size], "little") for i in range(0, len(raw), size)]
        p, cols = self.p, [v[t::w] for t in range(w)]
        for t in range(self.n):
            c = cols[t]
            for r, h in zip(self.high, cols[self.n:]):
                if r[t]:
                    c = [a + r[t] * b for a, b in zip(c, h)]
            cols[t] = [a % p for a in c]
        return list(zip(*cols[:self.n]))

    def inverse(self, c):
        return self.take(_sff.Polynomial_ff(self.P, [1 / self.give([c])._c[0]]))[0]

    def divided(self, A, B):
        """(q, r), A = q*B + r and deg r < deg B, B's last coefficient not 0: step by step, a step only for a
        coefficient that isn't 0 and only over B's terms; once the steps have cost what Newton's division of
        the rest would, that."""
        A, m, n = list(A), len(A), len(B)
        q = [self.zero] * max(m - n + 1, 0)
        u = self.inverse(B[-1])
        minus = [(j, tuple([-x % self.p for x in b])) for j, b in enumerate(B[:-1]) if any(b)]
        spent = 0
        for i in range(m - 1, n - 2, -1):
            if not any(A[i]):
                continue
            k = i - n + 1
            if spent > 4 * m and k > 16:
                q[:k + 1], A[:n - 1] = self._newton(A[:i + 1], B, u)
                break
            c = [self.zero]
            self.add_multiple(c, 0, self.rows(A[i]), [(0, u)])
            q[k] = c[0]
            self.add_multiple(A, k, self.rows(c[0]), minus)
            spent += len(minus) + 1
        return q, A[:n - 1]

    def _newton(self, A, B, u):
        d, G, h, k = len(A) - len(B) + 1, B[::-1], [u], 1
        while k < d:
            # h*G = 1 + x^k*e modulo x^(2k): h - x^k*e*h is the inverse modulo x^(2k)
            j = min(2 * k, d)
            e = self.times(h, G[:j])[k:j]
            e = self.times(e, h)[:j - k]
            h += [tuple([-x % self.p for x in c]) for c in e] + [self.zero] * (j - k - len(e))
            k = j
        q = self.times(A[:-d - 1:-1], h)[:d][::-1]
        low = len(B) - 1
        t = self.times(q[:low], B[:low])[:low] if low else []
        t += [self.zero] * (low - len(t))
        return q, [tuple([(a - b) % self.p for a, b in zip(x, y)]) for x, y in zip(A, t)]

    def power(self, A, e):
        """A^e, e > 0, by the binary digits of e from the first (Knuth 2, 4.6.3)."""
        out = A
        for b in bin(e)[3:]:
            out = self.times(out, out)
            if b == "1":
                out = self.times(out, A)
        return out

    def derivative(self, A, k):
        """The k-th derivative, k > 0: i (i - 1) ... (i - k + 1) is r!/(r - k)! modulo p for r = i mod p, 0 when r < k."""
        p, F = self.p, [1]
        for r in range(1, min(p, len(A))):
            F.append(F[-1] * r % p)
        G = [pow(F[-1], -1, p)]
        for r in range(len(F) - 1, 0, -1):
            G.append(G[-1] * r % p)
        G.reverse()
        out = []
        for i in range(k, len(A)):
            r = i % p
            c = F[r] * G[r - k] if r >= k else 0
            out.append(tuple([c * x % p for x in A[i]]))
        return out


def arith(R):
    a = getattr(R, "_arith", None)
    if a is None:
        a = R._arith = FFPolyArith(R)
    return a


def _untowered(op, F, K, pos):
    """F and K are of one characteristic and lie in one tower that Sagebrush knows."""
    if F.p != K.p:
        raise _FFRefusal("Arguments have no covering field", "'%s'" % op, True, pos)
    if F is not K and (F.tower_base is not None or K.tower_base is not None):
        raise MagmaError("'%s' of a field made by ext< ... > and another field is not supported yet" % op, "'%s'" % op, True, pos)


def field_subset(a, b, op, pos):
    """a subset b (or notsubset) for two finite fields."""
    _untowered(op, a, b, pos)
    return (b.n % a.n == 0) == (op == "subset")


def field_meet(a, b, pos):
    """The largest field in both."""
    _untowered("meet", a, b, pos)
    n = _m._math.gcd(a.n, b.n)
    return a if n == a.n else b if n == b.n else _m.GF(a.p) if n == 1 else _m.GF(a.p, n)


def common_ring(P, S, name):
    """The polynomial ring over the least field that holds the coefficient fields of P and of S."""
    F, K = P.F, S.F
    _untowered(name, F, K, None)
    n = _m._math.lcm(F.n, K.n)
    return P if n == F.n else S if n == K.n else _m._ffpoly_ring(_m.GF(F.p, n))


def _value_in(x, R, op, args, pos):
    """Whether the number or finite field element x is in R by its value: the integers, the rationals or a finite field."""
    number = _int(x) or isinstance(x, _m._Fraction)
    if R is _m._ZZ:
        return x.denominator == 1 if number else x ** x.parent().characteristic() == x
    if R is _m._QQ and number:
        return True
    if number and (_int(x) or x.denominator == 1):
        return True
    if R is _m._QQ or number or _ffwrap(x.parent()).p != R.p:
        raise MagmaError("Bad argument types", "'%s'" % op, True, pos)
    F = _ffwrap(x.parent())
    _untowered(op, F, R, pos)
    # (two fields neither of which holds the other: false for 1 too, as Magma 2.18-5)
    return R.n % F.n == 0 or F.n % R.n == 0 and x ** R.q == x


def set_in_ring(s, R, op, pos):
    """s subset R (or notsubset): each element of the set s by its value, as Magma 2.18-5 ({2/1} subset Integers()
    is true); refused for other rings and elements."""
    if not (R is _m._ZZ or R is _m._QQ or isinstance(R, _m._MFinField)) or not all(
            _int(x) or isinstance(x, _m._Fraction) or _is_ff(x) for x in s.items):
        raise MagmaError("'%s' of a set of these elements and this ring is not supported yet" % op, "'%s'" % op, True, pos)
    return all([_value_in(x, R, op, (s, R), pos) for x in s.items]) == (op == "subset")


def is_normal(args, pos):
    """IsNormal(a) and IsNormal(a, K): whether the conjugates a^(q^i) of a are a basis of a's field over K = GF(q) (over
    its prime field): their matrix (a^(q^(i+j))) is then invertible, as its square is the matrix of the traces."""
    a, F = args[0], _ffwrap(args[0].parent())
    if len(args) == 2:
        K = args[1]
        if not isinstance(K, _m._MFinField):
            raise _m._bad_types("IsNormal", args, pos)
        if K.p != F.p or F.n % K.n:
            raise MagmaError("Argument 2 is not a subfield of the parent of argument 1", "'IsNormal'", True, pos)
        _untowered("IsNormal", F, K, pos)
        q = K.q
    elif F.tower_base is not None and F.tower_base.n > 1:
        raise MagmaError("IsNormal in a tower of fields is not supported yet", "'IsNormal'", True, pos)
    else:
        K, q = None, F.p
    n = F.n // (K.n if K else 1)
    _m._matrix_admit(n ** 3 + 2 * n * q.bit_length(), F, "IsNormal", "'IsNormal'")
    c = [a]
    for _ in range(n - 1):
        c.append(c[-1] ** q)
    rows = [[c[(i + j) % n] for j in range(n)] for i in range(n)]
    for k in range(n):
        p = next((i for i in range(k, n) if rows[i][k]), None)
        if p is None:
            return False
        rows[k], rows[p] = rows[p], rows[k]
        inv = 1 / rows[k][k]
        for i in range(k + 1, n):
            t = rows[i][k]
            if t:
                t = t * inv
                rows[i] = [x - t * y for x, y in zip(rows[i], rows[k])]
    return True
