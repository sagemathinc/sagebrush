"""Elementary functions that keep their digits next to a cancellation, over the kernel of
engine/algo-zeta-misc-elementary: the values of scipy.special's exprel, powm1, cosm1, the functions of degrees, the
Box-Cox transforms, the Huber losses, owens_t and diric, and MATLAB's sinc and diric.  Within 4 units in the last place
of a double; engine/algo-zeta-misc-elementary/SPEC.md lists where SciPy's differ."""

import numpy as np
import _algos

# (in the order of the table in engine/algos-zeta/src/misc_elementary.rs)
_FUNCTIONS = {name: number for number, name in enumerate(
    ("exprel", "cosm1", "round", "gammasgn", "sindg", "cosdg", "tandg", "cotdg", "powm1", "boxcox", "boxcox1p",
     "inv_boxcox", "inv_boxcox1p", "huber", "pseudo_huber", "owens_t", "diric", "xlogy", "xlog1py", "radian", "sinc"))}


def values(name, arrays, shape, dtype="d"):
    """The function's values at real arrays that broadcast to `shape`, as an array of that shape: computed in double
    precision, and rounded once to a float32."""
    n = 1
    for d in shape:
        n *= d
    if n == 0:
        return np.empty(shape, dtype=dtype)
    given = []
    for a in arrays:
        # (one number is given once; an array that is repeated only along some axes is written out)
        if a.size != 1 and a.size != n:
            a = np.broadcast_to(a, shape)
        # (a float32 argument is first rounded to its loop's type, as an integer may not be a float32)
        given.append(np.ascontiguousarray(np.ascontiguousarray(a, dtype=dtype).reshape(-1), dtype="d"))
    got = _algos.call("zeta", "misc_elementary", given, (_FUNCTIONS[name], n))[0]
    return got.astype(dtype, copy=False).reshape(shape)


def diric(x, n):
    """scipy.special.diric: always an array, also for two numbers; float32 where NumPy adds x and n in it."""
    x, n = np.asarray(x), np.asarray(n)
    for a in (x, n):
        if a.dtype.kind not in "biuf":
            raise TypeError("ufunc 'floor' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''")
    if x.dtype.kind == "b":
        raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` "
                        "operator, or the logical_xor function instead.")
    try:
        shape = np.broadcast_shapes(x.shape, n.shape)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s %s " % tuple(
            str(a.shape).replace(" ", "") for a in (n, x))) from None
    single = np.result_type(x.dtype, n.dtype) == np.float32
    return np.asarray(values("diric", (x, n), shape, "f" if single else "d"))
