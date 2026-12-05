# numba's API as Sagebrush's no-op numba has it: the decorators bare, with
# options and with signatures; py_func; prange; vectorize; the type names;
# config, typed, experimental, errors; and the clear refusals.  Sagebrush's
# own output (numba isn't installed for an oracle; numba 0.68.1's documented
# behaviour, and its messages where it has them).
import warnings
import numpy as np
import numba
from numba import jit, njit, prange, pndindex, vectorize, float64, int64, f8, types


def case(cid, fn):
    print("== " + cid)
    try:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            value = fn()
        print(repr(value))
        for x in w:
            print("warning %s: %s" % (x.category.__name__, x.message))
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, e))


def bare():
    @njit
    def f(x):
        """Add one."""
        return x + 1

    @jit
    def g(x):
        return x * 2
    return f(1), g(2.5), f.__name__, f.__doc__, f.py_func is f, g.py_func is g


def options():
    @njit(parallel=True, cache=True, fastmath=True, nogil=True, boundscheck=False, error_model="numpy",
          inline="never", locals={"y": float64})
    def f(x):
        return x - 1

    @jit(nopython=True, parallel=True)
    def g(x):
        return x * 3
    return f(5), g(2), f.__name__, f.py_func is f


def signatures():
    @njit("f8(f8)")
    def a(x):
        return x / 2

    @njit(float64(float64, int64))
    def b(x, n):
        return x * n

    @jit(["int64(int64)", "float64(float64)"], cache=True)
    def c(x):
        return -x

    @njit((float64[:],))
    def d(v):
        return v.sum()
    return a(3.0), b(1.5, 2), c(4), c(1.5), float(d(np.array([1.0, 2.0])))


def call_form():
    def h(x):
        return x * x
    return njit(h) is h, jit(h)(4), njit(h, parallel=True)(3)


case("bare", bare)
case("options", options)
case("signatures", signatures)
case("call-form", call_form)
case("njit-nopython-warns", lambda: njit(nopython=True)(lambda: 1)())
case("njit-forceobj-warns", lambda: njit(forceobj=True)(lambda: 2)())
case("jit-nopython-false-warns", lambda: jit(nopython=False)(lambda: 3)())
case("both-modes", lambda: jit(nopython=True, forceobj=True))
case("nopython-not-bool", lambda: jit(nopython=1))
case("unknown-option", lambda: njit(paralel=True))
case("argtypes", lambda: jit(argtypes=[float64]))
case("not-a-function", lambda: njit(5))
case("not-a-function-class", lambda: njit(type("K", (), {})))
case("bad-signature", lambda: jit([1.5]))
case("gpu-target", lambda: jit(target="cuda"))

case("prange", lambda: (list(prange(4)), list(prange(2, 9, 3)), list(prange(5, 0, -2))))
case("prange-nested-sum", lambda: sum(i * j for i in prange(3) for j in prange(4)))
case("pndindex", lambda: list(pndindex(2, 3)))
case("pndindex-tuple", lambda: list(pndindex((2, 2))))


def vec():
    @vectorize(["float64(float64, float64)"])
    def add(x, y):
        return x + y

    @vectorize
    def sq(x):
        return x * x

    @vectorize("int64(int64)", target="parallel")
    def neg(x):
        return -x
    return (add(1, 2), add(np.arange(3), 1), add(np.ones((2, 2)), np.array([1, 2])), sq(np.array([1, 2, 3])),
            sq(1.5), neg(np.array([3, 4])), add.__name__)


case("vectorize", vec)
case("vectorize-gpu", lambda: vectorize(["f8(f8)"], target="cuda"))

case("types", lambda: (float64, f8 is float64, types.intp, types.boolean, types.void, numba.int32, types.uint8,
                       types.c16, types.unicode_type))
case("array-types", lambda: (float64[:], float64[:, :], float64[:, ::1], float64[::1, :], int64[:, :, :]))
case("signature-types", lambda: (float64(float64, int64), types.void(f8[:], f8[:]), f8[:](f8[:])))
case("type-eq", lambda: (float64 == types.f8, float64 == int64, float64[:] == float64[:], hash(f8) == hash(types.double)))
case("bad-index", lambda: float64[1:3])

case("version", lambda: numba.__version__)


def metadata():
    import importlib.metadata as md
    return md.version("numba")


case("metadata", metadata)
case("config", lambda: (numba.config.DISABLE_JIT, numba.config.NUMBA_NUM_THREADS))
case("threads", lambda: (numba.get_num_threads(), numba.set_num_threads(1), numba.get_thread_id()))
case("set-threads-2", lambda: numba.set_num_threads(2))
case("set-threads-str", lambda: numba.set_num_threads("2"))


def objmode_block():
    @njit
    def f(x):
        with numba.objmode(y="float64"):
            y = float(x) * 2
        return y
    return f(2)


case("objmode", objmode_block)
case("literal-unroll", lambda: [type(v).__name__ for v in numba.literal_unroll((1, "a", 2.0))])


def jit_module():
    numba.jit_module(nopython=True, cache=True)
    return "ok"


case("jit-module", jit_module)
case("jit-module-bad", lambda: numba.jit_module(nogood=1))


def typed():
    from numba.typed import List, Dict
    a = List()
    a.append(1)
    a.extend([2, 3])
    b = List.empty_list(types.int64)
    b.append(4)
    d = Dict.empty(key_type=types.unicode_type, value_type=types.float64)
    d["x"] = 1.5
    return list(a), list(List(range(3))), list(b), dict(d), len(Dict())


case("typed", typed)


def jitclass():
    from numba.experimental import jitclass

    @jitclass([("count", types.int64), ("rate", float64)])
    class Counter:
        def __init__(self, rate):
            self.count = 0
            self.rate = rate

        def step(self):
            self.count += 1
            return self.count * self.rate

    @jitclass
    class Bare:
        def value(self):
            return 7
    c = Counter(0.5)
    c.step()
    return c.step(), Counter.__name__, Bare().value()


case("jitclass", jitclass)


def errors():
    from numba.core.errors import NumbaDeprecationWarning, NumbaPerformanceWarning, NumbaWarning, TypingError
    warnings.simplefilter("ignore", category=NumbaDeprecationWarning)
    warnings.simplefilter("ignore", category=NumbaPerformanceWarning)
    return (issubclass(NumbaDeprecationWarning, DeprecationWarning), issubclass(NumbaPerformanceWarning, NumbaWarning),
            issubclass(TypingError, numba.NumbaError), numba.errors.TypingError is TypingError)


case("errors", errors)


def cuda():
    from numba import cuda
    return cuda.is_available()


case("cuda-available", cuda)
case("cuda-jit", lambda: numba.cuda.jit)
case("cfunc", lambda: numba.cfunc("float64(float64)"))
case("guvectorize", lambda: numba.guvectorize(["void(float64[:], float64[:])"], "(n)->(n)"))
case("stencil", lambda: numba.stencil(lambda a: a[0, 1]))
case("typeof", lambda: numba.typeof(1))


def from_import():
    from numba import typeof
    return typeof


case("from-import-absent", from_import)
case("unknown-name", lambda: numba.no_such_name)


def from_import_unknown():
    from numba import no_such_name
    return no_such_name


case("from-import-unknown", from_import_unknown)
