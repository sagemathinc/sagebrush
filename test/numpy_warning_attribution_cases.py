# Warnings issued in C functions written in Python (NumPy's scalar and ndarray methods, multiarray functions, casts;
# functools' partial and lru_cache), attributed as CPython attributes them; test/numpy-warning-attribution.test.ts pins the rows.
import functools
import warnings
import numpy as np


class MyInt(int):
    pass


class MyFloat(float):
    pass


class Places:
    def __init__(self, n=2):
        self.n = n

    def __index__(self):
        return MyInt(self.n)


class WarnsInIndex:
    def __index__(self):
        warnings.warn("index called", UserWarning, stacklevel=2)
        return 2


class Floaty:
    def __float__(self):
        return MyFloat(1.5)


class Inty:
    def __int__(self):
        return MyInt(3)

    def __index__(self):
        return MyInt(3)


class Legacy:
    def __array__(self, dtype=None):
        return np.array([1.0])


def probe(name, call):
    with warnings.catch_warnings(record=True) as log:
        warnings.simplefilter("always")
        call()
    row = [name, [(w.category.__name__, w.filename, w.lineno) for w in log]]
    for module in ("^__main__$", "^numpy$"):
        with warnings.catch_warnings(record=True) as log:
            warnings.simplefilter("always")
            warnings.filterwarnings("error", category=Warning, module=module)
            try:
                got = "returned %r" % (call(),)
            except Warning as exc:
                got = "raised " + type(exc).__name__
            row.append("%s %s, %d recorded" % (module, got, len(log)))
    print(row)


probe("round(float64)", lambda: round(np.float64(1.235), Places()))
probe("round(float32)", lambda: round(np.float32(1.5), Places()))
probe("round(int64)", lambda: round(np.int64(5), Places()))
probe("float64.__round__", lambda: np.float64(1.235).__round__(Places()))
probe("ndarray.round", lambda: np.array([1.235]).round(Places()))
probe("ndarray.item", lambda: np.array([1, 2, 3]).item(Places(1)))
probe("ndarray.reshape", lambda: np.ones(4).reshape(Places(4)).shape)
probe("zeros", lambda: np.zeros(Places()).shape)
probe("float64(__float__)", lambda: np.float64(Floaty()))
probe("int64(__int__)", lambda: np.int64(Inty()))
probe("__index__ warns", lambda: round(np.float64(1.235), WarnsInIndex()))
probe("cast", lambda: np.array([np.nan]).astype(np.int64))
probe("complex cast", lambda: np.array([1j]).astype(np.float64))
probe("legacy __array__", lambda: np.array(Legacy(), copy=True))
probe("ufunc out cast", lambda: np.add(np.array([np.nan]), 0, out=np.zeros(1, np.int64), casting="unsafe"))
probe("ufunc dtype cast", lambda: np.add(np.array([np.nan]), 0, dtype=np.int64, casting="unsafe"))
probe("ufunc complex out", lambda: np.sqrt(np.array([1j]), out=np.zeros(1), casting="unsafe"))
probe("float64.astype", lambda: np.float64("nan").astype(np.int64))


# (where CPython attributes the warning to a Python module whose name Sagebrush doesn't have, numpy._core._methods'
# or functools': the categories recorded, and the caller's error filter, which must not match)
def probe_caller(name, call, *modules):
    with warnings.catch_warnings(record=True) as log:
        warnings.simplefilter("always")
        call()
    row = [name, [w.category.__name__ for w in log]]
    for module in ("^__main__$",) + modules:
        with warnings.catch_warnings(record=True) as log:
            warnings.simplefilter("always")
            warnings.filterwarnings("error", category=Warning, module=module)
            try:
                got = "returned %r" % (call(),)
            except Warning as exc:
                got = "raised " + type(exc).__name__
            row.append("%s %s, %d recorded" % (module, got, len(log)))
    print(row)


@functools.singledispatch
def dispatch(arg):
    warnings.warn("dispatch callback", stacklevel=2)
    return arg


probe_caller("ndarray.sum", lambda: np.array([1j]).sum(dtype=np.float64))
probe_caller("ndarray.prod", lambda: np.array([1j]).prod(dtype=np.float64))
probe_caller("ndarray.mean", lambda: np.array([1j]).mean(dtype=np.float64))
probe_caller("ndarray.var", lambda: np.array([1j, 2j]).var(dtype=np.float64))
probe_caller("ndarray.std", lambda: np.array([1j, 2j]).std(dtype=np.float64))
probe_caller("ndarray.max", lambda: np.array([np.nan]).max(out=np.zeros((), np.int64)))
probe_caller("ndarray.min", lambda: np.array([np.nan]).min(out=np.zeros((), np.int64)))
probe_caller("partial(singledispatch)", lambda: functools.partial(dispatch, 7)(), "^functools$")


def lru(maxsize):
    @functools.lru_cache(maxsize=maxsize)
    def cached(arg):
        warnings.warn("cached callback", stacklevel=2)
        return arg
    return cached


for size in (0, None, 128):
    probe_caller("lru_cache(%r)" % (size,), lambda: lru(size)(7), "^functools$")
    probe_caller("partial(lru_cache(%r))" % (size,), lambda: functools.partial(lru(size), 7)(), "^functools$")
