# np.isclose and np.allclose, as NumPy: beside an infinity only that infinity is close, and no difference or absolute
# value of integers wraps
import numpy as np
inf, nan = float("inf"), float("nan")
u1, i1, f4 = np.uint8, np.int8, np.float32
XS = [0, 1.0, inf, -inf, nan, 1j, complex(inf, 1), True, [0.0, 1.0], [1, 2], [inf, 1.0], [-inf, nan], [1, 1j], [True, False],
      np.array([250, 3], u1), np.array([-128, 3], i1), np.array([-2**63, 0]), np.array([1, inf], f4), u1(3), i1(-128), f4(1), np.zeros((2, 2)), []]
def show(*args, **kw):
    try:
        r = np.isclose(*args, **kw)
        print(r.tolist(), type(r).__name__, r.dtype, end=" ")
        print(np.allclose(*args, **kw))
    except Exception as e:
        print(type(e).__name__)
for x in XS:
    for y in XS:
        show(x, y)
        show(x, y, equal_nan=True)
        show(x, y, rtol=0.5, atol=2)
        show(x, y, rtol=0, atol=[1, 3])
