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
np.float64.__float__ = lambda self: 1.0
print(repr(x / np.float64(0.0)), repr(x.__truediv__(other=np.float64(0.0))))
np.float64.__float__ = lambda self: float(x / self)
print(repr(x / np.float64(2.0)))


class Safe(str):
    def __eq__(self, o):
        if str.__eq__(o, "same_kind"):
            raise RuntimeError("compared")
        return str.__eq__(self, o)
    __hash__ = str.__hash__


print(repr(np.exp(4.0, casting=Safe("safe"))))
# (a float64 method on another scalar class takes master's path)
np.int8.__radd__ = np.float64.__radd__
print(repr(2.0 + np.int8(1)))
# (np.float64 rebound in the module: the fast methods keep their own class)
_add = np.float64.__add__
_f64 = np.float64
np.float64 = np.float32
np.float32.__add__ = _add
print(float(np.float32(16777216.0) + 1.0))
np.float64 = _f64
# (np.True_ rebound in the module: comparisons keep NumPy's booleans)
_t = np.True_
np.True_ = "rebound"
print(repr(np.float64(1.0) < np.float64(2.0)), repr(np.float64(1.0).__lt__(2.0)))
np.True_ = _t
# (the module's private names rebound: the fast methods keep their own)
_saved = (getattr(np, "_F", None), getattr(np, "_f64new", None))
np._F, np._f64new = np.float32, np.float32.__new__
print(repr(np.float64(0.5).__radd__(16777217)), repr(abs(np.float64(-16777217.0))))
np._F, np._f64new = _saved
