# numba's API as Sagebrush's numba has it, every case's output numba
# 0.68.1's with its JIT disabled and one thread: test_api.out was recorded by
#     NUMBA_DISABLE_JIT=1 NUMBA_NUM_THREADS=1 python -I test_api.py > test_api.out
# with numba 0.68.1 and NumPy 2.5.1 installed (CPython 3.14).  The program sets
# NUMBA_DISABLE_JIT itself, before numba is imported, so that Sagebrush's numba
# runs as that numba did (its decorators returning the function itself, not
# Sagebrush's compiler's dispatcher: test_jit.py).  What Sagebrush's numba
# refuses instead is in test_refusals.py.
import os
os.environ["NUMBA_DISABLE_JIT"] = "1"
import warnings
import numpy as np
import numba
from numba import jit, njit, prange, pndindex, float64, int64, f8, types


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
        print("!! %s: %s" % (type(e).__name__, str(e).split("\n")[0]))


def bare():
    @njit
    def f(x):
        """Add one."""
        return x + 1

    @jit
    def g(x):
        return x * 2
    return f(1), g(2.5), f.__name__, f.__doc__, type(f).__name__


def options():
    @njit(parallel=True, cache=True, fastmath=True, nogil=True, boundscheck=False, error_model="numpy",
          inline="never", locals={"y": float64})
    def f(x):
        return x - 1

    @jit(nopython=True, parallel=True)
    def g(x):
        return x * 3
    return f(5), g(2), f.__name__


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


def no_py_func():
    # (numba with its JIT disabled returns the function itself, which has no .py_func)
    @njit
    def f(x):
        return x
    return hasattr(f, "py_func")


case("bare", bare)
case("options", options)
case("signatures", signatures)
case("call-form", call_form)
case("no-py-func", no_py_func)
case("njit-nopython-warns", lambda: njit(nopython=True)(lambda: 1)())
case("njit-forceobj-warns", lambda: njit(forceobj=True)(lambda: 2)())
case("jit-nopython-false-warns", lambda: jit(nopython=False)(lambda: 3)())
case("both-modes", lambda: jit(nopython=True, forceobj=True))
case("nopython-not-bool", lambda: jit(nopython=1))
case("misspelled-option", lambda: jit(paralel=True)(lambda: 4)())
case("unchecked-options", lambda: jit("i8(i8)", error_model="typo", fastmath={"typo"},
                                       parallel={"typo": True})(lambda x: x * x)(3))
case("unchecked-signature", lambda: jit([1.5])(lambda: 5)())
case("target-keyword", lambda: jit(target="cuda")(lambda: 6)())
case("argtypes", lambda: jit(argtypes=[float64]))
case("restype", lambda: jit(restype=float64))
case("locals-not-mapping", lambda: jit(locals=5))
case("positional-parameters", lambda: jit(None, {"y": float64}, True, None, False)(lambda: 13)())
case("too-many-positional", lambda: jit(None, {}, True, None, False, 6))
case("not-a-function", lambda: njit(5))
case("not-a-function-class", lambda: njit(type("K", (), {})))
case("not-a-function-builtin", lambda: jit(len))
case("jit-twice", lambda: jit(jit(lambda: 8))())
case("jit-module", lambda: numba.jit_module(paralel=True, cache=True))
case("jit-module-nopython-not-bool", lambda: numba.jit_module(nopython=1))

case("prange", lambda: (list(prange(4)), list(prange(2, 9, 3)), list(prange(5, 0, -2))))
case("prange-is-range", lambda: (type(prange(3)).__name__, isinstance(range(3), prange)))
case("prange-float", lambda: prange(2.0))
case("prange-nested-sum", lambda: sum(i * j for i in prange(3) for j in prange(4)))
case("pndindex", lambda: list(pndindex(2, 3)))
case("pndindex-tuple", lambda: list(pndindex((2, 2))))
case("pndindex-lazy", lambda: next(iter(pndindex(4000, 4000))))
case("pndindex-negative", lambda: pndindex(-1, 2))
case("pndindex-float", lambda: pndindex(2.0))
case("pndindex-numpy-bool", lambda: pndindex(np.bool_(True)))
case("pndindex-numpy-float", lambda: pndindex(np.float64(2.0)))
case("pndindex-list", lambda: pndindex([2]))
case("pndindex-negative-first", lambda: pndindex(2.0, -1))
case("pndindex-empty", lambda: (list(pndindex()), list(pndindex(0, 3)), list(pndindex(np.int64(2)))))


case("types", lambda: (float64, f8 is float64, types.intp, types.boolean, types.void, numba.int32, types.uint8,
                       types.c16, types.unicode_type, numba.bool, numba.bool is numba.boolean, types.bool))
case("type-classes", lambda: [type(t).__name__ for t in (float64, int64, types.boolean, types.void, types.c16,
                                                          types.unicode_type, float64[:])])
case("array-types", lambda: (float64[:], float64[:, :], float64[:, ::1], float64[::1, :], int64[:, :, :],
                             float64[::1, ::1], float64[::2]))
case("array-type-text", lambda: [str(t) for t in (float64[:], float64[:, ::1], float64[::1, ::1])])
case("array-attributes", lambda: (float64[:, ::1].ndim, float64[:, ::1].dtype, float64[:, ::1].layout,
                                  float64[::1, ::1].layout, float64[:].name, float64[:] is float64[:]))
case("array-constructor", lambda: (types.Array(float64, 2, "C"), types.Array(float64, 1, "C", readonly=True),
                                   str(types.Array(float64, 1, "C", readonly=True))))
case("array-bad-layout", lambda: types.Array(float64, 1, "X"))
case("signature-types", lambda: (float64(float64, int64), types.void(f8[:], f8[:]), f8[:](f8[:]), float64()))
case("signature-text", lambda: (str(float64(int64)), float64(int64).return_type, float64(int64).args))
case("type-eq", lambda: (float64 == types.f8, float64 == int64, float64[:] == float64[:],
                         hash(f8) == hash(types.double), float64(int64) == float64(int64), int64 == 5))
case("type-cast", lambda: (float64(3), int64(3.7), types.int8(-5), types.boolean(0), types.boolean(2.5)))
case("type-cast-overflow", lambda: types.int8(300))
case("type-cast-void", lambda: types.void(3))
case("bad-index", lambda: float64[1:3])
case("bad-index-int", lambda: float64[3])
case("number-attributes", lambda: (int64.bitwidth, int64.signed, types.uint8.signed, float64.bitwidth))


def star_import():
    ns = {}
    exec("from numba import *", ns)
    return len([k for k in ns if not k.startswith("__")]), all(k in ns for k in numba.__all__)


case("star-import", star_import)
case("all", lambda: sorted(numba.__all__))


def from_import_bool():
    from numba import bool
    return bool


case("from-import-bool", from_import_bool)
case("config", lambda: (numba.config.DISABLE_JIT, numba.config.NUMBA_NUM_THREADS))
case("threads", lambda: (numba.get_num_threads(), numba.set_num_threads(1), numba.get_thread_id()))
case("set-threads-true", lambda: numba.set_num_threads(True))
case("set-threads-false", lambda: numba.set_num_threads(False))
case("set-threads-numpy-bool", lambda: numba.set_num_threads(np.bool_(True)))
case("set-threads-numpy-int", lambda: numba.set_num_threads(np.int32(1)))
case("set-threads-2", lambda: numba.set_num_threads(2))
case("set-threads-0", lambda: numba.set_num_threads(0))
case("set-threads-float", lambda: numba.set_num_threads(1.0))
case("set-threads-str", lambda: numba.set_num_threads("2"))


def config_threads():
    # (numba reads its thread count once, when it starts)
    numba.config.NUMBA_NUM_THREADS = 2
    r = numba.get_num_threads(), numba.config.NUMBA_NUM_THREADS
    try:
        numba.set_num_threads(2)
    except ValueError as e:
        r += (str(e),)
    numba.config.NUMBA_NUM_THREADS = 1
    return r


case("config-threads", config_threads)


def objmode_block():
    @njit
    def f(x):
        with numba.objmode(y="float64"):
            y = float(x) * 2
        return y
    return f(2)


case("objmode", objmode_block)
case("literal-unroll", lambda: [type(v).__name__ for v in numba.literal_unroll((1, "a", 2.0))])


def typed():
    from numba.typed import List, Dict
    a = List()
    a.append(1)
    a.extend([2, 3])
    b = List.empty_list(types.int64)
    b.append(4)
    d = Dict.empty(key_type=types.unicode_type, value_type=types.float64)
    d["x"] = 1.5
    return (a, List(range(3)), b, d, len(Dict()), type(List()).__name__, type(Dict()).__name__,
            isinstance(List(), List), List([1], lsttype=None), Dict({"a": 1}))


case("typed", typed)
case("typed-list-two", lambda: numba.typed.List([1], [2]))
case("typed-dict-keyword", lambda: numba.typed.Dict(a=1))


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

    @jitclass(spec=[("n", types.int64)])
    class Keyword:
        def __init__(self):
            self.n = 7

    @jitclass()
    class Empty:
        pass
    c = Counter(0.5)
    c.step()
    return (c.step(), Counter.__name__, type(Counter).__name__, Bare().value(), Keyword().n, Empty.__name__,
            jitclass(int, [("a", int64)]), jitclass({"a": int64})(dict), jitclass(5)(3))


case("jitclass", jitclass)
case("jitclass-spec-twice", lambda: numba.experimental.jitclass([("n", int64)], spec=[("n", int64)])(int))


def errors():
    from numba.core.errors import NumbaDeprecationWarning, NumbaPerformanceWarning, NumbaWarning, TypingError
    from numba.core.errors import NumbaSystemWarning, NumbaRuntimeError
    warnings.simplefilter("ignore", category=NumbaDeprecationWarning)
    warnings.simplefilter("ignore", category=NumbaPerformanceWarning)
    return (issubclass(NumbaDeprecationWarning, DeprecationWarning), issubclass(NumbaPerformanceWarning, NumbaWarning),
            issubclass(TypingError, numba.NumbaError), numba.errors.TypingError is TypingError,
            issubclass(NumbaSystemWarning, NumbaWarning), issubclass(NumbaRuntimeError, numba.NumbaError))


def error_classes():
    e = numba.core.errors
    return [(n, [b.__name__ for b in getattr(e, n).__bases__]) for n in e.__all__]


def error_messages():
    e = numba.core.errors
    return [str(x) for x in (e.NumbaError("boom"), e.TypingError("t"), e.NumbaWarning("w"),
                             e.NotDefinedError("x"), e.InternalError(ValueError("v")), e.UnsupportedBytecodeError("m"),
                             e.UntypedAttributeError(int64, "foo"),
                             e.InternalTargetMismatchError("function", "cpu", "gpu"), e.ForceLiteralArg([1]),
                             e.ConstantInferenceError("c"), e.LoweringError("l"))]


case("errors", errors)
case("error-classes", error_classes)
case("error-messages", error_messages)
case("error-module", lambda: (numba.errors is numba.core.errors, numba.NumbaError.__module__,
                              numba.NumbaWarning("w").args))
case("warning-needs-message", lambda: numba.NumbaWarning())


def cuda():
    from numba import cuda
    return cuda.is_available()


case("cuda-not-imported", lambda: numba.cuda)
case("cuda-available", cuda)
case("unknown-name", lambda: numba.no_such_name)
case("generated-jit-removed", lambda: numba.generated_jit)


def from_import_unknown():
    try:
        from numba import no_such_name
    except ImportError as e:
        return type(e).__name__, e.name
    return no_such_name


case("from-import-unknown", from_import_unknown)
