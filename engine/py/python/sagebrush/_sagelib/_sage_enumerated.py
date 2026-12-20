"""Sage enumerated sets, indexed families, disjoint unions and products."""

import itertools as _it
from _parents import ParentMethods as _ParentMethods
from _sage_combinat import (
    _FiniteFamily, _IndexedFamily, _Z, _int, _sa, _integer_lists, EmptySetError as _EmptySetError,
    Set_object_enumerated as _Set, Permutations as _Permutations,
    Partitions as _Partitions, Compositions as _Compositions, Permutation as _Permutation,
    Subsets as _Subsets,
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

    def __call__(self, x):
        return self._elements[self.rank(x)]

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

    def __call__(self, x):
        return _Z(super().__call__(x))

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

    def __new__(cls, indices=None, function=None, *, lazy=False, name=None):
        if isinstance(indices, cls) and function is None and not lazy:
            return indices
        return object.__new__(cls)

    def __init__(self, indices, function=None, *, lazy=False, name=None):
        if indices is self:
            return
        self._name = name
        self._function = None
        self._mapping = None
        self._sort = False
        if function is not None:
            self._keys = indices[:] if isinstance(indices, list) else indices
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
        elif indices is _sa().ZZ or indices is _sa().QQ or hasattr(indices, "cardinality"):
            self._sequence = indices
            n = _size(indices)
            self._keys = NonNegativeIntegers() if n is None else range(n)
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

    def _identity(self):
        if self._mapping is not None:
            # Dict families compare by mapping. Eager indexed families
            # additionally remember the ordered keys, including repeats.
            keys = None if self._sort else self._keys
            values = {k: _factor_key(v) for k, v in self._mapping.items()}
            return keys, values
        if self._function is not None:
            # A display name cannot identify a callable (in particular,
            # every map uses a lambda). Only compare values on explicit keys.
            if isinstance(self._keys, (list, tuple, FiniteEnumeratedSet)):
                return self._keys, self._name
            return self._keys, self._name, id(self._function)
        if isinstance(self._sequence, tuple):
            return (tuple(_factor_key(v) for v in self._sequence),)
        return (_factor_key(self._sequence),)

    def __eq__(self, other):
        if self is other:
            return True
        if not isinstance(other, Family) or self._identity() != other._identity():
            return False
        if self._function is not None and self._function is not other._function:
            return all(_factor_key(self[k]) == _factor_key(other[k]) for k in self._keys)
        return True

    def __hash__(self):
        if self._mapping is not None:
            keys, values = self._identity()
            return hash((tuple(keys) if keys is not None else None, frozenset(values.items())))
        if self._function is not None and isinstance(self._keys, list):
            keys, name = self._identity()
            return hash((tuple(keys), name))
        return hash(self._identity())

    def keys(self):
        return self._keys[:] if isinstance(self._keys, list) else self._keys

    def values(self):
        if self._mapping is None:
            raise NotImplementedError()
        _admit_list(len(self._keys))
        return list(self)

    def items(self):
        return zip(self._keys, self.values())

    def __getitem__(self, key):
        if self._function is not None:
            return self._function(key)
        if self._mapping is not None:
            return self._mapping[key]
        if self._sequence is _sa().ZZ:
            if key < 0:
                raise ValueError("the rank must be greater than or equal to 0")
            return _Z((key + 1) // 2 if key % 2 else -(key // 2))
        # Parent subscripts can denote variables or one-based labels.
        # Enumerated families use the parent's zero-based ranks instead.
        if isinstance(self._sequence, tuple):
            return self._sequence[key]
        if hasattr(self._sequence, "unrank"):
            return self._sequence.unrank(key)
        return _FiniteFamily.unrank(self._sequence, key)

    def __iter__(self):
        if self._function is None and self._mapping is None:
            yield from self._sequence
            return
        for key in self._keys:
            yield self[key]

    def __len__(self):
        if self._mapping is not None:
            return len(self._mapping)
        return super().__len__()

    def list(self):
        if self._mapping is None:
            return super().list()
        values = self.values()
        self._listed = True
        return values

    def unrank(self, i):
        if self._mapping is None:
            return super().unrank(i)
        i = _int(i)
        n = len(self._keys)
        if i < 0 and getattr(self, "_listed", False):
            i += n
        if not 0 <= i < n:
            raise ValueError("rank out of range")
        return self[self._keys[i]]

    def last(self):
        n = _size(self)
        if n is None:
            raise AttributeError("infinite enumeration has no last element")
        if not n:
            raise UnboundLocalError("empty family has no last element")
        return self.unrank(n - 1)

    def cardinality(self):
        if self._mapping is not None:
            # Explicit listing switches cardinality to the number of positions.
            return _Z(len(self._keys) if getattr(self, "_listed", False) else len(self._mapping))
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
        return (type(self) is type(other) and self._parent == other._parent
                and self.value == other.value)

    def __hash__(self):
        return hash(self.value)


def _cached_parent(cache, key, create):
    # Keep only a weak reference so creating parents in a loop does not
    # retain every factor forever.
    from weakref import ref
    try:
        entry = cache.get(key)
    except TypeError:
        return create()
    parent = entry() if entry is not None else None
    if parent is None:
        parent = create()

        def discard(old):
            if cache.get(key) is old:
                del cache[key]

        cache[key] = ref(parent, discard)
    return parent


_unions = {}


class DisjointUnionEnumeratedSets(_Enumerated):
    """Enumerate summands in family order, optionally tagging each by its key."""

    def __new__(cls, family, facade=True, keepkey=False):
        family = Family(family)

        def create():
            parent = object.__new__(cls)
            parent._init_family(family, facade, keepkey)
            return parent

        # Equal dict families share the first live parent's iteration order.
        return _cached_parent(_unions, (cls, family, facade, keepkey), create)

    def __getnewargs__(self):
        return self._family, self._facade, self._keepkey

    def _init_family(self, family, facade, keepkey):
        self._family = family
        self._keepkey, self._facade = keepkey, facade
        n = self._family.cardinality()
        if n is not _sa().oo and not n:
            raise UnboundLocalError("no summand in the empty family")
        if n is not _sa().oo and self._family._function is None:
            for part in self._family:
                hash(part)
                if part is not _sa().ZZ and part is not _sa().QQ and not hasattr(part, "cardinality"):
                    raise AttributeError("the summands must have a cardinality")

    def __repr__(self):
        return "Disjoint union of %s" % self._family

    def __eq__(self, other):
        return (type(self) is type(other) and self._facade == other._facade
                and self._keepkey == other._keepkey and self._family == other._family)

    def __hash__(self):
        return hash((self._family, self._facade, self._keepkey))

    def cardinality(self):
        if self._family.cardinality() is _sa().oo:
            return _sa().oo
        total = 0
        for part in self._family:
            n = _size(part)
            if n is None:
                return _sa().oo
            total += n
        return _Z(total)

    def _pairs(self):
        # Drain each finite summand, then take one step from each infinite
        # stream introduced so far, in order of introduction.
        streams = []
        for key in self._family.keys():
            part = self._family[key]
            if _size(part) is None:
                _admit_list(len(streams) + 1)
                streams.append((key, iter(part)))
            else:
                for x in part:
                    yield key, x
            for tag, stream in streams:
                yield tag, next(stream)
        while streams:
            for tag, stream in streams:
                yield tag, next(stream)

    def __iter__(self):
        for key, x in self._pairs():
            value = (key, x) if self._keepkey else x
            yield value if self._facade else _Wrapped(self, value)

    def __contains__(self, x):
        # Membership accepts any union wrapper. Conversion below checks
        # the underlying value against the target summands.
        if not self._facade and type(x) is _Wrapped:
            return True
        if self._keepkey:
            return (isinstance(x, tuple) and len(x) == 2 and x[0] in self._family.keys()
                    and x[1] in self._family[x[0]])
        return any(x in part for part in self._family)

    def __call__(self, x):
        if not self._facade and type(x) is _Wrapped:
            if x.parent() is self:
                return x
            x = x.value
        if self._facade and self._keepkey:
            raise TypeError("cannot convert a tagged pair to an element")
        value = super().__call__(x)
        return value if self._facade else _Wrapped(self, value)


class _AllPermutations(DisjointUnionEnumeratedSets):
    def __new__(cls):
        return super().__new__(cls, Family(NonNegativeIntegers(), _Permutations))

    def __getnewargs__(self):
        return ()

    def __repr__(self):
        return "Standard permutations"

    def __call__(self, p):
        return _Permutation(p)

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
        return self._parent == other._parent

    __hash__ = _Wrapped.__hash__

    def _binary(self, other, op, identity):
        if not isinstance(other, _ProductElement) or other._parent != self._parent:
            return NotImplemented
        if not hasattr(self._parent, identity):
            return NotImplemented
        return _ProductElement(self._parent, tuple(op(a, b) for a, b in zip(self, other)))

    def __add__(self, other):
        return self._binary(other, lambda a, b: a + b, "zero")

    def __sub__(self, other):
        return self._binary(other, lambda a, b: a - b, "zero")

    def __neg__(self):
        return self._parent.zero() - self

    def __mul__(self, other):
        if isinstance(other, int) and hasattr(self._parent, "zero"):
            return _ProductElement(self._parent, tuple(a * other for a in self))
        return self._binary(other, lambda a, b: a * b, "one")

    __rmul__ = __mul__

    def _compare(self, other, op):
        if isinstance(other, _ProductElement) and self._parent == other._parent:
            other = other.value
        if isinstance(other, tuple):
            return op(self.value, other)
        return NotImplemented

    def __lt__(self, other):
        return self._compare(other, tuple.__lt__)

    def __le__(self, other):
        return self._compare(other, tuple.__le__)

    def __gt__(self, other):
        return self._compare(other, tuple.__gt__)

    def __ge__(self, other):
        return self._compare(other, tuple.__ge__)


def _factor(x):
    if isinstance(x, (list, tuple, range, set, frozenset)):
        if isinstance(x, (set, frozenset)):
            x = _Set(x)
        return FiniteEnumeratedSet(x)
    return x


def _size(factor):
    if factor is _sa().QQ or factor is _sa().ZZ:
        return None
    # A repeated key still occupies a position in the product.
    if isinstance(factor, Family) and factor._mapping is not None:
        return len(factor._keys)
    n = factor.cardinality()
    return None if n is _sa().oo else int(n)


def _factor_key(f):
    """Compare independently constructed combinatorial parents by their parameters."""
    if isinstance(f, _Permutations):
        return type(f), tuple(f._m), f._k
    if isinstance(f, (_Compositions, _Partitions)):
        bounds = f._bounds
        if isinstance(f, _Partitions) and bounds.get("min_part") == 1:
            bounds = bounds.copy()
            del bounds["min_part"]
        return type(f), f._n, frozenset(bounds.items())
    if isinstance(f, _Subsets):
        return type(f), _factor_key(f._elts), f._k
    # Ordinary values compare by value, including across numeric parents.
    return (f,)


_products = {}


def cartesian_product(sets):
    """The Cartesian product of enumerations.

    The last coordinate varies fastest if all but the first factor are
    finite. Otherwise traverse diagonals of increasing total rank.
    """
    if not hasattr(sets, "__len__"):
        from _sage_matrix import _bounded_list
        sets = _bounded_list(_factor_iterator(sets), what="factors")
    _admit_list(len(sets))
    factors = tuple(_factor(x) for x in sets)
    sizes = tuple(_size(x) for x in factors)
    if not factors or any(f is _sa().QQ for f in factors):
        cls = _Product
    elif None in sizes:
        cls = _InfiniteProduct
    else:
        cls = _FiniteProduct
    key = tuple(_factor_key(f) for f in factors)
    return _cached_parent(_products, key, lambda: cls(factors, sizes, key))


class _Product:
    def __init__(self, factors, sizes, key):
        self._factors, self._sizes, self._key = factors, sizes, key

    def __eq__(self, other):
        return type(self) is type(other) and self._key == other._key

    def __hash__(self):
        return hash(self._key)

    def __repr__(self):
        factors = self._factors
        n = len(factors)
        prefix = "The Cartesian product of "
        if n and all(k == self._key[0] for k in self._key):
            return prefix + "%d %s of %s" % (n, "copy" if n == 1 else "copies", factors[0])
        return prefix + repr(factors)

    cartesian_product = _ParentMethods.cartesian_product

    def __getattr__(self, name):
        # Only products of parents with the corresponding identity have it.
        if name in ("one", "zero") and self._factors and all(hasattr(f, name) for f in self._factors):
            return lambda: _ProductElement(self, tuple(getattr(f, name)() for f in self._factors))
        return object.__getattribute__(self, name)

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
            if x.parent() == self:
                return True
            x = x.value
        return (isinstance(x, tuple) and len(x) == len(self._factors)
                and all(v in f for f, v in zip(self._factors, x)))

    def __call__(self, x):
        if isinstance(x, _ProductElement) and x.parent() == self:
            return x
        n = len(self._factors)
        if isinstance(x, int) and hasattr(self, "zero") and hasattr(self, "one"):
            values = (x,) * n
        else:
            # One extra coordinate proves a length mismatch, even for a stream.
            values = tuple(_it.islice(iter(x), n + 1))
        if len(values) != n:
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
            return next(_factor_iterator(f))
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
            for values in _lexicographic(self._factors):
                yield _ProductElement(self, values)
            return
        # At diagonal d, the coordinate indices sum to d. Generate positive
        # parts of d + k and subtract one, retaining a prefix of each factor.
        k = len(self._factors)
        streams = [_factor_iterator(f) for f in self._factors]
        prefixes = [[] for f in self._factors]
        for d in _it.count():
            _admit_list(d + 1, k)
            for pool, stream in zip(prefixes, streams):
                pool.extend(_it.islice(stream, 1))
            for parts in _integer_lists(d + k, 1, d + 1, k, k, None):
                if all(j <= len(pool) for pool, j in zip(prefixes, parts)):
                    yield _ProductElement(self, tuple(pool[j - 1] for pool, j in zip(prefixes, parts)))


def _factor_iterator(f):
    # Indexing a ring constructs polynomial rings, never its elements.
    if isinstance(f, _ParentMethods) and not hasattr(type(f), "__iter__"):
        raise NotImplementedError("object does not support iteration")
    return iter(f)


def _lexicographic(factors):
    # Keep one iterator per factor instead of pooling the factors (a
    # single one may have n! elements). Stop on an empty inner factor
    # even if the outer factor is infinite.
    k = len(factors)
    _admit_list(k)
    for f in factors:
        if isinstance(f, range):
            len(f)  # Python range lengths must fit in Py_ssize_t.
    stack, values = [], []
    while True:
        while len(stack) < k:
            stream = _factor_iterator(factors[len(stack)])
            try:
                values.append(next(stream))
            except StopIteration:
                if len(stack) == k - 1:
                    # A final empty loop consumes finite outer iterators.
                    # Never drain an arbitrary (possibly infinite) stream.
                    finite = (type(iter([])), type(iter(())), type(iter(range(0))))
                    for f, outer in zip(factors, stack):
                        if f is outer and isinstance(outer, finite):
                            for _ in outer:
                                pass
                return
            stack.append(stream)
        yield tuple(values)
        while stack:
            try:
                values[-1] = next(stack[-1])
                break
            except StopIteration:
                stack.pop()
                values.pop()
        else:
            return


class xmrange_iter:
    def __init__(self, factors):
        self._factors = factors

    def __repr__(self):
        return "xmrange_iter(%r, <class 'tuple'>)" % (self._factors,)

    def __iter__(self):
        return _lexicographic(self._factors)

    def cardinality(self):
        n = 1
        for f in self._factors:
            size = _size(f) if hasattr(f, "cardinality") else len(f)
            if size == 0:
                return _Z(0)
            n = None if size is None or n is None else n * size
        return _sa().oo if n is None else _Z(n)

    def __len__(self):
        n = self.cardinality()
        if n is _sa().oo:
            raise TypeError("cardinality does not fit into a Python int")
        return int(n)


def cartesian_product_iterator(X):
    """Iterate over the Cartesian product as tuples, last factor fastest."""
    return xmrange_iter(X)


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
