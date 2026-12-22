"""LIL and DOK / and /=. Regenerate with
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
            "np.int8(3)", "np.complex64(2j)", "np.array(2)", "np.array([2, 4, 8])", "np.array([[2, 4, 8], [1, 2, 4]])", "'x'"]


def show(a):
    return type(a).__name__, str(a.dtype), a.shape, int(a.nnz), a.toarray().tolist()


for fmt in ("lil", "dok"):
    for kind, dtypes in (("_array", ("bool", "int8", "uint8", "int64", "float32", "float64", "complex64", "complex128")),
                         ("_matrix", ("bool", "int64", "float32"))):
        for dtype in dtypes:
            for divisor in divisors:
                for op in ("/", "/="):
                    a = original = getattr(s, fmt + kind)(np.array(data, dtype=dtype))
                    try:
                        with np.errstate(all="ignore"):
                            if op == "/":
                                a = a / eval(divisor)
                            else:
                                a /= eval(divisor)
                        result = a is original, show(a), show(original)
                    except Exception as e:
                        # (a string divisor fails inside NumPy, with a text of its own)
                        result = type(e).__name__, "" if divisor == "'x'" else str(e), show(original)
                    print(fmt + kind, dtype, op, divisor, *result)
a = s.dok_array([3, 0, 1])
print("vector", show(a / 2))
