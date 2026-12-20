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


def _partitions(n, maxp, length=None, minp=1):
    """The partitions of n with parts in [minp, maxp] (and length parts),
    in decreasing lexicographic order, by an explicit stack (one level per
    part: recursion stopped near a thousand parts, B71-F20)."""
    if n == 0:
        if length is None or length == 0:
            yield []
        return

    def options(remaining, top, slots):
        bottom = minp
        if slots is not None:
            if slots <= 0:
                return iter(())
            top = min(top, remaining - minp * (slots - 1))
            bottom = max(bottom, (remaining + slots - 1) // slots)
        return iter(range(min(remaining, top), bottom - 1, -1))

    parts = []
    stack = [(n, length, options(n, maxp, length))]
    while stack:
        remaining, slots, choices = stack[-1]
        k = next(choices, None)
        if k is None:
            stack.pop()
            if parts:
                parts.pop()
        elif remaining == k:
            yield parts + [k]
        else:
            slots = None if slots is None else slots - 1
            remaining -= k
            parts.append(k)
            stack.append((remaining, slots, options(remaining, k, slots)))
            _admit_depth(len(stack), "The partitions of %d (a stack %d parts deep)" % (n, len(stack)))


class Partitions:
    """The partitions of n (keywords length, max_part, min_part).

    EXAMPLES::

        sage: Partitions(5)
        Partitions of the integer 5
        sage: Partitions(5).list()
        [[5], [4, 1], [3, 2], [3, 1, 1], [2, 2, 1], [2, 1, 1, 1], [1, 1, 1, 1, 1]]
        sage: Partitions(6, length=2).list(), Partitions(100).cardinality()
        ([[5, 1], [4, 2], [3, 3]], 190569292)
    """

    def __init__(self, n, length=None, max_part=None, min_part=None):
        self._n = _nonneg(n)
        self._length = None if length is None else _nonneg(length, "length")
        self._max = self._n if max_part is None else _nonneg(max_part, "max_part")
        min_part = 1 if min_part is None else _int(min_part)
        self._min = max(1, min_part)
        self._part_bounds = max_part is not None or min_part != 1
        self._plain = length is None and not self._part_bounds

    def __repr__(self):
        r = "Partitions of the integer %d" % self._n
        conds = []
        if self._length is not None:
            conds.append("of length %d" % self._length)
        if self._max != self._n:
            conds.append("whose parts are at most %d" % self._max)
        if self._min != 1:
            conds.append("whose parts are at least %d" % self._min)
        return r + (" satisfying constraints " + ", ".join(conds) if conds else "")

    def __iter__(self):
        for p in _partitions(self._n, self._max, self._length, self._min):
            yield Partition(p)

    def list(self):
        return list(self)

    def cardinality(self):
        if self._plain:
            return number_of_partitions(self._n)
        return _Z(sum(1 for _ in _partitions(self._n, self._max, self._length, self._min)))

    def __len__(self):
        return int(self.cardinality())

    def __contains__(self, p):
        if isinstance(p, Partition) and getattr(p, "_empty_parent", None) is self:
            return True
        if not isinstance(p, (Partition, list, tuple)):
            return False
        try:
            p = Partition(p)
        except (ValueError, TypeError):
            return False
        return (sum(p._p) == self._n and (self._length is None or len(p._p) == self._length)
                and all(self._min <= v <= self._max for v in p._p))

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

    def random_element(self):
        import random
        return random.choice(self.list())


class Compositions:
    """The compositions (ordered partitions) of n.

    EXAMPLES::

        sage: Compositions(4).cardinality()
        8
        sage: Compositions(3).list()
        [[1, 1, 1], [1, 2], [2, 1], [3]]
    """

    def __init__(self, n):
        self._n = _nonneg(n)

    def __repr__(self):
        return "Compositions of %d" % self._n

    def __iter__(self):
        # Each composition is specified by the cuts between consecutive units.
        # Start with every cut and clear cuts in the order of increasing parts.
        # (n parts at once: admitted against the memory figure before they
        # are made, as a stack n levels deep)
        _admit_depth(self._n & ~1023, "The compositions of %d (%d parts)" % (self._n, self._n))
        parts = [1] * self._n
        while True:
            yield [_Z(v) for v in parts]
            if len(parts) < 2:
                return
            last = parts.pop()
            parts[-1] += 1
            parts.extend(_it.repeat(1, last - 1))

    def list(self):
        return list(self)

    def cardinality(self):
        return _Z(2 ** (self._n - 1) if self._n > 0 else 1)

    def __contains__(self, c):
        if not isinstance(c, list):
            return False
        try:
            parts = [_int(v) for v in c]
        except (TypeError, ValueError, OverflowError):
            return False
        return all(v >= 0 for v in parts) and sum(parts) == self._n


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


class Subsets:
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
        if _is_int(s):
            s = range(1, _nonneg(s) + 1)
        # (an ordered input keeps its first-occurrence order, as Sage's; a
        # Python set or frozenset is sorted, since its own order follows
        # string hashing, which changes from run to run)
        if isinstance(s, (set, frozenset)):
            self._set = _set(s)
            self._elts = tuple(self._set._sorted())
        else:
            self._elts = tuple(dict.fromkeys(s))
            self._set = _set(self._elts)
        self._k = None if k is None else _nonneg(k, "k")

    def __repr__(self):
        return "Subsets of {" + ", ".join(repr(v) for v in self._elts) + "}" + ("" if self._k is None else " of size %d" % self._k)

    def __iter__(self):
        sizes = range(len(self._elts) + 1) if self._k is None else [self._k]
        for k in sizes:
            for c in _it.combinations(self._elts, k):
                yield Set_object_enumerated(c)

    def __getitem__(self, i):
        size = int(self.cardinality())
        if isinstance(i, slice):
            import _capacity, _memguard
            indices = range(*i.indices(size))
            # Each returned set holds at most k (or n) elements.
            width = len(self._elts) if self._k is None else self._k
            need = len(indices) * (256 + 64 * width)
            limit = _capacity.heap_figure() // 4
            if need > limit:
                raise _memguard.memory_guard("A slice of subsets", need, limit, "one enumeration")
            return [self[j] for j in indices]
        i = int(_Z(i))
        if i < 0:
            i += size
        if not 0 <= i < size:
            raise IndexError("index out of range")
        # Skip whole size classes, then the combinations with each
        # possible next element. No enumeration up to the requested rank.
        n, k = len(self._elts), self._k
        if k is None:
            k, size = 0, 1
            while i >= size:
                i -= size
                size = size * (n - k) // (k + 1)
                k += 1
        chosen = []
        for v in self._elts:
            if not k:
                break
            with_v = size * k // n
            if i < with_v:
                chosen.append(v)
                k -= 1
                size = with_v
            else:
                i -= with_v
                size -= with_v
            n -= 1
        return Set_object_enumerated(chosen)

    def list(self):
        return list(self)

    def cardinality(self):
        n = len(self._set)
        if self._k is None:
            return _Z(2 ** n)
        return _Z(_binom(n, self._k))

    def __len__(self):
        return int(self.cardinality())

    def __contains__(self, v):
        if not isinstance(v, (Set_object_enumerated, set, frozenset)):
            return False
        return _set(v)._s <= self._set._s and (self._k is None or len(v) == self._k)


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
    for i in range(k):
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


class Permutations:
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

    def __init__(self, n, k=None):
        self._standard = False
        if _is_int(n):
            self._standard = k is None
            n = list(range(1, _nonneg(n) + 1))
        self._m = list(n)
        self._k = None if k is None else _nonneg(k, "k")
        self._reps, self._counts = _groups(self._m)

    def __repr__(self):
        if self._standard:
            return "Standard permutations of %d" % len(self._m)
        if self._k is None:
            return "Permutations of the set %s" % (self._m,) if len(self._reps) == len(self._m) else "Permutations of the multi-set %s" % (self._m,)
        return "Permutations of the set %s of length %d" % (self._m, self._k)

    def __iter__(self):
        k = len(self._m) if self._k is None else self._k
        for seq in _arrangements(self._counts, k):
            p = [self._reps[g] for g in seq]
            yield Permutation(p) if self._standard else p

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
