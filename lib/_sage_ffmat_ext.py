"""Matrices over GF(p^n), n > 1, by the engine's matrices over GF(p), for
lib/_sage_ffmat.py, which imports this at the first product or echelon form
large enough to gain (admits, below).

A matrix is here a flat array('Q') of the coefficients of its entries, row
by row, each entry's n coefficients from the constant term up.  With g the
field's generator, let T(x) be the n x n matrix over GF(p) whose row u has
the coefficients of g^u x.  Then the coefficients of a b are the row vector
of a times T(b), and T is an injective homomorphism of rings.

Products.  By the first fact, writing A (r x k) as an r x kn matrix of
coefficients and T(B) for the kn x cn matrix of the blocks T(b), the
coefficients of A B are those of A times T(B), one product over GF(p).

Reduced echelon forms.  The rows of T(A) are the g^u (row i of A), so they
span over GF(p) the row space of A over GF(q).  If E is A's reduced echelon
form, T(E) has the same row space, and it is itself in reduced echelon form:
T(1) is the identity and T(0) zero, so a pivot column of E gives n pivot
columns, and left of them a block row is 0.  The reduced form of a row space
is unique, hence T(A) reduces to T(E); row 0 of each block has the
coefficients of E's row.

How one can tell that the answers are right.  The loops of _sage_ffmat.py do
the same by the definitions, entry by entry, and need nothing of the above:
test/ffmat_ext.py compares the two ways exactly, on random and on degenerate
matrices over 14 fields.  sage-tests/test_ff_ext_matrix_engine.sage has
Sage's own answers.  A characteristic polynomial is read from K A K^-1 only
after the shape that gives it has been checked there (charpoly_blocks).
"""

from array import array as _array

import _sage_ff as _ff
import _sage_ffmat as _fm
import _sage_ffmat_bin as _bin

# (tests: False keeps every matrix on the loops)
ENABLED = True
# the least number of products of field elements that comes here
_MIN = 200


def admits(base, r, k, c):
    """p when an r x k by k x c product over base (an echelon form of an r x
    c matrix: k = min(r, c)) comes here, else None: a field GF(p^n) with p
    below 2^63, enough work, and the largest matrix over GF(p), with its
    copies, within the engine's frame and this process's budget."""
    if not ENABLED or min(r, k, c) < 1 or r * k * c < _MIN or not _ff._SBW1_LE:
        return None
    n = base._n
    # (the loops are faster where the field's degree is large against the
    # size: about there by measurement, 6 x 6 over GF(2^128) to GF(2^200))
    if r * k * c < 4 * n:
        return None
    p = _ff._engine_prime(base._prime_field)
    if not p:
        return None
    # The largest request: that of _blocks (the matrix, n per entry, and
    # the table, n^3), of a product (A, n per entry, and T(B), n^2 per
    # entry) or of an echelon form (T(A), n^2 per entry); the replies are
    # no larger than T of a matrix.  All of them are held at once at worst.
    m = max(r * c, k * c, r * k)
    largest = max(n * m + n ** 3, n * r * k + n * n * k * c, n * n * m)
    held = n ** 3 + 2 * n * n * m + 3 * n * m
    if 8 * largest + 256 > _bin._ech_frame_cap() or 48 * held + _bin._ECH_SLACK > _bin._ech_bound():
        return None
    return p


def _pack(rows):
    out = _array("Q")
    for row in rows:
        out.extend([t for x in row for t in x._c])
    return out


def _unpack(w, base, c):
    n = base._n
    w = w.tolist()
    make = _ff.FiniteFieldElement
    m = [make(base, tuple(w[i:i + n])) for i in range(0, len(w), n)]
    return [m[i:i + c] for i in range(0, len(m), c)]


def _times(a, b, base, p, r, k, c):
    """The r x c product over GF(p) of the words a (r x k) and b (k x c)."""
    F = base._prime_field
    rd = _bin._mul_request(_bin._mul_pack(a, b, r, k, c, p), F, r, k, c, p)
    if rd is None or int.from_bytes(rd.take(4), "little") != 1 or rd.u641() != r * c:
        raise RuntimeError("Sagebrush engine: a malformed nmod_mat_mul reply")
    return _bin._ech_words(rd, r, c)


def _blocks(w, base, p, r, c):
    """T of the r x c matrix w: rn x cn words."""
    n = base._n
    f = base._f
    # row l: the coefficients of g^l, g^(l+1), ..., g^(l+n-1)
    power = [1] + [0] * (n - 1)
    powers = []
    for _ in range(2 * n - 1):
        powers.extend(power)
        top = power[-1]
        power = [(s - top * int(t)) % p for s, t in zip([0] + power[:-1], f)]
    table = _array("Q")
    for l in range(n):
        table.extend(powers[l * n:(l + n) * n])
    t = _times(w, table, base, p, r * c, n, n * n)
    out = _array("Q")
    nn = n * n
    for i in range(0, r * c * nn, c * nn):
        for u in range(0, nn, n):
            for j in range(i + u, i + c * nn, nn):
                out.extend(t[j:j + n])
    return out


def _mul(a, b, base, p, r, k, c):
    n = base._n
    return _times(a, _blocks(b, base, p, k, c), base, p, r, k * n, c * n)


def _reduce(w, base, p, r, c, want_rows):
    """(the reduced echelon form's words or None, the pivot columns)."""
    n = base._n
    box = _bin._ech_bin_call(_blocks(w, base, p, r, c), base._prime_field, r * n, c * n, p, want_rows)
    if box is None:
        raise RuntimeError("Sagebrush engine: a malformed nmod_echelon reply")
    piv, _, rd = box
    piv = [int(j) // n for j in piv[::n]]
    if not want_rows:
        return None, piv
    t = _bin._ech_words(rd, r * n, c * n)
    out = _array("Q")
    for i in range(0, len(t), c * n * n):
        out.extend(t[i:i + c * n])
    return out, piv


def product(arows, brows, base, p, r, k, c):
    return _unpack(_mul(_pack(arows), _pack(brows), base, p, r, k, c), base, c)


def echelon(rows, base, p, c, want_rows):
    """(the reduced echelon form's rows or None, the pivot columns)."""
    w, piv = _reduce(_pack(rows), base, p, len(rows), c, want_rows)
    return _unpack(w, base, c) if want_rows else None, piv


def _take(w, n, c, rows, cols):
    """The words of the submatrix of w (c columns) in the given rows and
    columns."""
    out = _array("Q")
    for i in rows:
        for j in cols:
            t = (i * c + j) * n
            out.extend(w[t:t + n])
    return out


def _det(w, base, m):
    p = admits(base, m, m, m)
    if not p:
        return _fm._small_det(_unpack(w, base, m), base, m)
    # The upper half U = [B C], B its pivot columns, has the reduced form
    # [1 R], R = B^-1 C; with the lower half [D E] in the same order of
    # columns, det [B C; D E] = det B det(E - D R).
    n = base._n
    h = m // 2
    top, piv = _reduce(w[:h * m * n], base, p, h, m, True)
    if len(piv) < h:
        return base.zero()
    rest = sorted(set(range(m)) - set(piv))
    low = range(h, m)
    dr = _mul(_take(w, n, m, low, piv), _take(top, n, m, range(h), rest), base, p, m - h, h, m - h)
    e = _take(w, n, m, low, rest)
    s = _array("Q", [(x - y) % p for x, y in zip(e, dr)])
    d = _det(_take(w, n, m, range(h), piv), base, h) * _det(s, base, m - h)
    # the sign of the order of columns piv + rest: its inversions
    return -d if sum(j - i for i, j in enumerate(piv)) % 2 else d


def det(rows, base):
    return _det(_pack(rows), base, len(rows))


def _transpose(w, n, r, c):
    out = _array("Q")
    for j in range(c):
        for i in range(r):
            t = (i * c + j) * n
            out.extend(w[t:t + n])
    return out


def charpoly_blocks(rows, base, p):
    """Monic polynomials (their coefficients, constant term first) whose
    product is the characteristic polynomial of the m x m matrix A.

    Chains e_i, e_i A, e_i A^2, ... from the unit vectors, doubled in length
    by products with A, A^2, A^4, ... (Keller-Gehrig, Theoretical Computer
    Science 36 (1985) 309-317) and cut at the first vector that depends on
    those before it.  That the chains K found are a basis in which A is
    block triangular with companion blocks is checked on K A K^-1 itself,
    and the characteristic polynomial is read there; None if it fails."""
    m = len(rows)
    n = base._n
    one = [1] + [0] * (n - 1)
    a = _pack(rows)
    v = _array("Q", [0]) * (m * m * n)
    for i in range(m):
        v[i * (m + 1) * n] = 1
    chain = [1] * m
    power, size = a, 1
    row = m * n
    while size in chain:
        w = _mul(v, power, base, p, len(v) // row, m, m)
        cand = _array("Q")
        length = []
        at = 0
        for l in chain:
            cand.extend(v[at * row:(at + l) * row])
            if l == size:
                cand.extend(w[at * row:(at + l) * row])
            length.append(2 * l if l == size else l)
            at += l
        total = len(cand) // row
        # the rows independent of those before them: the transpose's pivots
        kept = set(_reduce(_transpose(cand, n, total, m), base, p, m, total, False)[1])
        v = _array("Q")
        chain = []
        at = 0
        for l in length:
            k = 0
            while k < l and at + k in kept:
                k += 1
            v.extend(cand[at * row:(at + k) * row])
            chain.append(k)
            at += l
        size *= 2
        if size in chain:
            power = _mul(power, power, base, p, m, m, m)
    if len(v) != m * row:
        return None
    # X = K A K^-1 from X K = K A: [K^t | (K A)^t] reduces to [1 | X^t]
    ka = _mul(v, a, base, p, m, m, m)
    kt, kat = _transpose(v, n, m, m), _transpose(ka, n, m, m)
    aug = _array("Q")
    for i in range(m):
        aug.extend(kt[i * row:(i + 1) * row])
        aug.extend(kat[i * row:(i + 1) * row])
    x, piv = _reduce(aug, base, p, m, 2 * m, True)
    if piv != list(range(m)):
        return None
    x = _transpose(_take(x, n, 2 * m, range(m), range(m, 2 * m)), n, m, m)
    out = []
    at = 0
    for l in chain:
        if not l:
            continue
        for i in range(at, at + l - 1):
            t = x[i * row:(i + 1) * row].tolist()
            if t[(i + 1) * n:(i + 2) * n] != one or sum(1 for y in t if y) != 1:
                return None
        t = x[(at + l - 1) * row:(at + l) * row].tolist()
        if any(t[(at + l) * n:]):
            return None
        q = [-e for e in _unpack(_array("Q", t[at * n:(at + l) * n]), base, l)[0]]
        out.append(q + [base.one()])
        at += l
    return out
