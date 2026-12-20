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
    # a sort key that orders mixed elements stably, as Sage's sets print
    try:
        return (0, v + 0, "")
    except TypeError:
        return (1, 0, repr(v))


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
        if not self._p:
            return Partition([])
        _admit_parts(self._p[0])
        heights = []
        for i in range(len(self._p) - 1, -1, -1):
            heights.extend(_it.repeat(i + 1, self._p[i] - len(heights)))
        return Partition(heights)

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
        n = max(_int(k), self._p[0] if self._p else 0)
        _admit_parts(n)
        counts = [_Z(0)] * n
        for part in self._p:
            counts[part - 1] += 1
        return counts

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
        from _sage_expr import Expression
        if self._p and isinstance(t, Expression) and t == q:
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

    # Multiset permutations and their wrappers have distinct iteration
    # and rank protocols. Listing must not change their positional API.
    _keep_unrank = False

    def is_finite(self):
        return True

    def _list(self, width=1, count=None):
        # An explicit list freezes positional lookup, but not iteration or
        # rank. Keep a private tuple so editing the returned list is harmless.
        if not hasattr(self, "_listed"):
            from _sage_enumerated import _admit_list
            _admit_list(int(self.cardinality()) if count is None else count, width)
            self._listed = tuple(iter(self))
            if not self._keep_unrank:
                self.unrank = self._listed_unrank
        return list(self._listed)

    def _listed_unrank(self, i):
        try:
            return self._listed[_int(i)]
        except IndexError:
            raise ValueError("rank out of range")

    def __getitem__(self, i):
        if isinstance(i, slice):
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
        i = _int(i)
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


def _constraints(bounds):
    return ", ".join("%s=%s" % (key, bounds[key]) for key in sorted(bounds))


_parents = {}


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
            from _sage_enumerated import _cached_parent, _factor_key
            return _cached_parent(_parents, _factor_key(parent), lambda: parent)
        return parent


_unspecified = object()


class _IntegerListsParent(_FiniteFamily, metaclass=_ParentType):
    # Constrained parents can compare equal without sharing a list cache.
    def _parent_key(self):
        bounds = self._bounds
        if (isinstance(self, Compositions) and bounds) or getattr(self, "_slope_bounds", False):
            # Integer list constraints identify a fixed length with equal
            # bounds and omit the default minimum part and length.
            bounds = bounds.copy()
            if "length" in bounds:
                bounds["min_length"] = bounds["max_length"] = bounds.pop("length")
            if bounds.get("min_length") == 0:
                del bounds["min_length"]
            if bounds.get("min_part") == 1:
                del bounds["min_part"]
            return type(self), self._n, "constrained", frozenset(bounds.items())
        return type(self), self._n, frozenset(bounds.items())

    def __eq__(self, other):
        if type(self) is not type(other):
            return NotImplemented
        return self._parent_key() == other._parent_key()

    def __hash__(self):
        return hash(self._parent_key())


class Partitions(_IntegerListsParent):
    """The partitions of n, optionally bounded by length, part size and slope or by parts_in.

    EXAMPLES::

        sage: Partitions(5)
        Partitions of the integer 5
        sage: Partitions(5).list()
        [[5], [4, 1], [3, 2], [3, 1, 1], [2, 2, 1], [2, 1, 1, 1], [1, 1, 1, 1, 1]]
        sage: Partitions(6, length=2).list(), Partitions(100).cardinality()
        ([[5, 1], [4, 2], [3, 3]], 190569292)
    """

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
            except ValueError:
                raise TypeError("parts_in must contain integers")
            self._bounds["parts_in"] = self._allowed
        self._min_slope = self._bounds.get("min_slope")
        if self._min_slope is not None and self._min_slope > 0:
            raise ValueError("the minimum slope must be nonpositive")
        self._slope_bounds = self._min_slope is not None or "max_slope" in self._bounds
        self._slope = min(0, self._bounds.get("max_slope", 0))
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
        if self._length is not None or (lo == hi and self._n > 1):
            conds.append("having length %d" % lo)
        elif lo > 1 and hi < self._n:
            conds.append("having length between %d and %d" % (lo, hi))
        elif lo > 1:
            conds.append("having length at least %d" % lo)
        elif hi < self._n:
            conds.append("having length at most %d" % hi)
        if self._min == self._max and self._n > 1:
            conds.append("having parts equal to %d" % self._min)
        elif self._max < self._n and self._min > 1:
            conds.append("whose parts are between %d and %d" % (self._min, self._max))
        elif self._max < self._n:
            conds.append("whose parts are at most %d" % self._max)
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
            yield Partition(p)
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
            return result
        try:
            result = Partition(p)
        except TypeError:
            raise ValueError("all parts of %s should be nonnegative integers" % (p,))
        if not self._accepts(result._p):
            raise ValueError("%s is not an element of %s" % (p, self))
        return result

    def _empty_element(self, parts):
        p = object.__new__(Partition)
        p._p = parts
        p._empty_parent = self
        return p

    def an_element(self):
        if self._n < 0:
            return self._empty_element([self._n - 1, 1])
        if self._plain and self._n >= 2:
            return Partition([self._n - 1, 1])
        return super().an_element()

    def _incompatible_bounds(self):
        return not self._slope_bounds and (self._part_bounds or self._range) and (
            (self._n > 0 and self._min > min(self._n, self._max))
            or max(int(self._n > 0), self._lo) > min(self._n, self._hi)
        )

    def last(self):
        if self._n < 0:
            return Partition([])
        if self._n and self._allowed and self._allowed[0] == 0:
            raise ZeroDivisionError("Integer division by zero")
        if self._plain:
            _admit_parts(self._n)
            return Partition([1] * self._n)
        parts = next(self._parts(reverse=True), None)
        if parts is not None:
            return Partition(parts)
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

    def parent(self):
        return getattr(self, "_parent", _all_compositions)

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
                                 lambda blocks: Composition(_it.chain.from_iterable(blocks)), int(self.size()))

    def fatter(self):
        return _CompositionImage(Compositions(len(self)), self.fatten, len(self))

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

    def __init__(self, family, transform, width):
        self._family = family
        self._transform = transform
        self._width = width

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


class _AllCompositions:
    def __repr__(self):
        return "Compositions of nonnegative integers"

    def is_finite(self):
        return False

    def cardinality(self):
        return _sa().oo

    def __contains__(self, c):
        return isinstance(c, (Composition, list)) and all(_is_int(x) and x >= 0 for x in c)

    def __iter__(self):
        for n in _it.count():
            for c in Compositions(n):
                yield self._element(c)

    def an_element(self):
        return Composition([])

    def _element(self, parts):
        return Composition(iter(parts))

    __call__ = _element


_all_compositions = _AllCompositions()


class Compositions(_IntegerListsParent):
    """The compositions (ordered partitions) of n.

    EXAMPLES::

        sage: Compositions(4).cardinality()
        8
        sage: Compositions(3).list()
        [[1, 1, 1], [1, 2], [2, 1], [3]]
    """

    def __new__(cls, n=None, **kwds):
        if cls is Compositions and n is None and not kwds:
            return _all_compositions
        return object.__new__(cls)

    def __getnewargs__(self):
        return (self._n,)

    def _element(self, parts):
        c = Composition(iter(parts))
        c._parent = self
        return c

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

    def _parts(self, reverse=False):
        return _integer_lists(self._n, self._min, self._max, self._lo, self._hi, self._slope, reverse=reverse)

    def _cardinality_from_iterator(self):
        if self._lo == self._hi and self._max >= self._n and self._slope is None:
            # Reserve the minimum part in each slot, then distribute the rest.
            k = self._lo
            if k <= 0:
                return _Z(int(k == self._n))
            return _Z(_binom(self._n - k * self._min + k - 1, k - 1))
        return _Z(sum(1 for _ in self._parts()))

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
        i = _int(i)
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

def _frozenset_order(values):
    """Integer and nested sets print in frozenset iteration order. The CLI keeps
    insertion order, so replay CPython's 64-bit set slot placement for
    this display (distinct entries, no deletions)."""
    import sys
    if not hasattr(sys, "_sagebrush_heap_limit"):
        return list(values)

    def place(table, v):
        mask = len(table) - 1
        h = hash(v) & ((1 << 64) - 1)
        i = h & mask
        while True:
            for j in range(i, i + (10 if i + 9 <= mask else 1)):
                if table[j] is None:
                    table[j] = v
                    return
            h >>= 5
            i = (5 * i + 1 + h) & mask

    table = [None] * 8
    for used, v in enumerate(values, 1):
        place(table, v)
        if used * 5 >= (len(table) - 1) * 3:
            old = table
            target = used * (4 if used <= 50000 else 2)
            table = [None] * (1 << target.bit_length())
            for x in old:
                if x is not None:
                    place(table, x)
    return [v for v in table if v is not None]


class Set_object_enumerated:
    """A finite set, as Sage's Set([...]).

    EXAMPLES::

        sage: A = Set([1, 2, 3]); B = Set([3, 4])
        sage: A.union(B), A.intersection(B), A.difference(B)
        ({1, 2, 3, 4}, {3}, {1, 2})
        sage: A.cardinality(), 2 in A, A.subsets().cardinality()
        (3, True, 8)
    """

    def __init__(self, elts=()):
        self._s = frozenset(elts)

    def _sorted(self):
        if hasattr(self, "_order"):
            return list(self._order)
        if self._s and all(isinstance(v, (int, Set_object_enumerated)) for v in self._s):
            return _frozenset_order(self._s)
        try:
            return sorted(self._s, key=_key)
        except (TypeError, ArithmeticError):
            # Some elements (for example elements of unlike finite fields)
            # cannot be ordered together. A set needs no ordering on them.
            return sorted(self._s, key=repr)

    def __repr__(self):
        return "{" + ", ".join(repr(v) for v in self._sorted()) + "}"

    def __iter__(self):
        return iter(self._sorted())

    def __len__(self):
        return len(self._s)

    def __contains__(self, v):
        return v in self._s

    def __eq__(self, other):
        if isinstance(other, Set_object_enumerated):
            return self._s == other._s
        if isinstance(other, (set, frozenset)):
            return self._s == other
        return NotImplemented

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        return hash(self._s)

    def __le__(self, other):
        return self._s <= _set(other)._s

    def __lt__(self, other):
        return self._s < _set(other)._s

    def cardinality(self):
        return _Z(len(self._s))

    def union(self, other):
        return Set_object_enumerated(self._s | _set(other)._s)

    def intersection(self, other):
        return Set_object_enumerated(self._s & _set(other)._s)

    def difference(self, other):
        return Set_object_enumerated(self._s - _set(other)._s)

    def symmetric_difference(self, other):
        return Set_object_enumerated(self._s ^ _set(other)._s)

    __or__ = union
    __and__ = intersection
    __sub__ = difference
    __xor__ = symmetric_difference

    def is_empty(self):
        return not self._s

    def issubset(self, other):
        return self._s <= _set(other)._s

    def issuperset(self, other):
        return self._s >= _set(other)._s

    def subsets(self, size=None):
        return Subsets(self, size)

    def list(self):
        return self._sorted()

    def set(self):
        return set(self._s)

    def frozenset(self):
        return self._s

    def an_element(self):
        return self._sorted()[0]



def _set(v):
    return v if isinstance(v, Set_object_enumerated) else Set_object_enumerated(v)


def Set(X=()):
    """The finite set of the elements of X (a list, tuple, set or range).

    EXAMPLES::

        sage: Set([3, 1, 2, 1])
        {1, 2, 3}
        sage: Set([])
        {}
    """
    if isinstance(X, Set_object_enumerated):
        return X
    return Set_object_enumerated(X)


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
            s = _set(s)._sorted()
        self._indices = {v: i for i, v in enumerate(dict.fromkeys(s))}
        self._elts = tuple(self._indices)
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
                yield Set_object_enumerated(c)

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
        base = self._elts if isinstance(self._elts, _IndexedFamily) else self._indices
        return all(x in base for x in v)

    def __call__(self, v):
        if isinstance(v, int):
            raise ValueError("underlying object cannot be an integer")
        v = Set(v)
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
        try:
            positions = [int(self._elts.rank(t)) if isinstance(self._elts, _IndexedFamily)
                         else self._indices[t] for t in v]
        except KeyError as e:
            raise IndexError("%s not in self" % e.args[0])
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
        subset = Set(result)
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
        return Set(_it.islice(base, start, stop))

    def random_element(self):
        import random
        if self._k is None:
            _admit_depth(self._n & ~1023, "A random subset of %d elements" % self._n)
            return Set(x for x in self._elts if random.getrandbits(1))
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
        i = _int(i)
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
            a = group([(1, 3), (2, 4)], check=False)
            b = group([(1, 4), (2, 3)], check=False)
            klein = (one, a, b, a * b)
        cycle = group((1, 3, 2) if n == 3 else (2, 3, 4), check=False)
        for t in (one, group((n - 1, n), check=False)):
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
        if self._standard:
            return Permutation(values)
        p = self._kind(values, self._parent_key)
        p._parent = self
        return p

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
            i = _int(i)
            if i < 0:
                raise ValueError("the rank must be greater than or equal to 0")
        else:
            try:
                i = _int(i)
            except ValueError:
                raise TypeError("rank must be an integer")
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
