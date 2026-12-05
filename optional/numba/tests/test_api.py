# numba's API as Sagebrush's numba has it, every case's output numba
# 0.68.1's with its JIT disabled and one thread (what Sagebrush's numba is):
# test_api.out was recorded by
#     NUMBA_DISABLE_JIT=1 NUMBA_NUM_THREADS=1 python -I test_api.py > test_api.out
# with numba 0.68.1 and NumPy 2.5.1 installed (CPython 3.14).  What Sagebrush's
# numba refuses instead is in test_refusals.py.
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


def vec():
    @vectorize(["float64(float64, float64)"])
    def add(x, y):
        return x + y

    @vectorize("int64(int64)", target="parallel")
    def neg(x):
        return -x
    return (add(1, 2), add(np.arange(3), 1), add(np.ones((2, 2)), np.array([1, 2])), neg(np.array([3, 4])),
            add.__name__, add.nin, add.nout)


def vec_dtypes():
    @vectorize(["int64(int64)", "float64(float64)"])
    def neg(x):
        return -x

    @vectorize("f8(f8)")
    def fdiv(x):
        return x // 2

    @vectorize("i8(i8)")
    def trunc(x):
        return x / 2

    @vectorize(["b1(f8)"])
    def nz(x):
        return x

    @vectorize(["f4(f8)"])
    def third(x):
        return x / 3

    @vectorize(["c16(c16)"])
    def csq(x):
        return x * x
    e = sq8(np.empty((0, 2), dtype=np.int32))
    return [(e.dtype, e.shape), sq8(np.array([3, 50000], dtype=np.int32)), sq8(np.array([3, 4], dtype=np.int16)),
            sq8(np.array([True])), [neg(np.array([1, 2], dtype=dt)) for dt in ("int64", "float64")],
            neg(3), neg(3.0), fdiv(np.array([5, 7])), fdiv(5), trunc(np.array([5, -7])),
            nz(np.array([0.0, 0.5])), third(np.array([1.0])),
            csq(np.array([1 + 1j])), csq(np.array([2.0])), nz(np.array(2.0))]


def vec_loops():
    # (several signatures, called with one signature's types exactly: NumPy's
    # first loop the arguments cast to safely, float64 before int64 here)
    @vectorize(["int64(int64, int64)", "float64(float64, float64)"])
    def add2(x, y):
        return x + y

    @vectorize(["float64(float64)", "int64(int64)"])
    def fneg(x):
        return -x
    return (add2(np.array([32767]), 1), add2(1, 2), add2(np.array([1.5]), 2.0), fneg(np.array([3])),
            fneg(np.array([3.0])), sq8(np.array([2 ** 40])), sq8(-2 ** 63))


def vec_values():
    # (the function's values over int64 and float64, as numba computes them)
    @vectorize("int64(int64)")
    def wrap(x):
        return x * 2 ** 40 * 2 ** 30

    @vectorize("float32(float64)")
    def third(x):
        return x / 3

    @vectorize("boolean(float64)")
    def nz(x):
        return x

    @vectorize("int64(float64)")
    def toint(x):
        return x
    return (wrap(np.array([3])), third(np.array([1.0, np.inf, np.nan])), nz(np.array([0.0, np.nan, -0.0, 2.0])),
            toint(np.array([2.7, -2.7])))


@vectorize(["int64(int64)", "float64(float64)"])
def neg(x):
    return -x


@vectorize("f8(f8)")
def zdiv(x):
    return x / 0


@vectorize("i8(i8)")
def izdiv(x):
    return x // 0


@vectorize(["float64(float64, float64)"])
def add(x, y):
    return x + y


@vectorize("i8(i8)")
def sq8(x):
    return x * x


def out_keyword():
    o = np.zeros(2, dtype=np.int64)
    r = sq8(np.array([2, 3]), out=o)
    return r, r is o


def out_positional():
    o = np.zeros(2, dtype=np.int64)
    r = sq8(np.array([2, 3]), o)
    return r, r is o


def out_readonly():
    o = np.zeros(())
    o.setflags(write=False)
    return add(1.0, 2.0, out=o)


case("vectorize", vec)
case("vectorize-dtypes", vec_dtypes)
case("vectorize-loops", vec_loops)
case("vectorize-values", vec_values)
case("vectorize-no-loop-uint64", lambda: sq8(np.array([3, 4], dtype=np.uint64)))
case("vectorize-no-loop-python-int", lambda: sq8(2 ** 63))
case("vectorize-no-loop-python-int-negative", lambda: sq8(-2 ** 63 - 1))
case("vectorize-no-loop-float", lambda: sq8(3.0))
case("vectorize-numpy-scalars", lambda: (sq8(np.bool_(True)), sq8(np.int16(3)), neg(np.float64(2.0)),
                                          add(np.float32(0.5), np.int32(2))))
case("vectorize-no-loop-numpy-float32", lambda: sq8(np.float32(2.0)))
case("vectorize-no-loop-complex", lambda: neg(np.array([1j])))
def divide_by_zero():
    # (numba's ufuncs warn as NumPy's do; Sagebrush's don't: README)
    with np.errstate(all="ignore"):
        return zdiv(np.array([1.0, -1.0, 0.0])), izdiv(np.array([1]))


case("vectorize-divide-by-zero", divide_by_zero)
case("vectorize-broadcast", lambda: add(np.ones((2, 1)), np.arange(3)))
case("vectorize-broadcast-mismatch", lambda: add(np.ones((2, 3)), np.ones((4, 3))))
case("vectorize-too-few", lambda: add(1))
case("vectorize-too-many", lambda: add(1.0, 2.0, np.zeros(()), 4))
case("vectorize-unknown-keyword", lambda: add(1.0, 2.0, foo=1))
case("out-keyword", out_keyword)
case("out-positional", out_positional)
case("out-positional-add", lambda: add(np.ones(2), 2.0, np.zeros(2)))
case("out-tuple", lambda: sq8(np.array([2, 3]), out=(np.zeros(2, dtype=np.int64),)))
case("out-none", lambda: sq8(np.array([2, 3]), out=None))
case("out-float64", lambda: sq8(np.array([2, 3]), out=np.zeros(2)))
case("out-int32", lambda: sq8(np.array([2, 3]), out=np.zeros(2, dtype=np.int32)))
case("out-broadcast", lambda: sq8(np.array([2, 3]), out=np.zeros((2, 2), dtype=np.int64)))
case("out-0d", lambda: sq8(3, out=np.zeros((), dtype=np.int64)))
case("out-cast-refused", lambda: add(np.ones(2), 1.0, out=np.zeros(2, dtype=np.int64)))
case("out-shape", lambda: sq8(np.array([2, 3]), out=np.zeros(3, dtype=np.int64)))
case("out-smaller", lambda: add(np.ones((2, 3)), 1.0, out=np.zeros((3,))))
case("out-size-1", lambda: add(np.ones((2, 3)), 1.0, out=np.zeros((1, 3))))
case("out-list", lambda: sq8(np.array([2, 3]), out=[0, 0]))
case("out-tuple-2", lambda: add(1.0, 2.0, out=(np.zeros(()), np.zeros(()))))
case("out-twice", lambda: sq8(np.array([2, 3]), np.zeros(2, dtype=np.int64), out=np.zeros(2, dtype=np.int64)))
case("out-readonly", out_readonly)
case("vectorize-unknown-type", lambda: vectorize("foo(foo)")(lambda x: x))
case("vectorize-signature-object", lambda: vectorize(float64(float64))(lambda x: x))
case("vectorize-signature-list", lambda: vectorize([float64(float64)])(lambda x: x + 1)(2))
case("vectorize-signature-tuple", lambda: vectorize(("f8(f8)", "i8(i8)"))(lambda x: x + 1)(2))
case("vectorize-signature-spaces", lambda: vectorize(" float64 ( float64 ,int64 ) ")(lambda x, y: x + y)(2.0, 3))
case("vectorize-not-a-function", lambda: vectorize("f8(f8)")(5))
case("vectorize-unknown-option", lambda: vectorize("f8(f8)", foo=1)(lambda x: x))
case("vectorize-unknown-target", lambda: vectorize("f8(f8)", target="bogus")(lambda x: x))
case("vectorize-options", lambda: vectorize("f8(f8)", identity=0, cache=True, nopython=True,
                                            fastmath=True)(lambda x: x)(1.5))
case("vectorize-repr", lambda: repr(sq8))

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
