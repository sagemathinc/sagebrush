"""Sage enumerated sets, indexed families, disjoint unions and products."""

import itertools as _it
from _sage_combinat import (
    _FiniteFamily, _IndexedFamily, _Z, _int, _sa, _integer_lists, EmptySetError as _EmptySetError,
    Set_object_enumerated as _Set, Permutations as _Permutations,
    Partitions as _Partitions, Compositions as _Compositions,
)


def _admit_list(n, width=1):
    import _capacity
    need = n * (64 + 8 * width)
    limit = _capacity.heap_figure() // 4
    if need > limit:
        import _memguard
        raise _memguard.memory_guard("An enumeration of %d elements" % n, need, limit, "one list")


class _Enumerated(_IndexedFamily):
    """The iterator fallbacks also work for finite prefixes of infinite sets."""

    def __getitem__(self, i):
        if not isinstance(i, slice) and i < 0:
            n = self.cardinality()
            if n is _sa().oo:
                raise ValueError("infinite list")
            if i < -n:
                raise IndexError("index out of range")
        return super().__getitem__(i)

    def __len__(self):
        n = self.cardinality()
        if n is _sa().oo:
            raise NotImplementedError("infinite set")
        return int(n)

    def list(self):
        n = self.cardinality()
        if n is _sa().oo:
            raise NotImplementedError("cannot list an infinite set")
        _admit_list(int(n))
        return list(self)

    def random_element(self):
        n = self.cardinality()
        if n is _sa().oo:
            raise NotImplementedError("infinite set")
        return super().random_element()

    def __call__(self, x):
        if x not in self:
            raise ValueError("%r not in %s" % (x, self))
        return x


class FiniteEnumeratedSet(_Enumerated):
    """A finite enumeration in the given order, including repeated entries."""

    def __init__(self, elements):
        if isinstance(elements, range):
            _admit_list(len(elements))
        self._elements = tuple(elements)
        hash(self._elements)

    def __repr__(self):
        return "{" + ", ".join(map(repr, self._elements)) + "}"

    def __iter__(self):
        return iter(self._elements)

    def __eq__(self, other):
        return isinstance(other, FiniteEnumeratedSet) and self._elements == other._elements

    def __hash__(self):
        return hash(self._elements)

    def cardinality(self):
        return _Z(len(self._elements))

    def first(self):
        return self.an_element()

    def random_element(self):
        if not self._elements:
            raise _EmptySetError()
        return super().random_element()

    def rank(self, x):
        return self._elements.index(x)

    def unrank(self, i):
        return self._elements[i]


def IntegerRange(begin, end=None, step=1):
    """Enumerate integers from begin (inclusive) to end (exclusive), possibly forever."""
    if end is None:
        begin, end = 0, begin
    if not isinstance(begin, int) and (begin is _sa().oo or begin == -_sa().oo):
        raise ValueError("cannot begin an enumeration at infinity")
    if not isinstance(begin, int) or not isinstance(step, int):
        raise TypeError("begin and step must be integers")
    begin, step = int(begin), int(step)
    if not step:
        raise ValueError("IntegerRange() step argument must not be zero")
    if isinstance(end, int):
        count = -((begin - int(end)) // step)
    elif end is _sa().oo or end == -_sa().oo:
        count = None if (end is _sa().oo) == (step > 0) else 0
    else:
        raise TypeError("end must be an integer or infinity")
    if count is not None and count <= 0:
        return FiniteEnumeratedSet([])
    return _IntegerRange(begin, step, count)


class _IntegerRange(_Enumerated):
    def __init__(self, begin, step, count):
        self._begin, self._step, self._count = begin, step, count

    def __repr__(self):
        a, d, n = self._begin, self._step, self._count
        if n is None:
            return "{%d, %d, ...}" % (a, a + d)
        if n <= 5:
            return "{" + ", ".join(map(str, self)) + "}"
        first = str(a) if d == 1 else "%d, %d" % (a, a + d)
        return "{%s, ..., %d}" % (first, a + (n - 1) * d)

    def __eq__(self, other):
        return (type(self) is type(other) and self._begin == other._begin
                and self._step == other._step and self._count == other._count)

    def __hash__(self):
        return hash((self._begin, self._step, self._count))

    def __iter__(self):
        indices = _it.count() if self._count is None else range(self._count)
        for i in indices:
            yield _Z(self._begin + i * self._step)

    def cardinality(self):
        return _sa().oo if self._count is None else _Z(self._count)

    def __contains__(self, x):
        try:
            i, rem = divmod(_int(x) - self._begin, self._step)
        except (TypeError, ValueError, OverflowError):
            return False
        return not rem and i >= 0 and (self._count is None or i < self._count)

    def rank(self, x):
        if x not in self:
            raise IndexError("%r not in self" % (x,))
        return _Z((_int(x) - self._begin) // self._step)

    def unrank(self, i):
        if isinstance(i, slice):
            raise NotImplementedError("not yet")
        if not isinstance(i, int):
            raise ValueError("argument should be an integer")
        i = int(i)
        if i < 0 and self._count is not None:
            i += self._count
        if i < 0 or (self._count is not None and i >= self._count):
            raise IndexError("out of range")
        return _Z(self._begin + i * self._step)

    __getitem__ = unrank

    def an_element(self):
        return self.unrank(31 if self._count is None else 2 if self._count > 2 else 0)


class NonNegativeIntegers(_IntegerRange):
    """The natural numbers starting at zero."""

    def __init__(self):
        super().__init__(0, 1, None)

    def __repr__(self):
        return "Non negative integers"

    def an_element(self):
        return _Z(42)

    def unrank(self, i):
        return _Z(i)

    __getitem__ = _Enumerated.__getitem__


class Arrangements(_Permutations):
    """Ordered selections without replacement, in permutation order."""

    def __init__(self, n, k):
        super().__init__(list(n), k)

    def __repr__(self):
        kind = "set" if len(self._reps) == len(self._m) else "multi-set"
        return "Arrangements of the %s %s of length %d" % (kind, self._m, self._k)


def _function_name(f):
    for cls, module in ((_Permutations, "permutation"), (_Partitions, "partition"),
                        (_Compositions, "composition")):
        if f is cls:
            return "<class 'sage.combinat.%s.%s'>" % (module, cls.__name__)
    return getattr(f, "__name__", repr(f))


class Family(_Enumerated):
    """A sequence, mapping, or family indexed by a set.

    A function on an explicit list, tuple or finite enumerated set is
    evaluated up front unless lazy=True. Other index sets stay lazy.
    """

    def __init__(self, indices, function=None, *, lazy=False, name=None):
        self._name = name
        self._function = None
        self._mapping = None
        self._sort = False
        if function is not None:
            self._keys = indices
            if lazy or not isinstance(indices, (list, tuple, FiniteEnumeratedSet)):
                self._function = function
            else:
                self._mapping = {i: function(i) for i in indices}
        elif lazy:
            raise ValueError("lazy keyword only makes sense together with function keyword")
        elif isinstance(indices, dict):
            self._keys = list(indices)
            self._mapping = dict(indices)
            self._sort = True
        elif hasattr(indices, "unrank"):
            self._sequence = indices
            n = indices.cardinality()
            self._keys = NonNegativeIntegers() if n is _sa().oo else range(int(n))
        else:
            self._sequence = tuple(indices)
            self._keys = list(range(len(self._sequence)))

    def __repr__(self):
        if self._function is not None:
            return "Lazy family (%s(i))_{i in %s}" % (self._name or _function_name(self._function), self._keys)
        if self._mapping is not None:
            keys = self._keys
            if self._sort:
                try:
                    keys = sorted(keys)
                except TypeError:
                    pass
            return "Finite family {" + ", ".join("%r: %r" % (k, self[k]) for k in keys) + "}"
        if isinstance(self._sequence, FiniteEnumeratedSet):
            return "Family %r" % (tuple(self._sequence),)
        if isinstance(self._sequence, tuple):
            return "Family %r" % (self._sequence,)
        return "Family (%s)" % self._sequence

    def keys(self):
        return self._keys

    def values(self):
        if self._mapping is None:
            raise NotImplementedError()
        return self.list()

    def items(self):
        return zip(self._keys, self.values())

    def __getitem__(self, key):
        if self._function is not None:
            return self._function(key)
        if self._mapping is not None:
            return self._mapping[key]
        return self._sequence[key]

    def __iter__(self):
        for key in self._keys:
            yield self[key]

    def cardinality(self):
        if self._keys is _sa().ZZ or self._keys is _sa().QQ:
            return _sa().oo
        if hasattr(self._keys, "cardinality"):
            return self._keys.cardinality()
        return _Z(len(self._keys))


class _Wrapped:
    def __init__(self, parent, value):
        self._parent = parent
        self.value = value

    def parent(self):
        return self._parent

    def __repr__(self):
        return repr(self.value)

    def __eq__(self, other):
        return (type(self) is type(other) and self._parent is other._parent
                and self.value == other.value)

    def __hash__(self):
        return hash(self.value)


class DisjointUnionEnumeratedSets(_Enumerated):
    """Concatenate enumerations in family order, optionally tagging each by its key."""

    def __init__(self, family, facade=True, keepkey=False):
        self._family = family if isinstance(family, Family) else Family(family)
        self._keepkey, self._facade = keepkey, facade
        n = self._family.cardinality()
        if n is not _sa().oo and not n:
            raise UnboundLocalError("no summand in the empty family")
        if n is not _sa().oo and self._family._function is None:
            for part in self._family:
                hash(part)
                if not hasattr(part, "cardinality"):
                    raise AttributeError("the summands must have a cardinality")

    def __repr__(self):
        return "Disjoint union of %s" % self._family

    def cardinality(self):
        if self._family.cardinality() is _sa().oo:
            return _sa().oo
        total = 0
        for part in self._family:
            n = part.cardinality()
            if n is _sa().oo:
                return n
            total += int(n)
        return _Z(total)

    def __iter__(self):
        for key in self._family.keys():
            for x in self._family[key]:
                value = (key, x) if self._keepkey else x
                yield value if self._facade else _Wrapped(self, value)

    def __contains__(self, x):
        if isinstance(x, _Wrapped) and x.parent() is self:
            return True
        if self._keepkey:
            return (isinstance(x, tuple) and len(x) == 2 and x[0] in self._family.keys()
                    and x[1] in self._family[x[0]])
        return any(x in part for part in self._family)

    def __call__(self, x):
        if isinstance(x, _Wrapped) and x.parent() is self:
            return x
        if self._facade and self._keepkey:
            raise TypeError("cannot convert a tagged pair to an element")
        value = super().__call__(x)
        return value if self._facade else _Wrapped(self, value)


class _AllPermutations(DisjointUnionEnumeratedSets):
    def __init__(self):
        super().__init__(Family(NonNegativeIntegers(), _Permutations))

    def __repr__(self):
        return "Standard permutations"

    def __contains__(self, p):
        return hasattr(p, "__len__") and p in _Permutations(len(p))


class _ProductElement(_Wrapped):
    """A tuple with a product parent. Tuple comparisons and hashing agree."""

    def __iter__(self):
        return iter(self.value)

    def __len__(self):
        return len(self.value)

    def __getitem__(self, i):
        return self.value[i]

    def cartesian_projection(self, i):
        return self.value[i]

    def __eq__(self, other):
        if isinstance(other, tuple):
            return self.value == other
        if not isinstance(other, _ProductElement) or self.value != other.value:
            return False
        return self._parent is other._parent or all(
            _same_factor(a, b) for a, b in zip(self._parent.cartesian_factors(),
                                               other._parent.cartesian_factors()))

    __hash__ = _Wrapped.__hash__


def _factor(x):
    if isinstance(x, (list, tuple, range, set, frozenset)):
        if isinstance(x, (set, frozenset)):
            x = _Set(x)
        return FiniteEnumeratedSet(x)
    return x


def _size(factor):
    if factor is _sa().QQ or factor is _sa().ZZ:
        return None
    n = factor.cardinality()
    return None if n is _sa().oo else int(n)


def _same_factor(a, b):
    if a is b:
        return True
    if type(a) is not type(b):
        return False
    if isinstance(a, _Permutations):
        return a._m == b._m and a._k == b._k
    if isinstance(a, (_Compositions, _Partitions)):
        return a._n == b._n and a._bounds == b._bounds
    return not isinstance(a, _Set) and a == b


def cartesian_product(sets):
    """The Cartesian product of enumerations.

    The last coordinate varies fastest if all but the first factor are
    finite. Otherwise traverse diagonals of increasing total rank.
    """
    factors = tuple(_factor(x) for x in sets)
    sizes = tuple(_size(x) for x in factors)
    if not factors or any(f is _sa().QQ or f is _sa().ZZ for f in factors):
        return _Product(factors, sizes)
    if None in sizes:
        return _InfiniteProduct(factors, sizes)
    return _FiniteProduct(factors, sizes)


class _Product:
    def __init__(self, factors, sizes):
        self._factors, self._sizes = factors, sizes

    def __repr__(self):
        factors = self._factors
        n = len(factors)
        prefix = "The Cartesian product of "
        if n and all(_same_factor(factors[0], f) for f in factors):
            return prefix + "%d %s of %s" % (n, "copy" if n == 1 else "copies", factors[0])
        return prefix + repr(factors)

    def cartesian_factors(self):
        return self._factors

    def cardinality(self):
        if 0 in self._sizes:
            return _Z(0)
        if None in self._sizes:
            return _sa().oo
        n = 1
        for size in self._sizes:
            n *= size
        return _Z(n)

    def __contains__(self, x):
        if isinstance(x, _ProductElement):
            if x.parent() is self:
                return True
            x = x.value
        return (isinstance(x, tuple) and len(x) == len(self._factors)
                and all(v in f for f, v in zip(self._factors, x)))

    def __call__(self, x):
        if isinstance(x, _ProductElement) and x.parent() is self:
            return x
        values = tuple(x)
        if len(values) != len(self._factors):
            raise ValueError("%r should be of length %d" % (values, len(self._factors)))
        result = []
        for f, v in zip(self._factors, values):
            if isinstance(f, _Set):
                raise NotImplementedError("cannot construct elements of %s" % f)
            if callable(f):
                v = f(v)
            elif v not in f:
                raise ValueError("%r not in %s" % (v, f))
            result.append(v)
        return _ProductElement(self, tuple(result))

    def an_element(self):
        def sample(f):
            if f is _sa().QQ:
                return f((1, 2))
            if f is _sa().ZZ:
                return _Z(1)
            if isinstance(f, _Set) and not f:
                raise _EmptySetError()
            if hasattr(f, "an_element"):
                return f.an_element()
            return next(iter(f))
        return _ProductElement(self, tuple(sample(f) for f in self._factors))

    def random_element(self):
        import random

        def draw(f):
            if hasattr(f, "random_element"):
                return f.random_element()
            return random.choice(f.list())
        return _ProductElement(self, tuple(draw(f) for f in self._factors))

    def __iter__(self):
        if not self._factors:
            yield _ProductElement(self, ())
            return
        if 0 in self._sizes:
            return
        if None not in self._sizes[1:]:
            yield from self._lexicographic()
            return
        # At diagonal d, the coordinate indices sum to d. Generate positive
        # parts of d + k and subtract one, retaining a prefix of each factor.
        k = len(self._factors)
        streams = [iter(f) for f in self._factors]
        prefixes = [[] for f in self._factors]
        for d in _it.count():
            _admit_list(d + 1, k)
            for pool, stream in zip(prefixes, streams):
                pool.extend(_it.islice(stream, 1))
            for parts in _integer_lists(d + k, 1, d + 1, k, k, None):
                if all(j <= len(pool) for pool, j in zip(prefixes, parts)):
                    yield _ProductElement(self, tuple(pool[j - 1] for pool, j in zip(prefixes, parts)))

    def _lexicographic(self):
        # Unlike itertools.product, keep one iterator per factor instead
        # of pooling the factors (a single one may have n! elements).
        k = len(self._factors)
        values = [None] * k
        stack = [iter(self._factors[0])]
        while stack:
            i = len(stack) - 1
            try:
                values[i] = next(stack[i])
            except StopIteration:
                stack.pop()
                continue
            if i == k - 1:
                yield _ProductElement(self, tuple(values))
            else:
                stack.append(iter(self._factors[i + 1]))


class _InfiniteProduct(_Product):
    def first(self):
        return next(iter(self))


class _FiniteProduct(_Product, _IndexedFamily):
    def __len__(self):
        return int(self.cardinality())

    def list(self):
        _admit_list(int(self.cardinality()), len(self._factors))
        return list(self)

    def rank(self, x):
        r = 0
        for f, size, v in zip(self._factors, self._sizes, self(x)):
            j = f.rank(v) if hasattr(f, "rank") else _FiniteFamily.rank(f, v)
            r = r * size + int(j)
        return _Z(r)

    def unrank(self, i):
        try:
            i = _int(i)
        except ValueError:
            raise TypeError("rank must be an integer")
        if i < 0:
            raise IndexError("rank must be nonnegative")
        values = []
        for f, size in zip(reversed(self._factors), reversed(self._sizes)):
            i, j = divmod(i, size)
            values.append(f.unrank(j) if hasattr(f, "unrank") else _FiniteFamily.unrank(f, j))
        if i:
            raise IndexError("index i (=%s) is greater than the cardinality" % i)
        return _ProductElement(self, tuple(reversed(values)))
