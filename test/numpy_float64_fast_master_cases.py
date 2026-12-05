# Where NumPy refuses (a keyword dunder call, a changed float64 class) Sagebrush keeps master's answers: compared
# with master's output, test/numpy_float64_fast_master_cases.expected (test/numpy-float64-fast.test.ts).
import numpy as np

print(repr(np.float64(3.0).__add__(other=2)), repr(np.float64(3.0).__rtruediv__(other=6)),
      repr(np.float64(3.0).__lt__(other=2)))
x = np.float64(4.0)
np.float64.__ne__ = lambda s, _: bool(x / s)
print(repr(x / np.float64(2.0)), repr(6.0 / np.float64(3.0)), repr(np.float64(1.5) * 2), repr(-np.float64(1.5)))
np.float64.__mul__ = lambda s, o: "patched"
print(np.float64(1.5) * 2, repr(np.float64(1.5) + 2), repr(np.float64(1.5) < 2))
