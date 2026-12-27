"""memoize, its MemoizedFunction object, stats, clearCache and clearAllMemoizedCaches (lib/_matlab_fn/__init__.py: a file
for each area, loaded at its first call).

The rules are those of the functions' public pages. A cache belongs to the function, so every memoize of one function
gives the same object, which all its variables share. A call is answered from the cache when its inputs are numerically
equal to an entry's (NaN equal to NaN) and it asks for as many outputs. What the pages leave open is never shown as
MATLAB's: the call's value is then computed by the function itself, and `doubt` makes stats refuse until the cache is
cleared; a single number they leave open is an Unknown.
"""

import numpy as np

import _matlab as _m
from _matlab import Cell, HandleArr, HandleObj, NOVAL, Obj, ObjArr, Sparse, Struct, ValueObj, _err
from _matlab_fn import bs, overload

_NAMED = {}  # a named function -> the objects of the handles of that name (more than one: different functions)
_ANON = {}  # id of an anonymous function -> its object, which holds the function


def _no(what):
    raise _err("%s a MemoizedFunction object is not supported in Sagebrush." % what)


class Unknown(ValueObj):
    """a field of stats' structure whose value MATLAB's pages don't say: shown as such, and an error when used"""
    __slots__ = ("why",)

    def __init__(self, why):
        self.why = why

    def _refuse(self, *args):
        raise _err("stats: MATLAB's documentation does not say %s, so Sagebrush gives no value." % self.why)

    mclass = "unknown"
    shape = (1, 1)
    blocks = paren = braces = set_paren = set_braces = delete = join = operator = equal = getprop = setprop = convert = _refuse

    def copy(self):
        return self

    def brief(self, in_cell):
        return "(not known in Sagebrush)"


@overload(Unknown, "class", "isa", "size", "numel", "length", "isempty", "isnumeric", "isstruct", "isnan", "isfield", "fieldnames", "disp")
def _unknown(nargout, *args):
    for a in args:
        if type(a) is Unknown:
            a._refuse()


class _Entry:
    __slots__ = ("args", "nargout", "out", "hits")

    def __init__(self, args, nargout, out):
        self.args, self.nargout, self.out, self.hits = args, nargout, out, 0


class MemoizedFunction(ValueObj):
    """what memoize returns; an assignment shares it (copy)"""
    __slots__ = ("fh", "enabled", "size", "entries", "quick", "hits", "misses", "doubt")
    mclass = "matlab.lang.MemoizedFunction"
    shape = (1, 1)
    methods = ("clearCache", "stats")

    def __init__(self, fh):
        self.fh, self.enabled, self.size = fh, True, 10
        self.clear()

    def clear(self):
        self.entries = []  # in the order they were made
        self.quick = {}  # the entries whose inputs are all double scalars, by _quick
        self.hits = self.misses = 0
        self.doubt = None

    def copy(self):
        return self

    def blocks(self):
        return ["  MemoizedFunction with properties:"], ["     Function: %s\n      Enabled: %d\n    CacheSize: %d" % (
            _m.func2str_text(self.fh), self.enabled, self.size)], True

    def brief(self, in_cell):
        return "1×1 MemoizedFunction" if in_cell else "[1×1 MemoizedFunction]"

    def getprop(self, name):
        if name == "Function":
            return self.fh
        if name == "Enabled":
            return self.enabled
        if name == "CacheSize":
            return float(self.size)
        raise _err("Unrecognized method, property, or field '%s' for class '%s'." % (name, self.mclass), "MATLAB:noSuchMethodOrField")

    def setprop(self, name, v):
        if name == "Function":
            raise _err("The Function property of a MemoizedFunction object is read-only.", "MATLAB:class:SetProhibited")
        x = None
        if not _m._istext(v) and _m._isnumlike(v) and _m._numel(v) == 1:
            x = _m._scalar(v)
        if name == "Enabled":
            if x is None or x not in (0, 1):
                raise _err("Enabled must be true or false.")
            self.enabled = bool(x)
        elif name == "CacheSize":
            if x is None or _m.class_(v) == "logical" or isinstance(x, complex) or not 1 <= x < float("inf") or x != int(x):
                raise _err("CacheSize must be a positive integer.")
            if x < len(self.entries):
                raise _err("CacheSize: MATLAB's documentation does not say which of the %d cached results stay when the size "
                           "becomes %d. Call clearCache first." % (len(self.entries), x))
            self.size = int(x)
        else:
            self.getprop(name)
        return self

    def operator(self, name, a, b):
        if name in ("eq", "ne") and type(a) is type(b):
            return (a is b) == (name == "eq")
        _no("The operation '%s' on" % name)

    def equal(self, other, nan_equal):
        return self is other

    def empty(self):
        _no("An array with")

    def join(self, vals, dim):
        _no("A concatenation with")

    def convert(self, v):
        _no("Conversion to")

    def set_paren(self, args, v):
        _no("Assignment to elements of")

    def set_braces(self, args, v):
        _no("Assignment with braces to")

    def delete(self, args):
        _no("Deleting elements of")

    def braces(self, args):
        raise _err("Brace indexing is not supported for variables of this type.", "MATLAB:cellRefFromNonCell")

    def paren(self, args):
        return self.calls(1, args)

    def calls(self, nargout, args):
        args = list(args)
        for a in args:
            if type(a) is _m.Undef:
                raise _m._undefined(a.name)
            if a is _m.COLON:
                raise _err("A colon as an argument of a memoized function is not supported in Sagebrush.")
        if not self.enabled:
            return self.run(nargout, args)
        if nargout == 0:
            self.doubt = "how a call without an output argument is counted"
        if any(_shared(a) for a in args):
            # (its state can change between two calls, though it is the same object)
            self.doubt = "how a handle object among the inputs is compared"
            return self.run(nargout, args)
        key = _quick(nargout, args)
        e = self.find(key, nargout, args)
        if e is not None:
            e.hits += 1
            self.hits += 1
            return [_m.cp(v) for v in e.out] if nargout > 1 else e.out[0] if e.out[0] is NOVAL else _m.cp(e.out[0])
        kept = [_m.cp(a) for a in args]
        # (the counts of a cache cleared while the function runs start again without this call)
        before = self.entries
        try:
            r = self.run(nargout, args)
        except BaseException:
            self.doubt = "how a call that ends in an error is counted"
            raise
        if self.entries is not before:
            self.doubt = "what a cache cleared by the function itself holds"
            return r
        self.misses += 1
        if len(self.entries) >= self.size:
            old = self.entries[0]
            if old.hits:
                # (never used again, the oldest is also the least recently and the least often used)
                self.doubt = "which result leaves a full cache when the oldest has been used again"
            del self.entries[0]
            k = _quick(old.nargout, old.args)
            if self.quick.get(k) is old:
                del self.quick[k]
        e = _Entry(kept, nargout, [r if v is NOVAL else _m.cp(v) for v in (r if nargout > 1 else [r])])
        self.entries.append(e)
        if key is not None:
            self.quick[key] = e
        return r

    def run(self, nargout, args):
        r = self.fh.call(nargout, args)
        if nargout > 1:
            return list(_m.nout(r, nargout))
        if nargout == 1 and r is NOVAL:
            raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
        return r

    def find(self, key, nargout, args):
        """the entry of equal inputs, or None"""
        if key is not None:
            e = self.quick.get(key)
            if e is not None:
                return e
            if len(self.quick) == len(self.entries):
                return None
        for e in self.entries:
            if e.nargout == nargout and len(e.args) == len(args):
                same = [_same(a, b) for a, b in zip(e.args, args)]
                if False in same:
                    continue
                if None not in same:
                    return e
                self.doubt = "whether inputs of equal value but another class or form are the same"
        return None

    def stats(self):
        if self.doubt:
            raise _err("stats: MATLAB's documentation does not say %s, and that happened since the cache was last cleared. "
                       "The function's values are not affected; clearCache starts new statistics." % self.doubt)
        es = self.entries
        n = len(es)

        def row(items):
            return Cell(items, (1, n) if n else (0, 0))

        def numbers(xs):
            return _m._box(np.array([[float(x)] for x in xs])) if xs else np.zeros((0, 0))

        cache = _m._struct1({
            "Inputs": row([Cell([_m.cp(a) for a in e.args], (1, len(e.args))) for e in es]),
            "Nargout": numbers([e.nargout for e in es]),
            "Outputs": row([Cell([_m.cp(v) for v in e.out], (1, len(e.out))) for e in es]),
            "HitCount": numbers([e.hits for e in es]),
            "TotalHits": float(self.hits),
            "TotalMisses": float(self.misses)})
        top = max([e.hits for e in es] or [0])
        if top:
            first = [e for e in es if e.hits == top]
            most = _m._struct1({"Hits": float(top), "Input": Cell([_m.cp(a) for a in first[0].args], (1, len(first[0].args)))
                                if len(first) == 1 else Unknown("which of several inputs with the most hits is given")})
        else:
            most = Unknown("what MostHitCachedInput is before the first hit")
        calls = self.hits + self.misses
        return _m._struct1({
            "Cache": cache,
            "MostHitCachedInput": most,
            "CacheHitRatePercent": self.hits / calls * 100 if calls else Unknown("what CacheHitRatePercent is before the first call"),
            "CacheOccupancyPercent": n / self.size * 100})


def _quick(nargout, args):
    """a key for inputs that are all double scalars, else None: 0 and -0 are equal, and NaN is NaN"""
    for a in args:
        if type(a) is not float:
            return None
    return (nargout,) + tuple(["NaN" if a != a else a for a in args])


def _shared(v):
    """whether v is, or holds, an object that its variables share"""
    t = type(v)
    if t is float or t is np.ndarray:
        return False
    if t is Cell:
        return any(_shared(x) for x in v.a)
    if t is Struct:
        return any(_shared(x) for d in v.a for x in d.values())
    if t is Obj:
        return any(_shared(x) for x in v.props.values())
    if t is ObjArr:
        return any(_shared(x) for x in v.a)
    return t is MemoizedFunction or t is HandleArr or isinstance(v, HandleObj) and not getattr(v, "_value_class", False)


def _same(a, b):
    """True: equal, of one class and form; False: not equal; None: equal in value only"""
    if type(a) is float and type(b) is float:
        return a == b or a != a and b != b
    if type(a) is Sparse and type(b) is Sparse:
        if (a.m, a.n) != (b.m, b.n) or a.pr.size != b.pr.size or not (np.array_equal(a.jc, b.jc) and np.array_equal(a.ir, b.ir)):
            return False
        if not _m._isequal2(_m._box(a.pr.reshape((1, -1))), _m._box(b.pr.reshape((1, -1))), True):
            return False
        return True if a.pr.dtype == b.pr.dtype else None
    if not _m._isequal2(a, b, True):
        return False
    return True if _alike(a, b) else None


def _alike(a, b):
    """whether two values that isequaln calls equal also have the same classes and form throughout"""
    if a is b:
        return True
    if type(a) is Sparse or type(b) is Sparse:
        return type(a) is type(b) and _same(a, b) is True
    if _m.class_(a) != _m.class_(b) or _m._dims(a) != _m._dims(b):
        return False
    if _m._isnumlike(a):
        return (_m._arr(a).dtype.kind == "c") == (_m._arr(b).dtype.kind == "c")
    if type(a) is not type(b):
        return False
    if type(a) is Cell or type(a) is ObjArr:
        return all(_alike(x, y) for x, y in zip(a.a, b.a))
    if type(a) is Struct:
        return list(a.fields) == list(b.fields) and all(_alike(x[f], y[f]) for x, y in zip(a.a, b.a) for f in a.fields)
    if type(a) is Obj:
        return all(_alike(x, b.props[k]) for k, x in a.props.items())
    if isinstance(a, ValueObj):
        # (a datetime's format and time zone, which isequaln does not compare)
        names = [k for c in type(a).__mro__ for k in getattr(c, "__slots__", ())] + list(getattr(a, "__dict__", ()))
        return all(k in ("a", "shape") or _equal_part(getattr(a, k, None), getattr(b, k, None)) for k in names)
    return True


def _equal_part(x, y):
    if isinstance(x, np.ndarray) or isinstance(y, np.ndarray):
        return type(x) is type(y) and np.array_equal(x, y)
    return x is y or type(x) is type(y) and bool(x == y)


def _object(m, name):
    if type(m) is not MemoizedFunction:
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, _m.class_(m)), "MATLAB:UndefinedFunction")
    return m


@bs("memoize")
def memoize_(fh):
    """mf = memoize(fh): the function of the handle fh with a cache of its results; the same object for the same function"""
    if not _m._iscallable(fh):
        raise _err("memoize: the input must be a function handle.")
    if type(fh) is _m.Anon:
        if id(fh) not in _ANON:
            _ANON[id(fh)] = MemoizedFunction(fh)
        return _ANON[id(fh)]
    known = _NAMED.setdefault(fh.name, [])
    for m in known:
        if _m._isequal2(m.fh, fh, True):
            return m
    known.append(MemoizedFunction(fh))
    return known[-1]


@bs("stats")
def stats_(mf):
    """s = stats(mf): a structure of what a memoized function's cache holds and how often it was used"""
    return _object(mf, "stats").stats()


@bs("clearCache")
def clearCache_(mf):
    """clearCache(mf): empties a memoized function's cache and starts its statistics again"""
    _object(mf, "clearCache").clear()


@bs("clearAllMemoizedCaches")
def clearAllMemoizedCaches_():
    """clearAllMemoizedCaches: empties the caches of all memoized functions"""
    for ms in list(_NAMED.values()) + [list(_ANON.values())]:
        for m in ms:
            m.clear()


@overload(MemoizedFunction, "isa")
def _isa(nargout, x, name):
    if type(name) is not MemoizedFunction and _m._text(name) == "handle":
        raise _err("isa: MATLAB's documentation does not say whether a MemoizedFunction is a handle object.")
    return type(name) is not MemoizedFunction and _m._text(name) == x.mclass
