# The number theory functions of NumPy's floats and complexes (issue 14572).  Not in test_factor_inexact.sage, which also runs where there is no
# NumPy (run_cpython.py).
import numpy
print((is_squarefree(numpy.float64(0)), is_squarefree(numpy.float64(12))))
def show(name, x):
    try:
        print(name, repr(x), "|", globals()[name](x))
    except Exception as e:
        print(name, repr(x), "|", type(e).__name__ + ":", e)
nan = float("nan")
for T in (numpy.float64, numpy.float32, numpy.complex128, numpy.complex64):
    for v in (0, 1, 2, 12):
        for name in ("factor", "euler_phi", "is_squarefree", "moebius"):
            if not (name == "euler_phi" and T is numpy.complex64 and v == 12):  # (Sage's message is PARI's syntax error)
                show(name, T(v))
for x in (numpy.float64(nan), numpy.complex128(nan)):
    show("euler_phi", x)
show("is_squarefree", numpy.complex128(nan))
