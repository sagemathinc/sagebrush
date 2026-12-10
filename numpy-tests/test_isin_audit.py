# isin as NumPy 2.5's _isin: the table, loop (an object's own ==/!=) and sort paths, kind=, assume_unique's truth, empty masks
import numpy as np
class I(int):
    def __ne__(self, other):
        return True
def s(f):
    try:
        r = f()
        print(r.tolist(), r.dtype, r.shape)
    except Exception as e:
        print(type(e).__name__, e)
s(lambda: np.isin(np.array([1], "u1"), np.array([I(1)], object), invert=True))
s(lambda: np.isin(np.array([1], "i1"), {1}, invert=True))
s(lambda: np.isin(np.array([1], "i1"), np.array([1,2,3,4,5,6,7,8,9,255], "u2"), assume_unique=np.array([True, False]), invert=True))
s(lambda: np.isin(np.empty((0, 1), "i1"), np.uint8(0), invert=True))
print(np.isin(np.empty((0, 1), "i1"), np.uint8(0), invert=True).strides)
s(lambda: np.isin([1, 2, 3, 300], [2, 300], kind='table'))
s(lambda: np.isin([1.5, np.nan, 2.0], [np.nan, 2.0]))
s(lambda: np.isin([1.5, 2.0, 3.0] * 20, [2.0, 9.0, 1.5] * 3, invert=True))
s(lambda: np.isin([[1, 2], [3, 4]], [4, 1]))
s(lambda: np.isin([1, 2], [1.0], kind='table'))
s(lambda: np.isin([1, 2], [1], kind='bogus'))
s(lambda: np.isin([True, False], [True]))
s(lambda: np.isin(np.array([0, 2**62], 'i8'), np.array([-2**62, 2**62], 'i8')))
s(lambda: np.isin(np.array([0, 2**62], 'i8'), np.array([-2**63, 2**62], 'i8'), kind='table'))
s(lambda: np.isin(['a', 'b'], ['b', 'c']))
s(lambda: np.isin(np.arange(50) % 7, [3, 5, 100] * 30, assume_unique=True))
