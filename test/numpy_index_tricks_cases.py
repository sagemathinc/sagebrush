"""Run with NumPy 2.5.1 on CPython 3.14.10 to regenerate the .out file."""
import sys
sys.tracebacklimit = 0
import numpy as np


def show(x):
    if isinstance(x, np.ndarray):
        return x.shape, str(x.dtype), x.tolist()
    if isinstance(x, tuple):
        return tuple(show(item) for item in x)
    return x


a = np.arange(10).reshape(2, 5)
b = np.arange(6).reshape(2, 3)
v = np.array([1, 2, 3])
w = np.array([4, 5, 6])
A = np.ones((2, 2), int)
B = 2 * A
arr = np.array([[3, 6, 6], [4, 5, 1]])


def iterate():
    # Iterators are single-pass. Values come from the live, strided view.
    data = b.copy()
    it = np.ndenumerate(data.T)
    first = next(it)
    data[1, 0] = 90
    return first, list(it), list(it)


def flat_overlap(attribute):
    data = np.arange(5)
    it = data.flat
    next(it)
    if attribute:
        data.flat = data[::-1]
    else:
        it[:] = data[::-1]
    return data, it.index, int(next(it))


def flat_error(key):
    it = b.T.flat
    next(it)
    try:
        it[key] = 7
    except IndexError as e:
        return str(e), it.index


def copy_block():
    data = b.copy()
    result = np.block(data)
    result[0, 0] = -1
    return data, result


def mixed_block(n):
    def x(dt):
        return np.ones(n, dt)
    return np.block([[x(np.uint16), x(np.int16)], [x(np.float32), x(np.float32)]]).dtype.name


def ix_buffer():
    data = bytearray(range(6))
    a, = np.ix_(memoryview(data)[::-2])
    data[5] = 9
    a[1] = 7
    return a.strides, a.tolist(), list(data)


class Dims(int):
    def __getitem__(self, i):
        return (2, 3)[i]


class LateFailure(int):
    def __getitem__(self, i):
        if i == 65:
            raise ValueError("no more")
        return 1


cases = [
    # Docstring examples, quickstart and coordinate grids for broadcasting.
    "np.mgrid[0:5, 0:5]",
    "np.mgrid[-1:1:5j]",
    "np.mgrid[0:4].shape",
    "np.mgrid[0:4, 0:5].shape",
    "np.mgrid[0:4, 0:5, 0:6].shape",
    "np.ogrid[-1:1:5j]",
    "np.ogrid[0:5, 0:5]",
    "np.ogrid[5:0:-2, 1:2:3j, :2]",
    "np.mgrid[1:0:-0.25, 2:4:3j]",
    "np.mgrid[0:1:0j, :2]",
    "np.ogrid[1:3:1j, 4:1:-1]",
    "np.mgrid[:3, :4][0] + 10 * np.mgrid[:3, :4][1]",
    "np.ogrid[:4, :3][0] * 10 + np.ogrid[:4, :3][1]",
    "np.mgrid[1:3:0]",
    "np.mgrid[3:1, :2]",
    "np.r_[1:4, 0, 4]",
    "np.r_[v, 0, 0, w]",
    "np.r_[-1:1:6j, [0]*3, 5, 6]",
    "np.r_['-1', b, b]",
    "np.r_['0,2', [1,2,3], [4,5,6]]",
    "np.r_['0,2,0', [1,2,3], [4,5,6]]",
    "np.r_['1,2,0', [1,2,3], [4,5,6]]",
    "np.c_[v, w]",
    "np.c_[np.array([[1,2,3]]), 0, 0, np.array([[4,5,6]])]",
    "np.c_[0:1:3j, v, [1, 3, 5]]",
    "np.c_['0,2', [1,2], [3,4]]",
    "np.r_['-1', 1, [2, 3], np.array([4.5])]",
    "np.r_[np.float32(0.1):np.float32(1.1):np.float32(0.2)]",
    "np.r_[2j:4j:3j]",
    "np.c_[[0, 1]:[2, 3]:3j]",
    "np.r_[np.array([1.,2.]):np.array([3.,2.]):4j]",
    "np.r_[0:np.arange(3):3j]",
    "np.r_[1j:3j]",
    "np.r_[0:2+3j]",
    "np.r_[np.array(0j, dtype=np.complex64):np.array(5j, dtype=np.complex64):4j]",
    "np.c_[np.array(0j, dtype=np.complex64):np.array(5j, dtype=np.complex64):4j]",
    "np.r_[np.array(1j):np.array(3j)]",
    "np.r_[0::3j]",
    "np.r_[1:np.array([1,2]):1]",
    "np.r_[[1]:[2]:1]",
    "np.c_[1:3, 1]",
    "np.r_[1, '0']",
    # Indexing guide and quickstart: rows and columns together, boolean
    # selections, a three-way outer sum, and indexing with saved slices.
    "np.ix_([0, 1], [2, 4])",
    "a[np.ix_([0, 1], [2, 4])]",
    "a[np.ix_([True, True], [2, 4])]",
    "a[np.ix_([True, True], [False, False, True, False, True])]",
    "np.arange(12).reshape(4,3)[np.ix_([False, True, False, True], [0, 2])]",
    "np.add.reduce(np.broadcast_arrays(*np.ix_([2, 3, 4, 5], [8, 5, 4], [5, 4, 6, 8, 3])))",
    "np.ix_(np.array([2,0], dtype=np.int32), [], np.array([], dtype=float))",
    "np.ix_([False, False], range(3))",
    "np.ix_()",
    "np.ix_(1)",
    "np.ix_([[0, 1]])",
    "np.s_[2::2]",
    "np.index_exp[2::2]",
    "np.array([0, 1, 2, 3, 4])[np.s_[2::2]]",
    "np.index_exp[1]",
    "np.s_[..., None, ::-1]",
    "np.index_exp[1:, ..., None]",
    "b[np.index_exp[:, 1::2]]",
    "list(np.ndindex(3, 2, 1))",
    "list(np.ndindex((3, 2, 1)))",
    "list(np.ndindex(()))",
    "list(np.ndindex(2, 0, 3))",
    "list(np.ndindex(np.int32(2), 1))",
    "np.ndindex(2, -1)",
    "np.ndindex(1.5)",
    "list(np.ndenumerate(np.array([[1, 2], [3, 4]])))",
    "list(np.ndenumerate([3., 2.]))",
    "list(np.ndenumerate(np.array(7)))",
    "list(np.ndenumerate(np.zeros((2, 0))))",
    "iterate()",
    "np.unravel_index([22, 41, 37], (7,6))",
    "np.unravel_index([31, 41, 13], (7,6), order='F')",
    "np.unravel_index(1621, (6,7,8,9))",
    "np.unravel_index(np.array(5), (2,3), order='F')",
    "np.unravel_index(np.array([5]), (2,3), order='F')",
    "np.array([5])[..., 0]",
    "np.unravel_index(np.argmax(b), b.shape)",
    "np.unravel_index(b[:, ::-1], (3,2), order='f')",
    "np.unravel_index(np.array([], dtype=int), (0,2))",
    "np.unravel_index(0, ())",
    "np.unravel_index(np.array([[0, 1], [2, 3]]).T, (2,3))[0].strides",
    "np.unravel_index(np.array([], dtype=int), (3,4))[0].strides",
    "np.unravel_index(np.array([[0, 6], [7, 1]]).T, (2,3))",
    "np.unravel_index([0,1,2,3,4,5], (-2,-3))",
    "np.unravel_index(np.array([True, False]), (2,3))",
    "np.unravel_index([0], ())",
    "np.unravel_index(6, (2,3))",
    "np.unravel_index([1, -2, 8], (2,3))",
    "np.unravel_index(0, (2,0))",
    "np.unravel_index(0, (2,-1))",
    "np.unravel_index(0, (2,1.5))",
    "np.unravel_index(0, (2,3), order='A')",
    "np.unravel_index(1.0, (2,3))",
    "np.unravel_index([], (2,3))",
    "np.unravel_index(0, (2**32,2**32))",
    "np.ravel_multi_index(arr, (7,6))",
    "np.ravel_multi_index(arr, (7,6), order='F')",
    "np.ravel_multi_index(arr, (4,6), mode='clip')",
    "np.ravel_multi_index(arr, (4,4), mode=('clip','wrap'))",
    "np.ravel_multi_index((3,1,4,1), (6,7,8,9))",
    "np.ravel_multi_index(([-5, 0, 3], -2), (2,3), mode='wrap', order='F')",
    "np.ravel_multi_index(([-5, 0, 3], -2), (2,3), mode='clip')",
    "np.ravel_multi_index(np.ix_([0,2], [1,3]), (3,4))",
    "np.ravel_multi_index(np.unravel_index(b, (2,3), order='F'), (2,3), order='F')",
    "np.ravel_multi_index((), ())",
    "np.ravel_multi_index((np.array([[0, 1], [1, 0]]).T, 1), (2,3)).strides",
    "np.ravel_multi_index((0,)*64, (1,)*64)",
    "np.ravel_multi_index((0,)*65, (1,)*65)",
    "np.ravel_multi_index((-1, 0), (2,3), mode='WRAP')",
    "np.ravel_multi_index((-1, 0), (2,3), mode=1)",
    "np.ravel_multi_index((np.uint64(1), True), (2,3))",
    "np.ravel_multi_index((np.array([], dtype=int), 0), (0,2))",
    "np.ravel_multi_index((1, -1), (2,2))",
    "np.ravel_multi_index((0, 2), (2,2), mode='raise')",
    "np.ravel_multi_index((0, 1), (0,2))",
    "np.ravel_multi_index((0,), (2,2))",
    "np.ravel_multi_index((0, 1), (2,2), mode=('wrap',))",
    "np.ravel_multi_index((0, 1), (2,2), mode='bad')",
    "np.ravel_multi_index((0, 1), (2,2), order='z')",
    "np.ravel_multi_index(([1,2],[0,1,2]), (3,3))",
    "np.ravel_multi_index(([1.], 0), (2,2))",
    "np.ravel_multi_index((0, 0), (2**32,2**32))",
    "np.block([[np.eye(2)*2, np.zeros((2,3))], [np.ones((3,2)), np.eye(3)*3]])",
    "np.block([1, 2, 3])",
    "np.block([v, w, 10])",
    "np.block([A, B])",
    "np.block([[v], [w]])",
    "np.block([[A], [B]])",
    "np.block([np.array(0)])",
    "np.block([np.array([1])])",
    "np.block([[np.array(0)]])",
    "np.block([[np.array([1])]])",
    "np.block([[[1, 2]], [[3, 4.5]]])",
    "np.block([[v, 9], [np.ones((2,4))]])",
    "np.block(7)",
    "np.block(['abc', 'xy'])",
    "copy_block()",
    "np.block([])",
    "np.block([[], []])",
    "np.block([[], [1]])",
    "np.block((v, w))",
    "np.block([[v], [(1,2)]])",
    "np.block([1, [[2]]])",
    "np.block([[[1], 2], 3])",
    "np.block([[1, 2], [3]])",
    "np.block([A, 0])",
    # Length and fill arithmetic in the shared slice path.
    "np.r_[np.float32(0):np.float32(1e-30):np.float32(1e30)]",
    "np.mgrid[np.float32(0):np.float32(1e-30):np.float32(1e30)]",
    "np.ogrid[np.float32(0):np.float32(1e-30):np.float32(-1e30)]",
    "np.r_[0:np.array(3,dtype=np.uint64)]",
    "np.ogrid[:np.array(3,dtype=np.uint64)]",
    "np.mgrid[:np.array(3,dtype=np.uint64)]",
    "np.r_[np.float32(0):np.float32(1e30):np.float32(1e-30)]",
    "np.ogrid[np.float32(0):np.float32(1e30):np.float32(1e-30)]",
    "np.mgrid[np.float32(0):np.float32(1e30):np.float32(1e-30)]",
    "np.r_[0:np.complex64(3)]",
    "np.r_[0:4+1j:np.float32(1)]",
    "np.r_[0:3+3j:np.array(1)]",
    "np.r_[0:1:np.array(.02,dtype=np.float32)].size",
    "np.r_[np.array(2,'u1'):np.array(1,'u1'):100]",
    "np.r_[np.array(False):np.array(True)]",
    "np.r_[np.array([1,2]):]",
    # Both sides of NumPy's switch from recursive concatenation to slicing.
    "np.block([[np.ones(66000,bool),np.ones(66000,np.int8)],[np.full(66000,'x'),np.full(66000,'y')]])[0,0]",
    "mixed_block(66000)",
    "mixed_block(65536)",
    "np.block([b.T]).ravel(order='K').tolist()",
    "np.block([b.T]).strides",
    "np.c_[[1,2]:[3,4]:3j].strides",
    # Clip-mode conversion, signed dimensions, stride products and diagnostics.
    "np.ravel_multi_index((-1,),(3,),mode=np.array(1))",
    "np.ravel_multi_index((0,),(3,),mode=3)",
    "np.ravel_multi_index((-1,),(3,),mode=3)",
    "np.ravel_multi_index(([-1,0,1],),(-2,),mode='wrap')",
    "np.ravel_multi_index(([-1,0,1],),(-2,),mode='clip')",
    "np.unravel_index(np.array([],int),(2**32,2**32,0))",
    "np.ravel_multi_index((np.array([],int),0,0),(0,2**32,2**32))",
    "np.ravel_multi_index((np.array([],int),0,0),(0,2**32,2**32),order='F')",
    "np.unravel_index(np.empty((2,0),int),(2,3))[0].strides",
    "np.unravel_index(np.empty((3,0,2),int),(2,3))[0].strides",
    "np.ravel_multi_index(iter([1,1]),(2,3))",
    # Sequence shapes, buffers, wide dimensions, array steps and coordinate views.
    "np.unravel_index(3,range(2,4))",
    "np.ravel_multi_index((1,1),range(2,4))",
    "np.ix_(memoryview(b'123'))",
    "np.unravel_index(1,(2**63-1,))",
    "np.ravel_multi_index((1,),(2**63-1,))",
    "np.r_[0:3:np.array(1)]",
    "np.r_[0:3:np.array(3j)]",
    "np.r_[1:3:np.array([1,2])]",
    "np.unravel_index(b.T,(2,3))[0].base.shape",
    "np.unravel_index([[]],(2,))",
    "np.ravel_multi_index(([[]],0),(2,3))",
    "np.zeros(range(2,4))",
    "np.unravel_index(0,range(65))",
    "np.empty(range(0,65*2**64,2**64)).shape",
    "np.empty(Dims(4)).shape",
    "np.unravel_index(3,Dims(4),order='F')",
    "np.ravel_multi_index((1,1),Dims(4))",
    "np.empty(LateFailure(4)).shape",
    "np.ix_(memoryview(b'1234').cast('H'))",
    "np.ix_(memoryview(b'123')[::-1])[0].strides",
    "ix_buffer()",
    "np.r_[0:np.complex64(2j)]",
    "np.r_[0:1:np.array([])]",
    "np.c_[b.T,np.ones((3,2),order='F')].strides",
    "np.block([[b.T],[b.T[:,:1]]])",
    "np.array(b.T, dtype=np.dtypes.Int32DType, ndmin=4).strides",
    "(b.T > np.array([0, 1]).flat).strides",
    "flat_overlap(True)",
    "flat_overlap(False)",
    "flat_error((0, ...))",
    "flat_error((None, 0))",
]

for expr in cases:
    try:
        print(expr, "->", repr(show(eval(expr))))
    except Exception as e:
        print(expr, "->", type(e).__name__, repr(str(e)))
