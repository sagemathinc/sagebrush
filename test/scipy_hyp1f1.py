"""hyp1f1 and hyperu where they agree with SciPy: loops, shapes, values and
special points. The .out file is the output of SciPy 1.18.1 under CPython.
The differences are in scipy-hyp1f1.test.ts."""
import numpy as np
from scipy.special import hyp1f1, hyperu

inf = float('inf')
nan = float('nan')
TYPES = ['bool_', 'int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'float32', 'float64']


def show(v):
    v = float(v)
    return repr(v) if v != v or v in (inf, -inf) else '%.9g' % v


for f in [hyp1f1, hyperu]:
    print(f.__name__)
    single = np.array([1, 2], dtype=np.float32)
    for name in TYPES:
        a = np.array([1, 2], dtype=getattr(np, name))
        # alone, with float32 arrays, with Python floats, with Python integers, as a scalar
        print(name, f(a, a, a).dtype, f(a, single, single).dtype, f(a, 2., 1.5).dtype, f(a, 2, 1).dtype,
              type(f(a[0], a[1], single[0])).__name__, f(single, a, 1).dtype)
    print(type(f(1, 2, 3)).__name__, type(f(np.float32(1), 2, 3.)).__name__, f([], 1, 2).dtype, f(np.ones(0, np.float32), 1, 1).dtype)
    x = np.array([1., 2., 3.], dtype=np.float32)[::-1]
    y = f(np.array([[.5], [-1.]], dtype=np.float32), 1., x)
    print(y.shape, y.dtype, [show('%.5g' % v) for v in y.ravel()])
    print(f(np.ones((0, 3)), np.ones(3), 1.).shape, f([1, 2], [[1], [2]], 3).shape)
    for bad in [lambda: f([1, 2], [1, 2, 3], 3), lambda: f('a', 1, 2)]:
        try:
            bad()
        except (TypeError, ValueError) as e:
            print(type(e).__name__)

print('values')
for z in [(-1, -2, 1), (-2, -2, 1.5), (3, 3, 1), (1, 2, 800), (1, 2, -800), (2, 3, 0), (-3, -2, 1), (1, -2, 0),
          (1, 0, 2), (nan, 0, 0), (0, nan, 1), (1, 2, nan), (-7.25, 3.5, 7.5), (4.5, 13, -47), (115.5, 55.75, -3.125),
          (-3.5, -245.5, 74), (-.5, -258.5, 82), (33.56140033338977, -1425.7213253549207, -968.98140537922),
          (1937.8881889645168, -24.208750152907974, -1221.1762127959057), (-848.6660657749179, 976.8948900654539, 569.4485320266373)]:
    print('hyp1f1', z, show(hyp1f1(*z)))
for z in [(0, 1, 0), (-1, 1, 0), (-2, 1, 0), (1, 0, 0), (-1, 0, 0), (-2, -3, 0), (2, 1, 0), (1, 2, inf), (1, 3, inf), (2, 3, inf), (2, 3, -1),
          (nan, 1, 0), (0, nan, 2), (0, 1, nan), (-2, -3, 1), (-9, -8, .1), (-12, -8, .1), (-20, -12, .01), (-30, -21, .01),
          (-30, -18.5, .25), (-39.5, -39.75, 1), (-69.5, -69.75, 1), (-127.5, -127.75, 1), (.3, 1.25, 400)]:
    print('hyperu', z, show(hyperu(*z)))
