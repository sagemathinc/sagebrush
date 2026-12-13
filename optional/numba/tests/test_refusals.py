# What Sagebrush's numba refuses, with NotImplementedError naming it, where
# numba 0.68.1 (JIT disabled) would compile something: Sagebrush's own output.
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


# vectorize, in every form: numba compiles a ufunc even with its JIT disabled
# (its loop selection, typing and casting are the compiled code's), which
# Sagebrush, running numba code without compiling it, can't reproduce
case("vectorize-bare", lambda: vectorize(sq))
case("vectorize-no-arguments", lambda: vectorize())
case("vectorize-signatures", lambda: vectorize(["float64(float64)"]))
case("vectorize-signature-text", lambda: vectorize("f8(f8)")(sq))
case("vectorize-parallel", lambda: vectorize(["int64(int64)"], target="parallel"))
case("vectorize-gpu", lambda: vectorize(["f8(f8)"], target="cuda"))


def vectorize_decorator():
    @vectorize(["float64(float64, float64)"])
    def add(x, y):
        return x + y
    return add


case("vectorize-decorator", vectorize_decorator)
case("vectorize-attribute", lambda: numba.vectorize(sq))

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
