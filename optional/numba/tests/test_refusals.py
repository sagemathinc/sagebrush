# What Sagebrush's numba refuses, with NotImplementedError naming it, where
# numba 0.68.1 (JIT disabled) would compile something or behave in a way the
# Python function run elementwise can't match: Sagebrush's own output.
import numpy as np
import numba
from numba import jit, vectorize, types, float64


def case(cid, fn):
    print("== " + cid)
    try:
        print(repr(fn()))
    except Exception as e:
        print("!! %s: %s" % (type(e).__name__, e))


def sq(x):
    return x * x


# vectorize without signatures: numba's DUFunc types each new argument type's
# result by type inference (sq of float32 is float32, of int32 int64, a branch
# returning 0 or x float64 even when every element takes the 0)
case("vectorize-bare", lambda: vectorize(sq))
case("vectorize-no-signatures", lambda: vectorize())
case("vectorize-options-only", lambda: vectorize(target="parallel"))
case("vectorize-empty-list", lambda: vectorize([]))
# argument types whose arithmetic numba types by rules of its own
case("vectorize-float32", lambda: vectorize("f4(f4)")(sq))
case("vectorize-complex64", lambda: vectorize(["c8(c8)"])(sq))
case("vectorize-unsigned", lambda: vectorize(["u8(u8)"])(sq))
case("vectorize-bool-argument", lambda: vectorize(["b1(b1)"])(sq))
case("vectorize-one-of-several", lambda: vectorize(["f8(f8)", "f4(f4)"])(sq))
# integers narrower than 64 bits, which numba computes with by its own rules
# (an int16 sum wraps in int16, an int32 square is int64), as arguments or result
case("vectorize-int8", lambda: vectorize("i1(i1)")(sq))
case("vectorize-int16-several", lambda: vectorize(["int16(int16, int16)", "float64(float64, float64)"])(
    lambda x, y: x + y))
case("vectorize-int32", lambda: vectorize("i4(i4)")(sq))
case("vectorize-int32-result", lambda: vectorize("i4(i8)")(sq))

# several signatures, called with types that are none of them exactly: NumPy's
# loop then depends on how it types Python's numbers (an int16 array plus 1
# takes an int16 loop in numba, where there is one)
add2 = vectorize(["int64(int64, int64)", "float64(float64, float64)"])(lambda x, y: x + y)
case("several-python-int", lambda: add2(np.array([32767], dtype=np.int16), 1))
case("several-numpy-int16", lambda: add2(np.array([32767], dtype=np.int16), np.int16(1)))
case("several-mixed", lambda: add2(np.array([5]), 1.5))
case("several-int32", lambda: add2(np.array([1], dtype=np.int32), np.array([2])))
case("several-bool", lambda: vectorize(["i8(i8)", "f8(f8)"])(lambda x: x)(True))


# a function computing with a narrower scalar type and returning it: numba
# types np.int32(x) ** 2 as int64 (2500000000 for 50000) and
# np.float32(x) + 1.0 as float64 (1.0 below for 16777216.0), NumPy as int32
# and float32
def square_int32(x):
    return np.int32(x) ** 2


def float32_step(x):
    return (np.float32(x) + 1.0) - np.float32(x)


def to_narrow(x):
    return np.asarray(x).astype("float32")[()]


case("returns-int32", lambda: vectorize("int64(int64)")(square_int32)(np.array([50000])))
case("returns-float32", lambda: vectorize("float64(float64)")(float32_step)(np.array([16777216.0])))
case("returns-numba-float32", lambda: vectorize("float64(float64)")(lambda x: numba.float32(x) + 1.0)(2.0))
case("returns-float32-helper", lambda: vectorize("float64(float64)")(lambda x: to_narrow(x) + 1.0)(np.array([1.0])))
case("returns-uint8-some", lambda: vectorize("int64(int64)")(lambda x: np.uint8(x) if x else x)(np.array([0, 3])))
case("vectorize-void", lambda: vectorize("void(f8)")(sq))
case("vectorize-array-signature", lambda: vectorize("f8[:](f8[:])")(sq))
case("vectorize-signature-lengths", lambda: vectorize(["f8(f8)", "f8(f8, f8)"])(sq))
case("vectorize-gpu", lambda: vectorize(["f8(f8)"], target="cuda")(sq))

f8sq = vectorize("f8(f8)")(sq)
case("ufunc-where", lambda: f8sq(np.ones(2), where=np.array([True, False])))
case("ufunc-dtype", lambda: f8sq(np.ones(2), dtype=np.float32))
case("ufunc-reduce", lambda: f8sq.reduce)
case("ufunc-outer", lambda: f8sq.outer)
case("ufunc-types", lambda: f8sq.types)
case("ufunc-no-attribute", lambda: f8sq.no_such)
case("returns-tuple", lambda: vectorize("f8(f8)")(lambda x: (x, x))(2.0))
case("returns-complex", lambda: vectorize("f8(f8)")(lambda x: x * 1j)(2.0))

case("jit-gpu", lambda: jit(_target="cuda"))
case("cfunc", lambda: numba.cfunc("float64(float64)"))
case("guvectorize", lambda: numba.guvectorize(["void(float64[:], float64[:])"], "(n)->(n)"))
case("stencil", lambda: numba.stencil(lambda a: a[0, 1]))
case("typeof", lambda: numba.typeof(1))
case("from-dtype", lambda: numba.from_dtype(np.dtype("float64")))
case("parallel-chunksize", lambda: numba.set_parallel_chunksize(4))
case("gdb", lambda: numba.gdb())
case("types-optional", lambda: types.optional(float64))
case("types-deferred", lambda: types.deferred_type())


def from_import_refused():
    from numba import typeof
    return typeof


case("from-import-refused", from_import_refused)
case("numba-np", lambda: numba.np)
case("numba-misc", lambda: numba.misc)
case("numba-extending", lambda: numba.extending)
case("version-info", lambda: numba.version_info)


def cuda_jit():
    from numba import cuda
    return cuda.jit


case("cuda-jit", cuda_jit)
