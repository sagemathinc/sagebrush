"""itertools, as CPython 3.14's C module: every iterator an object of a type
named as CPython's (no pickling or copying, but tee's), its arguments read in
__new__ (a subclass's __init__ sees them; from_iterable calls no __init__),
each source's iterator taken once and pulled with next() after (never iter()
again), and each type's own fate on an exception: cycle, accumulate, chain,
compress, dropwhile, takewhile, filterfalse, starmap, count and tee keep their
state, so a caller that handles it can go on; islice, pairwise, batched and
zip_longest end.  (count, groupby, islice, zip_longest, product, permutations,
the combinations, pairwise and batched are still public functions making
those objects: their kind and signatures are the recorded Core API's.)"""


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


import operator as _operator

_NULL = object()
_SSIZE_HI = 9223372036854775807


def _nopickle(self, *args):
    # (CPython 3.14's itertools objects pickle and copy no more)
    t = type(self)
    raise TypeError("cannot pickle %r object" % ("itertools." + t.__name__ if t.__module__ == "itertools" else t.__qualname__))


def _admit(nbytes, what, allowance_for):
    # (a size made at once, against half the session heap: past it, the memory
    # guards' error, never the heap running out)
    import sys
    room = getattr(sys, "_sagebrush_heap_limit", 1 << 30) // 2
    if nbytes > room:
        import _memguard
        raise _memguard.memory_guard(what, nbytes, room, allowance_for)


def _ssize(x):
    # (an argument CPython takes as a Py_ssize_t: an index through its type's
    # slot, in its range)
    x = _operator.index(x)
    if not -9223372036854775808 <= x <= _SSIZE_HI:
        raise OverflowError("Python int too large to convert to C ssize_t")
    return x


class count:
    """Return a count object whose .__next__() method returns consecutive values."""

    # (CPython's two modes: an int start in Py_ssize_t's range with a step of int
    # value 1 counts in ints (count(False) is 0, 1, ...); any other start or
    # step (an int subclass's start past that range too) counts by +,
    # never +=, the next value made before the current one is returned, so
    # an error from + leaves the count where it was)
    __slots__ = ("_cnt", "_step", "_fast")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, start=0, step=1):
        if not _is_number(start) or not _is_number(step):
            raise TypeError("a number is required")
        self = object.__new__(cls)
        # (an int start and step read by value, as CPython's PyLong_AsSsize_t and PyLong_AsLong: no subclass's
        # __int__, __index__ or __eq__ runs)
        fast = isinstance(start, int) and isinstance(step, int)
        if fast:
            cnt = int.__index__(start)
            fast = -9223372036854775808 <= cnt <= _SSIZE_HI and int.__index__(step) == 1
        self._fast = fast
        self._cnt = cnt if fast else start
        self._step = step
        return self

    def __iter__(self):
        return self

    def __next__(self):
        r = self._cnt
        if self._fast and r != _SSIZE_HI:
            self._cnt = r + 1
        else:
            # (at Py_ssize_t's top the fast mode goes on by + of its step, a subclass's __radd__ too, as CPython's
            # count_nextlong)
            self._cnt = r + self._step
            self._fast = False
        return r

    def __repr__(self):
        name = type(self).__name__
        if self._fast or (isinstance(self._step, int) and int.__index__(self._step) == 1):
            return "%s(%r)" % (name, self._cnt)
        return "%s(%r, %r)" % (name, self._cnt, self._step)


def _cssize(x):
    # (CPython's PyNumber_AsSsize_t with its error cleared, as islice reads its
    # arguments: any failure of the index protocol, a result out of range
    # included, is -1, the error gone; the caller raises after)
    try:
        v = _operator.index(x)
    except BaseException:
        return -1
    return v if -9223372036854775808 <= v <= _SSIZE_HI else -1


class cycle:
    """Return elements from the iterable until it is exhausted. Then repeat the sequence indefinitely."""

    __slots__ = ("_it", "_saved", "_index")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, /):
        self = object.__new__(cls)
        self._it = iter(iterable)
        self._saved = []
        self._index = 0
        return self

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
    """Return series of accumulated sums (or other binary function results)."""

    __slots__ = ("_it", "_func", "_total", "_initial")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, func=None, *, initial=None):
        self = object.__new__(cls)
        self._it = iter(iterable)
        self._func = func
        self._total = _NULL
        self._initial = initial
        return self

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
    """Return a chain object whose .__next__() method returns elements from the
first iterable until it is exhausted, then elements from the next
iterable, until all of the iterables are exhausted."""

    __slots__ = ("_source", "_active")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, *iterables):
        self = object.__new__(cls)
        self._source = iter(iterables)
        self._active = None
        return self

    @classmethod
    def from_iterable(cls, iterables):
        # (the object made by the type's allocation alone, as CPython's: no
        # __new__ or __init__ of a subclass runs)
        self = object.__new__(cls)
        self._source = iter(iterables)
        self._active = None
        return self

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

    def __class_getitem__(cls, item):
        import types
        return types.GenericAlias(cls, item)


class compress:
    """Return data elements corresponding to true selector elements."""

    __slots__ = ("_data", "_selectors")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, data, selectors):
        self = object.__new__(cls)
        self._data = iter(data)
        self._selectors = iter(selectors)
        return self

    def __iter__(self):
        return self

    def __next__(self):
        while True:
            datum = next(self._data)
            if next(self._selectors):
                return datum


class dropwhile:
    """Drop items from the iterable while predicate(item) is true."""

    __slots__ = ("_predicate", "_it", "_dropping")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, predicate, iterable, /):
        self = object.__new__(cls)
        self._predicate = predicate
        self._it = iter(iterable)
        self._dropping = True
        return self

    def __iter__(self):
        return self

    def __next__(self):
        while True:
            item = next(self._it)
            if not self._dropping or not self._predicate(item):
                self._dropping = False
                return item


class takewhile:
    """Return successive entries from an iterable as long as the predicate evaluates to true for each entry."""

    __slots__ = ("_predicate", "_it", "_stopped")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, predicate, iterable, /):
        self = object.__new__(cls)
        self._predicate = predicate
        self._it = iter(iterable)
        self._stopped = False
        return self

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
    """Return those items of iterable for which function(item) is false."""

    __slots__ = ("_predicate", "_it")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, function, iterable, /):
        self = object.__new__(cls)
        self._predicate = function
        self._it = iter(iterable)
        return self

    def __iter__(self):
        return self

    def __next__(self):
        while True:
            item = next(self._it)
            if not (item if self._predicate is None or self._predicate is bool else self._predicate(item)):
                return item


class groupby:
    """make an iterator that returns consecutive keys and groups from the iterable"""

    # (CPython's: the current value and key, and the target key of the group
    # last handed out; a value whose key raises is consumed, so the next pull
    # goes on with the one after it; keys compare by identity, then ==, as
    # PyObject_RichCompareBool; a group handed out earlier is empty once the
    # groupby has moved on)
    __slots__ = ("_it", "_keyfunc", "_tgtkey", "_currkey", "_currvalue", "_currgrouper")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, key=None):
        self = object.__new__(cls)
        self._it = iter(iterable)
        self._keyfunc = key
        self._tgtkey = self._currkey = self._currvalue = _NULL
        self._currgrouper = None
        return self

    def __iter__(self):
        return self

    def _step(self):
        value = next(self._it)
        key = value if self._keyfunc is None else self._keyfunc(value)
        self._currvalue = value
        self._currkey = key

    def __next__(self):
        self._currgrouper = None
        while True:
            if self._currkey is _NULL:
                pass
            elif self._tgtkey is _NULL:
                break
            else:
                t, c = self._tgtkey, self._currkey
                if not (t is c or t == c):
                    break
            self._step()
        self._tgtkey = self._currkey
        g = _grouper(self, self._tgtkey)
        self._currgrouper = g
        return self._tgtkey, g


class _grouper:
    __slots__ = ("_parent", "_tgtkey")
    __reduce__ = __reduce_ex__ = _nopickle

    def __init__(self, parent, tgtkey):
        self._parent = parent
        self._tgtkey = tgtkey

    def __iter__(self):
        return self

    def __next__(self):
        gbo = self._parent
        if gbo._currgrouper is not self:
            raise StopIteration
        if gbo._currvalue is _NULL:
            gbo._step()
        t, c = self._tgtkey, gbo._currkey
        if not (t is c or t == c):
            raise StopIteration
        r = gbo._currvalue
        gbo._currvalue = _NULL
        return r


class islice:
    """islice(iterable, stop) --> islice object
islice(iterable, start, stop[, step]) --> islice object

Return an iterator whose next() method returns selected values from an
iterable.  If start is specified, will skip all preceding elements;
otherwise, start defaults to zero.  Step defaults to one.  If
specified as another value, step determines how many values are
skipped between successive calls.  Works like a slice() on a list
but returns an iterator."""

    # (the source is read up to max(start, stop) whatever the step, as
    # CPython's: past the last item taken, the skipped ones are read too; any
    # exception from it ends the islice)
    __slots__ = ("_it", "_next", "_stop", "_step", "_cnt")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, *args):
        if not args:
            raise TypeError("islice expected at least 2 arguments, got 1")
        if len(args) > 3:
            raise TypeError("islice expected at most 4 arguments, got %d" % (len(args) + 1))
        stop_msg = "Stop argument for islice() must be None or an integer: 0 <= x <= sys.maxsize."
        idx_msg = "Indices for islice() must be None or an integer: 0 <= x <= sys.maxsize."
        # (in CPython's order: start, then stop (its failure refused at once),
        # then both checked, then step; -1 is CPython's None, so a stop of -1
        # given is refused as a stop, any other negative one as an index)
        start, step = 0, 1
        if len(args) == 1:
            stop = None if args[0] is None else _cssize(args[0])
        else:
            start = 0 if args[0] is None else _cssize(args[0])
            stop = None if args[1] is None else _cssize(args[1])
        if stop == -1:
            raise ValueError(stop_msg)
        if start < 0 or (stop is not None and stop < -1):
            raise ValueError(idx_msg)
        if len(args) == 3 and args[2] is not None:
            step = _cssize(args[2])
        if step < 1:
            raise ValueError("Step for islice() must be a positive integer or None.")
        self = object.__new__(cls)
        self._it = iter(iterable)
        self._next = 0 if start is None else start
        self._stop = stop
        self._step = step
        self._cnt = 0
        return self

    def __iter__(self):
        return self

    def __next__(self):
        it = self._it
        if it is None:
            raise StopIteration
        try:
            while self._cnt < self._next:
                next(it)
                self._cnt += 1
            if self._stop is not None and self._cnt >= self._stop:
                raise StopIteration
            item = next(it)
        except BaseException:
            self._it = None
            raise
        self._cnt += 1
        self._next += self._step
        if self._stop is not None and self._next > self._stop:
            self._next = self._stop
        return item


class starmap:
    """Return an iterator whose values are returned from the function evaluated with an argument tuple taken from the given sequence."""

    __slots__ = ("_function", "_it")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, function, iterable, /):
        self = object.__new__(cls)
        self._function = function
        self._it = iter(iterable)
        return self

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
    # (the source the tees of one iterator share, and whether one of them is
    # reading it: a read from inside that read is CPython's RuntimeError)
    __slots__ = ("it", "running")

    def __init__(self, it):
        self.it = it
        self.running = False


class _tee:
    """Iterator wrapped to make it copyable."""

    # (the tees of one source share a linked list of the values read, so a
    # value is read from the source once, and is freed once every tee has it;
    # an exception from the source leaves every tee where it was)
    __slots__ = ("_data", "_link")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, /):
        return _tee_from(iter(iterable))

    def __iter__(self):
        return self

    def __next__(self):
        link = self._link.next
        if link is None:
            data = self._data
            if data.running:
                raise RuntimeError("cannot re-enter the tee iterator")
            data.running = True
            try:
                value = next(data.it)
            finally:
                data.running = False
            link = self._link.next = _tee_link(value)
        self._link = link
        return link.value

    def __copy__(self):
        t = object.__new__(_tee)
        t._data = self._data
        t._link = self._link
        return t


def _tee_from(it):
    # (CPython 3.14's tee_fromiterable: a tee is copied; any other iterator's
    # iterator is taken again and wrapped)
    if isinstance(it, _tee):
        return it.__copy__()
    t = object.__new__(_tee)
    t._data = _tee_data(iter(it))
    t._link = _tee_link(None)
    return t


def tee(iterable, n=2):
    """Returns a tuple of n independent iterators."""
    n = _ssize(n)
    if n < 0:
        raise ValueError("n must be >= 0")
    # (n copies are n objects, about 128 bytes each: past half the heap, the
    # memory guards' error, never the heap running out)
    _admit(n * 128, "tee() of %d copies" % n, "tee()'s copies")
    if n == 0:
        return ()
    first = _tee_from(iter(iterable))
    return (first,) + tuple(first.__copy__() for _ in range(n - 1))


class zip_longest:
    """Return a zip_longest object whose .__next__() method returns a tuple where
the i-th element comes from the i-th iterable argument."""

    # (an exception from a source ends it, as CPython's)
    __slots__ = ("_its", "_active", "_fill")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, *iterables, fillvalue=None):
        self = object.__new__(cls)
        self._its = [iter(it) for it in iterables]
        self._active = len(self._its)
        self._fill = fillvalue
        return self

    def __iter__(self):
        return self

    def __next__(self):
        if not self._its or not self._active:
            raise StopIteration
        values = []
        for i, it in enumerate(self._its):
            if it is None:
                values.append(self._fill)
                continue
            try:
                value = next(it)
            except StopIteration:
                self._active -= 1
                if not self._active:
                    raise
                self._its[i] = None
                value = self._fill
            except BaseException:
                self._active = 0
                raise
            values.append(value)
        return tuple(values)


class repeat:
    """repeat(object [,times]) -> create an iterator which returns the object
for the specified number of times.  If not specified, returns the object
endlessly."""

    # (as CPython's: times a Py_ssize_t, given or not (None is no count:
    # a TypeError), a negative one none; its repr shows what is left)
    __slots__ = ("_obj", "_cnt")
    __reduce__ = __reduce_ex__ = _nopickle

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


# (product, permutations and the combinations read their input when called,
# as CPython's, and make each result when it is asked for: the generator each
# keeps is its own state)
class _Gen:
    __slots__ = ("_g",)
    __reduce__ = __reduce_ex__ = _nopickle

    def __iter__(self):
        return self

    def __next__(self):
        return next(self._g)


def _made(cls, g):
    self = object.__new__(cls)
    self._g = g
    return self


class product(_Gen):
    """Cartesian product of input iterables.  Equivalent to nested for-loops."""

    __slots__ = ()

    def __new__(cls, *iterables, repeat=1):
        # (repeat is a Py_ssize_t, as CPython's: an index, converted before
        # anything is read; then 0 reads nothing)
        repeat = _ssize(repeat)
        if repeat < 0:
            raise ValueError("repeat argument cannot be negative")
        # (CPython's: the pools' count past what a pointer array can hold an
        # OverflowError; past the heap, the memory guards' error)
        npools = len(iterables) * repeat
        if npools > _SSIZE_HI // 8:
            raise OverflowError("repeat argument too large")
        _admit(npools * 8, "product() of %d pools" % npools, "product()'s pools")
        pools = [tuple(pool) for pool in iterables] * repeat if repeat != 0 else []
        return _made(cls, _product(pools))


def _product(pools):
    # (an odometer over the pools' indices, as CPython's: one result at a time)
    for pool in pools:
        if not pool:
            return
    n = len(pools)
    indices = [0] * n
    yield tuple(pool[0] for pool in pools)
    while True:
        i = n - 1
        while i >= 0:
            indices[i] += 1
            if indices[i] < len(pools[i]):
                break
            indices[i] = 0
            i -= 1
        if i < 0:
            return
        yield tuple(pools[j][indices[j]] for j in range(n))


class permutations(_Gen):
    """Return successive r-length permutations of elements in the iterable."""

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
        return _made(cls, _permutations(pool, len(pool) if r is None else r))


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


class combinations(_Gen):
    """Return successive r-length combinations of elements in the iterable."""

    __slots__ = ()

    def __new__(cls, iterable, r):
        # (r is converted before the pool is read, as CPython's arguments are;
        # its sign is checked after, CORR-DBB-1)
        r = _ssize(r)
        pool = tuple(iterable)
        if r < 0:
            raise ValueError("r must be non-negative")
        return _made(cls, _combinations(pool, r))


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


class combinations_with_replacement(_Gen):
    """Return successive r-length combinations of elements in the iterable allowing individual elements to have successive repeats."""

    __slots__ = ()

    def __new__(cls, iterable, r):
        # (r is converted before the pool is read, as CPython's arguments are;
        # its sign is checked after, CORR-DBB-1)
        r = _ssize(r)
        pool = tuple(iterable)
        if r < 0:
            raise ValueError("r must be non-negative")
        return _made(cls, _combinations_with_replacement(pool, r))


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


class pairwise:
    """Return an iterator of overlapping pairs taken from the input iterator."""

    # (the source pulled with next() alone; its end or an exception ends it)
    __slots__ = ("_it", "_old")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, /):
        self = object.__new__(cls)
        self._it = iter(iterable)
        self._old = _NULL
        return self

    def __iter__(self):
        return self

    def __next__(self):
        it = self._it
        if it is None:
            raise StopIteration
        try:
            if self._old is _NULL:
                self._old = next(it)
            new = next(it)
        except BaseException:
            self._it = None
            self._old = _NULL
            raise
        r = (self._old, new)
        self._old = new
        return r


class batched:
    """Batch data into tuples of length n. The last batch may be shorter than n."""

    # (strict read as a truth value when it is made, as CPython's 'p'; the
    # source's end or an exception ends it, the partial batch dropped)
    __slots__ = ("_it", "_n", "_strict")
    __reduce__ = __reduce_ex__ = _nopickle

    def __new__(cls, iterable, n, *, strict=False):
        n = _ssize(n)
        strict = bool(strict)
        if n < 1:
            raise ValueError("n must be at least one")
        self = object.__new__(cls)
        self._it = iter(iterable)
        self._n = n
        self._strict = strict
        return self

    def __iter__(self):
        return self

    def __next__(self):
        it = self._it
        if it is None:
            raise StopIteration
        # (a batch of n made at once, as CPython's: past the heap, the memory guards' error)
        _admit(self._n * 8, "batched() of batches of %d" % self._n, "a batched() batch")
        batch = []
        try:
            while len(batch) < self._n:
                batch.append(next(it))
        except StopIteration:
            pass
        except BaseException:
            self._it = None
            raise
        if not batch:
            self._it = None
            raise StopIteration
        if self._strict and len(batch) != self._n:
            self._it = None
            raise ValueError("batched(): incomplete batch")
        return tuple(batch)


# (the public functions the recorded Core API has, each making its type's
# object: type(count()).__name__ is 'count', as CPython's)
_count_type, _groupby_type, _islice_type, _zip_longest_type = count, groupby, islice, zip_longest
_product_type, _permutations_type, _combinations_type = product, permutations, combinations
_cwr_type, _pairwise_type, _batched_type = combinations_with_replacement, pairwise, batched


def count(start=0, step=1):
    """Return a count object whose .__next__() method returns consecutive values."""
    return _count_type(start, step)


def groupby(iterable, key=None):
    """make an iterator that returns consecutive keys and groups from the iterable"""
    return _groupby_type(iterable, key)


def islice(iterable, *args):
    """islice(iterable, stop) --> islice object
islice(iterable, start, stop[, step]) --> islice object"""
    return _islice_type(iterable, *args)


def zip_longest(*args, fillvalue=None):
    """Return a zip_longest object whose .__next__() method returns a tuple where
the i-th element comes from the i-th iterable argument."""
    return _zip_longest_type(*args, fillvalue=fillvalue)


def product(*args, repeat=1):
    """Cartesian product of input iterables.  Equivalent to nested for-loops."""
    return _product_type(*args, repeat=repeat)


def permutations(iterable, r=None):
    """Return successive r-length permutations of elements in the iterable."""
    return _permutations_type(iterable, r)


def combinations(iterable, r):
    """Return successive r-length combinations of elements in the iterable."""
    return _combinations_type(iterable, r)


def combinations_with_replacement(iterable, r):
    """Return successive r-length combinations of elements in the iterable allowing individual elements to have successive repeats."""
    return _cwr_type(iterable, r)


def pairwise(iterable):
    """Return an iterator of overlapping pairs taken from the input iterator."""
    return _pairwise_type(iterable)


def batched(iterable, n, *, strict=False):
    """Batch data into tuples of length n. The last batch may be shorter than n."""
    return _batched_type(iterable, n, strict=strict)
