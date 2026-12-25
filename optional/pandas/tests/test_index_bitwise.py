# Index & | ^ with a scalar, an array or another Index, from either side (pandas 3.1.0's output)
import numpy as np, pandas as pd, operator as o
i = pd.Index([True, False], name="n"); j = pd.Index([1, 2, 3])
others = [np.bool_(True), False, np.array([True, True]), pd.Index([True, True]), pd.Index([False, True], name="n"), np.int64(3), 1, np.array([True])]
ints = [np.int64(3), 5, np.array([1, 1, 1]), np.bool_(True), pd.Index([3, 3, 3]), pd.RangeIndex(3), np.array(3)]


def show(f, a, b):
    r = f(a, b)
    print(f.__name__, type(r).__name__, np.asarray(r).tolist(), r.name, r.dtype)


for f in (o.and_, o.or_, o.xor):
    for x, vs in ((i, others), (j, ints), (pd.RangeIndex(3), [1]), (pd.Index([], dtype=bool), [True])):
        for v in vs:
            show(f, x, v)
            show(f, v, x)
    for a, b in ((i, np.array([True] * 3)), (np.array([True] * 3), i), (i, pd.Index([True] * 3))):
        try:
            print(f(a, b))
        except ValueError as e:
            print("ValueError", str(e).strip())
