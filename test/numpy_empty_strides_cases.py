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
    # views of a buffer, index arrays: never a 0 stride (review of #7079)
    ("frombuffer int64", lambda: np.frombuffer(b'', dtype='int64')),
    ("frombuffer uint64", lambda: np.frombuffer(b'', dtype='uint64')),
    ("frombuffer >i8", lambda: np.frombuffer(b'', dtype='>i8')),
    ("frombuffer count=0", lambda: np.frombuffer(b'abcdefgh', dtype='int64', count=0)),
    ("frombuffer float64", lambda: np.frombuffer(b'', dtype='float64')),
    ("nonzero", lambda: np.nonzero([0, 0])[0]),
    ("flatnonzero", lambda: np.flatnonzero([0, 0])),
    ("where", lambda: np.where([False, False])[0]),
    # results allocated in their final shape: all-zero strides
    ("matmul (3, 4) @ (4, 0)", lambda: np.matmul(np.ones((3, 4)), np.ones((4, 0)))),
    ("dot (3, 4) (4, 0)", lambda: np.dot(np.ones((3, 4)), np.ones((4, 0)))),
    ("matmul batched", lambda: np.matmul(np.ones((2, 3, 4)), np.ones((4, 0)))),
    ("matmul complex", lambda: np.matmul(np.ones((3, 4), complex), np.ones((4, 0)))),
    ("sum keepdims", lambda: np.sum(np.zeros((2, 0, 3)), axis=0, keepdims=True)),
    ("prod keepdims", lambda: np.prod(np.zeros((2, 0, 3)), axis=0, keepdims=True)),
    ("min keepdims", lambda: np.min(np.zeros((2, 0, 3)), axis=0, keepdims=True)),
    ("max keepdims", lambda: np.max(np.zeros((2, 0, 3)), axis=0, keepdims=True)),
    ("mean keepdims", lambda: np.mean(np.zeros((2, 0, 3)), axis=0, keepdims=True)),
    ("complex sum keepdims", lambda: np.sum(np.zeros((2, 0, 3), complex), axis=0, keepdims=True)),
    # np.interp and np.searchsorted of an empty x on their loop paths: all-zero strides (review of #7492)
    ("interp int fp", lambda: np.interp(np.empty((0, 3)), [0., 1.], [0, 1])),
    ("interp complex fp", lambda: np.interp(np.empty((0, 3)), [0., 1.], [0j, 1j])),
    ("interp period", lambda: np.interp(np.empty((0, 3)), [0., 1.], [0., 1.], period=2)),
    ("interp float fp", lambda: np.interp(np.empty((2, 0)), [0., 1.], [0., 1.])),
    ("searchsorted", lambda: np.searchsorted([1, 2], np.empty((0, 3)))),
    ("searchsorted list", lambda: np.searchsorted([1, 2], [])),
    # unique along an axis: reshape's strides, through the flat rows
    ("unique (2, 0) axis=1", lambda: np.unique(np.empty((2, 0)), axis=1)),
    ("unique (0, 3) axis=0", lambda: np.unique(np.empty((0, 3)), axis=0)),
    ("unique (3, 0) axis=0", lambda: np.unique(np.zeros((3, 0)), axis=0)),
    ("unique (2, 0, 3) axis=2", lambda: np.unique(np.zeros((2, 0, 3)), axis=2)),
    ("unique (4, 3) axis=0", lambda: np.unique(np.zeros((4, 3)), axis=0)),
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
# an array with no elements is already C and F contiguous: returned itself
def layout(a):
    c, f = np.ascontiguousarray(a), np.asfortranarray(a)
    return c is a, f is a, c.strides, f.strides
ro = np.empty(0)
ro.setflags(write=False)
print("read-only empty", layout(ro), ro.flags.writeable)
print("U1 empty", layout(np.empty(0, dtype='U1')))
print("object empty", layout(np.empty(0, dtype=object)))
print("empty slice", layout(np.zeros((3, 4))[:, :0]))
