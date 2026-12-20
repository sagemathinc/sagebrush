"""Enumerative combinatorics, as in Sage: integer partitions, compositions,
finite sets and their subsets, combinations, permutations, and the counting
functions (number_of_partitions, Stirling and Bell numbers).  Objects list
in Sage's order and print as Sage prints them."""

import itertools as _it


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


def _int(v):
    """v as an int; a value that is not an integer (2.9, "2") is refused,
    never truncated."""
    if isinstance(v, (str, bytes)):
        raise TypeError("%r is not an integer" % (v,))
    try:
        i = int(v)
    except (TypeError, ValueError):
        raise TypeError("%r is not an integer" % (v,))
    if i != v:
        raise ValueError("%r is not an integer" % (v,))
    return i


def _nonneg(v, name="n"):
    i = _int(v)
    if i < 0:
        raise ValueError("%s must be a non-negative integer, not %d" % (name, i))
    return i


def _is_int(v):
    # an integer argument (Permutations(3)) rather than a collection
    if isinstance(v, (str, bytes, list, tuple, set, frozenset, dict, range)):
        return False
    try:
        return int(v) == v
    except (TypeError, ValueError):
        return False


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
    p = [1] + [0] * n
    for k in range(1, n + 1):
        for m in range(k, n + 1):
            p[m] += p[m - k]
    return _Z(p[n])


def stirling_number2(n, k):
    """The Stirling number of the second kind S(n, k): the partitions of an
    n-set into k blocks.

    EXAMPLES::

        sage: stirling_number2(5, 2), stirling_number2(10, 4)
        (15, 34105)
    """
    n, k = _nonneg(n), _int(k)
    if k < 0 or k > n:
        return _Z(0)
    row = [1] + [0] * k
    for i in range(1, n + 1):
        new = [0] * (k + 1)
        for j in range(1, min(i, k) + 1):
            new[j] = j * row[j] + row[j - 1]
        row = new
    return _Z(row[k])


def stirling_number1(n, k):
    """The unsigned Stirling number of the first kind: the permutations of n
    letters with k cycles.

    EXAMPLES::

        sage: stirling_number1(5, 2), stirling_number1(4, 4)
        (50, 1)
    """
    n, k = _nonneg(n), _int(k)
    if k < 0 or k > n:
        return _Z(0)
    row = [1] + [0] * k
    for i in range(1, n + 1):
        new = [0] * (k + 1)
        for j in range(1, min(i, k) + 1):
            new[j] = (i - 1) * row[j] + row[j - 1]
        row = new
    return _Z(row[k])


def bell_number(n):
    """The Bell number B(n): the partitions of an n-set.

    EXAMPLES::

        sage: [bell_number(n) for n in range(8)]
        [1, 1, 2, 5, 15, 52, 203, 877]
    """
    n = _nonneg(n)
    row = [1]
    for _ in range(n):
        new = [row[-1]]
        for v in row:
            new.append(new[-1] + v)
        row = new
    return _Z(row[0])


# --------------------------------------------------------------- partitions

class Partition:
    """An integer partition, weakly decreasing parts.

    EXAMPLES::

        sage: p = Partition([3, 1]); p
        [3, 1]
        sage: p.conjugate(), p.size(), p.length(), p.hook_lengths()
        ([2, 1, 1], 4, 2, [[4, 2, 1], [1]])
    """

    def __init__(self, parts):
        parts = [_int(v) for v in parts]
        while parts and parts[-1] == 0:
            parts.pop()
        if any(parts[i] < parts[i + 1] for i in range(len(parts) - 1)) or any(v < 0 for v in parts):
            raise ValueError("%s is not an element of Partitions" % (parts,))
        self._p = parts

    def __repr__(self):
        return repr(self._p)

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
        return Partition([sum(1 for v in self._p if v > j) for j in range(self._p[0])] if self._p else [])

    def hook_lengths(self):
        c = self.conjugate()._p
        return [[_Z(self._p[i] - j + c[j] - i - 1) for j in range(self._p[i])] for i in range(len(self._p))]

    def to_list(self):
        return [_Z(v) for v in self._p]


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


class _FiniteFamily:
    """Iterator fallbacks for finite families in their enumeration order."""

    def __getitem__(self, i):
        if isinstance(i, slice):
            if i.stop is not None and i.stop >= 0 and (i.start or 0) >= 0 and (i.step or 1) > 0:
                return list(_it.islice(self, i.start, i.stop, i.step))
            return [self._iteration_at(j) for j in range(*i.indices(int(self.cardinality())))]
        i = int(_Z(i))
        if i < 0:
            i += int(self.cardinality())
            if i < 0:
                raise IndexError("index out of range")
        return self.unrank(i)

    def first(self):
        return next(iter(self))

    def _iteration_at(self, i):
        # Slices use enumeration order even when scalar positions do not.
        return self.unrank(i)

    def rank(self, x):
        return next((i for i, y in enumerate(self) if y == x), None)

    def unrank(self, i):
        i = _int(i)
        if i < 0:
            raise ValueError("the rank must be greater than or equal to 0")
        for j, x in enumerate(self):
            if i == j:
                return x
        raise ValueError("the rank must be in the range from 0 to %s" % (self.cardinality() - 1))

    def an_element(self):
        try:
            return next(iter(self))
        except StopIteration:
            raise EmptySetError()

    def random_element(self):
        import random
        return self.unrank(random.randrange(int(self.cardinality())))


def _integer_lists(n, minp, maxp, lo, hi, slope, floor=(), ceiling=(), min_slope=None):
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


def _constraints(bounds):
    return ", ".join("%s=%s" % (key, bounds[key]) for key in sorted(bounds))


class Partitions(_FiniteFamily):
    """The partitions of n, optionally bounded by length, part size and slope.

    EXAMPLES::

        sage: Partitions(5)
        Partitions of the integer 5
        sage: Partitions(5).list()
        [[5], [4, 1], [3, 2], [3, 1, 1], [2, 2, 1], [2, 1, 1, 1], [1, 1, 1, 1, 1]]
        sage: Partitions(6, length=2).list(), Partitions(100).cardinality()
        ([[5, 1], [4, 2], [3, 3]], 190569292)
    """

    def __init__(self, n, length=None, max_part=None, min_part=None, max_slope=None, *,
                 min_length=None, max_length=None, min_slope=None):
        if length is not None and (min_length is not None or max_length is not None):
            raise ValueError("do not specify the length together with the minimal or maximal length")
        self._bounds = {key: _int(v) for key, v in (("length", length), ("max_part", max_part),
                        ("min_part", min_part), ("max_slope", max_slope), ("min_slope", min_slope),
                        ("min_length", min_length), ("max_length", max_length)) if v is not None}
        self._min_slope = self._bounds.get("min_slope")
        if self._min_slope is not None and self._min_slope > 0:
            raise ValueError("the minimum slope must be nonpositive")
        self._slope_bounds = min_slope is not None or max_slope is not None
        self._slope = min(0, self._bounds.get("max_slope", 0))
        self._n = _nonneg(n)
        self._length = None if length is None else _nonneg(length, "length")
        self._max = self._n if max_part is None else _nonneg(max_part, "max_part")
        min_part = 1 if min_part is None else _int(min_part)
        self._min = max(1, min_part)
        self._part_bounds = max_part is not None or min_part != 1
        self._lo = self._bounds.get("length", self._bounds.get("min_length", 0))
        self._hi = self._bounds.get("length", self._bounds.get("max_length", self._n))
        self._plain = (length is None and not self._part_bounds and not self._slope_bounds
                       and min_length is None and max_length is None)

    def __repr__(self):
        r = "Partitions of the integer %d" % self._n
        if self._slope_bounds:
            return r + " satisfying constraints " + _constraints(self._bounds)
        conds = []
        if "min_length" in self._bounds and "max_length" in self._bounds:
            conds.append("having length between %d and %d" % (self._lo, self._hi))
        elif "min_length" in self._bounds:
            conds.append("having length at least %d" % self._lo)
        elif "max_length" in self._bounds:
            conds.append("having length at most %d" % self._hi)
        length_range = bool(conds)
        if self._length is not None:
            conds.append("of length %d" % self._length)
        if self._max != self._n:
            conds.append("whose parts are at most %d" % self._max)
        if self._min != 1:
            conds.append("whose parts are at least %d" % self._min)
        if length_range:
            return "Partitions of %d " % self._n + " and ".join(conds)
        return r + (" satisfying constraints " + ", ".join(conds) if conds else "")

    def _parts(self):
        return _integer_lists(self._n, self._min, self._max, self._lo, self._hi, self._slope, min_slope=self._min_slope)

    def __iter__(self):
        for p in self._parts():
            yield Partition(p)

    def list(self):
        return list(self)

    def cardinality(self):
        if self._plain:
            return number_of_partitions(self._n)
        return _Z(sum(1 for _ in self._parts()))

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
            return result
        try:
            result = Partition(p)
        except TypeError:
            raise ValueError("all parts of %s should be nonnegative integers" % (p,))
        if not self._accepts(result._p):
            raise ValueError("%s is not an element of %s" % (p, self))
        return result

    def an_element(self):
        if self._plain and self._n >= 2:
            return Partition([self._n - 1, 1])
        return super().an_element()

    def first(self):
        if self._part_bounds and (
            (self._n > 0 and self._min > min(self._n, self._max))
            or (self._n > 0 and self._length == 0)
            or (self._length is not None and self._length > self._n)
        ):
            # Sage uses a sentinel for these incompatible part and length bounds.
            p = object.__new__(Partition)
            p._p = [-1]
            p._empty_parent = self
            return p
        return next(iter(self))


class _ListElement:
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


class _Composition(_ListElement):
    # Combinatorial objects compare by entries, independently of the parent.
    def _other_entries(self, other):
        if isinstance(other, (list, Partition, Permutation)):
            return tuple(other)
        return super()._other_entries(other)

    def index(self, value):
        return self._entries.index(value)

    def __add__(self, other):
        tail = tuple(other)
        if any(not isinstance(v, int) or v < 0 for v in tail):
            raise ValueError("not a composition")
        return _Composition(self._entries + tail)


class Compositions(_FiniteFamily):
    """The compositions (ordered partitions) of n.

    EXAMPLES::

        sage: Compositions(4).cardinality()
        8
        sage: Compositions(3).list()
        [[1, 1, 1], [1, 2], [2, 1], [3]]
    """

    def __init__(self, n, *, length=None, min_part=None, max_part=None, min_length=None,
                 max_length=None, max_slope=None):
        self._n = _nonneg(n)
        self._bounds = {key: _int(v) for key, v in (
            ("length", length), ("min_part", min_part), ("max_part", max_part),
            ("min_length", min_length), ("max_length", max_length), ("max_slope", max_slope)
        ) if v is not None}
        if self._bounds:
            self._min = self._bounds.get("min_part", 1)
            if self._min == 0:
                raise ValueError("setting min_part=0 is not allowed for Compositions")
            if self._min < 0:
                raise NotImplementedError("strictly negative min_part")
            self._max = self._bounds.get("max_part", self._n)
            self._lo = self._bounds.get("length", self._bounds.get("min_length", 0))
            self._hi = self._bounds.get("length", self._bounds.get("max_length", self._n))
            self._slope = self._bounds.get("max_slope")
            self.cardinality = self._cardinality_from_iterator

    def __repr__(self):
        if self._bounds:
            return "Compositions of the integer %d satisfying constraints %s" % (self._n, _constraints(self._bounds))
        return "Compositions of %d" % self._n

    def _parts(self):
        return _integer_lists(self._n, self._min, self._max, self._lo, self._hi, self._slope)

    def _cardinality_from_iterator(self):
        if self._lo == self._hi and self._max >= self._n and self._slope is None:
            # Reserve the minimum part in each slot, then distribute the rest.
            k = self._lo
            if k <= 0:
                return _Z(int(k == self._n))
            return _Z(_binom(self._n - k * self._min + k - 1, k - 1))
        return _Z(sum(1 for _ in self._parts()))

    _cardinality_from_iterator.__qualname__ = "FiniteEnumeratedSets.ParentMethods._cardinality_from_iterator"

    def _element(self, parts):
        return _Composition(_Z(v) for v in parts)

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
            yield _Composition(_Z(v) for v in parts)
            if len(parts) < 2:
                return
            last = parts.pop()
            parts[-1] += 1
            parts.extend(_it.repeat(1, last - 1))

    def list(self):
        return list(self)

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
        return _Composition(parts)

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
        i = _int(i)
        if not 0 <= i < self.cardinality():
            raise ValueError("rank out of range")
        if not self._n:
            return _Composition([])
        _admit_depth(self._n & ~1023, "The compositions of %d" % self._n)
        parts = [1]
        for bit in range(self._n - 2, -1, -1):
            if (i >> bit) & 1:
                parts[-1] += 1
            else:
                parts.append(1)
        return _Composition(_Z(v) for v in parts)

    def __contains__(self, c):
        if not isinstance(c, (list, _Composition, Partition)) and not (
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
                and (self._slope is None or all(b - a <= self._slope for a, b in zip(parts, parts[1:]))))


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
            for w in graph.neighbor_out_iterator(v):
                indegree[w] -= 1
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


def _members(slots):
    return (v for v in slots if v is not _EMPTY and v is not _REMOVED)


def _resize(slots, minimum, rebuild=False):
    size = max(8, 1 << minimum.bit_length())
    if len(slots) == size and not rebuild:
        return slots
    result = [_EMPTY] * size
    for n, v in enumerate(_members(slots), 1):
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
            self._order = tuple(_members(self._table()))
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
            if isinstance(self._parent, (Partitions, Compositions)):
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
            return _SetUnion(self, other)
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
        result = Set_object_enumerated(_members(slots))
        result._slots = _compact(slots, len(result))
        return result

    def intersection(self, other):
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
        result = Set_object_enumerated(_members(slots))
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
        other = _set(other)
        # A container with unhashable members is still an iterable.
        # Each comparison can finish before reaching the offending item.
        if isinstance(other, _UnhashableSet):
            return self.set().issubset(other)
        return len(self) <= len(other) and all(other._has(v) for v in self)

    def issuperset(self, other):
        other = _set(other)
        if isinstance(other, _UnhashableSet):
            return self.set().issuperset(other)
        return other.issubset(self)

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

    def union(self, other):
        if not isinstance(other, (Set_object_enumerated, _InfiniteSet, _sa().Primes)):
            raise TypeError("X (=%s) must be a Set" % other)
        return _SetUnion(self, other)

    __add__ = __or__ = union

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
        if isinstance(self, _SetUnion):
            return _FiniteFamily.unrank(self, k)
        return self._parent.unrank(k)


class _SetUnion(_InfiniteSet):
    """A formal union with at least one infinite operand."""

    _category_name = "Set_object_union_with_category"

    def __init__(self, left, right):
        self._parent = (left, right)

    def __repr__(self):
        return "Set-theoretic union of %s and %s" % self._parent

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

    def cardinality(self):
        return _Z(len(self._source)) if self.is_finite() else _sa().Infinity

    def is_finite(self):
        return hasattr(type(self._source), "__len__")

    def is_empty(self):
        if not self.is_finite():
            return False
        # A sized source supplies cardinality, but its wrapper has no len.
        raise TypeError("object of type 'Set_object_with_category' has no len()")

    def __eq__(self, other):
        return isinstance(other, _UnhashableSet) and self._source == other._source

    an_element = _FiniteFamily.an_element


def Set(X=(), category=None):
    """The set of the elements of X, kept lazy for an infinite parent.

    EXAMPLES::

        sage: Set([3, 1, 2, 1])
        {1, 2, 3}
        sage: Set([])
        {}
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
    if isinstance(X, (IntegerModRing_, FiniteField_ext, Partitions, Compositions, _IntegerRange)):
        return Set_object_enumerated(_parent=X)
    try:
        return Set_object_enumerated(() if X is None else X)
    except TypeError as e:
        if "unhashable type" in str(e):
            return _UnhashableSet(X)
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
        if not isinstance(s, (_Product, _IndexedFamily)) and _is_int(s):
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
                    s = _members(_set_slots(s))
            else:
                s = _sorted_members(s)
        if isinstance(s, Set_object_enumerated):
            _admit_set(len(s))
            self._elts = tuple(s)
        else:
            _, _, ordered = _collect_set(s, keep_order=True)
            self._elts = tuple(ordered)
        self._n = len(self._elts)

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
        return list(self)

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
        r = sum(_binom(n, j) for j in range(k)) if self._k is None else 0
        # Subtract the blocks after each chosen position from the last rank.
        after = sum(_binom(n - 1 - pos, k - j) for j, pos in enumerate(sorted(positions)))
        return _Z(r + _binom(n, k) - 1 - after)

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
        result = []
        top = n
        while k:
            lo, hi = k - 1, top
            while lo + 1 < hi:
                mid = (lo + hi) // 2
                if _binom(mid, k) <= remainder:
                    lo = mid
                else:
                    hi = mid
            pos = n - 1 - lo
            result.append(self._elts.unrank(pos) if isinstance(self._elts, _IndexedFamily)
                          else self._elts[pos])
            remainder -= _binom(lo, k)
            top = lo
            k -= 1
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


class Combinations:
    """The combinations of the elements of a list (or of range(n)), of a
    given length or of every length.

    EXAMPLES::

        sage: Combinations([1, 2, 3], 2).list()
        [[1, 2], [1, 3], [2, 3]]
        sage: Combinations(4, 2).cardinality()
        6
    """

    def __init__(self, mset, k=None):
        if _is_int(mset):
            mset = list(range(_nonneg(mset)))
        self._m = list(mset)
        self._k = None if k is None else _nonneg(k, "k")
        self._reps, self._counts = _groups(self._m)

    def __repr__(self):
        return "Combinations of %s" % (self._m,) + ("" if self._k is None else " of length %d" % self._k)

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
        return list(self)

    def cardinality(self):
        if len(self._reps) == len(self._m):
            n = len(self._m)
            return _Z(2 ** n if self._k is None else _binom(n, self._k))
        return _Z(_count_choices(self._counts, self._k))

    def __len__(self):
        return int(self.cardinality())


# --------------------------------------------------------------- permutations

class Permutation:
    """A permutation of {1, ..., n} in one-line notation (or from cycles).

    EXAMPLES::

        sage: p = Permutation([2, 1, 3]); p
        [2, 1, 3]
        sage: p.cycle_tuples(), p.inverse(), p.sign(), p(1)
        ([(1, 2), (3,)], [2, 1, 3], -1, 2)
        sage: Permutation('(1,3)(2,4)')
        [3, 4, 1, 2]
    """

    def __init__(self, l):
        if isinstance(l, str):
            l = _from_cycle_string(l)
        elif isinstance(l, (list, tuple)) and l and all(isinstance(c, tuple) for c in l):
            l = _from_cycles(l)
        l = [_int(v) for v in l]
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
        return Permutation(inv)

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
    cycles = []
    for part in s.replace(" ", "").split(")"):
        part = part.lstrip("(")
        if part:
            cycles.append(tuple(_int(int(v)) for v in part.split(",")))
    return _from_cycles(cycles)


class _Arrangement(_ListElement):
    """A nonstandard permutation, compared within its parent."""


class _SetPermutation(_Arrangement):
    pass


class _SetArrangement(_Arrangement):
    pass


class _MultisetPermutation(_Arrangement):
    pass


class _MultisetArrangement(_Arrangement):
    pass


class Permutations(_FiniteFamily):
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
        self._parent_key = (self._m, self._k)
        # These are operations on the enumerated parent, in iterator order.
        self.first = self._first
        self.last = self._last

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
        return list(self)

    def cardinality(self):
        n = len(self._m)
        k = n if self._k is None else self._k
        if len(self._reps) == n:
            return _Z(_falling(n, k) if 0 <= k <= n else 0)
        return _Z(_count_arrangements(self._counts, k))

    def __len__(self):
        return int(self.cardinality())

    def _element(self, values):
        return Permutation(values) if self._standard else self._kind(values, self._parent_key)

    def __contains__(self, p):
        k = len(self._m) if self._k is None else self._k
        if self._standard and not isinstance(p, (list, Permutation, Partition, _Composition)):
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
            return Permutation(values + list(range(len(values) + 1, len(self._m) + 1)))
        if values not in self:
            raise ValueError("Invalid permutation")
        return self._element(values)

    def an_element(self):
        if self._standard:
            return Permutation(self._m[-1:] + self._m[:-1])
        return super().an_element()

    def random_element(self):
        import random
        k = len(self._m) if self._k is None else self._k
        return self._element(random.sample(self._m, k))

    def _first(self):
        return next(iter(self))

    def _last(self):
        k = len(self._m) if self._k is None else self._k
        if k > len(self._m):
            raise UnboundLocalError("cannot access local variable 'i' where it is not associated with a value")
        # Fill the last word from the last group first, even for a prefix.
        values = [x for x, c in zip(reversed(self._reps), reversed(self._counts)) for _ in range(c)]
        return self._element(values[:k])

    def _iteration_at(self, i):
        if self._kind is _MultisetPermutation:
            pool = [x for x, c in zip(self._reps, self._counts) for _ in range(c)]
            return self._from_pool(pool, i, int(self.cardinality()))
        return self.unrank(i)

    def unrank(self, i):
        # With an explicit k, fresh Sage uses the iterator for both rank
        # and unrank. Only full permutations without k use sorted values.
        if self._kind is _MultisetArrangement:
            if self._k > len(self._m) and _int(i) >= 0:
                raise UnboundLocalError("cannot access local variable 'counter' where it is not associated with a value")
            return super().unrank(i)
        if self._kind is _MultisetPermutation:
            count = int(self.cardinality())
            # A Sage real literal is not an index, even above the upper bound.
            index = hasattr(i, "__index__")
            if i < 0 or ((index or type(i) is float) and i >= count):
                raise ValueError("r must be between 0 and %s inclusive" % (count - 1))
            if not index:
                raise TypeError("rank must be an integer")
            return self._from_pool(sorted(self._m), i.__index__(), count)
        try:
            i = _int(i)
        except ValueError:
            raise TypeError("rank must be an integer")
        count = int(self.cardinality())
        if not 0 <= i < count:
            raise ValueError("rank out of range")
        return self._from_pool(self._m[:], i, count)

    def _from_pool(self, pool, i, count):
        k = len(pool) if self._k is None else self._k
        result = []
        for _ in range(k):
            if self._kind is _MultisetPermutation:
                # The block for a value occupies its fraction of the
                # remaining pool. Skip all preceding blocks.
                x = pool[i * len(pool) // count]
                j = pool.index(x)
                i -= count * j // len(pool)
                count = count * pool.count(x) // len(pool)
            else:
                count //= len(pool)
                j, i = divmod(i, count)
            result.append(pool.pop(j))
        return self._element(result)

    def rank(self, p):
        repeated = len(self._reps) != len(self._m)
        if self._standard:
            if p not in self:
                raise ValueError("p not in self")
        elif repeated and self._k is None:
            if p not in self:
                raise ValueError("Invalid permutation")
            # Sage ranks full multiset permutations by value, even when
            # the iterator uses a different order of first occurrences.
            pool = sorted(self._m)
            count = int(self.cardinality())
            r = 0
            for x in p:
                r += count * pool.index(x) // len(pool)
                count = count * pool.count(x) // len(pool)
                pool.remove(x)
            return _Z(r)
        elif not isinstance(p, self._kind) or p._parent_key != self._parent_key or p not in self:
            return None
        elif repeated:
            return super().rank(p)
        pool, r = self._m[:], 0
        for x in p:
            r = r * len(pool) + pool.index(x)
            pool.remove(x)
        return _Z(r) if self._standard else r
