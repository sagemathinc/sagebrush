"""Enumerative combinatorics, as in Sage: integer partitions, compositions,
finite sets and their subsets, combinations, permutations, and the counting
functions (number_of_partitions, Stirling and Bell numbers).  Objects list
in Sage's order and print as Sage prints them."""

import itertools as _it
import math as _math
import operator as _op
from operator import index as _index


def _sa():
    import sage_all
    return sage_all


def _Z(n):
    return _sa().Integer(n)


def _key(v):
    # a stable order for Subsets of an unordered Python collection
    try:
        return (0, v + 0, "")
    except TypeError:
        return (1, 0, repr(v))


def _sorted_members(items):
    try:
        return tuple(sorted(items, key=_key))
    except (TypeError, ArithmeticError):
        return tuple(sorted(items, key=repr))


def _int(v, error=TypeError):
    """v as an int; a value that is not an integer (2.9, "2") is refused,
    never truncated: a number (2.9, 1/2) with the error given, a TypeError
    for an argument as in Sage, a ValueError for an entry or a rank."""
    if isinstance(v, (str, bytes)):
        raise TypeError("%r is not an integer" % (v,))
    try:
        i = int(v)
    except (TypeError, ValueError):
        raise TypeError("%r is not an integer" % (v,))
    if i != v:
        raise error("%r is not an integer" % (v,))
    return i


def _nonneg(v, name="n"):
    i = _int(v)
    if i < 0:
        raise ValueError("%s must be a non-negative integer, not %d" % (name, i))
    return i


def _is_int(v):
    # an integer argument (Permutations(3)) rather than a collection; a real
    # number is neither, even 3.0, nor is a residue such as Mod(3, 8), as in
    # Sage. (Having __index__ is not enough: a NumPy array has it, and 1/2.)
    # Sage takes no symbolic number here either, though SR(3) is an index.
    try:
        _index(v)
    except TypeError:
        return False
    from _parents import _is_expression
    from _sage_ff import IntegerMod
    return not (isinstance(v, IntegerMod) or _is_expression(v))


def _members(v):
    """The collection v; a rational number is the collection of itself for
    Combinations and Subsets, as in Sage."""
    return [v] if isinstance(v, _sa().Rational) else v


def _same(a, b):
    try:
        return bool(a == b)
    except Exception:
        return a is b


def _groups(elts):
    """The distinct elements by equality, in order of first occurrence, and
    their multiplicities (hashable or not)."""
    reps, counts = [], []
    for v in elts:
        for i, r in enumerate(reps):
            if _same(r, v):
                counts[i] += 1
                break
        else:
            reps.append(v)
            counts.append(1)
    return reps, counts


def _choices(counts, k):
    """The multiplicity vectors x (sum k, 0 <= x_i <= counts[i]), as many of
    the first element as possible first: Sage's order, itertools' for
    distinct elements.  Work is proportional to the output."""
    n = len(counts)
    room = [0] * (n + 1)
    for i in range(n - 1, -1, -1):
        room[i] = room[i + 1] + counts[i]
    if not 0 <= k <= room[0]:
        return
    x = [0] * n
    if k == 0:
        yield x
        return

    def options(i, remaining):
        return iter(range(min(counts[i], remaining), max(0, remaining - room[i + 1]) - 1, -1))

    stack = [(k, options(0, k))]
    while stack:
        i = len(stack) - 1
        remaining, choices = stack[-1]
        v = next(choices, None)
        if v is None:
            stack.pop()
            continue
        x[i] = v
        if i + 1 == n:
            yield list(x)
        else:
            remaining -= v
            stack.append((remaining, options(i + 1, remaining)))


def _arrangements(counts, k):
    """The sequences of k group indices using index g at most counts[g]
    times, in lexicographic order (each distinct arrangement once)."""
    if not 0 <= k <= sum(counts):
        return
    if all(c == 1 for c in counts):
        yield from _it.permutations(range(len(counts)), k)
        return
    left = list(counts)
    seq = []
    indices = range(len(left))
    stack = [iter(indices)]
    while stack:
        if len(seq) == k:
            yield list(seq)
        else:
            g = next((g for g in stack[-1] if left[g]), None)
            if g is not None:
                left[g] -= 1
                seq.append(g)
                stack.append(iter(indices))
                continue
        stack.pop()
        if seq:
            left[seq.pop()] += 1


# Combinations(..., k) and Permutations(..., k) of a multiset count from the
# engine from these k on: one series_pow per distinct multiplicity (m
# elements of multiplicity c give (1 + x + ... + x^c)^m, or
# (sum_{j <= c} x^j / j!)^m for arrangements) and a series_mul joining them,
# all mod x^(k+1), exact (raw numerators over one denominator).  Each op
# admits its own memory and refuses past its fixed caps.  Measured through
# the engine's JSON calls against the quadratic loops below (TIMING in the PR).
_ENGINE_CHOICES_MIN = 100
_ENGINE_ARRANGEMENTS_MIN = 28
# the series ops' fixed limits (engine/web/src/series_ops.rs SERIES_MAX_REQUEST
# bytes of request; engine/arith/src/zseries.rs SERIES_N_MAX terms, B_MAX bits
# of an input coefficient or denominator): a request past them is not built;
# that input goes to the loop, decided from the input alone
_SERIES_REQUEST_MAX = 1 << 24
_SERIES_N_MAX = 1 << 17
_SERIES_COEFF_BITS = 1 << 12
_SERIES_REQUEST_SLACK = 256


def _hex_chars(xs):
    # an upper bound on len(",".join(format(x, "x") for x in xs))
    return sum(abs(x).bit_length() // 4 + 2 for x in xs)


def _series_raw(fn, **args):
    """The engine's series op fn in raw form: (numerators, denominator)."""
    from _sagebrush_lib._engine import call
    r = call(fn, raw=True, **args)
    c = r["c"]
    return ([int(t, 16) for t in c.split(",")] if c else []), int(r["d"], 16)


def _counts_engine(counts, k, arrangements):
    """The coefficient of x^k in prod_c (1 + x + ... + x^c), or k! times that of
    prod_c (sum_{j <= c} x^j / j!) (arrangements), by the engine's series ops
    over the distinct multiplicities; None when a request would pass the ops'
    fixed limits (checked from bounds before it is built) or an op refuses
    past its caps (a ValueError): the loop answers instead.  A memory refusal
    (SagebrushMemoryError) is raised, not retried."""
    from math import factorial
    room = _SERIES_REQUEST_MAX - _SERIES_REQUEST_SLACK
    if k + 1 > _SERIES_N_MAX:
        return None
    groups = {}
    for c in counts:
        if c:
            groups[c] = groups.get(c, 0) + 1
    hexl = lambda xs: ",".join(format(x, "x") for x in xs)
    if arrangements and groups:
        # every group's denominator top! (its largest value) within B_MAX bits,
        # checked before any request is built: the largest top decides, the
        # product stopping at the first factor past the limit
        f = 1
        for i in range(2, min(max(groups), k) + 1):
            f *= i
            if f.bit_length() > _SERIES_COEFF_BITS:
                return None
    n, acc = k + 1, None
    try:
        for c in sorted(groups):
            top = min(c, k)
            if arrangements:
                f = factorial(top)
                a, da = [f // factorial(j) for j in range(top + 1)], f
            else:
                a, da = [1] * (top + 1), 1
            args = dict(a=hexl(a), k=groups[c], n=n)
            if da != 1:
                args["da"] = format(da, "x")
            p = _series_raw("series_pow", **args)
            if acc is None:
                acc = p
            else:
                vals = acc[0] + p[0] + [acc[1], p[1]]
                if max(abs(x).bit_length() for x in vals) > _SERIES_COEFF_BITS:
                    return None
                if _hex_chars(vals) > room:
                    return None
                args = dict(a=hexl(acc[0]), b=hexl(p[0]), n=n)
                if acc[1] != 1:
                    args["da"] = format(acc[1], "x")
                if p[1] != 1:
                    args["db"] = format(p[1], "x")
                acc = _series_raw("series_mul", **args)
    except MemoryError:
        raise
    except ValueError:
        return None
    if acc is None:
        return 1 if k == 0 else 0
    nums, den = acc
    v = nums[k] if k < len(nums) else 0
    if arrangements:
        v *= factorial(k)
    q, r = divmod(v, den)
    if r:
        raise RuntimeError("multiset count: the engine's series gave a non-integer count")
    return q


def _count_choices(counts, k):
    # the coefficient of x^k in prod (1 + x + ... + x^c); an impossible k
    # is 0 before any storage or work
    if k is None:
        r = 1
        for c in counts:
            r *= c + 1
        return r
    if not 0 <= k <= sum(counts):
        return 0
    if k >= _ENGINE_CHOICES_MIN:
        v = _counts_engine(counts, k, False)
        if v is not None:
            return v
    return _choice_poly(counts, k)


def _choice_poly(counts, k):
    poly = [1] + [0] * k
    for c in counts:
        new = [0] * (k + 1)
        for d in range(k + 1):
            if poly[d]:
                for j in range(min(c, k - d) + 1):
                    new[d + j] += poly[d]
        poly = new
    return poly[k]


def _count_arrangements(counts, k):
    # an impossible k is 0; all of them (k = n) the multinomial
    # n!/prod(c!) directly; a partial arrangement k! times the coefficient
    # of x^k in prod (sum_{j <= c} x^j/j!)
    from math import factorial
    n = sum(counts)
    if not 0 <= k <= n:
        return 0
    if k == n:
        r = factorial(n)
        for c in counts:
            r //= factorial(c)
        return r
    if k >= _ENGINE_ARRANGEMENTS_MIN:
        v = _counts_engine(counts, k, True)
        if v is not None:
            return v
    return _arrangement_poly(counts, k)


def _arrangement_poly(counts, k):
    from fractions import Fraction
    from math import factorial
    poly = [Fraction(1)] + [Fraction(0)] * k
    for c in counts:
        new = [Fraction(0)] * (k + 1)
        for d in range(k + 1):
            if poly[d]:
                for j in range(min(c, k - d) + 1):
                    new[d + j] += poly[d] / factorial(j)
        poly = new
    return int(poly[k] * factorial(k))


# --------------------------------------------------------------- counting

# number_of_partitions(n) from the engine from this n on (its series_euler
# and zpoly_divrem, each admitting its own memory and refusing past its fixed
# caps): measured through the engine's JSON calls against the quadratic loop
# below (TIMING in the PR).
_ENGINE_PARTITIONS_MIN = 256


def _partitions_engine(n):
    """p(n) from the engine, or None when an op refuses past its fixed caps
    (a ValueError: the loop answers instead).  1 / E(q) mod q^(n+1), E the
    Euler product prod_(m>=1) (1 - q^m): with rev = q^n E(1/q) (monic, E(0) =
    1), q^(2n) = Q rev + R, deg R < n, and Q reversed is 1 / E mod q^(n+1), so
    p(n) is Q's constant term.  A memory refusal (SagebrushMemoryError) is
    raised, not retried."""
    from _sagebrush_lib._engine import call
    try:
        e = call("series_euler", n=n + 1)
        coeffs = e.split(",") if e else []
        coeffs += ["0"] * (n + 1 - len(coeffs))
        rev = ",".join(reversed(coeffs))
        q = call("zpoly_divrem", a="0," * (2 * n) + "1", b=rev)["q"]
    except MemoryError:
        raise
    except ValueError:
        return None
    first = q.split(",", 1)[0] if q else "0"
    return int(first, 16)


# number_of_partitions(n) by the Hardy-Ramanujan-Rademacher formula (the
# engine's partitions_p, certified: every term's error proven, the integer
# the only one within 1/2 of the sum) for these n: from the crossover with
# the Euler-product route above (measured through the JSON calls: 0.64 ms
# against 0.78 ms at n = 300, 0.82 against 0.70 at 350), to the engine's
# largest (partitions_hrr::N_MAX).  Decided from n alone: an engine error is
# raised, never sent to another route.
_ENGINE_HRR_MIN = 350
_ENGINE_HRR_MAX = 50000000000


def _partitions_hrr(n):
    """p(n) from the engine's partitions_p (hexadecimal)."""
    from _sagebrush_lib._engine import call
    return int(call("partitions_p", n=n), 16)


def number_of_partitions(n):
    """The number of partitions of n.

    EXAMPLES::

        sage: number_of_partitions(10), number_of_partitions(100)
        (42, 190569292)

    From n = 256 on, the engine's (the reciprocal of Euler's product), and
    from n = 350 the Hardy-Ramanujan-Rademacher formula, certified::

        sage: number_of_partitions(256), number_of_partitions(1000) % 10^9
        (365749566870782, 149727991)
        sage: number_of_partitions(10^7) % 10^9
        677288980
    """
    n = int(_Z(n))
    if n < 0:
        raise ValueError("n (=%d) must be a nonnegative integer" % n)
    if _ENGINE_HRR_MIN <= n <= _ENGINE_HRR_MAX:
        return _Z(_partitions_hrr(n))
    if n >= _ENGINE_PARTITIONS_MIN:
        v = _partitions_engine(n)
        if v is not None:
            return _Z(v)
    return _Z(_passes(n, range(1, n + 1))[n])


def stirling_number2(n, k):
    """The Stirling number of the second kind S(n, k): the partitions of an
    n-set into k blocks.

    EXAMPLES::

        sage: stirling_number2(5, 2), stirling_number2(10, 4)
        (15, 34105)
    """
    n, k = _int(n), _int(k)
    if n < 0 and k < 0:
        # (the recurrence, run back to negative n and k, gives the other kind)
        return stirling_number1(-k, -n)
    if k < 0 or k > n:
        return _Z(0)
    if k == 0:
        return _Z(int(n == 0))
    # (by the time of each way, measured in one unit: k (n - k) steps of the
    # recurrence on numbers of at most the size of the result, or k powers of
    # n log2(k) bits)
    size = n * k.bit_length()
    kbits = size // 1000 + 1
    if (n - k) * (8000 + min(size, 2 * (n - k) * n.bit_length())) > 8000 * kbits * min(kbits, 80):
        # (the surjections onto k blocks, by inclusion and exclusion, over k!)
        if k > 1:
            _admit_numbers(4, size, "stirling_number2(%d, %d)" % (n, k))
        total, binomial, factorial = 0, 1, 1
        for j in range(k):
            total += (-binomial if j & 1 else binomial) * (k - j) ** n
            binomial = binomial * (k - j) // (j + 1)
            factorial *= j + 1
        return _Z(total // factorial)
    return _Z(_stirling_band(n, k, True, "stirling_number2(%d, %d)" % (n, k)))


def _stirling_band(n, k, second, what):
    """The Stirling number of the second kind S(n, k), or of the first c(n, k), k >= 1: by the recurrence
    t(i, j) = f t(i - 1, j) + t(i - 1, j - 1), f = j or i - 1, on the diagonals 0 to n - k when k is the smaller;
    else by the second-order Eulerian numbers E(d, j), d = n - k (Graham, Knuth, Patashnik, Concrete Mathematics,
    6.2): S(n, n - d) = sum E(d, j) C(n + d - 1 - j, 2 d) and c(n, n - d) = sum E(d, j) C(n + j, 2 d), j < d."""
    d = n - k
    # (t(n, k) <= n^(2 d), and <= n^n)
    _admit_numbers(min(k, d) + 1, min(2 * d, n) * n.bit_length(), what)
    if k < d:
        # (row[j] is t(j + e, j), e from 0 to d; t(e, 0) = 0 for e > 0)
        row = [1] * (k + 1)
        for e in range(1, d + 1):
            row[0] = 0
            for j in range(1, k + 1):
                row[j] = (j if second else j + e - 1) * row[j] + row[j - 1]
        return row[k]
    if d == 0:
        return 1
    euler = [1]
    for m in range(2, d + 1):
        # (E(m, j) = (j + 1) E(m - 1, j) + (2 m - 1 - j) E(m - 1, j - 1))
        euler = [(j + 1) * (euler[j] if j < m - 1 else 0) + ((2 * m - 1 - j) * euler[j - 1] if j else 0) for j in range(m)]
    # (C(x, 2 d) for x from n on, each from the one before)
    x, total = n, 0
    binomial = _math.comb(n, 2 * d)
    for e in reversed(euler) if second else euler:
        total += e * binomial
        x += 1
        binomial = binomial * x // (x - 2 * d) if x > 2 * d else int(x == 2 * d)
    return total


def stirling_number1(n, k):
    """The unsigned Stirling number of the first kind: the permutations of n
    letters with k cycles.

    EXAMPLES::

        sage: stirling_number1(5, 2), stirling_number1(4, 4)
        (50, 1)
    """
    n, k = _int(n), _int(k)
    if n < 0 and k < 0:
        # (the recurrence, run back to negative n and k, gives the other kind)
        return stirling_number2(-k, -n)
    if k < 0 or k > n:
        return _Z(0)
    if k == 0:
        return _Z(int(n == 0))
    return _Z(_stirling_band(n, k, False, "stirling_number1(%d, %d)" % (n, k)))


def bell_number(n):
    """The Bell number B(n): the partitions of an n-set.

    EXAMPLES::

        sage: [bell_number(n) for n in range(8)]
        [1, 1, 2, 5, 15, 52, 203, 877]
    """
    n = _int(n)
    if n < 0:
        raise ArithmeticError("Bell numbers not defined for negative indices")
    _admit_numbers(n + 1, n * n.bit_length(), "bell_number(%d)" % n)
    row = [1]
    for _ in range(n):
        new = [row[-1]]
        for v in row:
            new.append(new[-1] + v)
        row = new
    return _Z(row[0])


# --------------------------------------------------------------- partitions

def _order(op):
    # (lexicographic order of the entries, against a list too; a tuple or a number has no order with it)
    def compare(self, other):
        a, b = (x._p if isinstance(x, Partition) else x._l if isinstance(x, Permutation) else x for x in (self, other))
        return op(a, b) if isinstance(b, list) else NotImplemented
    return compare


class _Element:
    """An element that knows the family it was made in."""

    # the family; an integer n for the whole family of that size (made when
    # asked for); None for the family of every size
    _parent = None

    def parent(self):
        P = self._parent
        if P is None:
            return self._family()() if hasattr(self, "_family") else type(self)
        return self._family()(P) if isinstance(P, int) else P


class Partition(_Element):
    """An integer partition, weakly decreasing parts.

    EXAMPLES::

        sage: p = Partition([3, 1]); p
        [3, 1]
        sage: p.conjugate(), p.size(), p.length(), p.hook_lengths()
        ([2, 1, 1], 4, 2, [[4, 2, 1], [1]])
        sage: p.parent(), Partitions(4)([3, 1]).parent()
        (Partitions, Partitions of the integer 4)
    """

    @staticmethod
    def _family():
        return Partitions

    def __init__(self, parts):
        if isinstance(parts, Partition):
            self._parent = parts._parent
        parts = [_int(v, ValueError) for v in parts]
        while parts and parts[-1] == 0:
            parts.pop()
        if any(parts[i] < parts[i + 1] for i in range(len(parts) - 1)) or any(v < 0 for v in parts):
            raise ValueError("%s is not an element of Partitions" % (parts,))
        self._p = parts

    def __repr__(self):
        return repr(self._p)

    def _latex_(self):
        # (the list it prints as; Sage draws a Young diagram)
        return r"\left[" + ", ".join(map(str, self._p)) + r"\right]"

    def __eq__(self, other):
        # (a list of the same parts, as in Sage; a tuple never, B71-F7)
        if isinstance(other, Partition):
            return self._p == other._p
        if isinstance(other, Permutation):
            return self._p == other._l
        if isinstance(other, list):
            return self._p == other
        return NotImplemented

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    __lt__, __le__, __gt__, __ge__ = _order(_op.lt), _order(_op.le), _order(_op.gt), _order(_op.ge)

    def __add__(self, other):
        """The parts followed by a list's, as a list.

        EXAMPLES::

            sage: Partition([3, 2]) + [5], sorted([Partition([4, 1]), Partition([3, 2])])
            ([3, 2, 5], [[3, 2], [4, 1]])
        """
        return self.to_list() + other if isinstance(other, list) else NotImplemented

    def index(self, part):
        return _Z(self._p.index(part))

    def __hash__(self):
        return hash(tuple(self._p))

    def __iter__(self):
        return (_Z(v) for v in self._p)

    def __len__(self):
        return len(self._p)

    def __getitem__(self, i):
        r = self._p[i]
        return [_Z(v) for v in r] if isinstance(i, slice) else _Z(r)

    def size(self):
        return _Z(sum(self._p))

    def length(self):
        return _Z(len(self._p))

    def conjugate(self):
        if not self._p:
            return self._sized([])
        _admit_parts(self._p[0])
        heights = []
        for i in range(len(self._p) - 1, -1, -1):
            heights.extend([i + 1] * (self._p[i] - len(heights)))
        return self._sized(heights)

    def _sized(self, parts):
        # (a partition of the same size, in the family of that size)
        c = Partition(parts)
        c._parent = sum(self._p)
        return c

    def cells(self):
        _admit_parts(sum(self._p))
        return [(_Z(i), _Z(j)) for i, row in enumerate(self._p) for j in range(row)]

    def corners(self):
        return [(_Z(i), _Z(row - 1)) for i, row in enumerate(self._p)
                if i + 1 == len(self._p) or row > self._p[i + 1]]

    def content(self, r, c, multicharge=(0,)):
        return multicharge[0] + _Z(c - r)

    def arm_length(self, i, j):
        if i >= len(self._p) or j >= self._p[i]:
            raise ValueError("the cell is not in the diagram")
        return _Z(self._p[i] - j - 1)

    def _height(self, j):
        if not self._p or j >= self._p[0]:
            raise IndexError("list index out of range")
        if j < 0:
            j += self._p[0]
            if j < 0:
                raise IndexError("list index out of range")
        # The rows meeting this column form a prefix.
        lo, hi = 0, len(self._p)
        while lo < hi:
            mid = (lo + hi) // 2
            if self._p[mid] > j:
                lo = mid + 1
            else:
                hi = mid
        return lo

    def leg_length(self, i, j):
        if j >= (self._p[0] if self._p else 0):
            raise ValueError("the cell is not in the diagram")
        height = self._height(j)
        if i >= height:
            raise ValueError("the cell is not in the diagram")
        return _Z(height - i - 1)

    def arm_lengths(self, flat=False):
        _admit_parts(sum(self._p))
        rows = [[_Z(j) for j in range(row - 1, -1, -1)] for row in self._p]
        return list(_it.chain.from_iterable(rows)) if flat else rows

    def leg_lengths(self, flat=False):
        _admit_parts(sum(self._p))
        c = self.conjugate()._p
        rows = [[_Z(c[j] - i - 1) for j in range(row)] for i, row in enumerate(self._p)]
        return list(_it.chain.from_iterable(rows)) if flat else rows

    def hook_length(self, i, j):
        return self.leg_length(i, j) + self.arm_length(i, j) + 1

    def upper_hook(self, i, j, alpha):
        return alpha * (self._p[i] - j) + self._height(j) - i - 1

    def lower_hook(self, i, j, alpha):
        return alpha * (self._p[i] - j - 1) + self._height(j) - i

    def hook_lengths(self):
        _admit_parts(sum(self._p))
        c = self.conjugate()._p
        return [[_Z(self._p[i] - j + c[j] - i - 1) for j in range(self._p[i])] for i in range(len(self._p))]

    def hooks(self):
        return sorted(_it.chain.from_iterable(self.hook_lengths()), reverse=True)

    def frobenius_coordinates(self):
        d = sum(row > i for i, row in enumerate(self._p))
        arms = [_Z(self._p[i] - i - 1) for i in range(d)]
        legs = []
        height = len(self._p)
        for i in range(d):
            while self._p[height - 1] <= i:
                height -= 1
            legs.append(_Z(height - i - 1))
        return arms, legs

    def to_exp(self, k=0):
        top = self._p[0] if self._p else 0
        n = max(k if type(k) is int else self._exp_length(k, top), top)
        _admit_parts(n)
        counts = [_Z(0)] * n
        for part in self._p:
            counts[part - 1] += 1
        return counts

    def _exp_length(self, k, top):
        """The length k asks of to_exp. As in Sage, a k below the largest part need not be an integer, and an empty
        partition has no largest part."""
        from fractions import Fraction
        from _parents import _is_expression
        from sage_all import _index_value
        error = TypeError("%s is not an integer" % (k,))
        if k is None and self._p:
            return top
        if type(k) is Fraction:
            raise error
        if _is_expression(k):
            try:
                return _index_value(k)
            except (TypeError, ValueError):
                # (a constant: of an expression in x nothing is known; not >= holds for I, as Sage compares it)
                if self._p and not k.variables() and str(k) != "NaN" and not bool(k >= top):
                    return top
                raise error from None
        if bool(k < top) and self._p:
            return top
        if isinstance(k, Fraction):
            raise error
        return _op.index(k)

    def dominates(self, p2):
        excess = 0
        for a, b in _it.zip_longest(self._p, p2, fillvalue=0):
            excess += a - b
            if excess < 0:
                return False
        return True

    def sign(self):
        return _Z((-1) ** (sum(self._p) - len(self._p)))

    def centralizer_size(self, t=0, q=0):
        from _parents import _is_expression
        if self._p and _is_expression(t) and t == q:
            # A constant may already make a denominator zero. Only cancel
            # symbolic factors that are defined at the given specialization.
            if t.is_constant() and any((1 - t ** part).is_zero() for part in self._p):
                raise ZeroDivisionError("symbolic division by zero")
            return _sa().SR(self.centralizer_size())
        z = _sa().Rational(1) if t or q else _Z(1)
        for part, group in _it.groupby(self._p):
            for multiplicity, _ in enumerate(group, 1):
                z *= part * multiplicity
                if t or q:
                    z = z * (1 - q ** part) / (1 - t ** part)
        return z

    def _beta_numbers(self):
        # Bead positions on the abacus, in decreasing order.
        return [row + len(self._p) - i - 1 for i, row in enumerate(self._p)]

    def is_core(self, k):
        k = _int(k)
        if k <= 0:
            return True
        beads = set(self._beta_numbers())
        return all(b < k or b - k in beads for b in beads)

    def core(self, length):
        k = _int(length)
        if not k:
            raise ZeroDivisionError("Integer modulo by zero")
        if k < 0:
            return self
        # Slide every bead as far down its residue class as possible.
        positions = {}
        packed = []
        for b in self._beta_numbers():
            r = b % k
            pos = positions.get(r, r)
            packed.append(pos)
            positions[r] = pos + k
        packed.sort(reverse=True)
        return Partition(b - len(packed) + i + 1 for i, b in enumerate(packed))

    def quotient(self, length):
        k = _int(length)
        if not k:
            raise ZeroDivisionError("Integer modulo by zero")
        if k < 0:
            return []
        if k == 1:
            return self
        _admit_parts(k)
        runners = [[] for _ in range(k)]
        # Each bead contributes the number of gaps below it on its runner.
        # Rotate by the row count to agree with padding to a multiple of k.
        for b in reversed(self._beta_numbers()):
            runner = runners[(b - len(self._p)) % k]
            runner.append(b // k - len(runner))
        return tuple(Partition(reversed(runner)) for runner in runners)

    def to_list(self):
        return [_Z(v) for v in self._p]


def _admit_parts(n):
    # A short input can expand into a diagram or sequence of arbitrary size.
    if n < 1024:
        return
    from _sage_enumerated import _admit_list
    _admit_list(n)


# (bytes of one level of an enumeration stack: the level's iterator and its
# entries in the parallel lists and the result.  Measured in pyjs as peak
# memory at depths 10^5 and 3 * 10^5: about 150 to 270 for compositions and
# 550 for partitions, so 600)
_STACK_LEVEL_BYTES = 600


def _admit_depth(depth, what):
    """Refuse an enumeration stack past a quarter of the memory figure,
    checked every 1024 levels: its depth follows the integer n
    (Compositions(n) is n levels deep before its first element), not an
    input's size."""
    if depth & 1023 == 0:
        import _capacity
        need = (depth + 1024) * _STACK_LEVEL_BYTES
        limit = _capacity.heap_figure() // 4
        if need > limit:
            import _memguard
            raise _memguard.memory_guard(what, need, limit, "one enumeration")


# (bytes of one number of a list of counts, besides its digits: its place in
# the list and its header in pyjs, 8 and 16 to 24, rounded up)
_COUNT_BYTES = 40


def _admit_numbers(count, bits, what):
    """Refuse, before it is made, a list of count numbers of up to the bits
    given, past a quarter of the memory figure."""
    import _capacity
    need = count * (_COUNT_BYTES + bits // 8)
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard(what, need, limit, "one count")


def _admit_counts(n, passes):
    """_admit_numbers for the numbers of partitions of 0, ..., n into parts
    of `passes` sizes: each at most (n + 1)^passes, and at most p(n) <
    e^(pi sqrt(2 n / 3)) < 2^(4 sqrt(n))."""
    from math import isqrt
    _admit_numbers(n + 1, min(passes * (n + 1).bit_length(), 4 * (isqrt(n) + 1)), "Counting partitions of %d" % n)


def _power_of_two(bits):
    # The exponent can itself be a powerset cardinality.
    import _capacity
    need = bits // 8 + 1
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("The cardinality", need, limit, "one integer")
    return 1 << bits


class EmptySetError(ValueError):
    """An empty family has no distinguished element."""


class _Family:
    """A family, equal to every family made from the same data."""

    def _key(self):
        raise TypeError("%s has no key" % type(self).__name__)

    def __eq__(self, other):
        if self is other:
            return True
        if not isinstance(other, _Family) or type(self) is not type(other):
            return NotImplemented
        return self._key() == other._key()

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        key = self._key()
        try:
            return hash((type(self).__name__, key))
        except TypeError:
            # (entries without a hash, such as lists)
            return hash((type(self).__name__, len(key)))


class _FiniteFamily(_Family):
    """Iterator fallbacks for finite families in their enumeration order."""

    def _own(self, x):
        x._parent = self
        return x

    # Multiset permutations and their wrappers have distinct iteration
    # and rank protocols. Listing must not change their positional API.
    _keep_unrank = False

    def is_finite(self):
        return True

    def _list(self, width=1, count=None):
        # An explicit list freezes positional lookup, but not iteration or
        # rank. Keep a private tuple so editing the returned list is harmless.
        if not hasattr(self, "_listed"):
            from _sage_enumerated import _admit_list, _families
            _admit_list(int(self.cardinality()) if count is None else count, width)
            self._listed = tuple(iter(self))
            _families.grown(self, len(self._listed) * (1 + int(width)))
            if not self._keep_unrank:
                self.unrank = self._listed_unrank
        return list(self._listed)

    def _listed_unrank(self, i):
        try:
            return self._listed[_int(i, ValueError)]
        except IndexError:
            raise ValueError("rank out of range")

    # (whether a slice makes unrank(-1) the last element, as an explicit list does)
    _slice_lists = True

    def _sliced_unrank(self, i):
        i = _op.index(i)  # (a place in a list: 2.0 is a TypeError)
        if i < 0:
            i += int(self.cardinality())
            if i < 0:
                raise ValueError("rank out of range")
        return type(self).unrank(self, i)

    def __getitem__(self, i):
        if isinstance(i, slice):
            if self._slice_lists and not self._keep_unrank and "unrank" not in self.__dict__:
                if i.start is None and i.step is None and i.stop is not None and i.stop >= 0:
                    # ([:k] short of the end reads no more than it returns, and changes nothing)
                    head = list(_it.islice(self, i.stop + 1))
                    if len(head) > i.stop:
                        return head[:-1]
                self.unrank = self._sliced_unrank
            if i.stop is not None and i.stop >= 0 and (i.start or 0) >= 0 and (i.step or 1) > 0:
                return list(_it.islice(self, i.start, i.stop, i.step))
            if self._keep_unrank:
                return self.list()[i]
            return [self.unrank(j) for j in range(*i.indices(int(self.cardinality())))]
        i = int(_Z(i))
        if i < 0:
            i += int(self.cardinality())
            if i < 0:
                raise IndexError("index out of range")
        return self.unrank(i)

    def first(self):
        return next(iter(self))

    def rank(self, x):
        return next((i for i, y in enumerate(self) if y == x), None)

    def unrank(self, i):
        i = _int(i, ValueError)
        if i < 0:
            raise ValueError("the rank must be greater than or equal to 0")
        for j, x in enumerate(self):
            if i == j:
                return x
        n = self.cardinality()
        if not n and getattr(self, "_keep_unrank", False):
            # Fresh empty multiset arrangements and their families have
            # no final position, just as for last().
            raise UnboundLocalError("empty enumeration has no rank")
        raise ValueError("the rank must be in the range from 0 to %s" % (n - 1))

    def an_element(self):
        try:
            return next(iter(self))
        except StopIteration:
            raise EmptySetError()

    def random_element(self):
        import random
        return self.unrank(random.randrange(int(self.cardinality())))


def _integer_lists(n, minp, maxp, lo, hi, slope, floor=(), ceiling=(),
                   allowed=None, reverse=False, min_slope=None):
    """Nonnegative parts in decreasing lexicographic order. A partition has
    slope <= 0. A composition can start afresh at maxp after each part.
    Bound the next part using the number of slots still available. Keep
    one iterator per part on an explicit stack (B71-F20)."""
    if not n and lo <= 0:
        if hi >= 0:
            yield []
        return

    def options(remaining, top, depth):
        # With no length bound, nonnegative vectors may be extended
        # by arbitrarily many zeros before the next positive entry.
        slots = None if hi is None else hi - depth
        if slots is not None and slots <= 0:
            return iter(())
        top = min(top, remaining - minp * max(0, lo - depth - 1))
        bottom = minp if slots is None else max(minp, remaining - maxp * (slots - 1))
        if depth < len(floor):
            bottom = max(bottom, floor[depth])
        if depth < len(ceiling):
            top = min(top, ceiling[depth])
        if depth and min_slope is not None:
            bottom = max(bottom, parts[-1] + min_slope)
        if slope is not None and slope <= 0:
            bottom = max(bottom, (remaining + slots - 1) // slots)
        if allowed is not None:
            choices = allowed if reverse else reversed(allowed)
            return (v for v in choices if bottom <= v <= top)
        if reverse:
            return iter(range(bottom, top + 1))
        return iter(range(top, bottom - 1, -1))

    parts = []
    stack = [(n, options(n, maxp, 0))]
    while stack:
        remaining, choices = stack[-1]
        k = next(choices, None)
        if k is None:
            stack.pop()
            if parts:
                parts.pop()
        elif remaining == k and len(stack) >= lo:
            yield parts + [k]
        else:
            parts.append(k)
            top = maxp if slope is None else min(maxp, k + slope)
            stack.append((remaining - k, options(remaining - k, top, len(parts))))
            _admit_depth(len(stack), "The integer lists of %d (a stack %d parts deep)" % (n, len(stack)))


def _few_parts(n, k):
    """The number of partitions of n into at most k parts, k from 0 to 3."""
    if n < 0:
        return 0
    if k < 2:
        return int(k == 1 or n == 0)
    # (for k = 3: the integer nearest to (n + 3)^2 / 12)
    return n // 2 + 1 if k == 2 else ((n + 3) ** 2 + 6) // 12


def _few_bounded_parts(n, k, c):
    """The number of partitions of n into at most k parts, each at most c, k
    from 0 to 3: the product of the 1 - x^(c + i) over the 1 - x^i, i from 1
    to k, each term of the numerator with its _few_parts."""
    terms = [(1, 0)]
    for i in range(1, k + 1):
        terms += [(-sign, shift + c + i) for sign, shift in terms]
    return sum(sign * _few_parts(n - shift, k) for sign, shift in terms)


def _passes(n, sizes):
    """The numbers of partitions of 0, ..., n into parts of the sizes given."""
    _admit_counts(n, len(sizes))
    ways = [1] + [0] * n
    for size in sizes:
        for m in range(size, n + 1):
            ways[m] += ways[m - size]
    return ways


def _box_partitions(n, k, c):
    """The number of partitions of n into at most k parts, each at most c:
    the coefficient of x^n in the Gaussian binomial (k + c over k), which is
    symmetric in k and c (conjugate partitions), and in n and k c - n."""
    if k < 0 or c < 0 or not 0 <= n <= k * c:
        return 0
    n = min(n, k * c - n)
    k, c = sorted((min(k, n), min(c, n)))
    if k <= 3:
        return _few_bounded_parts(n, k, c)
    if k == n:
        return int(number_of_partitions(n))
    if c == n <= 2 * k:
        # (all but those with a part j > k; the rest is any partition of n - j)
        return int(number_of_partitions(n)) - sum(_passes(n - k - 1, range(1, n - k)))
    if c == n:
        return _passes(n, range(1, k + 1))[n]
    _admit_counts(n, k)
    ways = [1] + [0] * n
    for i in range(1, k + 1):
        for m in range(n, i + c - 1, -1):
            ways[m] -= ways[m - i - c]
        for m in range(i, n + 1):
            ways[m] += ways[m - i]
    return ways[n]


def _bounded_partitions(n, a, b, lo, hi):
    """The number of partitions of n into at least lo and at most hi parts,
    each from a to b (a >= 1), with no partition listed.

    k such parts are k times a and a partition of n - k a into at most k
    parts, each at most c = b - a: the Gaussian binomial (k + c over k)
    counts those by their sum. It is the one for k - 1 times
    (1 - x^(k + c)) / (1 - x^k), so each k costs two passes over n + 1
    coefficients.
    """
    from math import isqrt
    if n == 0:
        return int(lo <= 0 <= hi)
    if b < a:
        return 0
    b = min(b, n)
    hi, lo = min(hi, n // a), max(lo, -(-n // b))
    if a == 1 and b == n and lo == 1 and hi == n:
        return int(number_of_partitions(n))
    if hi < lo:
        return 0
    if a == 1 and lo < hi:
        return _box_partitions(n, hi, b) - _box_partitions(n, lo - 1, b)
    if hi - lo < 3 or hi <= 3:
        # (k parts from a on are k a and at most k parts of at most b - a)
        return sum(_box_partitions(n - k * a, k, b - a) for k in range(lo, hi + 1))
    if lo == -(-n // b) and hi == n // a:
        # any number of parts
        if b == n >= 1000 and a * (a - 1) * 50 * isqrt(n) <= n * (n // a):
            # (all partitions, times the 1 - x^i, i < a: a (a - 1) / 2 values
            # of p, each as long as 200 sqrt(n) steps below, as measured, and
            # there are n^2 / a steps)
            top = [1]
            for i in range(1, a):
                top = [u - v for u, v in zip(top + [0] * i, [0] * i + top)]
            return sum(v * int(number_of_partitions(n - i)) for i, v in enumerate(top) if v)
        if b - a < hi:
            return _passes(n, range(a, b + 1))[n]
    c, total = b - a, 0
    top = n - max(1, lo) * a
    _admit_counts(top, hi)
    ways = [1] + [0] * top
    for k in range(1, hi + 1):
        top = n - max(k, lo) * a  # (the largest sum still of use)
        for m in range(top, k + c - 1, -1):
            ways[m] -= ways[m - k - c]
        for m in range(k, top + 1):
            ways[m] += ways[m - k]
        if k >= lo:
            total += ways[n - k * a]
    return total


class _AllOf(_FiniteFamily):
    """The partitions or compositions of every size: the parent of one made
    on its own. (Permutations() is that of a permutation.)"""

    _made = {}
    _slice_lists = False

    def __new__(cls, family):
        # (one object for each family, as in Sage: Compositions() is Compositions())
        if family not in cls._made:
            cls._made[family] = object.__new__(cls)
        return cls._made[family]

    def __getnewargs__(self):
        return (self._of,)

    def __init__(self, family):
        self._of = family

    def _key(self):
        return (self._of.__name__,)

    def __repr__(self):
        return {"Partitions": "Partitions",
                "Compositions": "Compositions of nonnegative integers"}[self._of.__name__]

    def __iter__(self):
        for n in _it.count():
            for x in self._of(n):
                x._parent = None
                yield x

    def first(self):
        return next(iter(self))

    an_element = first

    def rank(self, x):
        # (a search through every size ends only for a member, or for a
        # composition or a permutation with the parts of one)
        if (list(x) if isinstance(x, _Element) else x) not in self:
            raise ValueError("%s is not in %s" % (x, self))
        return super().rank(x)

    def is_finite(self):
        return False

    def cardinality(self):
        return _sa().oo

    def list(self):
        raise NotImplementedError("cannot list an infinite set")

    def random_element(self):
        raise NotImplementedError("no uniform random element of an infinite set")

    def __contains__(self, x):
        if not isinstance(x, (list, tuple, _Element)):
            return False
        try:
            n = sum(_int(v) for v in x)
            return n >= 0 and x in self._of(n)
        except (TypeError, ValueError, OverflowError):
            return False

    def __call__(self, x):
        if self._of is Partitions:
            return Partition(list(x))  # (list: the parent is this family, not x's)
        return self._element(x)

    def _element(self, parts):
        return Composition(iter(parts))


class _Absent:
    """A method of the finite families that the infinite one does not have."""

    def __set_name__(self, owner, name):
        self._name = name

    def __get__(self, obj, cls=None):
        raise AttributeError("'Compositions_all_with_category' object has no attribute '%s'" % self._name)


class _AllCompositions(_AllOf):
    """Compositions(): parts may be 0, so that no listing by size meets every
    member, and Sage gives it no positions."""

    first, last, unrank, rank, next, list, random_element = [_Absent() for _ in range(7)]

    def an_element(self):
        return self._element([])

    def __getitem__(self, i):
        return self.list()[i]


def _table_fits(n):
    # (a table of n + 1 integers, one machine word each at least; without it
    # the lists are counted one at a time, which keeps none of them)
    import _capacity
    return 32 * (n + 1) <= _capacity.heap_figure() // 4


def _single_shape(n, small, large, lo, hi):
    """The number of lists when the bounds (already reduced to what n allows)
    leave no choice: one part, equal parts, or the least part throughout;
    None otherwise."""
    if hi == 1 or lo * small == n:
        return 1
    if small == large:
        return int(n % small == 0 and lo <= n // small)
    return None


def _divide(T, k):
    # T / (1 - q^k), in place, to the length of T
    for i in range(k, len(T)):
        T[i] += T[i - k]


def _times(T, k):
    # T (1 - q^k)
    for i in range(len(T) - 1, k - 1, -1):
        T[i] -= T[i - k]


def _count_partitions(n, small, large, lo, hi, slope, min_slope):
    """How many lists _integer_lists gives with slope <= 0, from generating
    functions; None for a min_slope with a bound on the parts, and for a
    table too large for the memory."""
    if not n:
        return int(lo <= 0 <= hi)
    large, lo, hi = min(large, n), max(lo, 1), min(hi, n // small)
    if lo > hi or small > large or lo * small > n or hi * large < n:
        return 0
    if min_slope is None and not slope:
        c = _single_shape(n, small, large, lo, hi)
        if c is not None:
            return c
    if min_slope is not None and large < n:
        return None
    any_length = lo * large <= n + large - 1 and hi == n // small
    if min_slope is None and not slope and any_length:
        if small == 1 and large == n:
            return int(number_of_partitions(n))
        if large - small < 2 * hi:
            # one part size at a time
            if not _table_fits(n):
                return None
            T = [1] + [0] * n
            for v in range(small, large + 1):
                _divide(T, v)
            return T[n]
    if not _table_fits(n):
        return None
    total, t = 0, -slope
    if min_slope is not None:
        # k parts: k times the least one, and i times the i-th difference
        # from the top, each of these from t to -min_slope
        T = [1] + [0] * (n - small)
        for k in range(1, hi + 1):
            if k > 1:
                if -min_slope < t:
                    break
                i, new = k - 1, [0] * len(T)
                first, past = i * t, i * (1 - min_slope)
                for d in range(first, len(T)):
                    new[d] = T[d - first] + (new[d - i] if d >= i else 0) - (T[d - past] if d >= past else 0)
                T = new
            if k * small + t * k * (k - 1) // 2 > n:
                break
            if k >= lo:
                total += sum(T[d] for d in range(n - k * small, -1, -k))
        return total
    # k parts, less small and a staircase of steps t: a partition of r in a
    # box of k rows and D columns, the coefficient of q^r in the Gaussian
    # binomial prod_(i <= k) (1 - q^(D + i)) / (1 - q^i)
    T = [1] + [0] * (n - lo * small)
    for k in range(1, hi + 1):
        r = n - k * small - t * k * (k - 1) // 2
        D = large - small - t * (k - 1)
        if r < 0 or D < 0:
            break
        _divide(T, k)
        if not t:
            # (D is the same for every k: the numerator is kept in T)
            _times(T, D + k)
            if k >= lo:
                total += T[r]
        elif k >= lo and r <= k * D:
            box = T
            if D < r:
                box = T[:r + 1]
                for i in range(1, k + 1):
                    _times(box, D + i)
            total += box[r]
    return total


def _count_compositions(n, small, large, lo, hi):
    """How many lists _integer_lists gives with slope None; None for a table
    too large for the memory."""
    if not n:
        return int(lo <= 0 <= hi)
    large, lo, hi = min(large, n), max(lo, 1), min(hi, n // small)
    if lo > hi or small > large or hi * large < n:
        return 0
    c = _single_shape(n, small, large, lo, hi)
    if c is not None:
        return c
    if large == n:
        return sum(_binom(n - k * small + k - 1, k - 1) for k in range(lo, hi + 1))
    if not _table_fits(n):
        return None
    if lo * large <= n + large - 1 and hi == n // small:
        # any length: c(s) = c(s - small) + ... + c(s - large)
        c, window = [1] + [0] * n, 0
        for s in range(small, n + 1):
            window += c[s - small]
            if s > large:
                window -= c[s - large - 1]
            c[s] = window
        return c[n]
    total, c = 0, [1] + [0] * n
    for k in range(1, hi + 1):
        new, window = [0] * (n + 1), 0
        for s in range(small, n + 1):
            window += c[s - small]
            if s > large:
                window -= c[s - large - 1]
            new[s] = window
        c = new
        if k >= lo:
            total += c[n]
    return total


def _constraints(bounds):
    return ", ".join("%s=%s" % (key, bounds[key]) for key in sorted(bounds))


class _ParentType(type):
    """Share canonical parents, but keep iterator-defined constraints local."""

    def __call__(cls, *args, **kwds):
        parent = super().__call__(*args, **kwds)
        if not isinstance(parent, cls):  # Compositions() and Permutations() are infinite.
            return parent
        # Impossible ranges already have size -1. At zero, feasible part
        # and length ranges select the ordinary parent of the empty partition.
        if (cls is Partitions and parent._n == 0 and not parent._slope_bounds
                and (parent._part_bounds or parent._range)):
            parent = super().__call__(0)
        if (cls is Permutations or
                cls is Compositions and not parent._bounds or
                cls is Partitions and not parent._slope_bounds):
            from _sage_enumerated import _factor_key, _families
            return _families.get(_factor_key(parent), lambda: parent)
        return parent


_unspecified = object()


class _IntegerListsParent(_FiniteFamily, metaclass=_ParentType):
    # Constrained parents can compare equal without sharing a list cache.
    def _key(self):
        bounds = self._bounds
        if (isinstance(self, Compositions) and bounds) or getattr(self, "_slope_bounds", False):
            # Integer list constraints identify a fixed length with equal
            # bounds and omit the default minimum part and length.
            # As in Sage, so do bounds that bound nothing, such as an infinite one.
            bounds = getattr(self, "_binding", bounds).copy()
            if "length" in bounds:
                bounds["min_length"] = bounds["max_length"] = bounds.pop("length")
            if bounds.get("min_length") == 0:
                del bounds["min_length"]
            if bounds.get("min_part") == 1:
                del bounds["min_part"]
            return type(self), self._n, "constrained", frozenset(bounds.items())
        return type(self), self._n, frozenset(bounds.items())


class Partitions(_IntegerListsParent):
    """The partitions of n, optionally bounded by length, part size and slope or by parts_in.

    EXAMPLES::

        sage: Partitions(5)
        Partitions of the integer 5
        sage: Partitions(5).list()
        [[5], [4, 1], [3, 2], [3, 1, 1], [2, 2, 1], [2, 1, 1, 1], [1, 1, 1, 1, 1]]
        sage: Partitions(6, length=2).list(), Partitions(100).cardinality()
        ([[5, 1], [4, 2], [3, 3]], 190569292)
        sage: Partitions(3) == Partitions(3), Partitions(3).first().parent() == Partitions(3)
        (True, True)
        sage: Partitions(100, max_part=100).cardinality(), Partitions(200, length=20).cardinality()
        (190569292, 87438760128)
        sage: Partitions(), [2, 1] in Partitions(), Partitions()[:4]
        (Partitions, True, [[], [1], [2], [1, 1]])
    """

    def __new__(cls, n=None, *args, **bounds):
        if n is None:
            if args or bounds:
                raise TypeError("Partitions with constraints needs the integer n")
            return _AllOf(Partitions)
        return object.__new__(cls)

    def __getnewargs__(self):
        return (self._n,)

    def __init__(self, n, length=None, max_part=None, min_part=None, max_slope=None, parts_in=_unspecified, *,
                 min_length=None, max_length=None, min_slope=None):
        if length is not None and (min_length is not None or max_length is not None):
            raise ValueError("do not specify the length together with the minimal or maximal length")
        self._bounds = {key: _int(v) for key, v in (("length", length), ("max_part", max_part),
                        ("min_part", min_part), ("max_slope", max_slope), ("min_slope", min_slope),
                        ("min_length", min_length), ("max_length", max_length)) if v is not None}
        if self._bounds.get("min_part") == 1:
            del self._bounds["min_part"]
        if self._bounds.get("max_slope") == 0:
            del self._bounds["max_slope"]
        self._allowed = None
        if parts_in is not _unspecified:
            if self._bounds:
                raise ValueError("the parameters 'parts_in', 'starting', 'ending', 'regular' and "
                                 "'restricted' cannot be combined with anything else")
            try:
                self._allowed = tuple(sorted({_int(v) for v in parts_in}))
            except TypeError:
                raise TypeError("parts_in must contain integers") from None
            self._bounds["parts_in"] = self._allowed
        self._min_slope = self._bounds.get("min_slope")
        if self._min_slope is not None and self._min_slope > 0:
            raise ValueError("the minimum slope must be nonpositive")
        self._slope_bounds = self._min_slope is not None or "max_slope" in self._bounds
        self._slope = min(0, self._bounds.get("max_slope", 0))
        if not _is_int(n):
            raise ValueError("n must be an integer or be equal to one of None, NN, NonNegativeIntegers()")
        self._n = _int(n)
        self._length = None if length is None else _nonneg(length, "length")
        self._max = self._n if max_part is None else _nonneg(max_part, "max_part")
        min_part = 1 if min_part is None else _int(min_part)
        self._min = max(1, min_part)
        self._part_bounds = max_part is not None or min_part != 1
        self._lo = self._bounds.get("length", self._bounds.get("min_length", 0))
        self._hi = self._bounds.get("length", self._bounds.get("max_length", self._n))
        self._range = min_length is not None or max_length is not None
        self._plain = not self._bounds
        if self._n < 0 or self._incompatible_bounds():
            # Impossible constraints have size -1. An explicit negative
            # size still determines the parent and its formal elements.
            if self._bounds:
                self._n = -1
            self._bounds, self._allowed = {}, None
            self._length, self._plain, self._part_bounds = None, False, False
            self._min, self._max, self._slope = 1, -1, 0
            self._lo, self._hi, self._range = 0, -1, False
            self._min_slope, self._slope_bounds = None, False

    def __repr__(self):
        r = "Partitions of the integer %d" % self._n
        if self._allowed is not None:
            return r + " with parts in %s" % list(self._allowed)
        if self._slope_bounds:
            return r + " satisfying constraints " + _constraints(self._bounds)
        if not self._part_bounds and not self._range:
            return r if self._length is None else r + " of length %d" % self._length
        if not self._n:
            return r
        conds = []
        lo, hi = max(1, self._lo), min(self._n, self._hi)
        largest = min(self._max, self._n)
        if lo == hi and self._n > 1:
            conds.append("having length %d" % lo)
        elif lo > 1 and hi < self._n:
            conds.append("having length between %d and %d" % (lo, hi))
        elif lo > 1:
            conds.append("having length at least %d" % lo)
        elif hi < self._n:
            conds.append("having length at most %d" % hi)
        if self._min == largest and self._n > 1:
            conds.append("having parts equal to %d" % self._min)
        elif largest < self._n and self._min > 1:
            conds.append("whose parts are between %d and %d" % (self._min, largest))
        elif largest < self._n:
            conds.append("whose parts are at most %d" % largest)
        elif self._min > 1:
            conds.append("whose parts are at least %d" % self._min)
        return "Partitions of %d" % self._n + (" " + " and ".join(conds) if conds else "")

    def _parts(self, reverse=False):
        if self._n and self._allowed and self._allowed[0] < 0:
            raise NotImplementedError("enumerating partitions with negative allowed parts")
        return _integer_lists(self._n, self._min, self._max, self._lo, self._hi, self._slope,
                              allowed=self._allowed, reverse=reverse, min_slope=self._min_slope)

    def __iter__(self):
        for p in self._parts():
            yield self._own(Partition(p))
        if self._zero_part_error():
            raise ZeroDivisionError("Integer modulo by zero")

    def _zero_part_error(self):
        return self._allowed and self._allowed[0] == 0 and (self._n or len(self._allowed) == 1)

    def list(self):
        if self._zero_part_error():
            raise ZeroDivisionError("Integer modulo by zero")
        return self._list(count=1 if not self._n else None)

    def cardinality(self):
        if self._plain:
            return number_of_partitions(self._n)
        if self._allowed is not None:
            if hasattr(self, "_listed"):
                return _Z(len(self._listed))
            if not self._allowed or self._allowed[0] > self._n:
                return _Z(int(self._n == 0))
            if self._allowed[0] == 0:
                raise _sa().GAPError("Integer operations: divisor must be a nonzero integer")
            if self._allowed[0] < 0:
                raise NotImplementedError("counting partitions with negative allowed parts")
            _admit_parts(self._n + 1)
            counts = [1] + [0] * self._n
            for part in self._allowed:
                for n in range(part, self._n + 1):
                    counts[n] += counts[n - part]
            return _Z(counts[self._n])
        if not self._slope_bounds:
            return _Z(_bounded_partitions(self._n, self._min, self._max, self._lo, self._hi))
        c = _count_partitions(self._n, self._min, self._max, self._lo, self._hi, self._slope, self._min_slope)
        return _Z(sum(1 for _ in self._parts()) if c is None else c)

    def __len__(self):
        return int(self.cardinality())

    def __contains__(self, p):
        if isinstance(p, Partition) and getattr(p, "_empty_parent", None) is self:
            return True
        if not isinstance(p, (Partition, list, tuple)) and not (
                self._slope_bounds and isinstance(p, (_ListElement, Permutation))):
            return False
        try:
            return self._accepts(Partition(p)._p)
        except (ValueError, TypeError):
            return False

    def _accepts(self, parts):
        return (sum(parts) == self._n and self._lo <= len(parts) <= self._hi
                and (self._allowed is None or all(v in self._allowed for v in parts))
                and all(self._min <= v <= self._max for v in parts)
                and all(b - a <= self._slope and (self._min_slope is None or b - a >= self._min_slope)
                        for a, b in zip(parts, parts[1:])))

    def __call__(self, p):
        if self._slope_bounds:
            # For slope-constrained families construction just strips
            # trailing zeros. Membership still checks the constraints.
            parts = list(p[:])
            while parts and parts[-1] == 0:
                parts.pop()
            result = object.__new__(Partition)
            result._p = parts
            return self._own(result)
        try:
            result = Partition(p)
        except TypeError:
            raise ValueError("all parts of %s should be nonnegative integers" % (p,))
        if not self._accepts(result._p):
            raise ValueError("%s is not an element of %s" % (p, self))
        return self._own(result)

    def _empty_element(self, parts):
        p = object.__new__(Partition)
        p._p = parts
        p._empty_parent = self
        return self._own(p)

    def an_element(self):
        if self._n < 0:
            return self._empty_element([self._n - 1, 1])
        if self._plain and self._n >= 2:
            return self._own(Partition([self._n - 1, 1]))
        return super().an_element()

    def _incompatible_bounds(self):
        return not self._slope_bounds and (self._part_bounds or self._range) and (
            (self._n > 0 and self._min > min(self._n, self._max))
            or max(int(self._n > 0), self._lo) > min(self._n, self._hi)
        )

    def last(self):
        if self._n < 0:
            return self._own(Partition([]))
        if self._n and self._allowed and self._allowed[0] == 0:
            raise ZeroDivisionError("Integer division by zero")
        if self._plain:
            _admit_parts(self._n)
            return self._own(Partition([1] * self._n))
        parts = next(self._parts(reverse=True), None)
        if parts is not None:
            return self._own(Partition(parts))
        if self._allowed is not None:
            return None
        # Other empty constrained families fail on last() in Sage 10.10.
        raise UnboundLocalError("cannot access local variable 'i' where it is not associated with a value")

    def first(self):
        if self._allowed is not None:
            return next(iter(self), None)
        if self._n < 0:
            return self._empty_element([self._n])
        return next(iter(self))


class _ListElement(_Element):
    """Immutable sequence with list display, as for Sage's combinatorial elements."""

    # (subclasses that set _entries themselves, such as BinaryTree, compare
    # by entries within their own type)
    _parent_key = None

    def __init__(self, entries, parent_key=None):
        self._entries = tuple(entries)
        self._parent_key = parent_key

    def __len__(self):
        return len(self._entries)

    def __iter__(self):
        return iter(self._entries)

    def __getitem__(self, i):
        value = self._entries[i]
        return list(value) if isinstance(i, slice) else value

    def __repr__(self):
        return repr(list(self._entries))

    def count(self, value):
        return self._entries.count(value)

    def index(self, value, *bounds):
        return self._entries.index(value, *bounds)

    def _other_entries(self, other):
        if type(self) is type(other) and self._parent_key == other._parent_key:
            return other._entries
        return NotImplemented

    def __eq__(self, other):
        entries = self._other_entries(other)
        return NotImplemented if entries is NotImplemented else self._entries == entries

    def __lt__(self, other):
        entries = self._other_entries(other)
        return NotImplemented if entries is NotImplemented else self._entries < entries

    def __le__(self, other):
        entries = self._other_entries(other)
        return NotImplemented if entries is NotImplemented else self._entries <= entries

    def __gt__(self, other):
        entries = self._other_entries(other)
        return NotImplemented if entries is NotImplemented else self._entries > entries

    def __ge__(self, other):
        entries = self._other_entries(other)
        return NotImplemented if entries is NotImplemented else self._entries >= entries

    def __hash__(self):
        return hash(self._entries)


class Composition(_ListElement):
    """An ordered sequence of nonnegative parts."""

    def __new__(cls, parts=()):
        if isinstance(parts, cls):
            return parts
        return object.__new__(cls)

    def __init__(self, parts):
        if parts is self:
            return
        entries = tuple(parts)
        if any(not isinstance(v, int) or v < 0 for v in entries):
            raise ValueError("not a composition")
        super().__init__(_Z(v) for v in entries)

    @staticmethod
    def _family():
        return Compositions

    def size(self):
        return _Z(sum(self))

    def partial_sums(self, final=True):
        sums = list(_it.accumulate(self))
        if not final:
            sums.pop()
        return sums

    def to_subset(self, final=False):
        return Set(self.partial_sums(final))

    def descents(self, final_descent=False):
        return [s - 1 for s in self.partial_sums(final_descent)]

    def peaks(self):
        # Sage includes the final descent and tests positions 1 through len(self).
        descents = set(self.descents(True))
        return [_Z(i) for i in range(1, len(self) + 1) if i in descents and i - 1 not in descents]

    def reversed(self):
        return self.parent()._element(reversed(self))

    def complement(self):
        if not self:
            return self
        # Exchange cuts and non-cuts. Each cut extends the previous run.
        _admit_parts(int(self.size()))
        parts = [1] * int(self[0])
        for v in self._entries[1:]:
            if parts:
                parts[-1] += 1
            parts.extend(_it.repeat(1, int(v) - 1))
        if not parts:
            raise IndexError("list index out of range")
        return self.parent()._element(parts)

    def conjugate(self):
        return self.complement().reversed()

    def is_finer(self, co2):
        if not isinstance(co2, (tuple, list, Composition)):
            co2 = tuple(co2)
        if self.size() != sum(co2):
            raise ValueError("compositions self (= %s) and co2 (= %s) must be of the same size" % (self, co2))
        cuts = set(self.partial_sums())
        cuts.add(0)
        return all(part >= 0 for part in co2) and all(s in cuts for s in _it.accumulate(co2))

    def refinement_splitting(self, J):
        if self.size() != sum(J):
            raise ValueError("compositions self (= %s) and J (= %s) must be of the same size" % (self, J))
        blocks = []
        i = 0
        for part in J:
            start = i
            total = 0
            while total < part:
                total += self[i]
                i += 1
            if total != part:
                raise ValueError("composition J (= %s) does not refine self (= %s)" % (self, J))
            blocks.append(Composition(self[start:i]))
        return blocks

    def refinement_splitting_lengths(self, J):
        return Composition(map(len, self.refinement_splitting(J)))

    def fatten(self, grouping):
        parts = []
        start = 0
        for length in grouping:
            parts.append(sum(self[start:start + length]))
            start += length
        return self.parent()._element(parts)

    def finer(self):
        from _sage_enumerated import cartesian_product
        return _CompositionImage(cartesian_product(Compositions(v) for v in self),
                                 lambda blocks: Composition(_it.chain.from_iterable(blocks)), int(self.size()),
                                 ("finer", self._entries))

    def fatter(self):
        return _CompositionImage(Compositions(len(self)), self.fatten, len(self), ("fatter", self._entries))

    # Combinatorial objects compare by entries, independently of the parent.
    def _other_entries(self, other):
        if isinstance(other, (list, Partition, Permutation)):
            return tuple(other)
        return super()._other_entries(other)

    def index(self, value):
        return self._entries.index(value)

    def __add__(self, other):
        return Composition(self._entries + tuple(other))


class _CompositionImage(_FiniteFamily):
    """Refinements and coarsenings in the order of their indexing family."""

    def __init__(self, family, transform, width, made):
        self._family = family
        self._transform = transform
        self._width = width
        self._made = made

    def _key(self):
        return self._made

    def __len__(self):
        return int(self.cardinality())

    def __contains__(self, x):
        raise NotImplementedError()

    def last(self):
        # The empty Cartesian product has one element, but no unrank.
        if not hasattr(self._family, "unrank"):
            return self.first()
        return self._transform(self._family.unrank(self.cardinality() - 1))

    def __iter__(self):
        return map(self._transform, self._family)

    def cardinality(self):
        return self._family.cardinality()

    def list(self):
        # Each part can own a boxed Integer in addition to the tuple
        # slot. Allow eight words per part at the maximum output length.
        return self._list(8 * self._width)


_NOT_GIVEN = object()


class Compositions(_IntegerListsParent):
    """The compositions (ordered partitions) of n.

    EXAMPLES::

        sage: Compositions(4).cardinality()
        8
        sage: Compositions(3).list()
        [[1, 1, 1], [1, 2], [2, 1], [3]]
        sage: Compositions(4, min_slope=0).list()
        [[4], [2, 2], [1, 3], [1, 1, 2], [1, 1, 1, 1]]
    """

    def __new__(cls, n=None, **kwds):
        if cls is Compositions and n is None and not kwds:
            return _AllCompositions(Compositions)
        return object.__new__(cls)

    def __getnewargs__(self):
        return (self._n,)

    def _element(self, parts):
        c = Composition(iter(parts))
        c._parent = self
        return c

    def __init__(self, n, *, length=None, min_part=None, max_part=None, min_length=None,
                 max_length=None, min_slope=_NOT_GIVEN, max_slope=None):
        if not _is_int(n):
            raise ValueError("n must be an integer")
        self._n = _nonneg(n)
        # _bounds: as given, for the text. _binding: those that bound something, for the lists and for equality.
        self._bounds, self._binding = {}, {}
        for key, v in (("length", length), ("min_part", min_part), ("max_part", max_part), ("min_length", min_length),
                       ("max_length", max_length), ("max_slope", max_slope)):
            if v is not None:
                self._bound(key, v)
        if min_slope is not _NOT_GIVEN:
            self._bound("min_slope", 0 if min_slope is None else min_slope)
            if min_slope is None:
                self._bounds["min_slope"] = None  # (a slope of 0, as in Sage)
        if self._bounds:
            self._min = self._binding.get("min_part", 1)
            if self._min == 0:
                raise ValueError("setting min_part=0 is not allowed for Compositions")
            if self._min < 0:
                raise NotImplementedError("strictly negative min_part")
            self._max = self._binding.get("max_part", self._n)
            self._lo = self._binding.get("length", self._binding.get("min_length", 0))
            self._hi = self._binding.get("length", self._binding.get("max_length", self._n))
            self._slope = self._binding.get("max_slope")
            self._min_slope = self._binding.get("min_slope")
            self.cardinality = self._cardinality_from_iterator

    def _bound(self, key, v):
        """Take a bound: Infinity is none for a greatest value, -Infinity none for a least one."""
        if isinstance(v, float) and v in (float("inf"), float("-inf")) or v == _sa().oo or v == -_sa().oo:
            if key == "length" or key.startswith("min") != (v < 0):
                raise TypeError("%s=%s is not an integer" % (key, v))
            self._bounds[key] = v
            if key == "min_part":
                self._binding[key] = -1  # (refused, as every negative one)
        else:
            self._bounds[key] = self._binding[key] = _int(v)

    def __repr__(self):
        if self._bounds:
            return "Compositions of the integer %d satisfying constraints %s" % (self._n, _constraints(self._bounds))
        return "Compositions of %d" % self._n

    def _parts(self, reverse=False):
        return _integer_lists(self._n, self._min, self._max, self._lo, self._hi, self._slope, reverse=reverse,
                              min_slope=self._min_slope)

    def _cardinality_from_iterator(self):
        c = None
        if self._slope is None and self._min_slope is None:
            c = _count_compositions(self._n, self._min, self._max, self._lo, self._hi)
        return _Z(sum(1 for _ in self._parts()) if c is None else c)

    _cardinality_from_iterator.__qualname__ = "FiniteEnumeratedSets.ParentMethods._cardinality_from_iterator"

    def __iter__(self):
        if self._bounds:
            for parts in self._parts():
                yield self._element(parts)
            return
        # Each composition is specified by the cuts between consecutive units.
        # Start with every cut and clear cuts in the order of increasing parts.
        # (n parts at once: admitted against the memory figure before they
        # are made, as a stack n levels deep)
        _admit_depth(self._n & ~1023, "The compositions of %d (%d parts)" % (self._n, self._n))
        parts = [1] * self._n
        while True:
            yield self._element(parts)
            if len(parts) < 2:
                return
            last = parts.pop()
            parts[-1] += 1
            parts.extend(_it.repeat(1, last - 1))

    def list(self):
        # Positive parts bound the width even without an explicit length.
        width = min(self._hi, self._n // self._min) if self._bounds else self._n
        return self._list(width)

    def last(self):
        if not self._bounds:
            return self._element([self._n] if self._n else [])
        parts = next(self._parts(reverse=True), None)
        if parts is None:
            raise UnboundLocalError("empty composition family")
        return self._element(parts)

    def cardinality(self):
        return _Z(_power_of_two(max(0, self._n - 1)))

    def __len__(self):
        return int(self.cardinality())

    def __call__(self, c):
        if self._bounds:
            parts = [_Z(v) for v in c]
            if any(v < 0 for v in parts):
                raise ValueError("elements must be nonnegative integers")
        else:
            parts = list(c)
            if any(not isinstance(v, int) or v < 0 for v in parts):
                raise ValueError("not a composition")
            if sum(parts) != self._n:
                raise ValueError("%s not in %s" % (parts, self))
        return self._element(parts)

    def rank(self, c):
        if self._bounds:
            return super().rank(c)
        # Standard permutations compare equal by entries even though they
        # are not members of the unconstrained composition family.
        if isinstance(c, Permutation):
            c = list(c)
        if c not in self or 0 in c:
            return None
        # The n-1 gaps, most significant first. A missing cut is a 1.
        r = 0
        for part in c:
            r = (r << int(part)) + (1 << (int(part) - 1)) - 1
        return r

    def unrank(self, i):
        if self._bounds:
            return super().unrank(i)
        i = _int(i, ValueError)
        if not 0 <= i < self.cardinality():
            raise ValueError("rank out of range")
        if not self._n:
            return self._element([])
        _admit_depth(self._n & ~1023, "The compositions of %d" % self._n)
        parts = [1]
        for bit in range(self._n - 2, -1, -1):
            if (i >> bit) & 1:
                parts[-1] += 1
            else:
                parts.append(1)
        return self._element(parts)

    def __contains__(self, c):
        if not isinstance(c, (list, Composition, Partition)) and not (
                self._bounds and isinstance(c, (tuple, Permutation, _ListElement))):
            return False
        try:
            parts = [_int(v) for v in c]
        except (TypeError, ValueError, OverflowError):
            return False
        if sum(parts) != self._n:
            return False
        if not self._bounds:
            return all(v >= 0 for v in parts)
        return (self._lo <= len(parts) <= self._hi and all(self._min <= v <= self._max for v in parts)
                and (self._slope is None or all(b - a <= self._slope for a, b in zip(parts, parts[1:])))
                and (self._min_slope is None or all(b - a >= self._min_slope for a, b in zip(parts, parts[1:]))))


class _AttrCall:
    def __init__(self, name, args, kwds):
        self._name = name
        self._args = args
        self._kwds = kwds

    def __call__(self, obj, *args):
        return getattr(obj, self._name)(*self._args, *args, **self._kwds)

    def __eq__(self, other):
        if not isinstance(other, _AttrCall):
            return NotImplemented
        return self._name == other._name and self._args == other._args and self._kwds == other._kwds

    def __hash__(self):
        return hash((self._name, self._args, frozenset(self._kwds.items())))

    def __repr__(self):
        args = [repr(x) for x in self._args]
        args.extend("%s=%r" % (key, v) for key, v in self._kwds.items())
        return "*.%s(%s)" % (self._name, ", ".join(args))


def attrcall(name, *args, **kwds):
    """A callable applying a named method, for example map(attrcall("length"), P)."""
    return _AttrCall(name, args, kwds)


# -------------------------------------------------------------- posets

class Poset:
    """A finite partially ordered set from vertices and relations or a digraph.

    EXAMPLES::

        sage: Poset()
        Finite poset containing 0 elements
        sage: P = Poset([[1, 2, 3], [(1, 3), (2, 3)]])
        sage: P.cardinality(), sorted(P.minimal_elements()), P.maximal_elements()
        (3, [1, 2], [3])
    """

    def __init__(self, data=None):
        from _sage_graph import DiGraph
        if isinstance(data, Poset):
            data = data._graph
        if isinstance(data, (DiGraph, dict)) or data is None:
            if isinstance(data, dict):
                # (a relation given twice is one relation)
                data = {v: list(dict.fromkeys(nb)) for v, nb in data.items()}
            graph = DiGraph(data)
        elif isinstance(data, (list, tuple)) and len(data) == 2:
            vertices, relations = data
            if callable(relations):
                raise NotImplementedError("Poset with a relation function is not supported")
            graph = DiGraph()
            graph.add_vertices(vertices)
            for relation in relations:
                if len(relation) != 2:
                    raise TypeError("not a list of relations")
                u, v = relation
                if u != v:
                    graph.add_edge(u, v)
        else:
            raise ValueError("not valid poset data")
        self._graph = graph
        vertices = graph.vertices(sort=False)
        indegree = {v: int(graph.in_degree(v)) for v in vertices}
        self._vertices = [v for v in vertices if indegree[v] == 0]
        for v in self._vertices:
            for w, edges in graph._adj[v].items():
                indegree[w] -= len(edges)  # (parallel edges are one relation)
                if indegree[w] == 0:
                    self._vertices.append(w)
        if len(self._vertices) != len(vertices):
            raise ValueError("The graph is not directed acyclic")

    def __repr__(self):
        return "Finite poset containing %d elements" % len(self)

    def __iter__(self):
        return iter(self._vertices)

    def __len__(self):
        return len(self._vertices)

    def __contains__(self, v):
        return v in self._graph

    def list(self):
        return list(self._vertices)

    def cardinality(self):
        return _Z(len(self))

    def minimal_elements(self):
        return [v for v in self if not self._graph.in_degree(v)]

    def maximal_elements(self):
        return [v for v in self if not self._graph.out_degree(v)]


# --------------------------------------------------------------- sets

# A Sage Set enumerates a set copy of its frozen members. pyjs stores
# Python sets in insertion order. Reproduce the 64-bit CPython set slots
# here for both iteration and membership. See also
# setProbe in src/runtime/types.ts.
_EMPTY = object()
_REMOVED = object()


def _set_equal(x, y, identity=True):
    # Residues can agree in a common quotient
    # even when neither modulus divides the other. A Python zero (but
    # not a Sage real literal) also compares equal to a modular zero.
    if (identity and x is y) or x == y:
        return True
    if isinstance(x, int) and isinstance(y, int):
        return False
    if isinstance(x, tuple) and isinstance(y, tuple):
        return len(x) == len(y) and all(_set_equal(a, b) for a, b in zip(x, y))
    # Comparisons with a real use its precision, including for rank
    # and sequential searches where the hashes need not agree.
    if isinstance(x, _sa().Rational) and isinstance(y, _sa().RealNumber):
        return y.parent()(x) == y
    if isinstance(y, _sa().Rational) and isinstance(x, _sa().RealNumber):
        return x.parent()(y) == x
    from _sage_ff import IntegerMod, FiniteFieldElement
    if isinstance(y, (IntegerMod, FiniteFieldElement)):
        x, y = y, x
    if not isinstance(x, (IntegerMod, FiniteFieldElement)):
        return False
    if type(y) in (float, complex):
        return y == 0 and not x
    if isinstance(x, IntegerMod):
        x, y = y, x
    if not isinstance(y, IntegerMod) or not isinstance(x, (IntegerMod, FiniteFieldElement)):
        return False
    import math
    d = math.gcd(int(x.parent().characteristic()), int(y.parent().characteristic()))
    if d == 1:
        return False
    if isinstance(x, FiniteFieldElement):
        return x == int(y)
    return (int(x) - int(y)) % d == 0


def _integer_key(v):
    # Only the prime subfield has integer representatives. The base-p
    # encoding of a general field element is not an integer lift.
    from _sage_ff import FiniteFieldElement
    if isinstance(v, FiniteFieldElement):
        from _sage_ffsub import prime_value
        return prime_value(v)
    return v


def _place(slots, v, action="insert"):
    """Probe once for lookup, insertion or deletion. During a resize the
    keys are already distinct. A toggle returns -1 for removal, 0 for
    reuse of a deleted slot and 1 for insertion into an empty slot."""
    mask = len(slots) - 1
    h = hash(v)
    perturb = h % (1 << 64)
    i = perturb & mask
    free = None
    while True:
        for j in range(i, i + (10 if i + 9 <= mask else 1)):
            x = slots[j]
            if x is _EMPTY:
                if action in ("lookup", "remove"):
                    return False
                slots[j if free is None else free] = v
                if action == "toggle":
                    return int(free is None)
                return free is None
            if x is _REMOVED:
                free = j
            elif action != "rehash" and hash(x) == h and _set_equal(x, v):
                if action == "lookup":
                    return True
                if action in ("remove", "toggle"):
                    slots[j] = _REMOVED
                    return -1
                return False
        perturb >>= 5
        i = (5 * i + 1 + perturb) & mask


def _occupied(slots):
    return (v for v in slots if v is not _EMPTY and v is not _REMOVED)


def _resize(slots, minimum, rebuild=False):
    size = max(8, 1 << minimum.bit_length())
    if len(slots) == size and not rebuild:
        return slots
    result = [_EMPTY] * size
    for n, v in enumerate(_occupied(slots), 1):
        # Probing needs an empty slot, even if a caller miscounts.
        if n >= size:
            raise RuntimeError("set resize would exhaust the probe table")
        _place(result, v, "rehash")
    return result


def _copy_minimum(n):
    return 2 * n if n * 5 >= 21 else 0


def _compact(slots, n, rebuild=False):
    # Copying to an empty set reserves twice its population once the
    # smallest table would be at least three fifths full.
    return _resize(slots, _copy_minimum(n), rebuild)


def _grow(slots, used):
    # CPython grows large tables by a smaller factor.
    return _resize(slots, used * (4 if used <= 50000 else 2), True)


def _set_slots(items):
    """Place distinct members in first-occurrence order, before any set copy."""
    _admit_set(len(items))
    slots = [_EMPTY] * 8
    for n, v in enumerate(items, 1):
        _place(slots, v, "rehash")
        if n * 5 >= (len(slots) - 1) * 3:
            slots = _grow(slots, n)
    return slots


def _admit_set(n):
    # As for enumeration stacks, reserve at most a quarter of the heap.
    # Up to eight pointer slots per key during table growth.
    import _capacity
    need = 64 * n
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("Enumerating a set", need, limit, "one enumeration")


def _collect_set(elts, keep_order=False):
    # Subsets needs first occurrences in input order, using the same
    # modular equality and hashes as ordinary Set construction.
    slots = [_EMPTY] * 8
    used = 0
    # A stable sort of symbolic keys needs the original input order.
    # Reversing a pair while unpacking a subset can change a sign.
    ordered = []
    for v in elts:
        if _place(slots, v):
            if ordered is not None:
                if keep_order or type(v).__name__ in ("str", "Expression", "Polynomial", "MPolynomial"):
                    ordered.append(v)
                else:
                    ordered = None
            used += 1
            if used * 5 >= (len(slots) - 1) * 3:
                _admit_set(used)
                slots = _grow(slots, used)
    return slots, used, ordered


class Set_object_enumerated:
    """A finite set, as Sage's Set([...]).

    EXAMPLES::

        sage: A = Set([1, 2, 3]); B = Set([3, 4])
        sage: A.union(B), A.intersection(B), A.difference(B)
        ({1, 2, 3, 4}, {3}, {1, 2})
        sage: A.cardinality(), 2 in A, A.subsets().cardinality()
        (3, True, 8)
        sage: A + B, A[1:], A[-1]
        ({1, 2, 3, 4}, [2, 3], 3)
    """

    def __init__(self, elts=(), *, _subset=False, _parent=None):
        self._parent = _parent
        self._range = elts if isinstance(elts, range) else None
        self._slots = self._order = self._frozen = None
        if self._range is None and _parent is None:
            self._build(elts, _subset)

    def _build(self, elts, subset=False):
        slots, used, ordered = _collect_set(elts)
        self._size = used
        # A finite parent is frozen directly. Ordinary iterables go
        # through a set copy, which can change the order after growth.
        direct = subset or self._parent is not None or isinstance(elts, _FiniteFamily)
        self._slots = slots if direct else _compact(slots, used)
        if ordered is not None:
            self._order = _sorted_members(ordered)

    def _table(self):
        if self._slots is None:
            if self._range is not None:
                self._slots = _compact(_set_slots(self._range), len(self))
            else:
                _admit_set(len(self))
                self._build(self._parent)
        return self._slots

    def _sequence(self):
        if self._order is None:
            r = self._range
            # For consecutive hashes within one table period, slot
            # order is increasing even when the first hash is shifted.
            if isinstance(r, range) and r:
                ordered = r if r.step > 0 else r[::-1]
                size = max(8, 1 << _copy_minimum(len(r)).bit_length())
                import sys
                if (0 <= ordered[0] and ordered[-1] < sys.hash_info.modulus
                        and ordered[0] // size == ordered[-1] // size):
                    self._order = ordered
                    return ordered
            self._order = tuple(_occupied(self._table()))
        return self._order

    def __repr__(self):
        if self._range is not None:
            _admit_set(len(self))
        return "{" + ", ".join(repr(v) for v in self) + "}"

    def _latex_(self):
        return r"\left\{" + ", ".join(_sa().latex(v) for v in self) + r"\right\}"

    def __iter__(self):
        return iter(self._sequence())

    def __len__(self):
        if self._range is not None:
            return len(self._range)
        if self._parent is not None:
            return int(self.cardinality())
        return self._size

    def __getitem__(self, k):
        if isinstance(k, slice):
            part = self._sequence()[k]
            if isinstance(part, range):
                _admit_set(len(part))
            return list(part)
        k = _sa().ZZ(k)
        if k < -len(self):
            raise IndexError("index out of range")
        if k >= len(self):
            if not self:
                raise UnboundLocalError("cannot access local variable 'counter' where it is not associated with a value")
            raise ValueError("the rank must be in the range from 0 to %s" % (len(self) - 1))
        return self._sequence()[k]

    def __contains__(self, v):
        if self._parent is not None:
            from _sage_enumerated import _IntegerRange
            from _sage_ff import IntegerModRing_
            if isinstance(self._parent, _IntegerRange):
                return _integer_key(v) in self._parent
            if isinstance(self._parent, (Partitions, Compositions)) or hasattr(self._parent, "_contains_images"):
                return v in self._parent
            if type(v) in (float, complex):
                return type(v) is float and v == 0
            try:
                key = _integer_key(v) if isinstance(self._parent, IntegerModRing_) else v
                return key is not None and _set_equal(self._parent(key), v)
            except (TypeError, ValueError, ZeroDivisionError):
                return False
        return self._has(v)

    def _has(self, v):
        # Set algebra uses the enumerated keys, including for parents
        # whose own membership accepts additional representatives.
        if isinstance(v, set):
            v = frozenset(v)
        if self._range is not None:
            if isinstance(v, int):
                return v in self._range
            v = _integer_key(v)
            if v is None:
                return False
            h = hash(v)
            try:
                n = int(v)
            except (TypeError, ValueError, OverflowError):
                return v in self._range
            return n in self._range and hash(n) == h and _set_equal(n, v)
        return _place(self._table(), v, "lookup")

    def is_finite(self):
        return True

    def __eq__(self, other):
        if isinstance(other, (set, frozenset)):
            other = Set_object_enumerated(other)
        if not isinstance(other, Set_object_enumerated):
            return NotImplemented
        if self is other:
            return True
        if len(self) != len(other):
            return False
        if self._range is not None and other._range is not None:
            return self._range == other._range or self._range == other._range[::-1]
        return self.issubset(other)

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # Python's hash may collide for distinct Sage keys. Keep all
        # members in the Sage table even in that case.
        if self._range is not None:
            _admit_set(len(self))
        return hash(frozenset(self))

    def _compare(self, other, equal, unequal):
        # Sage 10.10 compares unequal enumerated sets as less in BOTH
        # directions. A Python set only participates when it is equal.
        if self == other:
            return equal
        if isinstance(other, Set_object_enumerated):
            return unequal
        return NotImplemented

    def __le__(self, other):
        return self._compare(other, True, True)

    def __lt__(self, other):
        return self._compare(other, False, True)

    def __ge__(self, other):
        return self._compare(other, True, False)

    def __gt__(self, other):
        return self._compare(other, False, False)

    def cardinality(self):
        if self._parent is not None:
            return self._parent.cardinality()
        return _Z(len(self))

    def union(self, other):
        if isinstance(other, (_InfiniteSet, _sa().Primes)):
            return _infinite_op(_SetUnion, self, other)
        _require_set(other)
        # Copy the occupied table in either operand order. Reinserting
        # its keys into an empty table can move colliding entries.
        if not self:
            self, other = other, self
        # Only a range already uses key membership without a table.
        # A finite parent's membership can include other representatives.
        if not other and self._range is not None:
            return self
        total = len(self) + len(other)
        _admit_set(total)
        # Copy the left operand before merging, even for an empty right
        # operand. A directly frozen subset can still have a larger table.
        slots = _compact(self._table(), len(self)).copy()
        if total * 5 >= (len(slots) - 1) * 3:
            slots = _resize(slots, 2 * total)
        for v in other:
            _place(slots, v)
        result = Set_object_enumerated(_occupied(slots))
        result._slots = _compact(slots, len(result))
        return result

    def intersection(self, other):
        if isinstance(other, (_InfiniteSet, _sa().Primes)):
            return _infinite_op(_SetIntersection, self, other)
        _require_set(other)
        a, b = (other, self) if len(other) <= len(self) else (self, other)
        return Set_object_enumerated(v for v in a if b._has(v))

    def difference(self, other):
        if isinstance(other, (set, frozenset)):
            other = Set_object_enumerated(other)
        if not isinstance(other, Set_object_enumerated):
            # Sequential searches consume a one-shot iterator up to
            # each match. Preserve custom containers' own membership.
            if other is None and self:
                raise TypeError("argument of type 'NoneType' is not iterable")
            if type(other) in (list, tuple) or not hasattr(type(other), "__contains__"):
                return Set_object_enumerated(v for v in self if _set_index(other, v) is None)
            return Set_object_enumerated(v for v in self if v not in other)
        if len(self) >> 2 > len(other):
            return self._toggle(other, difference=True)
        return Set_object_enumerated(v for v in self if not other._has(v))

    def symmetric_difference(self, other):
        if isinstance(other, (_InfiniteSet, _sa().Primes)):
            return _infinite_op(_SetSymmetricDifference, self, other)
        _require_set(other)
        return other._toggle(self)

    def _toggle(self, other, difference=False):
        # A symmetric difference starts with a copy of the right table.
        # Removing a key leaves a reusable slot until the next resize.
        slots = self._table().copy()
        used = fill = len(self)
        # Distinct residues may both equal the same key. Probe the live
        # table once per operation, counting only successful changes.
        for v in other:
            change = _place(slots, v, "remove" if difference else "toggle")
            if change == -1:
                used -= 1
            elif not difference:
                used += 1
                fill += change
                if fill * 5 >= (len(slots) - 1) * 3:
                    slots = _grow(slots, used)
                    fill = used
        result = Set_object_enumerated(_occupied(slots))
        result._slots = _compact(slots, used, fill != used)
        return result

    __add__ = union
    __or__ = union
    __and__ = intersection
    __sub__ = difference
    __xor__ = symmetric_difference

    def is_empty(self):
        return not self

    def issubset(self, other):
        if isinstance(other, (_InfiniteSet, _sa().Primes)):
            return all(v in other for v in self)
        items = _walked(other)
        if items is None:
            other = _set(other)
            return len(self) <= len(other) and all(other._has(v) for v in self)
        # The table holds the distinct items found, at most len(self).
        found, missing = [_EMPTY] * len(self._table()), len(self)
        for v in items:
            hash(v)
            if self._has(v) and _place(found, v):
                missing -= 1
                if not missing:
                    return True
        return not missing

    def issuperset(self, other):
        if isinstance(other, (_InfiniteSet, _sa().Primes)):
            if _endless(other):
                return False
            c = _contents(other)
            other = iter(other) if c is None else c
        items = _walked(other)
        if items is None:
            return _set(other).issubset(self)
        for v in items:
            try:
                hash(v)
            except TypeError:
                {0}.issuperset((v,))  # (its message, which names v's type from Python 3.14 on)
                raise
            if not self._has(v):
                return False
        return True

    def subsets(self, size=None):
        return Subsets(self, size)

    def list(self):
        return self[:]

    def set(self):
        if self._range is not None:
            _admit_set(len(self))
        result = set(self)
        if len(result) != len(self):
            raise NotImplementedError("Python set conversion would merge distinct Sage elements")
        return result

    def frozenset(self):
        if self._frozen is None:
            self._frozen = frozenset(self.set())
        return self._frozen

    def first(self):
        return next(iter(self))

    def last(self):
        if not self:
            raise UnboundLocalError("cannot access local variable 'i' where it is not associated with a value")
        return self[-1]

    def rank(self, x):
        return _set_index(self, x, identity=False)

    def unrank(self, i):
        if i < 0:
            raise ValueError("the rank must be greater than or equal to 0")
        if i != int(i):
            raise ValueError("r=%s must be an integer" % i)
        return self[i]

    def an_element(self):
        if self._parent is not None and hasattr(self._parent, "an_element"):
            return self._parent.an_element()
        return _FiniteFamily.an_element(self)


def _set_index(items, x, identity=True):
    return next((i for i, y in enumerate(items) if _set_equal(y, x, identity)), None)


def _set(v):
    # Set(None) constructs the empty set, but the comparison methods
    # require an iterable operand.
    if v is None or isinstance(v, int):
        raise TypeError("'%s' object is not iterable" % type(v).__name__)
    v = Set(v)
    if isinstance(v, (_InfiniteSet, _sa().Primes)):
        raise NotImplementedError("set operations with infinite sets are not implemented")
    return v


def _walked(other):
    """What a comparison with other goes through one by one, or None where
    whole tables can be compared: an iterator, which Set(other) would use
    up, or a container with unhashable members. The comparison can end
    before it reaches the offending item. set.issubset hashes every item
    first before Python 3.12, and set.issuperset before Python 3.11."""
    if hasattr(type(other), "__next__"):
        return other
    other = _set(other)
    return other if isinstance(other, _UnhashableSet) else None


def _contents(s):
    """The enumerated set with the elements of the set s, when s is seen to
    be finite: one, or an intersection with one; else None."""
    if isinstance(s, Set_object_enumerated):
        return s
    if not isinstance(s, _SetIntersection):
        return None
    if s._listed is None:
        for a, b in (s._parent, s._parent[::-1]):
            c = _contents(a)
            if c is not None:
                s._listed = Set_object_enumerated(v for v in c if v in b)
                break
    return s._listed


def _endless(s):
    """Whether the set s is infinite; refused in words when that isn't seen."""
    if _contents(s) is not None:
        return False
    if isinstance(s, _UnhashableSet):
        return not s.is_finite()
    if not isinstance(s, _SetOperation):
        return True
    a, b = s._parent
    if isinstance(s, _SetUnion):
        # (an operand that isn't seen to be finite is no matter beside an infinite one)
        return isinstance(a, _sa().Primes) or type(a) is _InfiniteSet or _endless(b) or _endless(a)
    if isinstance(s, _SetIntersection):
        if _seen_finite(a) or _seen_finite(b):
            return False
    elif not _endless(a):
        # (a difference, or a symmetric difference)
        return isinstance(s, _SetSymmetricDifference) and _endless(b)
    elif not _endless(b):
        return True
    raise NotImplementedError("whether the %r is finite is not known" % (s,))


def _seen_finite(s):
    try:
        return not _endless(s)
    except NotImplementedError:
        return False


def _infinite_op(cls, a, b):
    """The union, intersection, ... (cls) of two sets, one of them infinite or a
    formal set: formal, except where two finite or two equal sets are joined."""
    for s in (a, b):
        if not isinstance(s, (Set_object_enumerated, _InfiniteSet, _UnhashableSet, _sa().Primes)):
            raise TypeError("X (=%s) must be a Set" % (s,))
    if a is b or a == b:
        return a if cls in (_SetUnion, _SetIntersection) else Set_object_enumerated()
    if cls is not _SetIntersection:
        c, d = _contents(a), _contents(b)
        if c is not None and cls is _SetDifference:
            return c.difference(b)
        if c is not None and d is not None:
            return c.union(d) if cls is _SetUnion else c.symmetric_difference(d)
    return cls(a, b)


def _require_set(v):
    if not isinstance(v, Set_object_enumerated):
        raise TypeError("X (=%s) must be a Set" % v)


class _InfiniteSet:
    """An infinite parent viewed as a set, without enumerating it."""

    _category_name = "Set_object_with_category"

    def __init__(self, parent):
        self._parent = parent

    def __repr__(self):
        return "Set of elements of %s" % self._parent

    def __iter__(self):
        # The subscripts of a field construct polynomial rings. Never
        # fall back to the sequence protocol to enumerate such a parent.
        if not hasattr(type(self._parent), "__iter__"):
            raise NotImplementedError("object does not support iteration")
        return iter(self._parent)

    def __contains__(self, v):
        parent = self._parent
        if hasattr(type(parent), "__iter__"):
            return v in parent
        # Numeric strings and modular elements can convert without
        # belonging to the field.
        from _sage_ff import IntegerMod, FiniteFieldElement
        if isinstance(v, (str, bytes, IntegerMod, FiniteFieldElement)):
            return False
        if isinstance(v, complex) and not v.imag:
            v = v.real
        if hasattr(type(parent), "__contains__"):
            return v in parent
        try:
            parent(v)
            return True
        except (TypeError, ValueError, ArithmeticError):
            return False

    def _latex_(self):
        return _sa().latex(self._parent)

    def union(self, other):
        return _infinite_op(_SetUnion, self, other)

    def intersection(self, other):
        """The common elements; a formal set, that is finite if one of the two is.

        EXAMPLES::

            sage: Z = Set(ZZ); A = Z & Set([1/2, 3]); A
            Set-theoretic intersection of Set of elements of Integer Ring and {3, 1/2}
            sage: 3 in A, 1/2 in A, A.cardinality(), list(A), 5 in Z - Set([5]), (Z - Set([5]))[:3]
            (True, False, 1, [3], False, [0, 1, -1])
            sage: A == Set([3])  # sagebrush only (Sage: False)
            True
        """
        return _infinite_op(_SetIntersection, self, other)

    def difference(self, other):
        return _infinite_op(_SetDifference, self, other)

    def symmetric_difference(self, other):
        return _infinite_op(_SetSymmetricDifference, self, other)

    __add__ = __or__ = union
    __and__ = intersection
    __sub__ = difference
    __xor__ = symmetric_difference

    def an_element(self):
        for name in ("an_element", "one"):
            if hasattr(self._parent, name):
                return getattr(self._parent, name)()
        return next(iter(self))

    def first(self):
        return next(iter(self))

    def unrank(self, i):
        return self[i]

    def rank(self, x):
        """The position of x; None for what isn't an element."""
        return _set_index(self, x, identity=False) if x in self else None

    def __eq__(self, other):
        return isinstance(other, _InfiniteSet) and self._parent == other._parent

    def __hash__(self):
        return hash(self._parent)

    def is_finite(self):
        return False

    def is_empty(self):
        return False

    def cardinality(self):
        return _sa().Infinity

    def __bool__(self):
        return True

    def _enumerated(self):
        return self._parent is _sa().ZZ or isinstance(self._parent, _IndexedFamily)

    def __len__(self):
        if not self._enumerated():
            raise TypeError("object of type '%s' has no len()" % self._category_name)
        raise NotImplementedError("infinite set")

    def list(self):
        if not self._enumerated():
            raise AttributeError("'%s' object has no attribute 'list'" % self._category_name)
        raise NotImplementedError("cannot list an infinite set")

    def __getitem__(self, k):
        from _sage_enumerated import _IntegerRange
        direct = self._parent is _sa().ZZ or isinstance(self._parent, _IntegerRange)
        if not self._enumerated():
            return self.list()[k]
        if isinstance(k, slice):
            if k.stop is None or k.stop < 0 or (k.start is not None and k.start < 0):
                raise NotImplementedError("cannot list an infinite set")
            indices = range(k.start or 0, k.stop, 1 if k.step is None else k.step)
            _admit_set(len(indices))
            # Fallback unrank scans from the start. Traverse just once
            # for a forward slice, keeping direct access for integer ranges.
            if indices and indices.step > 0 and not direct:
                return list(_it.islice(self, indices.start, indices.stop, indices.step))
            return [self[i] for i in indices]
        k = _sa().ZZ(k)
        if k < 0:
            raise ValueError("infinite list")
        if self._parent is _sa().ZZ:
            return _Z((k + 1) // 2 if k % 2 else -(k // 2))
        if isinstance(self, _SetOperation):
            return _FiniteFamily.unrank(self, k)
        return self._parent.unrank(k)


class _SetOperation(_InfiniteSet):
    """A union, intersection, ... kept formal: one operand at least is infinite."""

    _commutes = True
    _listed = None  # (see _contents)

    def __init__(self, left, right):
        self._parent = (left, right)

    def __repr__(self):
        return "Set-theoretic %s of %s and %s" % (self._word, *self._parent)

    def _latex_(self):
        latex = _sa().latex
        return "%s %s %s" % (latex(self._parent[0]), self._sign, latex(self._parent[1]))

    def _known(self):
        """The enumerated set that this is equal to; None when it is infinite."""
        c = _contents(self)
        if c is None and not _endless(self):
            raise self._unlisted()
        return c

    def _unlisted(self):
        return TypeError("the elements of the %r cannot be listed" % (self,))

    def __eq__(self, other):
        # Finite sets are compared by their elements, infinite ones by the
        # way they are made, as in Sage.
        c = _contents(self)
        if c is not None:
            d = _contents(other)
            return d is not None and c == d
        if type(other) is not type(self):
            return False
        a, b = self._parent
        c, d = other._parent
        return a == c and b == d or self._commutes and a == d and b == c

    def __hash__(self):
        c = _contents(self)
        if c is not None:
            return hash(c)
        a, b = map(hash, self._parent)
        return hash((self._word, a + b if self._commutes else (a, b)))

    def is_finite(self):
        return not _endless(self)

    def cardinality(self):
        c = self._known()
        return _sa().Infinity if c is None else c.cardinality()

    def __len__(self):
        c = self._known()
        return _InfiniteSet.__len__(self) if c is None else len(c)

    def is_empty(self):
        c = self._known()
        return c is not None and not c

    def __bool__(self):
        return not self.is_empty()

    def list(self):
        c = _contents(self)
        if c is None and _seen_finite(self):
            raise self._unlisted()
        return _InfiniteSet.list(self) if c is None else c.list()

    def __getitem__(self, k):
        c = _contents(self)
        if c is None and _seen_finite(self):
            iter(self)  # (refuses what can't be listed)
        return _InfiniteSet.__getitem__(self, k) if c is None else c[k]

    def rank(self, x):
        if _seen_finite(self):
            iter(self)  # (refuses what can't be listed)
        return _InfiniteSet.rank(self, x)

    def last(self):
        return self.list()[-1]

    def an_element(self):
        c = _contents(self)
        return self.first() if c is None else c.an_element()

    def _enumerated(self):
        # Indexing requires an enumerated left operand.
        a = self._parent[0]
        return not isinstance(a, _InfiniteSet) or a._enumerated()


class _SetIntersection(_SetOperation):
    """A formal intersection, finite when one of the operands is."""

    _category_name = "Set_object_intersection_with_category"
    _word, _sign = "intersection", r"\cap"

    def __contains__(self, v):
        return all(v in operand for operand in self._parent)

    def __iter__(self):
        c = _contents(self)
        if c is not None:
            return iter(c)
        a, b = self._parent
        if _seen_finite(self):
            for s, t in ((a, b), (b, a)):
                if isinstance(s, _UnhashableSet) and s._by_elements() or isinstance(s, _SetOperation) and _seen_finite(s):
                    try:
                        return (v for v in s if v in t)
                    except TypeError:  # (from iter(s))
                        pass
            # (0 is in Set(ZZ) and, as the zero vector, in Set(GF(2)^2), but
            # no vector is in Set(ZZ): the elements of one side don't tell)
            raise self._unlisted()
        if isinstance(a, _InfiniteSet) and not a._enumerated() and (not isinstance(b, _InfiniteSet) or b._enumerated()):
            a, b = b, a  # (the common elements of QQ and ZZ, in the order of ZZ)
        return (v for v in a if v in b)

    def _enumerated(self):
        # (by either operand)
        return any(not isinstance(s, _InfiniteSet) or s._enumerated() for s in self._parent)


class _SetDifference(_SetOperation):
    """The elements of an infinite set that aren't in another one."""

    _category_name = "Set_object_difference_with_category"
    _word, _sign, _commutes = "difference", "-", False

    def __contains__(self, v):
        return v in self._parent[0] and v not in self._parent[1]

    def __iter__(self):
        a, b = self._parent
        return (v for v in a if v not in b)


class _SetSymmetricDifference(_SetOperation):
    """The elements of exactly one of two sets."""

    _category_name = "Set_object_symmetric_difference_with_category"
    _word, _sign = "symmetric difference", r"\bigtriangleup"

    def __contains__(self, v):
        return (v in self._parent[0]) != (v in self._parent[1])

    def __iter__(self):
        a, b = self._parent
        # (b's own iterator is asked for when a is through: never, behind an infinite one)
        return _it.chain((v for v in a if v not in b), (v for t in (b,) for v in t if v not in a))

    def _enumerated(self):
        return _SetUnion._enumerated(self)


class _SetUnion(_SetOperation):
    """A formal union with at least one infinite operand."""

    _category_name = "Set_object_union_with_category"
    _word, _sign = "union", r"\cup"

    def __eq__(self, other):
        # (in either order; other unions of the same elements aren't recognized)
        if not isinstance(other, _SetUnion):
            return False
        (a, b), (c, d) = self._parent, other._parent
        return a == c and b == d or a == d and b == c

    def __hash__(self):
        return hash(frozenset(map(hash, self._parent)))

    def __contains__(self, v):
        return any(v in operand for operand in self._parent)

    def __iter__(self):
        return _it.chain.from_iterable(self._parent)

    def _enumerated(self):
        # Indexing requires both operands to be enumerated, even for
        # a prefix contained entirely in the left operand.
        return all(not isinstance(s, _InfiniteSet) or s._enumerated() for s in self._parent)


class _UnhashableSet:
    """A container viewed as a set without freezing its elements."""

    def __init__(self, source):
        self._source = source

    def __repr__(self):
        return "Set of elements of %s" % (self._source,)

    def __contains__(self, v):
        return v in self._source

    def __iter__(self):
        return iter(self._source)

    def _by_elements(self):
        """Whether a member is one that equals a listed element: not in a parent, which converts."""
        return type(self._source) in (list, tuple)

    def cardinality(self):
        if hasattr(self._source, "cardinality"):
            return self._source.cardinality()
        return _Z(len(self._source)) if self.is_finite() else _sa().Infinity

    def is_finite(self):
        if hasattr(self._source, "cardinality"):
            return self._source.cardinality() != _sa().Infinity
        return hasattr(type(self._source), "__len__")

    def is_empty(self):
        if hasattr(self._source, "cardinality"):
            return self._source.cardinality() == 0
        if not self.is_finite():
            return False
        # A sized source supplies cardinality, but its wrapper has no len.
        raise TypeError("object of type 'Set_object_with_category' has no len()")

    def __eq__(self, other):
        return isinstance(other, _UnhashableSet) and self._source == other._source

    an_element = _FiniteFamily.an_element

    # (formal, with an infinite set)
    def union(self, other):
        return self._with(_SetUnion, other)

    def intersection(self, other):
        return self._with(_SetIntersection, other)

    def symmetric_difference(self, other):
        return self._with(_SetSymmetricDifference, other)

    def _with(self, cls, other):
        if not isinstance(other, (_InfiniteSet, _sa().Primes)):
            raise TypeError("the %s of %r and %r is not available" % (cls._word, self, other))
        return _infinite_op(cls, self, other)

    __add__ = __or__ = union
    __and__ = intersection
    __xor__ = symmetric_difference


def Set(X=(), category=None):
    """The set of the elements of X, kept lazy for an infinite parent.

    EXAMPLES::

        sage: Set([3, 1, 2, 1])
        {1, 2, 3}
        sage: Set([])
        {}
        sage: Set(GF(2)^2).cardinality(), 1 in Set(SymmetricGroup(2)), Set(ZZ) & Set([1])
        (4, True, Set-theoretic intersection of Set of elements of Integer Ring and {1})
    """
    if category is not None:
        raise NotImplementedError("Set with an explicit category is not implemented")
    if isinstance(X, (Set_object_enumerated, _InfiniteSet, _UnhashableSet, _sa().Primes)):
        return X
    from _sage_matrix import Matrix, Vector, _is_ffvector
    if isinstance(X, (Matrix, Vector)) or _is_ffvector(X) or getattr(X, "_is_ffmatrix", False):
        raise TypeError("Element has no defined underlying set")
    if type(X) in (int, bool):
        raise ValueError("underlying object cannot be an integer")
    if X is _sa().SR or (callable(getattr(X, "is_finite", None)) and not X.is_finite()):
        return _InfiniteSet(X)
    # Enumerated families and products can be infinite even without
    # is_finite(). Check before consuming their iterators.
    from _sage_enumerated import _IntegerRange, _Product
    if isinstance(X, (_IndexedFamily, _Product)):
        n = X.cardinality()
        if n is _sa().oo:
            return _InfiniteSet(X)
        _admit_set(int(n))
    from _sage_ff import IntegerModRing_, FiniteField_ext
    if isinstance(X, (IntegerModRing_, FiniteField_ext, Partitions, Compositions, _IntegerRange)) or hasattr(X, "_contains_images"):
        return Set_object_enumerated(_parent=X)
    try:
        return Set_object_enumerated(() if X is None else X)
    except TypeError as e:
        if "unhashable" in str(e):  # (a list: "unhashable type"; a mutable vector or matrix: "are unhashable")
            return _UnhashableSet(X)
        if hasattr(X, "cardinality") and X.cardinality() == _sa().Infinity:
            return _InfiniteSet(X)
        raise


class _IndexedFamily(_FiniteFamily):
    """A ground set that Subsets can index directly, without pooling it."""


class Subsets(_IndexedFamily):
    """The subsets of a finite set (or of {1, ..., n}), optionally of a
    given size.

    EXAMPLES::

        sage: Subsets([1, 2, 3]).list()
        [{}, {1}, {2}, {3}, {1, 2}, {1, 3}, {2, 3}, {1, 2, 3}]
        sage: S = Subsets(4, 2); S
        Subsets of {1, 2, 3, 4} of size 2
        sage: S.cardinality()
        6
        sage: Subsets({'c', 'a', 'b'}, 1).list()  # sagebrush only
        [{'a'}, {'b'}, {'c'}]
    """

    def __init__(self, s, k=None, submultiset=False):
        if isinstance(s, (_InfiniteSet, _sa().Primes)):
            raise NotImplementedError("subsets of an infinite set are not implemented")
        if submultiset:
            raise NotImplementedError("Subsets(..., submultiset=True) is not implemented in sagebrush yet")
        self._k = None if k is None else _nonneg(k, "k")
        from _sage_enumerated import IntegerRange, _Product
        s = _members(s)
        self._counted = not isinstance(s, (_Product, _IndexedFamily)) and _is_int(s)
        if self._counted:
            s = IntegerRange(1, _nonneg(s) + 1)
        if isinstance(s, _Product) and s.cardinality() is _sa().oo:
            raise ValueError("the ground set must be finite")
        if isinstance(s, _IndexedFamily):
            # Preserve the inner indexing. Even the ground set can be far
            # too large to materialize.
            self._elts = s
            n = s.cardinality()
            if n is _sa().oo:
                raise ValueError("the ground set must be finite")
            self._n = int(n)
            return
        # An ordered input keeps first-occurrence order. Sort Python sets
        # because string hashing changes their order from run to run.
        if isinstance(s, (set, frozenset)):
            if all(isinstance(v, (int, _sa().Rational, Set_object_enumerated)) for v in s):
                import sys
                if hasattr(sys, "_sagebrush_heap_limit"):
                    s = _occupied(_set_slots(s))
            else:
                s = _sorted_members(s)
        if isinstance(s, Set_object_enumerated):
            _admit_set(len(s))
            self._elts = tuple(s)
        else:
            _, _, ordered = _collect_set(s, keep_order=True)
            self._elts = tuple(ordered)
        self._n = len(self._elts)

    def _key(self):
        # (Subsets(3) and Subsets([1, 2, 3]) are two families, as in Sage)
        return self._elts, self._k, self._counted

    def __repr__(self):
        base = (repr(self._elts) if isinstance(self._elts, _IndexedFamily) else
                "{" + ", ".join(repr(v) for v in self._elts) + "}")
        return "Subsets of " + base + ("" if self._k is None else " of size %d" % self._k)

    def __iter__(self):
        if isinstance(self._elts, _IndexedFamily):
            for i in range(int(self.cardinality())):
                yield self.unrank(i)
            return
        yield from self._by_size()

    def _by_size(self):
        sizes = range(self._n + 1) if self._k is None else [self._k]
        for k in sizes:
            for c in _it.combinations(self._elts, k):
                yield Set_object_enumerated(c, _subset=True)

    def list(self):
        return self._list(self._n if self._k is None else self._k)

    def cardinality(self):
        if self._k is None:
            return _Z(_power_of_two(self._n))
        return _Z(_binom(self._n, self._k))

    def __len__(self):
        return int(self.cardinality())

    def __contains__(self, v):
        if not isinstance(v, (Set_object_enumerated, set, frozenset)):
            return False
        if self._k is not None and len(v) != self._k:
            return False
        if isinstance(self._elts, _IndexedFamily):
            return all(x in self._elts for x in v)
        return all(_set_index(self._elts, x) is not None for x in v)

    def __call__(self, v):
        if isinstance(v, int):
            raise ValueError("underlying object cannot be an integer")
        v = Set_object_enumerated(v, _subset=True)
        if v not in self:
            raise ValueError("%s not in %s" % (v, self))
        return v

    def rank(self, x):
        v = Set(x)
        k, n = len(v), self._n
        if self._k is None:
            if len(x) != k:
                raise ValueError("repeated elements in %s" % (x,))
            if v not in self:
                raise ValueError("%s not in %s" % (v, self))
        elif k != self._k:
            raise ValueError("%s is not a subset of length %s" % (v, self._k))
        positions = []
        for t in v:
            if isinstance(self._elts, _IndexedFamily):
                try:
                    pos = int(self._elts.rank(t))
                except KeyError as e:
                    raise IndexError("%s not in self" % e.args[0])
            else:
                pos = _set_index(self._elts, t)
                if pos is None:
                    raise IndexError("%s not in self" % t)
            positions.append(pos)
        if len(set(positions)) != k:
            raise ValueError("comb must be a subword of (0,1,...,n)")
        return _Z(_combination_rank(n, self._k, sorted(positions)))

    def unrank(self, i):
        n, k = self._n, self._k
        if k is None:
            i = int(_Z(i))
        elif hasattr(i, "__index__"):
            i = i.__index__()
        elif not 0 <= i < _binom(n, k):
            raise IndexError("index out of range")
        else:
            raise TypeError("rank must be an integer")
        result = [self._elts.unrank(pos) if isinstance(self._elts, _IndexedFamily) else self._elts[pos]
                  for pos in _combination_positions(n, k, i)]
        subset = Set_object_enumerated(result, _subset=True)
        # String hashes are randomized. With an explicit enumeration, use
        # its order for a reproducible display of a subset of strings.
        if isinstance(self._elts, _IndexedFamily) and result and all(isinstance(x, str) for x in result):
            subset._order = tuple(dict.fromkeys(result))
        return subset

    def an_element(self):
        # Middle rank. For odd n it starts the middle size block. For
        # even n it starts its half that omits the first ground element.
        if self._k is not None:
            return self.unrank(int(self.cardinality()) // 2)
        start = 1 - self._n % 2
        stop = self._n // 2 + 1
        _admit_depth((stop - start) & ~1023, "A subset of %d elements" % (stop - start))
        base = self._elts
        if isinstance(base, Subsets) and base._k is None:
            base = base._by_size()
        return Set_object_enumerated(_it.islice(base, start, stop), _subset=True)

    def random_element(self):
        import random
        if self._k is None:
            _admit_depth(self._n & ~1023, "A random subset of %d elements" % self._n)
            return Set_object_enumerated((x for x in self._elts if random.getrandbits(1)), _subset=True)
        if self._k > self._n:
            raise EmptySetError()
        return super().random_element()


def _falling(n, k):
    # n (n - 1) ... (n - k + 1), for 0 <= k <= n
    r = 1
    for i in range(k):
        r *= n - i
    return r


def _binom(n, k):
    if k < 0 or k > n:
        return 0
    r = 1
    for i in range(min(k, n - k)):
        r = r * (n - i) // (i + 1)
    return r


def _combination_rank(n, size, positions):
    k = len(positions)
    r = sum(_binom(n, j) for j in range(k)) if size is None else 0
    # Subtract the blocks after each chosen position from the last rank.
    after = sum(_binom(n - 1 - pos, k - j) for j, pos in enumerate(positions))
    return r + _binom(n, k) - 1 - after


def _combination_positions(n, k, i):
    if i < 0 or (k is None and i.bit_length() > n):
        raise IndexError("index out of range")
    if k is None:
        k, count = 0, 1
        while i >= count and k < n:
            i -= count
            k += 1
            count = count * (n - k + 1) // k
    else:
        count = _binom(n, k)
    if i >= count:
        raise IndexError("index out of range")
    # Combinatorial number system in reverse order: skip whole
    # lexicographic blocks without visiting earlier subsets.
    remainder = count - 1 - i
    top = n
    while k:
        if not remainder:
            yield from range(n - k, n)
            return
        lo, hi = k - 1, top
        while lo + 1 < hi:
            mid = (lo + hi) // 2
            if _binom(mid, k) <= remainder:
                lo = mid
            else:
                hi = mid
        pos = n - 1 - lo
        yield pos
        remainder -= _binom(lo, k)
        top = lo
        k -= 1


class Combinations(_FiniteFamily):
    """The combinations of the elements of a list (or of range(n)), of a
    given length or of every length.

    EXAMPLES::

        sage: Combinations([1, 2, 3], 2).list()
        [[1, 2], [1, 3], [2, 3]]
        sage: Combinations(4, 2).cardinality()
        6
    """

    def __init__(self, mset, k=None):
        mset = _members(mset)
        if _is_int(mset):
            mset = list(range(_nonneg(mset)))
        self._m = list(mset)
        self._k = None if k is None else _nonneg(k, "k")
        self._reps, self._counts = _groups(self._m)
        self._slice_lists = self._k is None or len(self._reps) != len(self._m)

    def _key(self):
        return tuple(self._m), self._k

    # (as in Sage: equal, and no keys of a dictionary)
    __hash__ = None

    def __repr__(self):
        return "Combinations of %s" % (self._m,) + ("" if self._k is None else " of length %d" % self._k)

    def __contains__(self, x):
        """Whether x holds some of the elements, none more often than given, in any order.

        EXAMPLES::

            sage: [2, 1] in Combinations([1, 2, 3], 2), [1, 1] in Combinations([1, 2, 3], 2)
            (True, False)
        """
        try:
            entries = list(_it.islice(x, len(self._m) + 1))
        except TypeError:
            return False
        pool = self._m[:]
        for v in entries:
            if v not in pool:
                return False
            pool.remove(v)
        return self._k is None or len(entries) == self._k

    def __iter__(self):
        sizes = range(len(self._m) + 1) if self._k is None else [self._k]
        for k in sizes:
            if len(self._reps) == len(self._m):
                for combination in _it.combinations(self._m, k):
                    yield list(combination)
            else:
                for x in _choices(self._counts, k):
                    yield [r for r, m in zip(self._reps, x) for _ in range(m)]

    def list(self):
        # Fixed-size combinations of distinct elements keep their own
        # unrank even after listing. The other parents use listed positions.
        if self._k is None or len(self._reps) != len(self._m):
            return self._list(len(self._m) if self._k is None else self._k)
        from _sage_enumerated import _admit_list
        _admit_list(int(self.cardinality()), self._k)
        return list(self)

    def rank(self, x):
        if len(self._reps) != len(self._m):
            return super().rank(x)
        positions = []
        for v in x:
            try:
                positions.append(self._m.index(v))
            except ValueError:
                raise ValueError("%r is not in list" % (v,))
        if any(a >= b for a, b in zip(positions, positions[1:])):
            raise ValueError("comb must be a subword of (0,1,...,n)")
        return _combination_rank(len(self._m), self._k, positions)

    def unrank(self, i):
        if len(self._reps) != len(self._m):
            return super().unrank(i)
        i = _int(i, ValueError)
        if self._k == 0 or (self._k is None and i < 0):
            return []
        try:
            return [self._m[j] for j in _combination_positions(len(self._m), self._k, i)]
        except IndexError:
            raise ValueError("r must satisfy  0 <= r < binomial(n, k)")

    def last(self):
        if self._k is not None and self._k > len(self._m):
            raise UnboundLocalError("empty combination family")
        return self[-1]

    def cardinality(self):
        if len(self._reps) == len(self._m):
            n = len(self._m)
            return _Z(2 ** n if self._k is None else _binom(n, self._k))
        return _Z(_count_choices(self._counts, self._k))

    def __len__(self):
        return int(self.cardinality())


# --------------------------------------------------------------- permutations

class Permutation(_Element):
    """A permutation of {1, ..., n} in one-line notation (or from cycles).

    EXAMPLES::

        sage: p = Permutation([2, 1, 3]); p
        [2, 1, 3]
        sage: p.cycle_tuples(), p.inverse(), p.sign(), p(1)
        ([(1, 2), (3,)], [2, 1, 3], -1, 2)
        sage: Permutation('(1,3)(2,4)')
        [3, 4, 1, 2]
        sage: Permutation((1, 2, 3)), Permutation([1, 2, 3])
        ([2, 3, 1], [1, 2, 3])
        sage: p.parent(), Permutations(3)([2, 1, 3]).parent()
        (Standard permutations, Standard permutations of 3)
        sage: p < Permutation([2, 3, 1]), max(Permutations(3)), sorted(Permutations(2), reverse=True)
        (True, [3, 2, 1], [[2, 1], [1, 2]])
    """

    @staticmethod
    def _family():
        return Permutations

    def parent(self):
        return Permutations() if self._parent is None else super().parent()

    def __init__(self, l):
        if isinstance(l, str):
            l = _from_cycle_string(l)
            self._parent = len(l)
        elif isinstance(l, (list, tuple)) and l and all(isinstance(c, tuple) for c in l):
            l = _from_cycles(l)
            self._parent = len(l)
        elif isinstance(l, tuple) and l:
            # (a tuple of integers is one cycle)
            l = _from_cycles([l])
            self._parent = len(l)
        elif isinstance(l, Permutation):
            self._parent = l._parent
        l = [_int(v, ValueError) for v in l]
        if sorted(l) != list(range(1, len(l) + 1)):
            raise ValueError("%s is not a permutation of {1, ..., %d}" % (l, len(l)))
        self._l = l

    def __repr__(self):
        return repr(self._l)

    def __eq__(self, other):
        # (a list of the same images, as in Sage; a tuple never, B71-F7)
        if isinstance(other, Permutation):
            return self._l == other._l
        if isinstance(other, list):
            return self._l == other
        return NotImplemented

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    __lt__, __le__, __gt__, __ge__ = _order(_op.lt), _order(_op.le), _order(_op.gt), _order(_op.ge)

    def __hash__(self):
        return hash(tuple(self._l))

    def __call__(self, i):
        if not isinstance(i, int) or not 1 <= i <= len(self._l):
            raise TypeError("i (= %s) must be between 1 and %s" % (i, len(self._l)))
        return _Z(self._l[int(i) - 1])

    def __iter__(self):
        return (_Z(v) for v in self._l)

    def __len__(self):
        return len(self._l)

    def __getitem__(self, i):
        r = self._l[i]
        return [_Z(v) for v in r] if isinstance(i, slice) else _Z(r)

    def size(self):
        return _Z(len(self._l))

    def inverse(self):
        inv = [0] * len(self._l)
        for i, v in enumerate(self._l):
            inv[v - 1] = i + 1
        inv = Permutation(inv)
        inv._parent = self._parent
        return inv

    def cycle_tuples(self, singletons=True):
        seen, out = set(), []
        for i in range(1, len(self._l) + 1):
            if i in seen:
                continue
            c = [i]; seen.add(i); j = self._l[i - 1]
            while j != i:
                c.append(j); seen.add(j); j = self._l[j - 1]
            if singletons or len(c) > 1:
                out.append(tuple(_Z(v) for v in c))
        return out

    to_cycles = cycle_tuples

    def cycle_type(self):
        return Partition(sorted((len(c) for c in self.cycle_tuples()), reverse=True))

    def number_of_inversions(self):
        l = self._l
        return _Z(sum(1 for i in range(len(l)) for j in range(i + 1, len(l)) if l[i] > l[j]))

    length = number_of_inversions

    def inversions(self):
        l = self._l
        return [(_Z(i + 1), _Z(j + 1)) for i in range(len(l)) for j in range(i + 1, len(l)) if l[i] > l[j]]

    def sign(self):
        return _Z(-1 if sum(len(c) - 1 for c in self.cycle_tuples()) % 2 else 1)

    signature = sign

    def is_even(self):
        return self.sign() == 1

    def descents(self):
        l = self._l
        return [_Z(i + 1) for i in range(len(l) - 1) if l[i] > l[i + 1]]

    def fixed_points(self):
        return [_Z(i + 1) for i, v in enumerate(self._l) if v == i + 1]

    def order(self):
        from math import gcd
        r = 1
        for c in self.cycle_tuples():
            r = r * len(c) // gcd(r, len(c))
        return _Z(r)

    def cycle_string(self):
        cs = self.cycle_tuples(singletons=False)
        return "".join("(" + ",".join(str(v) for v in c) + ")" for c in cs) or "()"


def _from_cycles(cycles):
    # The largest entry specifies the degree before any entries are coerced.
    degree = max((max(c) for c in cycles if c), default=0)
    if not isinstance(degree, int):
        raise TypeError("the largest cycle entry must be an integer")
    cycles = [tuple(_int(v) for v in c) for c in cycles]
    seen = set()
    for c in cycles:
        for v in c:
            if v <= 0:
                raise ValueError("all elements should be strictly positive integers, but I found %d" % v)
            if v in seen:
                raise ValueError("the element %d appears more than once in the input" % v)
            seen.add(v)
    l = list(range(1, degree + 1))
    for c in cycles:
        for v, image in zip(c, c[1:] + c[:1]):
            l[v - 1] = image
    return l


def _from_cycle_string(s):
    """The one-line form of a string: cycles in parentheses, "(1,3)(2,4)",
    or the images in brackets, "[2, 1]"; anything else ("21", "2 1", "(1 2)",
    "(1,2") is a ValueError, never a guess."""
    if not s:
        return []
    text = s.strip()
    if text[:1] == "[" and text[-1:] == "]":
        return _numerals(text[1:-1], s) if text[1:-1].strip() else []
    if text[:1] != "(" or text[-1:] != ")":
        raise ValueError("%r is not a permutation: it has neither cycles (1,2) nor a list [2, 1]" % s)
    cycles = []
    for part in text[:-1].split(")"):
        part = part.strip()
        if part[:1] != "(":
            raise ValueError("%r is not a permutation: a cycle has no opening parenthesis" % s)
        if text != "()":
            # (an empty cycle is no cycle: "()" alone is the identity)
            cycles.append(tuple(_numerals(part[1:], s)))
    return _from_cycles(cycles)


def _numerals(text, whole):
    values = [v.strip() for v in text.split(",")]
    for v in values:
        # (as int reads a numeral: +1 and 1_0 too)
        try:
            positive = int(v) > 0
        except ValueError:
            positive = False
        if not positive:
            raise ValueError("%r is not a permutation: %r is not a positive integer" % (whole, v))
    return [int(v) for v in values]


class _Arrangement(_ListElement):
    """A nonstandard permutation, compared within its parent."""

    def parent(self):
        return self._parent


class _SetPermutation(_Arrangement):
    pass


class _SetArrangement(_Arrangement):
    pass


class _MultisetPermutation(_Arrangement):
    pass


class _MultisetArrangement(_Arrangement):
    pass


def _symmetric_elements(group):
    """Enumerate by successive cosets, with the first factor varying fastest."""
    n = int(group.degree())
    if n <= 2:
        yield group.identity()
        yield from group.gens()
        return
    if n <= 4:
        # S3 and S4 use their solvable series. In S4 the Klein four
        # subgroup precedes the order-three and order-two quotients.
        one = group.identity()
        klein = (one,)
        if n == 4:
            a, b = group._elt([2, 3, 0, 1]), group._elt([3, 2, 1, 0])
            klein = (one, a, b, a * b)
        # (by position: the points can have any names)
        cycle = group._elt([2, 0, 1] if n == 3 else [0, 2, 3, 1])
        for t in (one, group._elt([*range(n - 2), n - 1, n - 2])):
            for r in (one, cycle, cycle * cycle):
                for v in klein:
                    yield t * r * v
        return

    # Point stabilizers of 1, 2, ... . The first two transversals
    # rotate the remaining points, with (1,2) inserted in the first.
    # Later ones move the selected point to the front of the suffix.
    digits = [0] * (n - 1)
    while True:
        images = list(range(n))
        for j, d in enumerate(digits):
            if not d:
                continue
            if j == 0 and d == 2:
                images[0], images[1] = images[1], images[0]
            elif j < 2:
                if j == 0 and d > 2:
                    d -= 1
                images[j:] = images[-d:] + images[j:-d]
            else:
                images.insert(j, images.pop(j + d))
        yield group._elt(images)
        for j in range(n - 1):
            digits[j] += 1
            if digits[j] < n - j:
                break
            digits[j] = 0
        else:
            return


class Permutations(_FiniteFamily, metaclass=_ParentType):
    """Permutations(n): the permutations of {1, ..., n}; Permutations(list)
    or Permutations(list, k): the arrangements of a list's elements (a
    multiset gives each distinct arrangement once).

    EXAMPLES::

        sage: Permutations(3)
        Standard permutations of 3
        sage: Permutations(3).list()
        [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]
        sage: Permutations([1, 1, 2]).list(), Permutations(4).cardinality()
        ([[1, 1, 2], [1, 2, 1], [2, 1, 1]], 24)
    """

    def __new__(cls, n=None, k=None):
        if cls is Permutations and n is None and k is None:
            from _sage_enumerated import _AllPermutations
            return _AllPermutations()
        return object.__new__(cls)

    def __getnewargs__(self):
        # No arguments to __new__ select the infinite union instead.
        return self._m, self._k

    def __init__(self, n, k=None):
        if _is_int(n):
            n = range(1, _nonneg(n) + 1)
        self._m = list(n)
        self._natural = all(_same(v, i) for i, v in enumerate(self._m, 1))
        self._standard = self._natural and k is None
        self._k = None if k is None else _nonneg(k, "k")
        if self._natural:
            self._reps, self._counts = self._m, [1] * len(self._m)
        else:
            self._reps, self._counts = _groups(self._m)
        if self._natural:
            self._kind = _Arrangement
        elif len(self._reps) == len(self._m):
            self._kind = _SetPermutation if k is None else _SetArrangement
        else:
            self._kind = _MultisetPermutation if k is None else _MultisetArrangement
        self._keep_unrank = len(self._reps) != len(self._m)
        self._parent_key = (self._m, self._k)

    def _key(self):
        return tuple(self._m), self._k

    def __repr__(self):
        if self._standard:
            return "Standard permutations of %d" % len(self._m)
        if self._k is None:
            return "Permutations of the set %s" % (self._m,) if len(self._reps) == len(self._m) else "Permutations of the multi-set %s" % (self._m,)
        if self._natural:
            return "Permutations of {1,...,%d} of length %d" % (len(self._m), self._k)
        kind = "set" if len(self._reps) == len(self._m) else "multi-set"
        return "Permutations of the %s %s of length %d" % (kind, self._m, self._k)

    def __iter__(self):
        k = len(self._m) if self._k is None else self._k
        for seq in _arrangements(self._counts, k):
            p = [self._reps[g] for g in seq]
            yield self._element(p)

    def list(self):
        return self._list(len(self._m) if self._k is None else self._k)

    def last(self):
        k = len(self._m) if self._k is None else self._k
        if k > len(self._m):
            raise UnboundLocalError("empty permutation family")
        values = []
        for x, count in zip(reversed(self._reps), reversed(self._counts)):
            values.extend(_it.repeat(x, min(count, k - len(values))))
            if len(values) == k:
                break
        return self._element(values)

    def cardinality(self):
        n = len(self._m)
        k = n if self._k is None else self._k
        if len(self._reps) == n:
            return _Z(_falling(n, k) if 0 <= k <= n else 0)
        return _Z(_count_arrangements(self._counts, k))

    def __len__(self):
        return int(self.cardinality())

    def _element(self, values):
        return self._own(Permutation(values) if self._standard else self._kind(values, self._parent_key))

    def __contains__(self, p):
        k = len(self._m) if self._k is None else self._k
        if self._standard and not isinstance(p, (list, Permutation, Partition, Composition)):
            return False
        if not isinstance(p, (list, tuple, Permutation, Partition, _ListElement)) or len(p) != k:
            return False
        pool = self._m[:]
        try:
            for x in p:
                pool.remove(x)
        except ValueError:
            return False
        return True

    def __call__(self, p):
        values = list(p)
        if self._standard:
            p = Permutation(values + list(range(len(values) + 1, len(self._m) + 1)))
            if len(p._l) == len(self._m):
                p._parent = self
            return p
        if values not in self:
            raise ValueError("Invalid permutation")
        return self._element(values)

    def an_element(self):
        if self._standard:
            return self._element(self._m[-1:] + self._m[:-1])
        return super().an_element()

    def random_element(self):
        import random
        k = len(self._m) if self._k is None else self._k
        return self._element(random.sample(self._m, k))

    def _rank_groups(self):
        # Only the implicit full length uses value order. With explicit k,
        # even k == n, fresh Sage ranks in first-occurrence order.
        if self._k is not None:
            return self._reps, self._counts[:]
        order = sorted(range(len(self._reps)), key=self._reps.__getitem__)
        return [self._reps[g] for g in order], [self._counts[g] for g in order]

    def unrank(self, i):
        if self._kind is _MultisetPermutation:
            if i < 0:
                raise ValueError("r must be between 0 and %s inclusive" % (self.cardinality() - 1))
        elif self._kind is _MultisetArrangement:
            if self._k != len(self._m):
                return super().unrank(i)
            i = _int(i, ValueError)
            if i < 0:
                raise ValueError("the rank must be greater than or equal to 0")
        else:
            try:
                i = _int(i)
            except TypeError:
                raise TypeError("rank must be an integer") from None
        if len(self._reps) != len(self._m):
            # With n entries left, group g starts count * left[g] / n
            # arrangements. Skip whole blocks in the same order as rank.
            reps, left = self._rank_groups()
            count = int(self.cardinality())
            if self._k is None:
                # Sage checks an out-of-range Python float against the
                # upper bound, but rejects a Sage real literal as an index.
                index = hasattr(i, "__index__")
                if (index or type(i) is float) and i >= count:
                    raise ValueError("r must be between 0 and %s inclusive" % (count - 1))
                if not index:
                    raise TypeError("rank must be an integer")
                i = i.__index__()
            elif i >= count:
                raise ValueError("the rank must be in the range from 0 to %s" % (count - 1))
            result = []
            for n in range(len(self._m), 0, -1):
                for g, multiplicity in enumerate(left):
                    block = count * multiplicity // n
                    if i < block:
                        result.append(reps[g])
                        left[g] -= 1
                        count = block
                        break
                    i -= block
            return self._element(result)
        pool = self._m[:]
        k = len(pool) if self._k is None else self._k
        count = int(self.cardinality())
        if not 0 <= i < count:
            raise ValueError("rank out of range")
        result = []
        for _ in range(k):
            count //= len(pool)
            j, i = divmod(i, count)
            result.append(pool.pop(j))
        return self._element(result)

    def rank(self, p):
        repeated = len(self._reps) != len(self._m)
        if self._standard:
            if p not in self:
                raise ValueError("p not in self")
        elif self._kind is not _MultisetPermutation and (
                not isinstance(p, self._kind) or p._parent_key != self._parent_key or p not in self):
            return None
        elif repeated and (self._k is None or self._k == len(self._m)):
            if p not in self:
                raise ValueError("Invalid permutation")
            reps, left = self._rank_groups()
            count = int(self.cardinality())
            r = 0
            for n, x in zip(range(len(self._m), 0, -1), p):
                g = reps.index(x)
                r += count * sum(left[:g]) // n
                count = count * left[g] // n
                left[g] -= 1
            return r
        elif repeated:
            return super().rank(p)
        pool, r = self._m[:], 0
        for x in p:
            r = r * len(pool) + pool.index(x)
            pool.remove(x)
        return _Z(r) if self._standard else r
