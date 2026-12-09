# Strides of arrays with no elements, compared with NumPy by
# test/numpy-empty-strides.test.ts (issue #3971): a freshly allocated empty
# array has all-zero strides; views and reshapes keep their own
import numpy as np
import warnings
warnings.simplefilter('ignore', DeprecationWarning)
cases = [
    ("linspace(0, 1, 0)", lambda: np.linspace(0, 1, 0)),
    ("linspace int32", lambda: np.linspace(0, 1, 0, dtype=np.int32)),
    ("empty(0)", lambda: np.empty(0)),
    ("zeros(0)", lambda: np.zeros(0)),
    ("ones(0) complex", lambda: np.ones(0, dtype=complex)),
    ("arange(0.0)", lambda: np.arange(0.0)),
    ("zeros((0, 3))", lambda: np.zeros((0, 3))),
    ("empty((2, 0, 3), F)", lambda: np.empty((2, 0, 3), order='F')),
    ("zeros((3, 0), F)", lambda: np.zeros((3, 0), order='F')),
    ("array([])", lambda: np.array([])),
    ("array([[], []])", lambda: np.array([[], []])),
    ("array([], U3)", lambda: np.array([], dtype='U3')),
    ("empty(0, U3)", lambda: np.empty(0, dtype='U3')),
    ("empty((0, 2), object)", lambda: np.empty((0, 2), dtype=object)),
    ("array([[], []], object)", lambda: np.array([[], []], dtype=object)),
    ("copy of [:, :0]", lambda: np.ones((4, 3))[:, :0].copy()),
    ("T.copy()", lambda: np.zeros((0, 3)).T.copy()),
    ("concatenate", lambda: np.concatenate([np.zeros((0, 2)), np.zeros((0, 2))])),
    ("zeros((0, 3)) + 1", lambda: np.zeros((0, 3)) + 1),
    ("astype int8", lambda: np.zeros((0, 3)).astype(np.int8)),
    ("view [:0]", lambda: np.zeros((2, 3))[:0]),
    ("reshape(3, 0)", lambda: np.zeros((0, 3)).reshape(3, 0)),
    ("reshape(0, 2)", lambda: np.zeros(0).reshape(0, 2)),
    ("ravel", lambda: np.zeros((3, 0)).ravel()),
    ("reshape(0)", lambda: np.zeros(0).reshape(0)),
    ("reshape(-1)", lambda: np.zeros(0).reshape(-1)),
    ("np.reshape (-1,)", lambda: np.reshape(np.zeros((0, 3)), (-1,))),
    ("int8 reshape(-1)", lambda: np.empty(0, "int8").reshape(-1)),
    ("U2 reshape(-1)", lambda: np.empty(0, "U2").reshape(-1)),
    ("object reshape(-1)", lambda: np.empty(0, object).reshape(-1)),
    ("zeros(3)", lambda: np.zeros(3)),
    ("zeros((2, 3))", lambda: np.zeros((2, 3))),
]
for label, f in cases:
    a = f()
    print(label, a.shape, a.strides, a.flags['C_CONTIGUOUS'], a.flags['F_CONTIGUOUS'])
def set_shape(a, shape):
    a.shape = shape
    return a
for shape in ((0,), (-1,), (0, 2)):
    a = set_shape(np.empty(0, "int8"), shape)
    print("set shape", shape, a.shape, a.strides)
