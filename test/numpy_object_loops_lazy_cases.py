# numpy._object_loops, the object loops' calls with out=, where=, initial= ... (its own chunk in the browser,
# mod-numpy-object-loops, web/lib-chunks.mts): neither numpy's import nor arithmetic and sums of numbers import it; a
# ufunc call or a reduction of objects does.  Its own process: nothing may have imported it before.
# Run by test/numpy-ufunc-loops-lazy.test.ts; each check prints one "ok ..." line.
import sys
import numpy as np

M = "numpy._object_loops"
assert M not in sys.modules, "imported at numpy's import"
print("ok importing numpy doesn't import numpy._object_loops")

a = np.arange(6.0).reshape(2, 3)
b = np.array([1, 2, 3])
for f in (np.sum, np.prod, np.max, np.min, np.mean, np.var, np.std, np.any, np.all, np.average, np.ptp):
    f(a), f(a, axis=0), f(b)
np.sum(a, where=a > 1, initial=2.5)
np.sum(a, out=np.zeros(()))
np.cumsum(b), np.add.accumulate(a), np.dot(a, b), np.clip(a, 1, 2), np.add(a, b, out=np.zeros((2, 3))), np.negative(a), np.linspace(0, 1, 5)
np.gradient(b), np.dot(b, b, out=np.zeros((), int)), np.add.at(b, [0], 1)
assert M not in sys.modules, "imported by numbers"
print("ok numbers don't import it")

o = np.array([1, 2, 3], dtype=object)
for name, call in (("call", lambda: np.add(o, 1, where=[True, False, True])), ("reduce", lambda: np.add.reduce(o)),
                   ("accumulate", lambda: np.add.accumulate(o)), ("at", lambda: np.add.at(o, [0], 1)), ("mean", lambda: np.mean(o)),
                   ("clip", lambda: np.clip(o, 1, 2)), ("dtype=object", lambda: np.sum(b, dtype=object, initial=1))):
    sys.modules.pop(M, None)
    call()
    assert M in sys.modules, name
print("ok each form of an object loop imports it")
