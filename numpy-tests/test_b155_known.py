# B155's KNOWN row: np.isin of a string beside float32 numbers that hold both zeros. NumPy 2.5.1 makes the test
# elements unique by sorting them, and which zero its unique keeps is its sort's: on AVX512 (X86_V4) a SIMD sort,
# not stable, puts -0.0 first for these 16 float32 elements, so '-0.0' matches; on X86_V2 or X86_V3 (or with
# NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR") 0.0 stays first and it doesn't. Sagebrush keeps the first
# zero, as a stable sort does: [False]. Each side's own answer is asserted (exit status 1, which run.py reports, if
# one changes); the printed lines, the same on both sides, check what doesn't depend on the dispatch.
import sys
import numpy as np

SAGEBRUSH = sys.implementation.name != "cpython"


def fail(row, what):
    sys.exit("row %s of test_b155_known.py changed (%s): it needs re-review" % (row, what))


t = np.array([1.0] * 8 + [0.0, -0.0] + [1.0] * 6, dtype="f4")
print("isin of either zero's text:", np.isin(["0.0", "-0.0"], t).any(), "of '1.0':", np.isin(["1.0"], t).tolist())
got = np.isin(["-0.0"], t).tolist()
if SAGEBRUSH:
    want = [False]
else:
    from numpy._core._multiarray_umath import __cpu_features__
    want = [bool(__cpu_features__.get("X86_V4"))]
if got != want:
    fail("isin '-0.0' beside 16 float32", "%s %r; recorded %r" % ("sagebrush" if SAGEBRUSH else "numpy", got, want))
