# numpy._ufunc_loops, the ufunc loop selection (#14613), its own chunk in the browser (mod-numpy-ufunc-loops,
# web/lib-chunks.mts): numpy's import doesn't import it, nor a ufunc call without dtype=, signature= or casting='no' or
# 'equiv'; a call with one of them does.  Its own process: nothing may have imported it before.
# Run by test/numpy-ufunc-loops-lazy.test.ts; each check prints one "ok ..." line.
import sys
import numpy as np

M = "numpy._ufunc_loops"
assert M not in sys.modules, "imported at numpy's import"
print("ok importing numpy doesn't import numpy._ufunc_loops")

a = np.arange(6.0).reshape(2, 3)
b = np.array([1, 2, 3], dtype=np.int8)
o = np.empty((2, 3))
np.add(1, 2)
np.add(a, b)
np.add(a, b, out=o)
np.add(a, b, o)
np.add(a, b, where=a > 2)
np.add(a, b, where=None)
np.multiply(a, b, casting="unsafe")
np.sqrt(a, casting="safe")
np.add(a, b, dtype=None)
np.less(a, 3, casting="same_kind", dtype=None)
np.power(b, 2, where=np.array([True, False, True]))
a + b, a < b, -a, abs(b)
assert M not in sys.modules, "imported by a call that needs no loop selection"
print("ok a ufunc call without dtype=, signature= or casting='no' or 'equiv' doesn't import it")

for name, call in (("dtype=", lambda: np.add(a, b, dtype=np.float32)),
                   ("signature=", lambda: np.multiply(b, 2, signature=("i", None, None))),
                   ("casting='no'", lambda: np.add(a, a, casting="no")),
                   ("casting='equiv'", lambda: np.negative(b, casting="equiv"))):
    sys.modules.pop(M, None)
    call()
    assert M in sys.modules, name
print("ok a call with dtype=, signature=, casting='no' or casting='equiv' imports it")
