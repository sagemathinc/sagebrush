"""LIL and DOK /, /= and *=. Regenerate with
    python scipy_sparse_true_division_reference.py scipy_sparse_true_division.py
"""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
import scipy.sparse as s

warnings.simplefilter("ignore")
data = [[1, 2, 0], [0, 3, 7]]
divisors = ["2", "3", "-2.5", "True", "2j", "0", "0.0", "np.float64(0)", "np.float64(-0.0)", "np.inf", "np.nan", "np.float32(3)",
            "np.int8(3)", "np.complex64(2j)", "np.array(2)", "np.array([2, 4, 8])", "np.array([[2, 4, 8], [1, 2, 4]])"]


def show(a):
    return type(a).__name__, str(a.dtype), a.shape, int(a.nnz), a.toarray().tolist()


for fmt in ("lil", "dok"):
    for kind, dtypes in (("_array", ("bool", "int8", "uint8", "int64", "float32", "float64", "complex64", "complex128")),
                         ("_matrix", ("bool", "int64", "float32"))):
        for dtype in dtypes:
            for divisor in divisors:
                for op in ("/", "/=", "*="):
                    a = original = getattr(s, fmt + kind)(np.array(data, dtype=dtype))
                    # (*= by another factor type than these keeps SciPy's behaviour, compared elsewhere)
                    if op == "*=" and (divisor not in ("2", "-2.5", "2j", "np.float32(3)", "np.int8(3)", "np.array(2)")
                                       or dtype not in ("bool", "int8", "int64", "float64")):
                        continue
                    try:
                        with np.errstate(all="ignore"):
                            if op == "/":
                                a = a / eval(divisor)
                            elif op == "/=":
                                a /= eval(divisor)
                            else:
                                a *= eval(divisor)
                        result = a is original, show(a), show(original)
                    except Exception as e:
                        result = type(e).__name__, str(e), show(original)
                    print(fmt + kind, dtype, op, divisor, *result)
a = s.dok_array([3, 0, 1])
print("vector", show(a / 2))

# What reads a quotient reads all of it.
for cls in (s.lil_array, s.dok_array, s.lil_matrix, s.dok_matrix):
    a = cls(np.array([[1, 3], [0, 5]])) / 2
    v = np.ones(2)
    for name, run in (("product", lambda: a @ v), ("left product", lambda: v @ a), ("dense product", lambda: a @ np.eye(2)),
                      ("sparse product", lambda: (a @ s.csr_array(np.eye(2))).toarray()), ("sum", lambda: a.sum()),
                      ("sum axis", lambda: a.sum(axis=1)), ("mean", lambda: a.mean()), ("mean axis", lambda: a.mean(axis=1)),
                      ("astype", lambda: a.astype("float32").toarray()), ("sparse sum", lambda: (a + s.csr_array((2, 2))).toarray()),
                      ("dense sum", lambda: a + np.zeros((2, 2))), ("item", lambda: a[0, 0]), ("transpose", lambda: a.T.toarray()),
                      ("diagonal", lambda: a.diagonal()), ("negative", lambda: (-a).toarray()), ("multiply", lambda: a.multiply(a).toarray()),
                      ("compare", lambda: (a == .5).toarray()), ("maximum", lambda: a.maximum(a).toarray()),
                      ("reshape", lambda: a.reshape((1, 4)).toarray()), ("coo", lambda: a.tocoo().data), ("csc", lambda: a.tocsc().data)):
        x = run()
        print(cls.__name__, name, x.dtype, x.tolist())
