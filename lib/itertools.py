"""itertools, following the pure-Python equivalents in CPython's docs, with
CPython's own behaviour where they differ: the iterators that go on after an
exception from their source (cycle, accumulate, chain, compress, dropwhile,
takewhile, filterfalse, groupby, starmap, tee) are objects whose state survives it;
the others end, as generators do."""


_mro = type.__dict__["__mro__"].__get__
_dict = type.__dict__["__dict__"].__get__


def _is_number(x):
    # (CPython's PyNumber_Check: __index__, __int__ or __float__ in the
    # type's own slots, or a complex; read from the classes' dicts, so no
    # metaclass __getattribute__ or __getattr__ runs, CORR-28A-3)
    for c in _mro(type(x)):
        d = _dict(c)
        if "__index__" in d or "__int__" in d or "__float__" in d or c is complex:
            return True
    return False


class count:
    __slots__ = ("_current", "_step", "_fast")

    def __new__(cls, start=0, step=1):
        if not _is_number(start) or not _is_number(step):
            raise TypeError("a number is required")
        # (CPython's fast mode: a start that is an int in the signed-size
        # range, as an exact int, with an int step equal to 1, counts by one
        # up to sys.maxsize; from there it adds the step object itself)
        fast = False
        if issubclass(type(start), int) and issubclass(type(step), int) and int.__index__(step) == 1:
            n = int.__index__(start)
            if -_sys.maxsize - 1 <= n <= _sys.maxsize:
                start, fast = n, True
        self = object.__new__(cls)
        object.__setattr__(self, "_current", start)
        object.__setattr__(self, "_step", step)
        object.__setattr__(self, "_fast", fast)
        return self

    def __iter__(self):
        return self

    def __next__(self):
        current = self._current
        if self._fast and current < _sys.maxsize:
            object.__setattr__(self, "_current", current + 1)
        else:
            object.__setattr__(self, "_fast", False)
            object.__setattr__(self, "_current", current + self._step)
        return current

    def __reduce_ex__(self, protocol):
        _refuse_pickle(self)


import operator as _operator
import sys as _sys
from _pyjs_types import admit_heap as _admit_heap

_NULL = object()


def _refuse_pickle(obj):
    # (CPython 3.14's itertools objects can't be pickled or copied: the
    # object protocol's refusal, in its words, named by the type's tp_name)
    t = type(obj)
    name = t.__name__ if t.__module__ != __name__ else "itertools." + t.__name__
    raise TypeError("cannot pickle '%s' object" % name)


def _ssize_or(x, failed):
    # (PyNumber_AsSsize_t with its error cleared, as islice reads its
    # arguments: any failure of the index protocol, or a value out of the
    # signed-size range, is `failed`)
    try:
        v = _operator.index(x)
    except BaseException:
        return failed
    return v if -_sys.maxsize - 1 <= v <= _sys.maxsize else failed


# The iterators over a source are objects, as CPython's: an exception from
# the source (or a function) reaches the caller and leaves the iterator as it
# was, so a caller that handles it can go on; only the end of the source ends
# them.


class cycle:
    def __init__(self, *args, **kwargs):
        if kwargs:
            raise TypeError("cycle() takes no keyword arguments")
        if len(args) != 1:
            raise TypeError("cycle expected 1 argument, got %d" % len(args))
        self._it = iter(args[0])
        self._saved = []
        self._index = 0

    def __iter__(self):
        return self

    def __next__(self):
        if self._it is not None:
            try:
                item = next(self._it)
            except StopIteration:
                self._it = None
            else:
                self._saved.append(item)
                return item
        if not self._saved:
            raise StopIteration
        item = self._saved[self._index]
        self._index = (self._index + 1) % len(self._saved)
        return item


class accumulate:
    def __init__(self, iterable, func=None, *, initial=None):
        self._it = iter(iterable)
        self._func = func
        self._total = _NULL
        self._initial = initial

    def __iter__(self):
        return self

    def __next__(self):
        if self._initial is not None:
            self._total, self._initial = self._initial, None
            return self._total
        value = next(self._it)
        if self._total is _NULL:
            self._total = value
        elif self._func is None:
            self._total = self._total + value
        else:
            self._total = self._func(self._total, value)
        return self._total


class chain:
    def __init__(self, *iterables):
        self._source = iter(iterables)
        self._active = None

    @classmethod
    def from_iterable(cls, iterables):
        source = iter(iterables)
        c = object.__new__(cls)
        object.__setattr__(c, "_source", source)
        object.__setattr__(c, "_active", None)
        return c

    def __iter__(self):
        return self

    def __next__(self):
        while self._source is not None:
            if self._active is None:
                # (an exception while getting the next iterable, or its
                # iterator, ends the chain, as CPython's; one from the
                # active iterator does not)
                try:
                    self._active = iter(next(self._source))
                except BaseException:
                    self._source = None
                    raise
            try:
                return next(self._active)
            except StopIteration:
                self._active = None
        raise StopIteration


class compress:
    def __init__(self, data, selectors):
        self._data = iter(data)
        self._selectors = iter(selectors)

    def __iter__(self):
        return self

    def __next__(self):
        while True:
            datum = next(self._data)
            if next(self._selectors):
                return datum


class dropwhile:
    def __init__(self, predicate, iterable, /):
        self._predicate = predicate
        self._it = iter(iterable)
        self._dropping = True

    def __iter__(self):
        return self

    def __next__(self):
        while True:
            item = next(self._it)
            if not self._dropping or not self._predicate(item):
                self._dropping = False
                return item


class takewhile:
    def __init__(self, predicate, iterable, /):
        self._predicate = predicate
        self._it = iter(iterable)
        self._stopped = False

    def __iter__(self):
        return self

    def __next__(self):
        if self._stopped:
            raise StopIteration
        item = next(self._it)
        if self._predicate(item):
            return item
        self._stopped = True
        raise StopIteration


class filterfalse:
    def __init__(self, predicate, iterable, /):
        self._predicate = predicate
        self._it = iter(iterable)

    def __iter__(self):
        return self

    def __next__(self):
        while True:
            item = next(self._it)
            if not (item if self._predicate is None else self._predicate(item)):
                return item


class groupby:
    __slots__ = ("_it", "_key", "_pending", "_group", "_target")

    def __new__(cls, iterable, key=None):
        source = iter(iterable)
        self = object.__new__(cls)
        object.__setattr__(self, "_it", source)
        object.__setattr__(self, "_key", key)
        object.__setattr__(self, "_pending", None)
        object.__setattr__(self, "_group", None)
        object.__setattr__(self, "_target", None)
        return self

    def __iter__(self):
        return self

    def _step(self):
        value = next(self._it)
        key = value if self._key is None else self._key(value)
        self._pending = (key, value)

    def __next__(self):
        self._group = None
        # If advancing raises, the previous group is already invalid, but
        # its target still governs which keys to skip on the next call.
        target = self._target
        while True:
            if self._pending is None:
                self._step()
            key = self._pending[0]
            if target is None or not (target[0] is key or target[0] == key):
                break
            self._pending = None
        group = _grouper(self, key)
        self._target = (key,)
        self._group = group._token
        return key, group

    def __reduce_ex__(self, protocol):
        _refuse_pickle(self)


class _grouper:
    __slots__ = ("_parent", "_key", "_token")

    def __init__(self, parent, key):
        self._parent = parent
        self._key = key
        self._token = object()

    def __iter__(self):
        return self

    def __next__(self):
        parent = self._parent
        if parent._group is not self._token:
            raise StopIteration
        if parent._pending is None:
            parent._step()
        key, value = parent._pending
        if not (self._key is key or self._key == key):
            raise StopIteration
        parent._pending = None
        return value

    def __reduce_ex__(self, protocol):
        _refuse_pickle(self)


class _generator_iterator:
    __slots__ = ("_gen",)

    def __iter__(self):
        return self

    def __next__(self):
        return next(self._gen)

    def __reduce_ex__(self, protocol):
        _refuse_pickle(self)


def _wrap_generator(cls, gen):
    self = object.__new__(cls)
    object.__setattr__(self, "_gen", gen)
    return self


class islice(_generator_iterator):
    __slots__ = ()

    def __new__(cls, iterable, /, *args):
        return _wrap_generator(cls, _make_islice(iterable, *args))


def _make_islice(iterable, *args):
    # (the source is read up to max(start, stop) whatever the step, as
    # CPython's: past the last item taken, the skipped ones are read too; any
    # exception from it ends the islice, as a generator's does)
    if not args:
        raise TypeError("islice expected at least 2 arguments, got 1")
    if len(args) > 3:
        raise TypeError("islice expected at most 4 arguments, got %d" % (len(args) + 1))
    start, step = 0, 1
    if len(args) == 1:
        stop = args[0]
    else:
        start, stop = args[0], args[1]
        if len(args) == 3:
            step = args[2]
    # (as CPython's islice_new: a start that fails to convert is -1; a stop
    # that fails, or is -1, is the stop's error; then a negative start or a
    # stop below -1 is the indices' error; then a step that fails is -1)
    start = 0 if start is None else _ssize_or(start, -1)
    if stop is not None:
        stop = _ssize_or(stop, -1)
        if stop == -1:
            raise ValueError("Stop argument for islice() must be None or an integer: 0 <= x <= sys.maxsize.")
    if start < 0 or (stop is not None and stop < -1):
        raise ValueError("Indices for islice() must be None or an integer: 0 <= x <= sys.maxsize.")
    step = 1 if step is None else _ssize_or(step, -1)
    if step < 1:
        raise ValueError("Step for islice() must be a positive integer or None.")
    return _islice(iter(iterable), start, stop, step)


def _islice(it, nexti, stop, step):
    i = 0
    while True:
        try:
            while i < nexti:
                next(it)
                i += 1
            if stop is not None and i >= stop:
                return
            item = next(it)
        except StopIteration:
            return
        i += 1
        yield item
        nexti += step
        if stop is not None and nexti > stop:
            nexti = stop


class starmap:
    def __init__(self, function, iterable, /):
        self._function = function
        self._it = iter(iterable)

    def __iter__(self):
        return self

    def __next__(self):
        return self._function(*next(self._it))


class _tee_link:
    __slots__ = ("value", "next")

    def __init__(self, value):
        self.value = value
        self.next = None


class _tee_data:
    __slots__ = ("it", "running")

    def __init__(self, it):
        self.it = it
        self.running = False


class _tee:
    # Every cursor may advance independently, but reads from its source
    # are shared. Old links are kept only as long as a cursor needs them.
    __slots__ = ("_source", "_link")

    def __init__(self, source, link):
        self._source = source
        self._link = link

    def __iter__(self):
        return self

    def __next__(self):
        link = self._link.next
        if link is None:
            source = self._source
            if source.running:
                raise RuntimeError("cannot re-enter the tee iterator")
            source.running = True
            try:
                value = next(source.it)
            finally:
                source.running = False
            link = self._link.next = _tee_link(value)
        self._link = link
        return link.value

    def __copy__(self):
        return _tee(self._source, self._link)


def tee(iterable, n=2, /):
    n = _ssize(n)
    if n < 0:
        raise ValueError("n must be >= 0")
    if n == 0:
        return ()
    it = iter(iterable)
    if type(it) is _tee:
        source, link = it._source, it._link
    else:
        source, link = _tee_data(iter(it)), _tee_link(None)
    _admit_heap(n * 256, "tee copies")
    return tuple(_tee(source, link) for _ in range(n))


class zip_longest(_generator_iterator):
    __slots__ = ()

    def __new__(cls, *args, fillvalue=None):
        return _wrap_generator(cls, _zip_longest([iter(it) for it in args], fillvalue))


def _zip_longest(iterators, fillvalue):
    num_active = len(iterators)
    if not num_active:
        return
    while True:
        values = []
        for i, it in enumerate(iterators):
            try:
                value = next(it)
            except StopIteration:
                num_active -= 1
                if not num_active:
                    return
                iterators[i] = repeat(fillvalue)
                value = fillvalue
            values.append(value)
        yield tuple(values)


# (product, permutations and the combinations read their input when called,
# as CPython's)
def _ssize(x):
    # (an argument CPython takes as a Py_ssize_t: an index, in its range)
    x = _operator.index(x)
    if not -_sys.maxsize - 1 <= x <= _sys.maxsize:
        raise OverflowError("Python int too large to convert to C ssize_t")
    return x


class repeat:
    """repeat(object [,times]) -> create an iterator which returns the object
for the specified number of times.  If not specified, returns the object
endlessly."""

    # (as CPython's: times a Py_ssize_t, given or not (None is no count:
    # a TypeError), a negative one none; its repr shows what is left)
    __slots__ = ("_obj", "_cnt")

    def __new__(cls, *args, **kwargs):
        # (object and times by position or by name, as CPython's
        # PyArg_ParseTupleAndKeywords "O|n:repeat" reads them)
        if len(args) + len(kwargs) > 2:
            raise TypeError("repeat() takes at most 2 arguments (%d given)" % (len(args) + len(kwargs)))
        # (each parameter in turn, then any other keyword, as its order)
        names = ("object", "times")
        for i in range(len(args)):
            if names[i] in kwargs:
                raise TypeError("argument for repeat() given by name ('%s') and position (%d)" % (names[i], i + 1))
        if args:
            object = args[0]
        elif "object" in kwargs:
            object = kwargs["object"]
        else:
            raise TypeError("repeat() missing required argument 'object' (pos 1)")
        for k in kwargs:
            if k not in names:
                raise TypeError("repeat() got an unexpected keyword argument '%s'" % k)
        times = args[1] if len(args) > 1 else kwargs.get("times", _NULL)
        self = super().__new__(cls)
        self._obj = object
        if times is _NULL:
            self._cnt = -1
        else:
            n = _ssize(times)
            self._cnt = n if n > 0 else 0
        return self

    def __iter__(self):
        return self

    def __next__(self):
        if self._cnt == 0:
            raise StopIteration
        if self._cnt > 0:
            self._cnt -= 1
        return self._obj

    def __repr__(self):
        if self._cnt == -1:
            return "%s(%r)" % (type(self).__name__, self._obj)
        return "%s(%r, %d)" % (type(self).__name__, self._obj, self._cnt)

    def __length_hint__(self):
        if self._cnt == -1:
            raise TypeError("len() of unsized object")
        return self._cnt


class product(_generator_iterator):
    __slots__ = ()

    def __new__(cls, *args, repeat=1):
        repeat = _ssize(repeat)
        if repeat < 0:
            raise ValueError("repeat argument cannot be negative")
        _admit_heap(len(args) * repeat * 32, "product pools and indices")
        pools = tuple(tuple(pool) for pool in args) * repeat if repeat else ()
        return _wrap_generator(cls, _product(pools))


def _product(pools):
    if any(not pool for pool in pools):
        return
    indices = [0] * len(pools)
    while True:
        yield tuple(pools[i][j] for i, j in enumerate(indices))
        for i in reversed(range(len(pools))):
            indices[i] += 1
            if indices[i] < len(pools[i]):
                break
            indices[i] = 0
        else:
            return


class permutations(_generator_iterator):
    __slots__ = ()

    def __new__(cls, iterable, r=None):
        pool = tuple(iterable)
        if r is not None:
            # (an int itself, not an index, as CPython's)
            if not isinstance(r, int):
                raise TypeError("Expected int as r")
            r = _ssize(int.__index__(r))
        if r is not None and r < 0:
            raise ValueError("r must be non-negative")
        return _wrap_generator(cls, _permutations(pool, len(pool) if r is None else r))


def _permutations(pool, r):
    n = len(pool)
    if r > n:
        return
    indices = list(range(n))
    cycles = list(range(n, n - r, -1))
    yield tuple(pool[i] for i in indices[:r])
    while n:
        for i in reversed(range(r)):
            cycles[i] -= 1
            if cycles[i] == 0:
                indices[i:] = indices[i + 1 :] + indices[i : i + 1]
                cycles[i] = n - i
            else:
                j = cycles[i]
                indices[i], indices[-j] = indices[-j], indices[i]
                yield tuple(pool[i] for i in indices[:r])
                break
        else:
            return


class combinations(_generator_iterator):
    __slots__ = ()

    def __new__(cls, iterable, r):
        # (r is converted before the pool is read, as CPython's arguments are;
        # its sign is checked after, CORR-DBB-1)
        r = _ssize(r)
        pool = tuple(iterable)
        if r < 0:
            raise ValueError("r must be non-negative")
        return _wrap_generator(cls, _combinations(pool, r))


def _combinations(pool, r):
    n = len(pool)
    if r > n:
        return
    indices = list(range(r))
    yield tuple(pool[i] for i in indices)
    while True:
        for i in reversed(range(r)):
            if indices[i] != i + n - r:
                break
        else:
            return
        indices[i] += 1
        for j in range(i + 1, r):
            indices[j] = indices[j - 1] + 1
        yield tuple(pool[i] for i in indices)


class combinations_with_replacement(_generator_iterator):
    __slots__ = ()

    def __new__(cls, iterable, r):
        # (r is converted before the pool is read, as CPython's arguments are;
        # its sign is checked after, CORR-DBB-1)
        r = _ssize(r)
        pool = tuple(iterable)
        if r < 0:
            raise ValueError("r must be non-negative")
        return _wrap_generator(cls, _combinations_with_replacement(pool, r))


def _combinations_with_replacement(pool, r):
    n = len(pool)
    if not n and r:
        return
    indices = [0] * r
    yield tuple(pool[i] for i in indices)
    while True:
        for i in reversed(range(r)):
            if indices[i] != n - 1:
                break
        else:
            return
        indices[i:] = [indices[i] + 1] * (r - i)
        yield tuple(pool[i] for i in indices)


class pairwise(_generator_iterator):
    __slots__ = ()

    def __new__(cls, iterable, /):
        # (its iterator taken when it is made, as CPython's)
        return _wrap_generator(cls, _pairwise(iter(iterable)))


def _pairwise(it):
    try:
        a = next(it)
    except StopIteration:
        return
    while True:
        try:
            b = next(it)
        except StopIteration:
            return
        yield a, b
        a = b


class batched:
    # (as CPython's batched_next: a short batch at the source's end, and the
    # source kept, so a source that goes on after StopIteration gives more;
    # an empty batch, strict's error, or any other exception from the
    # source drops the source, and the partial batch with it)
    __slots__ = ("_it", "_n", "_strict")

    def __new__(cls, iterable, n, *, strict=False):
        n = _ssize(n)
        strict = bool(strict)
        if n < 1:
            raise ValueError("n must be at least one")
        self = object.__new__(cls)
        object.__setattr__(self, "_it", iter(iterable))
        object.__setattr__(self, "_n", n)
        object.__setattr__(self, "_strict", strict)
        return self

    def __iter__(self):
        return self

    def __next__(self):
        it = self._it
        if it is None:
            raise StopIteration
        batch = []
        stopped = False
        for _ in range(self._n):
            try:
                batch.append(next(it))
            except StopIteration:
                stopped = True
                break
            except BaseException:
                object.__setattr__(self, "_it", None)
                raise
        if stopped:
            if not batch or self._strict:
                object.__setattr__(self, "_it", None)
            if not batch:
                raise StopIteration
            if self._strict:
                raise ValueError("batched(): incomplete batch")
        return tuple(batch)

    def __reduce_ex__(self, protocol):
        _refuse_pickle(self)
