"""Compare grid values, shapes, promotion and errors with NumPy 2.5.1."""
import sys
import numpy as np

sys.tracebacklimit = 0


def show(a):
    print(a.dtype, a.shape, a.strides, a.tolist())


for grid in (np.mgrid, np.ogrid):
    for key in (
        slice(4), slice(2, 8, 2), slice(5, -2, -2), slice(None, -4, -1),
        slice(2.0, 5), slice(0, 3.0), slice(1, 0, -0.25),
        slice(0, 0.07, 0.01), slice(-1, -0.5, 0.1),
        slice(0, 1, 5j), slice(0, 1, 2.5j), slice(0, 1, 2.9j), slice(2, -1, -3j),
        slice(-1, 0.1, 4j), slice(1, 2, np.complex64(4j)),
        slice(0, 1, 3 + 4j), slice(2, 6, 1j), slice(0, 1, 0j),
        slice(np.float32(0.1), np.float32(1.1), np.float32(0.2)),
        slice(np.float32(1), np.float32(3), 3j),
        slice(0, 2 + 3j, 1), slice(0, 2 + 3j, 3j),
        slice(3, 0), slice(2, 2), slice(3, None), slice(None),
        (), (slice(3),), (slice(2), slice(3)),
        (slice(2), slice(1, 3.0)), (slice(0.5, 2), slice(4, 0, -2)),
        (slice(-1, -0.5, 0.1), slice(1)), (slice(0, 0.07, 0.01), slice(1)),
        (slice(0, 1, 2.5j), slice(2, -1, -1), slice(1, 2, 3j)),
        (slice(2), slice(1, 3), slice(3, 0, -2)),
        (slice(2), slice(1, 1), slice(3)), (slice(3, 0), slice(2)),
        (slice(2), slice(0, 1, 0j)), (slice(1, 3, 1j), slice(2)),
        3, None, "a", (slice(2), 3), (slice(None), slice(2)),
        slice(0, 1, 0), slice(0, 1, 0.0), (slice(2), slice(0, 1, 0)),
    ):
        print("ogrid" if grid is np.ogrid else "mgrid", key)
        try:
            result = grid[key]
            # numpy#12715. Both forms reach exactly .07 on NumPy 2.5.1.
            if key == slice(0, .07, .01) or key == (slice(0, .07, .01), slice(1)):
                count = 7 if sys.implementation.name == "pyjs" else 8
                axis = result if isinstance(key, slice) else result[0][:, 0]
                assert axis.dtype == np.float64 and axis.tolist() == [i * .01 for i in range(count)]
                if not isinstance(key, slice):
                    assert result[0].shape == (count, 1) and np.all(result[1] == 0)
                print("checked exclusive stop")
                continue
            print(type(result).__name__)
            if isinstance(result, tuple):
                for axis in result:
                    show(axis)
            else:
                show(result)
        except Exception as e:
            print(type(e).__name__)

try:
    y, x = np.ogrid[0:3, 0:4]
    print(y.shape, x.shape, (x + y).sum())
    show(np.mgrid[0:2, 1:4])
    show(np.mgrid[0:1:5j])
except Exception as e:
    print(type(e).__name__, str(e))
