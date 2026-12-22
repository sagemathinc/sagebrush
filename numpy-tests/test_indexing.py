import sys
sys.tracebacklimit = 0
import numpy as np
a = np.arange(24).reshape(4, 6)
print(repr(a[1]), repr(a[-1]), repr(a[1, 2]), repr(a[1][2]), repr(a[:, 0]), repr(a[1:3]), repr(a[::2, ::3]), repr(a[::-1, -2:]))
print(repr(a[..., 1]), repr(a[None, 0, :2]), repr(a[:, None].shape), repr(a[1:2, 3:4]), repr(a[2:2]))
print(repr(a[[0, 2]]), repr(a[[0, 2], [1, 3]]), repr(a[[[0], [3]], [0, 5]]), repr(a[:, [0, -1]]), repr(a[1, [0, 1, 2]]))
print(repr(a[a % 5 == 0]), repr(a[a[:, 0] > 5]), repr(a[np.array([True, False, True, False])]))
print(repr(a[np.arange(4), np.arange(4)]), repr(a[[1, 2]][:, [3, 4]]), repr(a[1:, [0, 2]]))
b = np.arange(10)
b[2:5] = 0; print(repr(b))
b[b > 6] = -1; print(repr(b))
b[[0, 1]] = [100, 200]; print(repr(b))
b[::2] += 1; print(repr(b))
c = np.zeros((3, 4))
c[1] = 1; c[:, 2] = np.arange(3); c[0, 0] = 9.5; c[2, [0, 1]] = [7, 8]
print(repr(c))
v = a[1:3, 1:4]; v[0, 0] = 999; print(repr(a[1]))
d = np.arange(27).reshape(3, 3, 3)
print(repr(d[1, ..., 2]), repr(d[:, 1, :]), repr(d[[0, 2], :, [1, 1]]), repr(d[0, [0, 2]]), repr(d[..., ::-1][0]))
print(repr(d[[0, 1], [1, 2]]), repr(d[:, [0, 1], [1, 2]]), repr(d[[0, 1], :, [1, 2]].shape))
e = np.arange(5.0)
print(repr(e[np.array([4, 0])]), repr(e[[-1, -2]]), repr(e[np.array([], dtype=int)]), type(e[0]).__name__, repr(e[2]))
for x in np.arange(3):
    print(repr(x), end=" ")
print()
print(repr(np.arange(6).reshape(2, 3)[np.array([[True, False, True], [False, True, False]])]))
try:
    a[10]
except IndexError as err:
    print("IndexError:", err)
try:
    a[1, 2, 3]
except IndexError as err:
    print("IndexError:", err)


# Non-array sequences in an advanced index, including the quickstart example.
def show_index(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__, str(e))


class Columns:
    def __len__(self):
        return 2

    def __getitem__(self, i):
        return (2, 0)[i]


data = np.sin(np.arange(20)).reshape(5, 4)
ind = data.argmax(axis=0)
show_index(lambda: data[ind, range(data.shape[1])])
a = np.arange(12).reshape(3, 4)
for key in (range(2), range(0), range(2, -1, -1), range(-1, -4, -1),
            (slice(None, None, -1), None, range(3, -1, -2)), (None, range(0), slice(1, 3)),
            (np.array([[2], [0]]), range(3)), (range(1), [3, 1]), (range(2), (2, 0)),
            ([True, False, True], range(2)), (True, range(2)), (False, range(0)),
            (range(2), Columns()), (range(2), bytearray([2, 0])), (range(2), memoryview(b'\x02\x00')),
            range(-4, 1), (slice(None), range(3, 6)), (range(2), range(3)),
            range(2**53 + 1, 2**53 + 2), range(2**64 - 1, 2**64)):
    show_index(lambda: a[key])
cube = np.arange(24).reshape(3, 2, 4)
show_index(lambda: cube[:, range(2), ..., range(2)])
show_index(lambda: cube[range(2), :, None, range(3, 1, -1)])
show_index(lambda: (a % 2 == 0)[range(2), ::2])
show_index(lambda: a[range(2)].base is None)


def put(key, value):
    b = a.copy()
    b[key] = value
    return b


def put_maxima():
    b = data.copy()
    b[ind, range(data.shape[1])] = [-1, -2, -3, -4]
    return b


show_index(put_maxima)
show_index(lambda: put(range(2, -1, -2), 42))
show_index(lambda: put((range(0), slice(None)), 42))
show_index(lambda: put((range(2), Columns()), [40, 41]))
show_index(lambda: put((slice(None), range(-5, -3)), 42))


class Mask:
    def __init__(self, value):
        self.value = value

    def __array__(self, dtype=None, copy=None):
        return np.array(self.value)


# A converted boolean scalar inserts an axis without consuming one.
show_index(lambda: a[Mask(True), range(2)])
show_index(lambda: put((Mask(True), range(2)), 99))
show_index(lambda: a[Mask(False), range(0)].shape)
show_index(lambda: a[Mask(False), range(2)])
for rows in ([bytearray([0, 1]), bytearray([2, 3])],
             [memoryview(b'\x00\x01'), memoryview(b'\x02\x03')],
             [Columns(), Columns()]):
    show_index(lambda: a[range(2), rows])
    show_index(lambda: put((range(2), rows), 99))


# Inside a mask each scalar object supplies its own truth value.
mask = [Mask(True), Mask(False), Mask(True)]
show_index(lambda: a[mask, range(1)])
show_index(lambda: put((mask, range(1)), 99))


# Assignment checks the converted mask and the result shape before
# bounding the range. A zero-width ellipsis still separates indices.
show_index(lambda: put(Mask(a % 2 == 0), [[1, 2, 3, 4, 5, 6]]))
show_index(lambda: put((Mask(1), 0), [2]))
show_index(lambda: put(range(4, 6), [1, 2, 3]))
show_index(lambda: put((range(4, 6), [False]), 1))


def put_separated():
    b = cube.copy()
    b[:, range(2), ..., range(2)] = [[1, 2, 3], [4, 5, 6]]
    return b


show_index(put_separated)
