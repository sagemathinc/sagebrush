# is_squarefree of NumPy's floats (issue 14572).  Not in test_factor_inexact.sage, which also runs where there is no
# NumPy (run_cpython.py).
import numpy
print((is_squarefree(numpy.float64(0)), is_squarefree(numpy.float64(12))))
