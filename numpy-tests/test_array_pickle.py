# Arrays, dtypes and NumPy's numbers pickled, the pickles byte for byte NumPy's own (but a byte-swapped array's, whose dtype
# names its order at once here), and read back.
import copy
import pickle

import numpy as np

A = [np.arange(3),
     np.arange(6.).reshape(2,3),
     np.arange(6.).reshape(2,3).T,
     np.arange(6)[::2],
     np.array(5),
     np.array([]),
     np.array(['a','bcd']),
     np.array([1,'x',None],dtype=object),
     np.array([True,False]),
     np.array([1j,2],dtype='c8'),
     np.arange(3,dtype='>i4'),
     np.dtype('f8'),
     np.dtype('U3'),
     np.dtype(object),
     np.dtype('>i4'),
     np.float64(2.5),
     np.int32(7),
     np.bool_(True),
     np.complex128(1j),
     np.dtype(bool), np.float32(1.5)]
for a in A:
    swapped = ">" in getattr(getattr(a, "dtype", a), "str", "")
    for p in range(6):
        b = pickle.dumps(a, p)
        c = pickle.loads(b)
        same = repr(c) == repr(a) and type(c) is type(a)
        if isinstance(a, np.ndarray):
            same = same and c.dtype == a.dtype and c.flags.writeable and c.flags.owndata == (p < 5 or a.dtype.kind in "O")
            c[...] = c
        print(repr(a), p, None if swapped else (same, b))
for a in (np.arange(6.).reshape(2, 3), np.arange(6.).reshape(2, 3).T):
    c = pickle.loads(pickle.dumps(a))
    print(c.flags.c_contiguous, c.flags.f_contiguous, c.strides)
for d in (np.dtype(">i4"), np.dtype(">f8")):
    print(pickle.loads(pickle.dumps(d)) == d, pickle.loads(pickle.dumps(np.arange(3).astype(d))))
print(copy.deepcopy({"a": A[1]}))
a = np.arange(3)
one, two = pickle.loads(pickle.dumps([a, a]))
print(one is two)
r = np.arange(3)
r.flags.writeable = False
print(pickle.dumps(r), pickle.loads(pickle.dumps(r)).flags.writeable)
print(A[0].__reduce__()[1:], A[1].T.__reduce__()[1:], A[1].__reduce_ex__(4)[1:], np.dtype("U3").__reduce__())
# (a pickle NumPy wrote, protocol 4: an int32 array and a float64)
print(pickle.loads(pickle.dumps((np.array([[1, 2], [3, 4]], np.int32), np.float64(0.1)), 4)))
