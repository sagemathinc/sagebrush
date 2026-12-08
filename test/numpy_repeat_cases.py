# np.repeat's counts as NumPy's: one count broadcasts to every element along the axis; another length must be the
# axis's; negative counts, too-deep counts and unconvertible counts refused in NumPy's words; counts truncated
import numpy as np
def show(i, f):
    try:
        r = f(); print(i, r.dtype, r.shape, r.tolist())
    except Exception as e:
        print(i, type(e).__name__, e)
a = np.array([1, 2, 3], dtype=np.float32)
m = np.arange(6).reshape(2, 3)
cases = [
 lambda: np.repeat(a, [2]), lambda: np.repeat(a, (2,)), lambda: np.repeat(a, np.array([2])),
 lambda: np.repeat(a, np.array(2)), lambda: np.repeat(a, np.int64(2)), lambda: np.repeat(a, [1, 0, 2]),
 lambda: np.repeat(a, [1, 2]), lambda: np.repeat(a, [-1]), lambda: np.repeat(a, -1), lambda: np.repeat(a, [1, -1, 2]),
 lambda: np.repeat(m, [2], axis=1), lambda: np.repeat(m, [1, 2], axis=0), lambda: np.repeat(m, [3], axis=0),
 lambda: np.repeat(m, [2]), lambda: a.repeat([2]), lambda: m.repeat(2, axis=1), lambda: np.repeat(a, [[2]]),
 lambda: np.repeat(np.array([], np.float32), [2]), lambda: np.repeat(a, []), lambda: np.repeat(a, [2.0]),
 lambda: np.repeat(5, [3]), lambda: np.repeat(a, True),
]
for i, f in enumerate(cases):
    show(i, f)
b = np.array([1, 2, 3])
for i, r in enumerate(([2.5], 2.5, [True, False, True], ['2'], None, np.array([2], np.uint8), [np.nan], [1.9, 0.2, 2.7], np.array([[2]]), [[1, 2, 3]], 2**70, -0.5)):
    show(100 + i, lambda: np.repeat(b, r))
for ax in (1, -2, 2):
    show(200 + ax, lambda: np.repeat(m, [2], axis=ax))
show(300, lambda: np.repeat(np.float32(2), [3])); show(301, lambda: np.repeat(b, 0))
show(302, lambda: np.repeat(np.zeros((2, 0)), [2], axis=1)); show(303, lambda: np.repeat(np.zeros((2, 0)), 3, axis=0))
for i, r in enumerate((['2.5'], '2', ['x'], [' 3 '], ['1e1'])):
    show(400 + i, lambda: np.repeat(np.array([1]), r))
