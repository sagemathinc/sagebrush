"""Whether eigen() takes a matrix as symmetric or Hermitian when 'symmetric' isn't given: one test for linear.py and
decomp.py.  The marks Z2a to Z2k are rows of rill-tests/basis/linear/BASIS.md, 131 of rill-tests/basis/decomp/BASIS.md."""

import collections
import fractions
import math

from ...adapt import NotSupported

Fraction = fractions.Fraction
EPS = 2.0 ** -52
LARGEST = math.ldexp(2.0 - EPS, 1023)

TOO_LARGE_TO_TELL = ("eigen() without 'symmetric' for a matrix whose elements add up beyond the largest number, "
                     "so that nothing says whether it counts as symmetric; symmetric = TRUE or "
                     "symmetric = FALSE gives the answer")
COMPLEX_TOO_LARGE = ("eigen() without 'symmetric' for a complex matrix whose elements add up beyond the largest "
                     "number, so that nothing says whether it counts as Hermitian")


def looks_symmetric(data, n):
    """isSymmetric() for the real or complex numbers of an n by n matrix, given by columns: the rows 1, 2, n - 1 and n
    [131] are held each against the conjugate of the column of the same number with the wide tolerance, all of them
    together with the narrow one (Z2a, Z2c)."""
    def row(i):
        return [(data[j * n + i], data[i * n + j].conjugate()) for j in range(n)]
    whole = _Pairs([pair for i in range(n) for pair in row(i)])
    if whole.beyond_range():                                                # Z2h
        raise NotSupported(COMPLEX_TOO_LARGE if any(isinstance(e, complex) for e in data) else TOO_LARGE_TO_TELL)
    return whole.within(100 * EPS) and all(_Pairs(row(i)).within(800 * EPS) for i in sorted({0, 1, n - 2, n - 1} & set(range(n))))


class _Pairs:
    """The pairs whose two numbers differ.  Doubles decide where the two sides of a question are further apart than all
    their roundings (each sum is rounded once, each length to a few units: 1e-9 is far above that); beside the edge
    the exact numbers of _Apart do."""

    def __init__(self, pairs):
        self.pairs = [(x, y) for x, y in pairs if x != y]
        self.exact = None

    def _apart(self):
        if self.exact is None:
            self.exact = _Apart(self.pairs)
        return self.exact

    def beyond_range(self):
        # (each size over 2^40, so that no sum of fewer than 2^40 leaves the range)
        size = math.fsum(_length(x, 40) for x, _ in self.pairs)
        if size < math.ldexp(LARGEST, -40) * (1 - 1e-9):
            return False
        return self._apart().sizes_above(Fraction(LARGEST))

    def within(self, tolerance):
        # (the sizes add up to a double, and so do the gaps, twice as large at most, over 4)
        if not self.pairs:
            return True
        size = math.fsum(_length(x, 2) for x, _ in self.pairs)
        gap = math.fsum(_length((x / 4 - y / 4) if abs(_real_top(x, y)) > 1e300 else (x - y) / 4, 0) for x, y in self.pairs)
        least = len(self.pairs) * tolerance / 4
        bound = tolerance * size if size > least else least
        if 1e-280 < bound and abs(size - least) > 1e-9 * least and abs(gap - bound) > 1e-9 * bound:
            return gap < bound
        return self._apart().within(tolerance)


def _real_top(x, y):
    return max(abs(x.real), abs(x.imag), abs(y.real), abs(y.imag))


def _length(z, k):
    """The size of a number, over 2^k."""
    return math.hypot(math.ldexp(z.real, -k), math.ldexp(z.imag, -k)) if isinstance(z, complex) else math.ldexp(abs(z), -k)


class _Apart:
    """The pairs whose two numbers differ, with the squares of two kinds of length, all exact: how
    far the numbers are apart, and how large the first one is (Z2i to Z2k)."""

    def __init__(self, pairs):
        pairs = [[(Fraction(e.real), Fraction(e.imag)) for e in pair] for pair in pairs
                 if pair[0] != pair[1]]
        self.gaps = [(p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 for p, q in pairs]
        self.sizes = [p[0] ** 2 + p[1] ** 2 for p, _ in pairs]

    def sizes_above(self, bound):
        return _compare_lengths(self.sizes, [bound ** 2]) > 0

    def within(self, tolerance):
        """Whether the mean gap is at most the tolerance, taken relative to the mean size if that
        is above the tolerance itself. Both means are over the same pairs, so sums will do."""
        n, t = len(self.gaps), Fraction(tolerance)
        if self.sizes_above(n * t):
            return _compare_lengths(self.gaps, [t * t * e for e in self.sizes]) <= 0
        return _compare_lengths(self.gaps, [(n * t) ** 2]) <= 0


def _compare_lengths(left, right):
    """1, 0 or -1: the sum of the square roots of the fractions on the left against the one on the
    right. 0 also stands for sums that 240 bits don't tell apart (Z2k)."""
    left, right = _gathered(left), _gathered(right)
    if len(left) <= 1 and len(right) <= 1:                                  # Z2j
        return _order(sum(left), sum(right))
    if len(left) == 1 and len(right) == 2:
        return -_two_against_one(*right, *left)
    if len(left) == 2 and len(right) == 1:
        return _two_against_one(*left, *right)
    (low, high), (least, most) = _between(left), _between(right)
    return 1 if low > most else -1 if high < least else 0


def _gathered(squares):
    """The same sum of roots with equal terms made one: k roots of q are the root of k^2 q."""
    return [k * k * q for q, k in sorted(collections.Counter(squares).items()) if q]


def _order(x, y):
    return (x > y) - (x < y)


def _two_against_one(p, q, z):
    """sqrt(p) + sqrt(q) against sqrt(z), by squaring twice (Z2j)."""
    rest = z - p - q
    return 1 if rest < 0 else _order(4 * p * q, rest * rest)


def _between(squares):
    """Two fractions with the sum of the square roots between them."""
    roots = [_cut_root(q) for q in squares]
    return sum(r for r, _ in roots), sum(r + unit for r, unit in roots)


def _cut_root(q):
    """The square root of a fraction above 0, cut off after 240 bits or more, and the unit of the
    last bit."""
    half = 242 - (q.numerator.bit_length() - q.denominator.bit_length()) // 2
    unit = Fraction(2) ** -half
    return math.isqrt(math.floor(q / unit ** 2)) * unit, unit
