"""Combinatorial families in Sage enumeration order."""

import itertools as _it
import operator as _op
import sys as _sys
from math import factorial as _factorial
from _sage_combinat import (
    _IndexedFamily, _ListElement, _Z, _admit_depth, _arrangements, _binom, _constraints,
    _int, _integer_lists, _is_int, _key, _nonneg, _sa, Compositions as _Compositions,
    Partition as _Partition, Partitions as _Partitions, Poset as _Poset,
    Set_object_enumerated as _Set, _collect_set, _occupied,
    bell_number as _bell, stirling_number2 as _stirling,
)
from _sage_enumerated import _Enumerated, _admit_list


def _paths(length, choices):
    """Depth-first traversal. choices(prefix) yields the next entry, and
    can maintain backtracking state across the yield. Consume each path
    before advancing the iterator."""
    _admit_depth(length & ~1023, "The enumeration stack")
    path = []
    if not length:
        yield path
        return
    stack = [iter(choices(path))]
    while stack:
        x = next(stack[-1], None)
        if x is None:
            stack.pop()
            if path:
                path.pop()
        else:
            path.append(x)
            if len(path) == length:
                yield path
                path.pop()
            else:
                stack.append(iter(choices(path)))


class _Family(_Enumerated):
    """Compare parents by family and parameters, including as product factors."""

    def _eq_key(self):
        return (self._n,)

    def __eq__(self, other):
        return type(self) is type(other) and self._eq_key() == other._eq_key()

    def __hash__(self):
        return hash((type(self), self._eq_key()))


class _Element(_ListElement):
    def __init__(self, parent, entries):
        super().__init__(entries, parent)
        self._parent = parent

    def parent(self):
        return self._parent


class BinaryTree(_ListElement):
    """An empty tree (.) or an ordered pair of subtrees. [] is a node
    with two empty subtrees."""

    def __init__(self, children=None):
        if children is None:
            self._entries = ()
        elif isinstance(children, BinaryTree):
            self._entries = children._entries
        else:
            if not isinstance(children, (list, tuple)) or len(children) not in (0, 2):
                raise ValueError("this is not a binary tree")
            self._entries = tuple(c if isinstance(c, BinaryTree) else BinaryTree(c)
                                  for c in (children or (None, None)))
        self._size = 1 + sum(c._size for c in self) if self else 0

    def __repr__(self):
        return super().__repr__() if self else "."

    def node_number(self):
        return _Z(self._size)

    def is_empty(self):
        return not self

    def parent(self):
        return BinaryTrees()


class BinaryTrees(_Family):
    """Plane binary trees by number of internal nodes."""

    def __init__(self, n=None):
        self._n = None if n is None else _nonneg(n)

    def __repr__(self):
        return "Binary trees" + ("" if self._n is None else " of size %d" % self._n)

    def __call__(self, children):
        tree = BinaryTree(children)
        if tree not in self:
            raise ValueError("wrong number of nodes")
        return tree

    def __contains__(self, t):
        return isinstance(t, BinaryTree) and (self._n is None or t._size == self._n)

    def cardinality(self):
        return _sa().oo if self._n is None else _sa().catalan_number(self._n)

    def __iter__(self):
        if self._n is None:
            for n in _it.count():
                yield from BinaryTrees(n)
            return
        # Choose left subtree sizes in preorder. Each zero-sized subtree
        # has just one choice. Fold the resulting prefix code backwards.
        pending = [self._n]

        def choices(path):
            size = pending.pop()
            if size:
                for left in range(size):
                    pending.extend([size - 1 - left, left])
                    yield True
                    pending.pop()
                    pending.pop()
            else:
                yield False
            pending.append(size)

        for nodes in _paths(2 * self._n + 1, choices):
            stack = []
            for node in reversed(nodes):
                stack.append(BinaryTree([stack.pop(), stack.pop()]) if node else BinaryTree())
            yield stack[0]


def _label(v):
    """The place of a label among the others: tuples by their entries, texts by themselves, not as they are printed."""
    if isinstance(v, tuple):
        return 2, tuple(map(_label, v)), ""
    return (1, 0, v) if isinstance(v, str) else _key(v)


def _block_text(block):
    return "{" + ", ".join(map(repr, sorted(block, key=_label))) + "}"


class _SetPartition(_Element):
    def __repr__(self):
        return "{" + ", ".join(map(_block_text, self)) + "}"

    def _other_entries(self, other):
        if isinstance(other, _SetPartition):
            return other._entries
        return NotImplemented

    # (lexicographic by the sorted blocks: < between two sets is inclusion; 1 and (1,) have no order)
    def _rows(self):
        return [sorted(block, key=_label) for block in self]

    def __lt__(self, other):
        return bool(self._rows() < other._rows()) if isinstance(other, _SetPartition) else NotImplemented

    def __le__(self, other):
        return bool(self._rows() <= other._rows()) if isinstance(other, _SetPartition) else NotImplemented

    def __gt__(self, other):
        return bool(self._rows() > other._rows()) if isinstance(other, _SetPartition) else NotImplemented

    def __ge__(self, other):
        return bool(self._rows() >= other._rows()) if isinstance(other, _SetPartition) else NotImplemented


class _OrderedPartition(_Element):
    def __repr__(self):
        return "[" + ", ".join(map(_block_text, self)) + "]"


class SetPartitions(_Family):
    """Partitions of a finite set, optionally into k nonempty blocks."""

    _ordered = False
    _slice_lists = True

    def __init__(self, s, k=None):
        if _is_int(s):
            n = _nonneg(s)
            _admit_depth(n & ~1023, "The set partition ground set")
            s = range(1, n + 1)
        if isinstance(s, _IndexedFamily):
            if s.cardinality() is _sa().oo:
                raise ValueError("the ground set must be finite")
            _admit_list(int(s.cardinality()))
        a_set = isinstance(s, (set, frozenset))
        if self._ordered and not a_set and not isinstance(s, range):
            s = list(s)
        self._ground = _Set(s)
        if not self._ordered:
            self._items = sorted(self._ground, key=_label)
        elif a_set:
            self._items = list(self._ground)
        else:
            # (a list: in the order of a set filled with the elements one by one, as in Sage: the ground set, a copy of
            # such a set, can have another. Texts and symbols, whose hashes change from run to run: sorted)
            slots, _, named = _collect_set(s)
            self._items = list(self._ground if named is not None else _occupied(slots))
        self._n = len(self._items)
        self._sizes = None
        if isinstance(k, (list, tuple)):
            if not self._ordered:
                raise NotImplementedError("Set partitions with prescribed block sizes")
            self._sizes = [_nonneg(i) for i in k]
            if sum(self._sizes) != self._n:
                raise ValueError("block sizes must sum to the size of the set")
            k = len(k)
        self._k = None if k is None else _nonneg(k, "k")

    def _eq_key(self):
        return self._ground, self._k, None if self._sizes is None else tuple(self._sizes)

    def __call__(self, blocks):
        blocks = [frozenset(block) for block in blocks]
        sizes = [len(block) for block in blocks]
        if (sum(sizes) != self._n or _Set(_it.chain.from_iterable(blocks)) != self._ground
                or (self._k is not None and len(blocks) != self._k)
                or (sizes != self._sizes if self._sizes is not None else 0 in sizes)):
            if self._ordered:
                raise AssertionError("not an ordered set partition")
            raise ValueError("not a set partition")
        if self._ordered:
            return _OrderedPartition(self, blocks)
        blocks.sort(key=lambda block: min(map(_label, block)))
        return _SetPartition(self, blocks)

    def __repr__(self):
        name = "Ordered set partitions" if self._ordered else "Set partitions"
        text = "%s of %s" % (name, self._ground)
        if self._sizes is not None:
            return text + " into parts of size %s" % self._sizes
        if self._k is not None:
            text += (" into %d parts" if self._ordered else " with %d parts") % self._k
        return text

    def cardinality(self):
        n = self._n
        if self._k is not None and self._k > n:
            return _Z(0)
        width = n if self._k is None else self._k
        _admit_list(width + 1, n * width.bit_length() // 64)
        return _bell(n) if self._k is None else _stirling(n, self._k)

    def _words(self):
        # Without a block count, lexicographic restricted growth words.
        # With one, remove the last point, trying each existing block
        # before the alternative of removing a singleton.
        if self._k is None:
            blocks = 0

            def choices(path):
                nonlocal blocks
                yield from range(blocks)
                blocks += 1
                yield blocks - 1
                blocks -= 1

            yield from _paths(self._n, choices)
        elif self._k <= self._n and (self._k or not self._n):
            k = self._k

            def choices(path):
                nonlocal k
                if self._n - len(path) > k:
                    yield from range(k)
                if k > 1 or len(path) == self._n - 1:
                    k -= 1
                    yield k
                    k += 1

            for path in _paths(self._n, choices):
                yield path[::-1]

    def __iter__(self):
        cls = _OrderedPartition if self._ordered else _SetPartition
        for word in self._words():
            count = max(word, default=-1) + 1 if self._sizes is None else self._k
            blocks = [[] for _ in range(count)]
            for v, i in zip(self._items, word):
                blocks[i].append(v)
            yield cls(self, map(frozenset, blocks))


class OrderedSetPartitions(SetPartitions):
    """Ordered blocks, grouped by composition of their sizes."""

    _ordered = True

    def __contains__(self, x):
        if not isinstance(x, (list, tuple, _OrderedPartition)):
            return False
        if not all(isinstance(b, (set, frozenset, _Set)) for b in x):
            return False
        try:
            self(x)
            return True
        except (AssertionError, ValueError):
            return False

    def _words(self):
        if self._sizes is not None:
            shapes = [self._sizes]
        elif self._k is None:
            shapes = _Compositions(self._n)
        else:
            shapes = _Compositions(self._n, length=self._k)
        for sizes in shapes:
            yield from _arrangements([int(v) for v in sizes], self._n)

    def cardinality(self):
        if self._sizes is not None:
            count = _factorial(self._n)
            for size in self._sizes:
                count //= _factorial(size)
            return _Z(count)
        if self._k is not None:
            if self._k > self._n:
                return _Z(0)
            return _Z(int(super().cardinality()) * _factorial(self._k))
        # Choose a nonempty first block, order the rest. Each count
        # fits in n! times the number of compositions of n.
        n = self._n
        _admit_list(n + 1, n * (n.bit_length() + 1) // 64)
        counts = [1]
        for m in range(1, n + 1):
            total, choose = 0, 1
            for i in range(m):
                total += choose * counts[i]
                choose = choose * (m - i) // (i + 1)
            counts.append(total)
        return _Z(counts[-1])


class _FunctionBound:
    """The floor or ceiling i -> f(i) of a list's entries, read on demand."""

    def __init__(self, f):
        self._f, self._values = f, []

    def __len__(self):
        return _sys.maxsize

    def __eq__(self, other):
        return isinstance(other, _FunctionBound) and self._f == other._f

    def __hash__(self):
        return hash(self._f)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return [self[j] for j in range(*i.indices(len(self)))]
        while len(self._values) <= i:
            self._values.append(_part_bound(self._f(_Z(len(self._values)))))
        return self._values[i]


def _part_bound(x):
    # (an infinite bound, oo or -oo, compares with integers as a float)
    if x == _sa().oo:
        return float("inf")
    return float("-inf") if x == -_sa().oo else _int(x)


def _part_bounds(bound):
    return _FunctionBound(bound) if callable(bound) else tuple(map(_part_bound, bound))


class IntegerListsLex(_Family):
    """Nonnegative lists of given sum in descending lexicographic order."""

    def __init__(self, n, *, length=None, min_length=0, max_length=None,
                 min_part=0, max_part=None, floor=(), ceiling=(), max_slope=None):
        self._n = _int(n)
        self._min = _nonneg(min_part)
        self._max = None if max_part is None or max_part == _sa().oo else _int(max_part)
        self._lo = max(0, _int(length if length is not None else min_length))
        self._slope = None if max_slope is None else _int(max_slope)
        self._floor = _part_bounds(floor)
        self._ceiling = _part_bounds(ceiling)
        if length is not None:
            max_length = length
        self._hi = None if max_length is None else _int(max_length)

    def _eq_key(self):
        key = (self._n, self._min, self._max, self._lo, self._hi,
               self._slope, self._floor, self._ceiling)
        # As in Sage, lists with a floor or ceiling equal only themselves
        # (integer vectors compare their constraints).
        if type(self) is IntegerListsLex and (self._floor or self._ceiling):
            key += (id(self),)
        return key

    def __call__(self, c):
        # Construction does not test the constraints. Membership does.
        return _Element(self, map(_Z, c))

    def __repr__(self):
        return "Integer lists of sum %d satisfying certain constraints" % self._n

    def _parts(self):
        if self._n < 0:
            return
        top = self._n if self._max is None else self._max
        if self._n and top <= 0:
            return
        # The iterator suppresses optional trailing zeros, but a membership
        # test must use the requested length bounds even when zeros can trail.
        hi = self._hi
        if hi is None:
            if self._min or (self._slope is not None and self._slope <= 0) or not self._n:
                hi = max(self._lo, self._n)
            elif not isinstance(self, IntegerVectors):
                raise ValueError("could not prove that the specified constraints yield a finite set")
        yield from _integer_lists(self._n, self._min, top, self._lo, hi,
                                  self._slope, self._floor, self._ceiling)

    def __iter__(self):
        for parts in self._parts():
            yield _Element(self, map(_Z, parts))

    def __contains__(self, x):
        try:
            a = [_int(i) for i in x]
        except (TypeError, ValueError):
            return False
        if sum(a) != self._n or any(v < 0 for v in a):
            return False
        return (self._lo <= len(a) and (self._hi is None or len(a) <= self._hi)
                and all(v >= self._min and (self._max is None or v <= self._max) for v in a)
                and self._check_bounds(a, x))

    def _check_bounds(self, a, x):
        return (all(v >= f for v, f in zip(a, self._floor))
                and all(v <= c for v, c in zip(a, self._ceiling))
                and (self._slope is None or all(b - v <= self._slope for v, b in zip(a, a[1:]))))

    def cardinality(self):
        if self._n < 0:
            return _Z(0)
        if (self._lo == self._hi and (self._max is None or self._max >= self._n)
                and self._slope is None
                and not self._ceiling):
            k = self._lo
            if not k:
                return _Z(int(not self._n))
            extra = sum(max(0, v - self._min) for v in self._floor[:k])
            if extra > self._n:
                return _Z(0)
            return _Z(_binom(self._n - k * self._min - extra + k - 1, k - 1))
        return _Z(sum(1 for _ in self._parts()))


class IntegerVectors(IntegerListsLex):
    """Weak compositions of n. Unconstrained vectors enumerate by length."""

    # Sage's list materialization caches the sole empty vector on the
    # canonical parent. Subsequent indexing uses that list, bypassing
    # the direct unrank algorithm, which needs a final slot.
    _empty_listed = False
    _listed = False

    def list(self):
        result = super().list()
        if self._plain and self._n == self._hi == 0:
            IntegerVectors._empty_listed = True
        self._listed = True
        return result

    def __getitem__(self, i):
        # Without a length bound even a finite constrained family uses
        # the iterator for [:stop], and indexed access for other slices.
        if (self._hi is None and isinstance(i, slice) and i.stop is not None
                and i.stop >= 0 and (i.start or 0) >= 0 and (i.step or 1) > 0):
            items = list(_it.islice(self, i.start, i.stop, i.step))
            next_index = (i.start or 0) + len(items) * (i.step or 1)
            if next_index < i.stop:
                if i.start is None and i.step is None:
                    raise RuntimeError("generator raised StopIteration")
                self.unrank(next_index)
            return items
        result = super().__getitem__(i)
        if self._hi is not None and isinstance(i, slice):
            self._listed = True
        return result

    def __init__(self, n, k=None, **bounds):
        for name, key in (("inner", "floor"), ("outer", "ceiling")):
            if name in bounds:
                bounds[key] = bounds.pop(name)
        if k is None:
            k = bounds.pop("length", None)
        self._plain = not bounds
        if k is not None:
            bounds["length"] = k
        self._bounds = bounds
        super().__init__(n, **bounds)
        self._infinite = self._hi is None and not self._min

    def _eq_key(self):
        return self._plain, super()._eq_key()

    def __call__(self, c):
        element = _Element(self, c)
        if any(v < 0 for v in element):
            raise ValueError("all entries must be nonnegative")
        if self._plain and element not in self:
            raise ValueError("invalid integer vector")
        return element

    def __repr__(self):
        if self._plain and not self._infinite:
            return "Integer vectors of length %d that sum to %d" % (self._lo, self._n)
        text = "Integer vectors that sum to %d" % self._n
        if self._bounds:
            text += " with constraints: " + _constraints(self._bounds)
        return text

    def __contains__(self, x):
        if not self._plain and isinstance(x, _Element) and x.parent() == self:
            return True
        return super().__contains__(x)

    def _check_bounds(self, a, x):
        # Raw vector membership does not recognize the translated outer /
        # inner names. Ranking a constructed element still checks its bounds.
        if not isinstance(x, _Element) or x.parent() != self:
            for key in ("ceiling", "floor"):
                if key in self._bounds:
                    raise KeyError(key)
        return super()._check_bounds(a, x)

    def _parts(self):
        if not self._plain or not self._infinite:
            yield from super()._parts()
        elif self._n >= 0:
            for k in _it.count():
                yield from _integer_lists(self._n, 0, self._n, k, k, None)

    def cardinality(self):
        if self._infinite and self._n >= 0:
            return _sa().oo
        return super().cardinality()

    def rank(self, x):
        if not self._plain:
            if not isinstance(x, _Element) or x.parent() != self or not super().__contains__(x):
                return None
            # In an unbounded lexicographic traversal a prefix can have
            # infinitely many extensions. Stop once that prefix is longer
            # than the target and no finite floor or ceiling remains.
            if self._infinite and (self._slope is None or self._slope > 0):
                end = max(len(x), len(self._floor), len(self._ceiling))
                for i, y in enumerate(self):
                    if y == x:
                        return _Z(i)
                    if len(y) > end:
                        return None
                return None
            return super().rank(x)
        if x not in self:
            raise ValueError("argument is not a member of %s" % self)
        # Count prefixes with a larger next entry by stars and bars.
        n, k = self._n, len(x)
        if self._infinite and n == 0:
            return _Z(k - 1)
        r = _binom(n + k - 1, n + 1) if self._infinite else 0
        for part in x:
            n -= int(part)
            k -= 1
            r += _binom(n + k - 1, k)
        return _Z(r)

    def unrank(self, i):
        if not self._plain:
            i = _int(i)
            if i < 0:
                raise ValueError("the rank must be greater than or equal to 0")
            last = None
            for last, x in enumerate(self):
                if last == i:
                    return x
            # Sage distinguishes an empty iterator from exhaustion after
            # a finite prefix, even for a declared infinite cardinality.
            if self._listed:
                raise ValueError("the value must be in the range from 0 to %s" % (-1 if last is None else last))
            if last is None:
                raise UnboundLocalError("cannot access local variable 'counter' where it is not associated with a value")
            raise ValueError("the rank must be in the range from 0 to %s" % last)
        i = _nonneg(i)
        if self._infinite and self._n >= 0:
            # The number of vectors of lengths 1 through k is
            # binomial(n + k, n + 1), including the zero-sum case.
            n, lo, hi = self._n, 0, i + 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if _binom(n + mid, n + 1) <= i:
                    lo = mid
                else:
                    hi = mid
            return _Element(self, IntegerVectors(n, hi).unrank(i - _binom(n + lo, n + 1)))
        if not self._lo and self._n == self._hi == i == 0 and self._empty_listed:
            return _Element(self, ())
        if not self._lo or i >= self.cardinality():
            raise IndexError("Index %d is out of range for the IntegerVector." % i)
        _admit_depth(self._lo & ~1023, "The integer vector")
        n, parts = self._n, []
        for k in range(self._lo - 1, 0, -1):
            lo, hi = 0, n + 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if _binom(mid + k - 1, k) <= i:
                    lo = mid
                else:
                    hi = mid
            parts.append(_Z(n - lo))
            n = lo
            i -= _binom(n + k - 1, k)
        if self._lo:
            parts.append(_Z(n))
        return _Element(self, parts)


class WeightedIntegerVectors(_Family):
    """Solutions of the nonnegative weighted sum, heaviest slots first."""

    def __init__(self, n, weight):
        self._n = _int(n)
        self._weights = [_int(w) for w in weight]
        if any(w <= 0 for w in self._weights):
            raise ValueError("weights must be positive")

    def _eq_key(self):
        return self._n, tuple(self._weights)

    def __call__(self, x):
        entries = list(x)
        if entries not in self:
            raise ValueError("invalid weighted integer vector")
        return _Element(self, map(_Z, entries))

    def __repr__(self):
        return "Integer vectors of %d weighted by %s" % (self._n, self._weights)

    def __contains__(self, x):
        try:
            a = [_int(i) for i in x]
        except (TypeError, ValueError):
            return False
        return (len(a) == len(self._weights) and all(i >= 0 for i in a)
                and sum(i * w for i, w in zip(a, self._weights)) == self._n)

    def cardinality(self):
        if self._n < 0:
            return _Z(0)
        if not self._weights:
            return _Z(int(self._n == 0))
        if len(self._weights) == 1:
            return _Z(int(self._n % self._weights[0] == 0))
        _admit_list(self._n + 1)
        counts = [1] + [0] * self._n
        for w in self._weights:
            for i in range(w, self._n + 1):
                counts[i] += counts[i - w]
        return _Z(counts[-1])

    def __iter__(self):
        if self._n < 0:
            return
        order = sorted(range(len(self._weights)), key=lambda i: (self._weights[i], i), reverse=True)
        if not order and self._n:
            return
        remaining = self._n
        parts = [0] * len(order)

        def choices(path):
            nonlocal remaining
            i = order[len(path)]
            w = self._weights[i]
            top = remaining // w
            for v in range(top, top - 1 if i == order[-1] else -1, -1):
                remaining -= v * w
                parts[i] = _Z(v)
                if not remaining or i != order[-1]:
                    yield v
                remaining += v * w

        for path in _paths(len(order), choices):
            yield _Element(self, parts)


class StandardTableaux(_Family):
    """Standard Young tableaux of a fixed shape or of all shapes of size n."""

    def __init__(self, shape):
        self._shape = None if _is_int(shape) else _Partition(shape)
        self._n = _nonneg(shape) if self._shape is None else int(self._shape.size())

    def _eq_key(self):
        return self._n, self._shape

    def rank(self, x):
        from _sage_crystals import Tableau
        if isinstance(x, Tableau) or (isinstance(x, list) and all(isinstance(r, tuple) for r in x)):
            return super().rank(x)
        return None

    def __repr__(self):
        if self._shape is None:
            return "Standard tableaux of size %d" % self._n
        return "Standard tableaux of shape %s" % self._shape

    def cardinality(self):
        if self._shape is None:
            _admit_list(1, self._n * self._n.bit_length() // 64)
            # Robinson-Schensted identifies these tableaux with involutions.
            a, b = 1, 1
            for i in range(2, self._n + 1):
                a, b = b, b + (i - 1) * a
            return _Z(b)
        _admit_list(self._n)
        count = _factorial(self._n)
        for row in self._shape.hook_lengths():
            for hook in row:
                count //= int(hook)
        return _Z(count)

    _element_type = None

    @classmethod
    def _tableau_type(cls):
        # Load the crystal module only for tableau operations.
        if cls._element_type is not None:
            return cls._element_type
        from _sage_crystals import Tableau

        class StandardTableau(Tableau):
            def parent(self):
                return self._parent

            def __iter__(self):
                return map(tuple, self._rows)

            def __getitem__(self, i):
                return list(self)[i] if isinstance(i, slice) else tuple(self._rows[i])

            def __eq__(self, other):
                if isinstance(other, list):
                    return list(self) == other
                return super().__eq__(other)

            __hash__ = Tableau.__hash__

        cls._element_type = StandardTableau
        return StandardTableau

    def __contains__(self, x):
        from _sage_crystals import Tableau
        if not isinstance(x, (list, Tableau)):
            return False
        try:
            rows = Tableau(x)
            if rows.size() != self._n or (self._shape is not None and rows.shape() != list(self._shape)):
                return False
            if sorted(_it.chain.from_iterable(rows)) != list(range(1, self._n + 1)):
                return False
            return all(a < b for row in rows for a, b in zip(row, row[1:])) and all(
                a < b for top, bottom in zip(rows, rows[1:]) for a, b in zip(top, bottom))
        except (TypeError, ValueError):
            return False

    def __call__(self, x):
        if x not in self:
            raise ValueError("not a standard tableau of this family")
        tableau = self._tableau_type()(x)
        tableau._parent = self
        return tableau

    def __iter__(self):
        StandardTableau = self._tableau_type()
        shapes = _Partitions(self._n) if self._shape is None else [self._shape]
        for shape in shapes:
            parent = StandardTableaux(shape) if self._shape is None else self
            _admit_depth(self._n & ~1023, "The tableau")
            lengths = [int(x) for x in shape] + [0]
            rows = [[None] * int(x) for x in shape]

            def corners(path):
                # Place the largest remaining label in a removable corner,
                # top row first, then recurse on the smaller shape.
                for i in range(len(rows)):
                    if lengths[i] > lengths[i + 1]:
                        lengths[i] -= 1
                        rows[i][lengths[i]] = _Z(self._n - len(path))
                        yield i
                        lengths[i] += 1

            for path in _paths(self._n, corners):
                tableau = StandardTableau(rows)
                tableau._parent = parent
                yield tableau


def _interlacing(row):
    """Strictly increasing interlacing rows, rightmost entry first."""
    def options(path):
        i = len(row) - len(path) - 2
        end = row[i + 1] + 1
        if path:
            end = min(end, path[-1])
        return range(row[i], end)

    for path in _paths(len(row) - 1, options):
        yield path[::-1]


class _AlternatingSignMatrix(_Element):
    def to_matrix(self):
        return _sa().matrix(_sa().ZZ, len(self), len(self), [x for row in self for x in row])

    def __repr__(self):
        return repr(self.to_matrix())


class AlternatingSignMatrices(_Family):
    """Alternating sign matrices via monotone triangles."""

    def __init__(self, n):
        self._n = _nonneg(n)

    def __repr__(self):
        return "Alternating sign matrices of size %d" % self._n

    def _rows(self, x):
        n = self._n
        if hasattr(x, "nrows"):
            if x.nrows() != n or x.ncols() != n:
                raise ValueError("invalid alternating sign matrix")
            x = x.list()
        if len(x) == n * n and n and not isinstance(x[0], (list, tuple)):
            return [x[i:i + n] for i in range(0, n * n, n)]
        return x

    def __call__(self, x):
        if x not in self:
            raise ValueError("invalid alternating sign matrix")
        return _AlternatingSignMatrix(self, map(tuple, self._rows(x)))

    def __contains__(self, x):
        if isinstance(x, _AlternatingSignMatrix):
            return x.parent() == self
        n = self._n
        try:
            x = self._rows(x)
            if len(x) != n:
                return False
            # Partial sums in both directions must alternate between
            # zero and one, with every line ending at one.
            cols = [0] * n
            for row in x:
                if len(row) != n:
                    return False
                total = 0
                for j, entry in enumerate(row):
                    total += entry
                    cols[j] += entry
                    if total not in (0, 1) or cols[j] not in (0, 1):
                        return False
                if total != 1:
                    return False
            return all(v == 1 for v in cols)
        except (TypeError, ValueError, IndexError):
            return False

    def cardinality(self):
        _admit_list(self._n, self._n * self._n.bit_length() // 64)
        numerator = denominator = 1
        for k in range(self._n):
            numerator *= _factorial(3 * k + 1)
            denominator *= _factorial(self._n + k)
        return _Z(numerator // denominator)

    def __iter__(self):
        n = self._n
        _admit_list(n, n)
        bottom = range(n)

        def options(path):
            return _interlacing(path[-1] if path else bottom)

        # Each triangle row records the columns with partial sum one.
        for path in _paths(max(n - 1, 0), options):
            rows, previous = [], set()
            if n:
                for row in path[::-1] + [bottom]:
                    current = set(row)
                    rows.append(tuple(int(j in current) - int(j in previous) for j in bottom))
                    previous = current
            yield _AlternatingSignMatrix(self, rows)


def q_factorial(n, q=None):
    """Product of 1 + q + ... + q^(i-1) for i from 1 through n."""
    n = _nonneg(n)
    if q is None:
        q = _sa().PolynomialRing(_sa().ZZ, 'q').gen()
    value = q ** 0
    term = _Z(0)
    for i in range(n):
        term = q * term + 1
        value *= term
    return value


def oeis(*args, **kwds):
    """Online sequence lookup is unavailable in Sagebrush."""
    raise NotImplementedError("OEIS lookup requires network access")


class SymmetricFunctions:
    """Symmetric functions over the rationals in the power-sum basis.

    EXAMPLES::

        sage: p = SymmetricFunctions(QQ).p(); p
        Symmetric Functions over Rational Field in the powersum basis
        sage: p[2]*p[1], (p[1] + p[2])^2, p is SymmetricFunctions(QQ).powersum()
        (p[2, 1], p[1, 1] + 2*p[2, 1] + p[2, 2], True)
    """

    _made = None

    def __new__(cls, base):
        if base is not _sa().QQ:
            raise NotImplementedError("Symmetric functions require QQ")
        # (one object, as in Sage)
        if cls._made is None:
            cls._made = object.__new__(cls)
        return cls._made

    def __init__(self, base):
        pass

    def __reduce__(self):
        return SymmetricFunctions, (_sa().QQ,)

    def __repr__(self):
        return "Symmetric Functions over Rational Field"

    def base_ring(self):
        return _sa().QQ

    def powersum(self):
        return _PowerSumBasis()

    p = power = powersum


class _PowerSumBasis:
    _made = None

    def __new__(cls):
        if cls._made is None:
            cls._made = object.__new__(cls)
        return cls._made

    def __repr__(self):
        return "Symmetric Functions over Rational Field in the powersum basis"

    def base_ring(self):
        return _sa().QQ

    def sum_of_terms(self, terms):
        coefficients = {}
        for partition, value in terms:
            key = tuple(int(i) for i in _Partition(partition))
            coefficients[key] = coefficients.get(key, 0) + _sa().QQ(value)
        return _PowerSum({p: c for p, c in coefficients.items() if c})

    def __getitem__(self, parts):
        """p[2], p[2,1] or p[partition]."""
        if _is_int(parts):
            parts = [parts]
        elif isinstance(parts, (str, slice)):
            raise ValueError("%r is not a partition" % (parts,))
        return self.sum_of_terms([(list(parts), 1)])

    def __call__(self, x):
        if isinstance(x, _PowerSum):
            return x
        c = _coefficient(x)
        if c is not None:
            return self.sum_of_terms([((), c)])
        if not isinstance(x, (list, tuple, _Partition)):
            raise TypeError("can't make a symmetric function of %r" % (x,))
        try:
            return self[x]
        except ValueError as e:
            raise TypeError(str(e)) from None

    def one(self):
        return self(1)

    def zero(self):
        return self(0)


def _coefficient(x):
    """The rational number that an integer or a rational is, else None."""
    return _sa().QQ(x) if isinstance(x, (int, _sa().Rational)) else None


class _PowerSum:
    def __init__(self, coefficients):
        self._terms = coefficients

    def __repr__(self):
        terms = []
        for p, c in sorted(self._terms.items()):
            sign = "-" if c < 0 else "+"
            factor = "" if abs(c) == 1 else "%s*" % abs(c)
            terms.append("%s %sp%s" % (sign, factor, list(p)))
        if not terms:
            return "0"
        return ("-" if terms[0][0] == "-" else "") + " ".join(terms)[2:]

    def parent(self):
        return _PowerSumBasis()

    def __eq__(self, other):
        if isinstance(other, _PowerSum):
            return self._terms == other._terms
        if any(self._terms):
            return False
        return self._terms.get((), 0) == other

    def __bool__(self):
        return bool(self._terms)

    def __hash__(self):
        # Even a constant is hashed as a formal sum in Sage.
        return hash(frozenset(self._terms.items()))

    @staticmethod
    def _other(x):
        """The terms of a second operand (a number is a multiple of p[]), or None."""
        if isinstance(x, _PowerSum):
            return x._terms
        c = _coefficient(x)
        return None if c is None else {(): c} if c else {}

    def _plus(self, terms, sign):
        out = dict(self._terms)
        for p, c in terms.items():
            c = out.pop(p, 0) + sign * c
            if c:
                out[p] = c
        return _PowerSum(out)

    def __add__(self, other):
        terms = self._other(other)
        return NotImplemented if terms is None else self._plus(terms, 1)

    __radd__ = __add__

    def __sub__(self, other):
        terms = self._other(other)
        return NotImplemented if terms is None else self._plus(terms, -1)

    def __rsub__(self, other):
        terms = self._other(other)
        return NotImplemented if terms is None else (-self)._plus(terms, 1)

    def __neg__(self):
        return _PowerSum({p: -c for p, c in self._terms.items()})

    def __pos__(self):
        return self

    def __mul__(self, other):
        # (the power sums are free generators: p[a]*p[b] has the parts of both)
        terms = self._other(other)
        if terms is None:
            return NotImplemented
        out = {}
        for p, c in self._terms.items():
            for q, d in terms.items():
                key = tuple(sorted(p + q, reverse=True))
                out[key] = out.get(key, 0) + c * d
        return _PowerSum({p: c for p, c in out.items() if c})

    __rmul__ = __mul__

    def __pow__(self, n):
        if isinstance(n, _sa().Rational):
            raise TypeError("the exponent must be an integer, not the rational number %s" % n)
        n = _op.index(n)  # (2.0 is a TypeError)
        if n < 0 and [*self._terms] == [()]:
            return _PowerSum({(): self._terms[()] ** n})
        n = _nonneg(n, "the exponent")
        result, square = self.parent().one(), self
        while n:
            if n & 1:
                result = result * square
            n >>= 1
            if n:
                square = square * square
        return result

    def degree(self):
        """The greatest size of a partition; 0 for 0."""
        return _Z(max(map(sum, self._terms), default=0))

    def coefficient(self, partition):
        return self._terms.get(tuple(int(i) for i in _Partition(partition)), _sa().QQ(0))

    def __truediv__(self, scalar):
        scalar = _sa().QQ(scalar)
        if not scalar:
            raise ZeroDivisionError()
        return _PowerSum({p: c / scalar for p, c in self._terms.items()})

    def expand(self, n, alphabet='x'):
        """Substitute sum(x_j^i) for each p[i]. For two letters keep
        only the first exponent, since each summand is homogeneous."""
        n = _nonneg(n)
        _admit_list(n)
        if not n:
            return self._terms.get((), _sa().QQ(0))
        from _sage_mpoly import _normalize_names
        # An explicit sequence supplies one name per generator. Only a
        # string may serve as a common prefix for numbered variables.
        names = _normalize_names(None if isinstance(alphabet, (list, tuple)) else n, alphabet)
        if len(names) != n:
            raise IndexError("the number of names must equal the number of generators")
        if len(set(names)) != n:
            if isinstance(alphabet, str) and "," not in alphabet:
                names = [alphabet + str(i) for i in range(n)]
            else:
                raise ValueError("variable names must be distinct")
        ring = _sa().PolynomialRing(_sa().QQ, names)
        if n != 2:
            result = ring(0)
            for p, c in self._terms.items():
                term = ring(c)
                for i in p:
                    term *= sum(x ** i for x in ring.gens())
                result += term
            return result

        # Compute the coefficients of product(1 + z^i) by packing
        # them into digits. No coefficient can exceed 2^len(p).
        result = {}
        for p, c in self._terms.items():
            degree = sum(p)
            bits = len(p) + 1
            _admit_list(degree + 1, bits // 64 + 1)
            packed = 1
            for i in p:
                packed += packed << (bits * i)
            mask = (1 << bits) - 1
            for i in range(degree + 1):
                value = packed & mask
                if value:
                    key = (i, degree - i)
                    result[key] = result.get(key, 0) + value * c
                packed >>= bits
        return ring(result)


def _rename(mask, images):
    return sum(1 << j for i, j in enumerate(images) if mask & (1 << i))


def _canonical_layer(prefix, layer):
    """Choose one orbit representative for a new layer of a Hasse diagram.
    Enumerate automorphisms of the previous layers lazily. A vertex can
    map only to a vertex with the corresponding upper covers."""
    if len(prefix) <= 1:
        return True
    by_covers = {}
    for i, mask in enumerate(prefix):
        by_covers.setdefault(mask, []).append(i)

    def images(path):
        target = _rename(prefix[len(path)], path)
        for i in by_covers.get(target, ()):
            if i not in path:
                yield i

    for perm in _paths(len(prefix), images):
        if sorted((_rename(m, perm) for m in layer), reverse=True) > layer:
            return False
    return True


def _poset_diagrams(n):
    # Stratify by distance (longest path) from a maximal element. Vertices
    # in each layer choose an antichain of upper covers meeting the layer
    # immediately above. Sorted masks remove permutations within the layer.
    if n <= 1:
        yield [0] * n
        return
    _admit_list(n, n)
    for sizes in _Compositions(n):
        if len(sizes) in (1, n):
            continue
        starts, ends, previous = [], [], []
        for size in sizes:
            start = len(starts)
            previous.extend([starts[-1] if starts else 0] * int(size))
            starts.extend([start] * int(size))
            ends.extend([start + int(size)] * int(size))
        above = []

        def choices(path):
            i = len(path)
            start = starts[i]
            top = path[-1] if i > start else (1 << start) - 1
            for mask in range(top, (1 << previous[i]) - 1 if start else -1, -1):
                closure = mask
                for j in range(start):
                    if mask & (1 << j):
                        closure |= above[j]
                        if above[j] & mask:
                            break
                else:
                    if i + 1 == ends[i] and not _canonical_layer(path[:start], path[start:] + [mask]):
                        continue
                    above.append(closure)
                    yield mask
                    above.pop()

        for diagram in _paths(n, choices):
            yield list(diagram)
    yield [0] + [1 << i for i in range(n - 1)]
    yield [0] * n


class _UnlabelledPoset(_Poset):
    def __init__(self, diagram):
        self._diagram = diagram
        n = len(diagram)
        edges = [(n - i - 1, n - j - 1) for i, mask in enumerate(diagram)
                 for j in range(i - 1, -1, -1) if mask & (1 << j)]
        super().__init__((range(n), edges))

    def __eq__(self, other):
        return isinstance(other, _UnlabelledPoset) and self._diagram == other._diagram

    def __hash__(self):
        return hash(tuple(self._diagram))


class Posets(_Family):
    """Unlabelled finite posets, one representative per isomorphism class.
    Ranks use canonical layers and may differ from Sage's ordering."""

    def __init__(self, n):
        self._n = _nonneg(n)

    def __repr__(self):
        return "Posets containing %d elements" % self._n

    def __contains__(self, x):
        return isinstance(x, _Poset) and len(x) == self._n

    def cardinality(self):
        # Initial values of the number of unlabelled posets (A000112).
        counts = (1, 1, 2, 5, 16, 63, 318, 2045, 16999, 183231)
        if self._n < len(counts):
            return _Z(counts[self._n])
        return _Z(sum(1 for _ in _poset_diagrams(self._n)))

    def __iter__(self):
        for diagram in _poset_diagrams(self._n):
            yield _UnlabelledPoset(diagram)
