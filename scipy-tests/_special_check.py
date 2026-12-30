"""Shared value, type, shape and exception checks for scipy.special."""
import math
import numpy as np
from _check import check

# (each function's relative tolerance: Sagebrush's and SciPy's values both
# within a few units in the last place of the exact value, except where one
# loses accuracy: SciPy's betaln and binom for large arguments, and
# Sagebrush's complex exp1 near |z| = 5, by up to 7e-13 against mpmath,
# and SciPy's y1 above x = 100: 1.8e-13 at 2995, where Sagebrush's is
# within 2e-16, and SciPy's spherical functions: 5e-13 at j_500'(100), 2e-13
# at y_2(3.96), where Sagebrush's are within 3e-16; and SciPy's struve next to
# a zero, by 1.7e-13 at (0, -4.334), and at large orders, where Sagebrush's is
# within 2.6e-16; and SciPy's eval_jacobi of degree 300 at 1: 3.7e-13, where
# Sagebrush's is the nearest double, test/packs/polynomials_orthopoly.py)
RTOL = {"exp1": 2e-12, "betaln": 1e-12, "binom": 1e-12, "y1": 1e-12, "struve": 1e-12, "eval_jacobi": 1e-12,
        "spherical_jn": 1e-12, "spherical_yn": 2e-13}


def kind(x):
    if x != x:
        return "nan"
    if math.isinf(x):
        return "+inf" if x > 0 else "-inf"
    if x == 0:
        return "+0" if math.copysign(1, x) > 0 else "-0"
    return "f"


def log10_abs(z):
    # (log10 |z| without forming |z|, which overflows for parts near the
    # largest double)
    m, n = max(abs(z.real), abs(z.imag)), min(abs(z.real), abs(z.imag))
    return math.log10(m) + 0.5 * math.log10(1 + (n / m) ** 2)


def show(label, v):
    name = label.split("(")[0].split(" ")[0]
    rtol = RTOL.get(name, 1e-13)
    # (a float32 or complex64 result agrees to float32's precision: two units
    # in its last place)
    if getattr(v, "dtype", None) in (np.float32, np.complex64):
        rtol = max(rtol, 2.0 ** -22)
    # Cephes versus AMOS on the oscillatory axis: max absolute
    # difference 7.3e-14 in 4000 samples on [-100, 0]. Relative error
    # alone is ill-conditioned at zeros. Keep positive Ai relative.
    oscillatory = label.startswith(("airy oscillatory", "airye oscillatory"))
    # SciPy's own error in the exponential: 1.8e-13 on [12, 103], of values right to the last digit here.
    if label.startswith("airy tail"):
        rtol = 3e-13
    # Quadrature weights only. SciPy uses banded eigenvalues followed
    # by one Newton correction. At the endpoints the weight is sensitive
    # to that correction. Against orders 1..20, the first shifted Jacobi
    # weight at (p, q) = (1.5, .5) differs by up to 5.23e-13 relative.
    if label.endswith("[1]"):
        if name == "roots_sh_jacobi":
            rtol = 6e-13
        elif name == "roots_jacobi":
            rtol = 3e-13
        elif name in ("roots_legendre", "roots_sh_legendre"):
            # (Sagebrush's are right to the last place or the one before; SciPy's first weight of 64 is off by 1.06e-12)
            rtol = 2e-12
    # (the first shifted node of 64 is (x + 1) / 2 of an x near -1: SciPy's x is off by one unit there)
    if label.startswith("roots_sh_legendre") and label.endswith("[0]"):
        rtol = 2e-13
    # For K_500(750), 500 upward steps differ from AMOS's large-order
    # expansion by 1.76e-13 relative, at a value of about 8e-258.
    if label == "kv scaled intermediate":
        rtol = 2e-13
    if isinstance(v, tuple):
        for i, x in enumerate(v):
            show("%s[%d]" % (label, i), x)
        return
    if isinstance(v, (int,)) and not isinstance(v, bool):
        print(label, "int", v)
        return
    if isinstance(v, np.ndarray):
        flat = v.ravel().tolist()
        head = "%s ndarray %s %s" % (label, v.dtype, list(v.shape))
    else:
        flat = [v.item() if hasattr(v, "item") else v]
        head = "%s %s" % (label, type(v).__name__)
    if v.dtype.kind == "c" if hasattr(v, "dtype") else isinstance(v, complex):
        kinds = ["%s,%s" % (kind(z.real), kind(z.imag)) for z in flat]
        print(head, " ".join(kinds))
        for z in flat:
            if math.isfinite(z.real) and math.isfinite(z.imag) and z != 0:
                # (relative to |z|, through a power-of-ten bucket that both
                # sides compute alike: run.py compares the tolerances too)
                check(label, [z.real, z.imag], rtol=0.0, atol=4 * rtol * 10.0 ** round(log10_abs(z)))
    else:
        print(head, " ".join(kind(float(x)) for x in flat))
        fin = [float(x) for x in flat if math.isfinite(x) and x != 0]
        if fin:
            check(label, fin, rtol=rtol, atol=1e-13 if oscillatory else 0.0)


def out(label, f):
    try:
        v = f()
    except Exception as e:
        print(label, "raises", type(e).__name__, str(e))
        return
    show(label, v)
