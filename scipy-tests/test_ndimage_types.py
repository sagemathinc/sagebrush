"""Filters whose steps are done in the input's type, NaNs in rank filters, and masks that are not booleans."""
import warnings

import numpy as np
from scipy import ndimage as nd
from scipy import signal

warnings.simplefilter("ignore")


def show(name, f):
    try:
        r = f()
        print(name, r.dtype, r.tolist())
    except Exception as e:
        print(name, type(e).__name__)


small = np.uint8([0, 1, 2])
large = np.uint8([0, 254, 255, 3])
for name, a in (("small", small), ("large", large), ("int8", np.int8([0, 126, 127, -128])),
                ("bool", np.array([0, 1, 1, 0], bool)), ("int64", np.array([0, 1, 2])),
                ("int32", np.int32([5, 2**31 - 1, 2**31 - 1, -2**31])), ("float32", np.float32([0, .1, .2, .7])),
                ("nan", np.array([1., np.nan, 2, 0, 3]))):
    for s in ([0, 1, 0], [1, 1, 1], [1.5, .5, 0], [0, -1.5, .7]):
        for f in (nd.grey_erosion, nd.grey_dilation):
            show(f"{f.__name__} {name} {s}", lambda: f(a, structure=s))
            show(f"{f.__name__} {name} {s} to float", lambda: f(a, structure=s, output=float))
image = np.uint8([[3, 1, 250], [0, 5, 4]])
for f in (nd.grey_opening, nd.grey_closing, nd.morphological_gradient, nd.white_tophat, nd.black_tophat):
    show(f.__name__, lambda: f(image, structure=np.ones((3, 3))))

flags = np.array([[0, 1], [0, 0], [1, 0]], bool)
wide = np.array([[0, 1, 0, 1], [0, 0, 1, 1], [1, 0, 1, 0]], bool)
for f in (nd.sobel, nd.prewitt):
    for axis in (0, 1):
        show(f"{f.__name__} {axis}", lambda: f(flags, axis))
        show(f"{f.__name__} {axis} wide", lambda: f(wide, axis))
        show(f"{f.__name__} {axis} output", lambda: f(wide * 3, axis, output=bool))
show("gaussian second derivative of booleans", lambda: nd.gaussian_filter(wide, .3, order=2))

for a in ([1, 5, 2], np.array([[1, 5], [2, 3]]), np.float32([1, 5, 2])):
    a = np.asarray(a)
    fp = [1, 1, 0] if a.ndim == 1 else [[1, 0, 1], [1, 1, 0]]
    for c in (1.5, 2.5, 9.1, -1.5):
        for f in (nd.minimum_filter, nd.maximum_filter, nd.median_filter):
            show(f"{f.__name__} {a.dtype} {a.ndim} {c}",
                 lambda: f(a, footprint=fp, mode="constant", cval=c, output=a.dtype if a.dtype == np.float32 else float))

one = np.array([1., np.nan, 2, 0, 3])
two = np.array([[1., np.nan, 2, 0, 3], [4, 5, np.nan, 6, 1], [np.nan, 0, 2, 8, np.nan]])
for f in (nd.minimum_filter, nd.maximum_filter):
    show(f"{f.__name__} nan", lambda: f(one, footprint=[1, 0, 1]))
    show(f"{f.__name__} nan 2", lambda: f(two, footprint=[[1, 0, 1], [0, 1, 1]]))
for size in (3, (1, 3), (3, 1)):
    show(f"median nan {size}", lambda: nd.median_filter(two, size=size))
    show(f"rank nan {size}", lambda: nd.rank_filter(two, 1, size=size))
    show(f"medfilt nan {size}", lambda: signal.medfilt(two, size))
    show(f"medfilt float32 nan {size}", lambda: signal.medfilt(two.astype(np.float32), size))
show("medfilt row", lambda: signal.medfilt([[1., np.nan, 2.]], (1, 3)))
show("medfilt cube", lambda: signal.medfilt(np.stack([two, two[::-1]]), 3))

for mask in ([1, 1, .5, 1], [1, .5, .5, 1], [1, 256, 1, 1], [1, 1, 0, 1]):
    for n in (1, 2, 3, -1):
        for brute in (False, True):
            show(f"dilation {mask} {n} {brute}",
                 lambda: nd.binary_dilation([1, 0, 0, 0], iterations=n, mask=mask, brute_force=brute))
            show(f"erosion {mask} {n} {brute}",
                 lambda: nd.binary_erosion([1, 1, 1, 1], iterations=n, mask=mask, brute_force=brute))

# (heights of any sign and size, a NaN height, uint64)
for d in (np.uint8, np.int8, np.uint16, np.int32, np.uint32, np.int64, np.uint64, np.float32, float):
    for s in ([0, -1, 0], [0, 0, -3], [0, 2, 1], [2.7, 0, -2.7], [0, 100, 0]):
        for f in (nd.grey_erosion, nd.grey_dilation):
            if d is np.uint64 and f is nd.grey_erosion and s[0]:
                continue  # (its first candidate is a negative double: undefined as uint64)
            show(f"{f.__name__} {d.__name__} {s}", lambda: f(np.array([1, 2, 3, 9, 7], d), structure=s))
for a in ([5., 7, 1, 4], [5., 7, 1, np.nan], [np.inf, 1, -np.inf, 3]):
    for s in ([0, np.nan, 0], [np.nan, 0, 0], [0, 0, np.nan], [0, np.inf, 0], [0, -np.inf, 0]):
        for d in (float, np.float32):
            for f in (nd.grey_erosion, nd.grey_dilation):
                show(f"{f.__name__} {a} {s} {d.__name__}", lambda: f(np.array(a, d), structure=s))
for c in (0, 1, 2.5, 200.9):
    for f in (nd.minimum_filter, nd.maximum_filter):
        show(f"{f.__name__} bool {c}", lambda: f(np.array([False, True]), footprint=[1, 1, 0], mode="constant", cval=c, output=float))
# (a border value the type can't hold leaves the points that don't touch the border alone; without a constant border it is unused)
for d in (np.uint8, np.uint16, np.uint32, np.uint64, bool):
    for s in ([0, 1, 0], [0, -1, 0], [2, 0, 1]):
        for f in (nd.grey_erosion, nd.grey_dilation):
            a = np.array([10, 3, 255, 0, 10] if d is not np.uint64 else [10, 3, 255, 4, 10], d)
            if d is np.uint64 and f is nd.grey_erosion and s[0]:
                continue
            for c in (-1, 1e10, np.nan):
                if d is not np.uint64:
                    show(f"{f.__name__} {d.__name__} {s} {c} inner", lambda: f(a, structure=s, mode="constant", cval=c)[1:-1])
                show(f"{f.__name__} {d.__name__} {s} {c} reflect", lambda: f(a, structure=s, cval=c))
