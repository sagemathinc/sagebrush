# SciPy 1.18.1 and NumPy 2.5.1, also pinned by test/scipy-ndimage.test.ts.
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy import ndimage as nd


def show(name, f):
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, type(e).__name__, str(e))


a = np.array([[1, 5, 9, 2], [0, 4, 1, 3], [9, 8, 1, 0]], dtype=np.int16)
modes = ("reflect", "constant", "nearest", "mirror", "wrap", "grid-mirror", "grid-constant", "grid-wrap")
foot = [[0, 1, 1], [1, 0, 1]]
for mode in modes:
    show(mode, lambda: nd.correlate1d(a, [2, 1, -1, 3], axis=0, mode=mode, cval=7, origin=-1))
    show(mode, lambda: nd.convolve(a, foot, mode=mode, cval=3.5, output=float))
    show(mode, lambda: nd.median_filter(a, footprint=foot, mode=mode, origin=(-1, 1), cval=3))
    show(mode, lambda: nd.gaussian_filter(a, (1, .7), order=(0, 1), mode=mode, radius=(2, 1), cval=2))
    show(mode, lambda: nd.uniform_filter1d(a, 6, mode=mode, origin=1, output=np.float32))
    show(mode, lambda: nd.grey_dilation(a, structure=foot, mode=mode, cval=7))
for f in (nd.prewitt, nd.sobel, nd.laplace, nd.uniform_filter):
    show(f.__name__, lambda: f(a, mode=("mirror", "wrap")))
for f in (nd.gaussian_laplace, nd.gaussian_gradient_magnitude):
    show(f.__name__, lambda: f(a, 1.2, output=float, truncate=2))
for f in (nd.minimum_filter, nd.maximum_filter, nd.grey_opening, nd.grey_closing,
          nd.morphological_gradient, nd.white_tophat, nd.black_tophat):
    show(f.__name__, lambda: f(a, footprint=foot, mode="nearest"))
show("convolve1d", lambda: nd.convolve1d(a, [-1, 2], origin=-1))
show("correlate", lambda: nd.correlate(a, [2., .5], axes=(0,)))
show("derivative", lambda: nd.gaussian_filter1d(a, .9, order=3, output=float))
show("min", lambda: nd.minimum_filter1d(a, 4, mode="constant", cval=-1))
show("max", lambda: nd.maximum_filter1d(a, 2, origin=-1))
show("rank", lambda: nd.rank_filter(a, -2, size=(2, 3)))
show("percentile", lambda: nd.percentile_filter(a, -20, size=3, axes=(1,)))
show("generic", lambda: nd.generic_filter(a, np.mean, footprint=foot, output=float))


def difference(x, y, scale):
    y[:] = (x[1:] - x[:-1]) * scale


show("lines", lambda: nd.generic_filter1d(a, difference, 2, axis=0, extra_arguments=(2,)))
s = nd.generate_binary_structure(2, 1)
show("iterate", lambda: nd.iterate_structure(s, 2, [-1, 0]))
b = a > 2
for f in (nd.binary_erosion, nd.binary_dilation, nd.binary_opening, nd.binary_closing):
    show(f.__name__, lambda: f(b, structure=foot, mask=a != 5, border_value=1))
show("propagate", lambda: nd.binary_propagation(a == 8, mask=b))
show("fill", lambda: nd.binary_fill_holes([[1, 1, 1], [1, 0, 1], [1, 1, 1]]))
show("match", lambda: nd.binary_hit_or_miss(b, structure1=[[1, 1]]))
for f in (nd.distance_transform_bf, nd.distance_transform_edt):
    show(f.__name__, lambda: f(b, sampling=(.5, 2), return_indices=True))
for metric in ("taxicab", "chessboard"):
    for f in (nd.distance_transform_bf, nd.distance_transform_cdt):
        show(f.__name__, lambda: f(b, metric, return_indices=True))
lab = np.empty_like(a)
print(nd.label(b, output=lab), repr(lab))
show("8-connected", lambda: nd.label(b, np.ones((3, 3))))
show("objects", lambda: nd.find_objects(lab, 4))
for f in (nd.sum, nd.sum_labels, nd.mean, nd.variance, nd.standard_deviation, nd.minimum,
          nd.maximum, nd.minimum_position, nd.maximum_position, nd.extrema, nd.center_of_mass):
    # Give every pixel a distinct intensity for multi-label positions.
    data = a * a.size + np.arange(a.size).reshape(a.shape) if f in (nd.extrema, nd.minimum_position, nd.maximum_position) else a
    show(f.__name__, lambda: f(data, lab, [2, 1, 0]))
    show(f.__name__, lambda: f(a, lab, 1))
show("histogram", lambda: nd.histogram(a, 0, 10, 5, lab, [1, 2, 4]))
show("positions", lambda: nd.labeled_comprehension(a, lab, [2, 1, 7], lambda x, p: p.sum(), int, -1, True))
show("watershed", lambda: nd.watershed_ift(a.astype(np.uint8), np.where(a == 0, -1, a == 5).astype(np.int32)))

points = [[-4.25, -.5, 0, 1.3, 2.5, 4], [.5, 1, 3, 1.25, 2, 3.1]]
for mode in modes:
    for order in range(6):
        show((mode, order), lambda: nd.map_coordinates(a, points, order=order, mode=mode, output=float, cval=2))
    show(mode, lambda: nd.shift(a, (.5, -1), order=1, mode=mode, cval=-1))
for order in range(2, 6):
    show(order, lambda: nd.spline_filter(a, order))
    show(order, lambda: nd.spline_filter1d(a, order, 0, mode="grid-wrap"))
show("mapping", lambda: nd.geometric_transform(a, lambda p: (p[0] / 2, p[1] * 2), (4, 2), order=1))
show("affine", lambda: nd.affine_transform(a, [[1, .5, 0], [0, 1, -.5]], output_shape=(2, 3)))
show("zoom", lambda: nd.zoom(a, (1.5, .5), order=3))
show("grid", lambda: nd.zoom(a, (2, 1), order=1, grid_mode=True, mode="grid-constant"))
show("rotate", lambda: nd.rotate(a, 30, reshape=False, output=float))
show("planes", lambda: nd.rotate(np.stack([a, a+1]), 90, axes=(2, 1), order=0))
show("round", lambda: nd.shift(np.array([-3, -2, 1, 2], dtype=np.int8), .5, order=1, cval=300))
show("prefilter", lambda: nd.shift(a, .25, prefilter=False, output=float))
for f in (nd.fourier_gaussian, nd.fourier_uniform, nd.fourier_ellipsoid, nd.fourier_shift):
    show(f.__name__, lambda: f(a + 1j, (.75, 1.5)))
    show(f.__name__, lambda: f(a, 1.25, n=6))

# Reversed axes, in-place output, a sparse label set and a tie in the EDT.
vol = np.arange(24).reshape(2, 3, 4)
show("axes", lambda: nd.convolve(vol, [[1, 2, 3], [4, 5, 6]], axes=(2, 0)))
show("origin", lambda: nd.correlate1d(a, [1, 2], origin=1))
show("origin", lambda: nd.convolve(a, [[1, 2]], origin=(0, 1)))
x = a.copy()
print(nd.uniform_filter(x, (2, 3), output=x) is x, repr(x))
show("absent", lambda: nd.sum_labels(a, lab, [2, 1, 99, 2]))
show("edt", lambda: nd.distance_transform_edt([0, 1, 0], return_indices=True))
show("cdt", lambda: nd.distance_transform_cdt([0, 1, 0], return_indices=True))
show("bf", lambda: nd.distance_transform_bf([0, 1, 0], return_indices=True))
show("complex", lambda: nd.correlate1d([1+2j, 2-1j], [1j, 1, 2]))
show("comprehension", lambda: nd.labeled_comprehension(a, None, None, lambda x: x.shape, object, None))
u = np.array([[5, 3, 7], [9, 7, 3], [5, 1, 5]], np.uint8)
show("gradient", lambda: nd.gaussian_gradient_magnitude(u, 1, output=float, axes=(1,)))
show("bool", lambda: nd.uniform_filter1d(u, 3, output=bool, mode="constant", cval=-4.5))
for order in (0, 1, 3):
    show("unsigned", lambda: nd.shift(u, 1.5, order=order, mode="grid-constant", cval=-3))

# Probe both ends of the same line under every extension rule. The
# multi-axis cases above also exercise per-axis modes and non-flat kernels.
line = np.array([1, 9, 2, 4, 0])
for mode in modes:
    print("boundary", mode)
    for f, args in (
        (nd.correlate1d, ([2, 1, -3],)), (nd.correlate, ([2, 1, -3],)),
        (nd.convolve1d, ([2, 1, -3],)), (nd.convolve, ([2, 1, -3],)),
        (nd.gaussian_filter1d, (1,)), (nd.gaussian_filter, (1,)),
        (nd.uniform_filter1d, (3,)), (nd.uniform_filter, (3,)),
        (nd.minimum_filter1d, (3,)), (nd.maximum_filter1d, (3,)),
        (nd.minimum_filter, (3,)), (nd.maximum_filter, (3,)),
        (nd.median_filter, (3,)), (nd.rank_filter, (1, 3)), (nd.percentile_filter, (60, 3)),
        (nd.generic_filter, (np.mean, 3)), (nd.generic_filter1d, (lambda x, y: difference(x, y, 2), 2)),
        (nd.sobel, ()), (nd.prewitt, ()), (nd.laplace, ()),
        (nd.gaussian_laplace, (1,)), (nd.gaussian_gradient_magnitude, (1,)),
        (nd.grey_erosion, (3,)), (nd.grey_dilation, (3,)), (nd.grey_opening, (3,)),
        (nd.grey_closing, (3,)), (nd.white_tophat, (3,)), (nd.black_tophat, (3,)),
        (nd.morphological_gradient, (3,)),
        (nd.geometric_transform, (lambda p: (p[0] - .5,),)),
        (nd.affine_transform, ([[1]], -.5)), (nd.shift, (.5,)), (nd.zoom, (1.4,)),
    ):
        show(f.__name__, lambda: f(line, *args, mode=mode, cval=6, output=float))
    show("rotate", lambda: nd.rotate(a, 30, reshape=False, mode=mode, cval=6))
    show("spline", lambda: nd.spline_filter(line, mode=mode))
    show("spline1d", lambda: nd.spline_filter1d(line, mode=mode))

show("reversed", lambda: nd.grey_dilation(vol % 7, footprint=[[0, 1, 0], [1, 1, 1]], axes=(2, 0)))
show("rank modes", lambda: nd.median_filter(a, 3, mode=("constant", "wrap")))
show("sparse labels", lambda: nd.variance([1., 2., 3., 4.], [-2, 1, -2, 10**9], [10**9, -2, 1]))

# Boundary ties, dtype conversions and validation (SciPy 1.18.1, AVX2).
a = np.array([1, 2, 3])
b = np.array([[0, 1], [2, 3]])
x = np.array([0, 10, 20], np.uint8)
show("byte gaussian", lambda: nd.gaussian_gradient_magnitude(x, 1))
show("byte sobel", lambda: nd.generic_gradient_magnitude(x, nd.sobel))
show("negative mirror", lambda: nd.shift(a, 1.5, order=0, mode="mirror"))
show("diagonal rotate", lambda: nd.rotate(b, 45, order=0, reshape=False, mode="nearest"))
show("complex grid", lambda: nd.zoom([0j, 3j], 2, order=1, grid_mode=True))
show("zero scale", lambda: nd.affine_transform([1, 2], [0], order=0))
show("integer metric", lambda: nd.distance_transform_cdt(b, np.ones((3, 3), int)))
show("list metric", lambda: nd.distance_transform_cdt(b, [[1]*3]*3, return_indices=True))
show("rank endpoint", lambda: nd.rank_filter(b, 0, 3, mode=("wrap", "reflect")))
show("percentile endpoint", lambda: nd.percentile_filter(b, 100, 3, mode=("wrap", "reflect")))

# Endpoint modes follow the requested axes, even when the footprint stays in image order.
image = np.arange(9).reshape(3, 3)
for axes in (None, (0, 1), (1, 0)):
    kw = dict(size=3, axes=axes, mode=("wrap", "reflect"))
    show(("percentile 95", axes), lambda: nd.percentile_filter(image, 95, **kw).tolist())
    show(("rank 0", axes), lambda: nd.rank_filter(image, 0, **kw).tolist())
    show(("rank -1", axes), lambda: nd.rank_filter(image, -1, **kw).tolist())
    show(("median", axes), lambda: nd.median_filter(image, **kw))
    if axes == (1, 0):
        show("reversed minimum", lambda: nd.minimum_filter(image, **kw).tolist())
        show("reversed maximum", lambda: nd.maximum_filter(image, **kw).tolist())
for axes in ((2, 1), (1, 2), (2, 0)):
    kw = dict(size=(3, 2), axes=axes, mode=("wrap", "nearest"), origin=(0, -1))
    show(("rank 0", axes), lambda: nd.rank_filter(vol, 0, **kw).tolist())
    show(("percentile 100", axes), lambda: nd.percentile_filter(vol, 100, **kw).tolist())
show("full permutation", lambda: nd.percentile_filter(vol, -100, (3, 2, 1), axes=(2, 0, 1),
                                                      origin=(1, -1, 0), mode=("mirror", "wrap", "nearest")).tolist())
show("singleton origin", lambda: nd.rank_filter(vol, 0, (1, 2), axes=(2, 1), origin=(0, -1)))
show("masked endpoint", lambda: nd.percentile_filter(vol, -1, footprint=[[1, 0], [1, 1], [0, 1]],
                                                     axes=(2, 1), origin=(0, -1), mode="wrap").tolist())
show("masked modes", lambda: nd.rank_filter(image, 0, footprint=[[1, 0], [1, 1]],
                                           axes=(1, 0), mode=("wrap", "reflect")))
show("empty footprint", lambda: nd.rank_filter(image, 0, footprint=[[0, 0], [0, 0]]))

show("nested minimum", lambda: nd.minimum(a, a, [[1, 2]]))
show("scalar maximum", lambda: nd.maximum(a, a, np.array(1)))
show("nested extrema", lambda: nd.extrema(a, a, [[1, 2]]))
show("callback order", lambda: nd.labeled_comprehension([0, 1, 2, 3], [2, 2, 1, 1], [1, 2], lambda v: v[0], int, 0))
show("callback positions", lambda: nd.labeled_comprehension(a, [2, 1, 1], [2, 1], lambda v, p: p[0], int, 0, True))
show("nan minimum", lambda: nd.minimum([1., np.nan], [1, 1], [1]))
show("nan extrema", lambda: nd.extrema([1., np.nan], [1, 1], [1]))
for f in (nd.maximum_filter1d, nd.minimum_filter1d, nd.median_filter):
    show("nan " + f.__name__, lambda: f([1., np.nan, 2.], 3))
show("nonzero structure", lambda: nd.label([1, 0, 1], [1, 1, 2]))
show("bool labels", lambda: nd.label([1, 0, 1], output=bool))
dest = np.empty(3, bool)
show("bool destination", lambda: (nd.label([1, 0, 1], output=dest), dest))
show("short mapping", lambda: nd.geometric_transform(b, lambda p: (1,), order=1))
show("list callback", lambda: nd.generic_filter(a, lambda v: [1], 3))
show("complex callback", lambda: nd.generic_filter(a, lambda v: 1j, 3))
show("complex padding", lambda: nd.correlate([1, 2], [1, 1], mode="constant", cval=1j))
show("complex weights", lambda: nd.correlate([1, 2], [1j, 1], mode="constant", cval=1j))
show("complex correlation output", lambda: nd.correlate([1, 2], [1, 1], output=complex))
show("complex shift output", lambda: nd.shift(a, 1, order=0, output=complex))
show("identity zoom", lambda: nd.zoom(a, 1, order=8))
show("identity gaussian", lambda: nd.gaussian_filter(a, 0, order=[1, 2]))
show("identity uniform", lambda: nd.uniform_filter(a, 1, origin=[1, 2]))
show("zero size", lambda: nd.maximum_filter(a, size=0))
show("fractional radius", lambda: nd.gaussian_filter1d(a, 1, radius=1.5))
show("empty callback", lambda: nd.labeled_comprehension(a, a, [], np.sum, int, 0))
show("empty histogram", lambda: nd.histogram(a, 0, 3, 3, a, []))
show("empty labels", lambda: nd.sum_labels([], [], [1, 2]))
labels = [[1, 1], [2, 2]]
show("broadcast position", lambda: nd.minimum_position([1, 2], labels, [1, 2]))
show("broadcast callback", lambda: nd.labeled_comprehension([1, 2], labels, [1, 2], lambda v, p: p.sum(), int, 0, True))
show("fractional index", lambda: nd.sum_labels([1, 2], [1, 2], [1.5]))
show("scalar index", lambda: nd.mean(a, a, np.array(1)))
show("fourier dtype", lambda: nd.fourier_gaussian([1, 2], 1, output=np.dtype("float32")))
show("fourier string", lambda: nd.fourier_gaussian([1, 2], 1, output="float32"))
show("zero fourier length", lambda: nd.fourier_uniform([1, 2], 1, n=0))
show("signed byte sobel", lambda: nd.generic_gradient_magnitude(x.astype(np.int8), nd.sobel))
show("negative mirror knots", lambda: nd.map_coordinates(a, [[-5.5, -2.5, -1.5, -.5, 2.5]], order=0, mode="mirror"))
show("full zero matrix", lambda: nd.affine_transform(a, [[0]], order=0))
show("short metric", lambda: nd.distance_transform_cdt(b, np.ones((3, 3), np.int16), return_indices=True))
show("sparse index", lambda: nd.sum_labels(a, [1, 3, 9], [1.5, 3.5]))
show("nan rank", lambda: nd.rank_filter([2., 3., np.nan, 7., 1., 0.], 2, 5, mode="wrap"))
for length, dtype in ((19, np.int8), (323, np.int64)):
    values = np.arange(length)
    groups = ((values * 13 + values * values + 3) % 7).astype(dtype)
    show("partition order", lambda: nd.labeled_comprehension(values, groups, [1, 2, 3], lambda v: v[0], int, -1))
values = np.arange(300)
groups = np.ones(300, int)
groups[100:110] = 2
show("uneven sums", lambda: nd.labeled_comprehension(values, groups, [1, 2], np.sum, int, 0))
show("uneven order", lambda: nd.labeled_comprehension(values, groups, [1, 2], lambda v: v[0], int, 0))
show("rotation center", lambda: nd.rotate(np.arange(16).reshape(4, 4), -45, reshape=False, order=0, mode="nearest"))
show("mapping tail", lambda: nd.geometric_transform(b, lambda p: (1, 0, 1), order=0))
show("scalar extrema", lambda: nd.extrema(a, a, np.array(1)))
show("plain float type", lambda: nd.fourier_gaussian(a, 1, output=float))

# Converged binary morphology. The center is only diagonally connected
# to the border, and the propagation marker is frozen outside the mask.
import time

path = np.eye(5, dtype=bool)
marker = np.zeros_like(path)
marker[0, 0] = True
for connectivity in (1, 2):
    structure = nd.generate_binary_structure(2, connectivity)
    show(("holes", connectivity), lambda: nd.binary_fill_holes(~path, structure).astype(int).tolist())
    show(("propagate", connectivity), lambda: nd.binary_propagation(
        marker, structure, mask=path & ~marker).astype(int).tolist())

line = np.array([[0, 1, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], dtype=np.int16)
show("directed in-place", lambda: (nd.binary_propagation(
    line, [1, 1], origin=-1, axes=(1,), output=line) is line, line.tolist()))
dest = np.empty_like(line).T
show("holes output", lambda: (nd.binary_fill_holes(
    line.T, [1, 1], axes=(0,), origin=-1, output=dest), dest.tolist()))
show("border and barrier", lambda: nd.binary_propagation(
    [0] * 7, [1, 1], origin=-1, mask=[1, 1, 1, 0, 1, 1, 1], border_value=-1).tolist())
show("wide structure", lambda: nd.binary_propagation(
    [[1, 0], [0, 0], [0, 0]], [1, 1, 0], axes=(1,), origin=-1,
    mask=[[1, 1], [1, 0], [0, 0]]).tolist())
show("empty", lambda: nd.binary_fill_holes(np.zeros((2, 0))).shape)
show("scalar", lambda: nd.binary_propagation(np.array(True)).item())
for brute in (False, True):
    show(("numeric mask", brute), lambda: nd.binary_dilation(
        [1, 0, 0, 0, 0], iterations=0, mask=[1, .5, 1, .5, 1], brute_force=brute).tolist())
    show(("float erosion", brute), lambda: nd.binary_erosion(
        [0, 1, 1, 1, 1], iterations=-2, mask=[1, 1, 0, 1, 1], output=np.empty(5),
        border_value=1, brute_force=brute).tolist())


def checksum(x):
    return int(x.sum()), int((x.ravel() * np.arange(x.size)).sum())


# A single 4-connected path, with the connectors alternating ends.
snake = np.zeros((96, 96), dtype=bool)
snake[1::2, 1:-1] = True
snake[2::4, -2] = True
snake[4::4, 1] = True
start = np.zeros_like(snake)
start[1, 1] = True
show("snake propagation", lambda: checksum(nd.binary_propagation(start, mask=snake)))
show("snake dilation", lambda: checksum(nd.binary_dilation(start, iterations=0, mask=snake)))
show("snake erosion", lambda: checksum(nd.binary_erosion(~start, iterations=-2, mask=snake, border_value=1)))
show("snake holes", lambda: checksum(nd.binary_fill_holes(~snake)))


image = np.random.default_rng(129).random((512, 512)) < .4
start = np.zeros_like(image)
start[:, 0] = ~image[:, 0]


def fastest(f, repeats=3):
    times = []
    for _ in range(repeats):
        t = time.perf_counter()
        result = f()
        times.append(time.perf_counter() - t)
    return result, min(times)


# A flood visits each cell a bounded number of times: it costs 2 to 3 full
# sweeps here, where sweeping until nothing changes takes 1161.  Measured
# against one sweep, not the clock, so a slow or busy machine agrees.
sweep = fastest(lambda: nd.binary_dilation(start, mask=~image))[1]


def timed_flood(f, *args, **kwargs):
    result, elapsed = fastest(lambda: f(*args, **kwargs))
    return checksum(result), elapsed < 40 * sweep or elapsed / sweep


show("512 holes", lambda: timed_flood(nd.binary_fill_holes, image))
show("512 propagation", lambda: timed_flood(nd.binary_propagation, start, mask=~image))
