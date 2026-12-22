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

# the number of points for real steps, dense and sparse, in one and two dimensions
for start, stop, step in ((.89, .6, -.01), (.47, .49, .01), (1, 1.3, .1), (0, 1, .1)):
    print(start, stop, step, np.mgrid[start:stop:step].shape, np.ogrid[start:stop:step].shape,
          np.mgrid[start:stop:step, 0:2].shape, [g.shape for g in np.ogrid[start:stop:step, 0:2]])
