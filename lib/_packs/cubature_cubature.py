"""scipy.integrate.cubature for Sagebrush, and the integral over simplices, over the kernels of engine/algo-cubature-cubature.

The arguments of `cubature`, their checks and messages and the result are those of SciPy 1.18.1's
scipy/integrate/_cubature.py (BSD 3-Clause, see NOTICE.md).  The refinement is the kernel's: it halves one side of a region
where SciPy cuts it into 2^n, and its error estimates are more careful (engine/algo-cubature-cubature/SPEC.md).
"""

import math

import numpy as np
import _algos

_RULES = {"genz-malik": 1, "gk15": 2, "gk21": 3, "gauss-kronrod": 3}
# (a rule's points are numbered below 2^32)
_MOST_VARIABLES = {1: 31, 2: 8, 3: 7}
_BLOCK = 4096
_REGIONS_FULL, _OVERFLOW = -10, -11


class _Fields:
    """What SciPy's results are, without importing dataclasses, which takes longer than most integrals."""

    def __repr__(self):
        return f"{type(self).__name__}({', '.join(f'{k}={getattr(self, k)!r}' for k in self.__match_args__)})"


class CubatureRegion(_Fields):
    __match_args__ = ("estimate", "error", "a", "b")

    def __init__(self, estimate, error, a, b):
        self.estimate, self.error, self.a, self.b = estimate, error, a, b

    def __lt__(self, other):
        # (the larger error first, as SciPy's heap has them)
        return np.max(np.abs(self.error)) > np.max(np.abs(other.error))


class SimplexRegion(_Fields):
    __match_args__ = ("estimate", "error", "vertices")

    def __init__(self, estimate, error, vertices):
        self.estimate, self.error, self.vertices = estimate, error, vertices


class CubatureResult(_Fields):
    __match_args__ = ("estimate", "error", "status", "regions", "subdivisions", "atol", "rtol")

    def __init__(self, estimate, error, status, regions, subdivisions, atol, rtol):
        self.estimate, self.error, self.status, self.regions = estimate, error, status, regions
        self.subdivisions, self.atol, self.rtol = subdivisions, atol, rtol


class _FirstBlock(Exception):
    """The kernel's first points, caught on their way to the function."""


class _NotFinite(Exception):
    """A component gave its first NaN or infinity."""


def _mapper(workers):
    """SciPy's `workers`: how to call the function at one block of points."""
    if callable(workers):
        return lambda g, x: list(workers(g, [x]))[0]
    count = int(workers)
    if count == -1 or count > 1:
        raise NotImplementedError(f"cubature: workers={count} (a process pool; pass workers=1 or a map-like callable) "
                                  "is not implemented in Sagebrush")
    if count != 1:
        raise RuntimeError("Number of workers specified must be -1, an int >= 1, or an object with a 'map' method")
    return lambda g, x: g(x)


def _least(tol):
    """The tolerance the kernel is held to: the least of several, and 0 for a negative one, which no error can meet."""
    tol = float(np.min(np.asarray(tol, dtype=float)))
    if math.isnan(tol):
        raise ValueError("`atol` and `rtol` must not be NaN")
    return min(max(tol, 0.0), 1.7976931348623157e308)


def _tolerances(atol, rtol):
    # (SciPy's own expression: whatever it can't compute with is its TypeError)
    atol + rtol * np.float64(0.0)
    if np.any(np.less(atol, 0)) or np.any(np.less(rtol, 0)):
        _least(atol), _least(rtol)
        return 0.0, 0.0
    return _least(atol), _least(rtol)


def _most_splits(max_subdivisions, each):
    """The kernel's bisections for SciPy's subdivisions, which cut a region into 2^n: 2^(n-1) bisections evaluate as many
    regions.  (SciPy makes one before it compares.)"""
    if max_subdivisions is None or not (1 >= max_subdivisions or max_subdivisions < math.inf):
        return math.inf
    return float(max(1, math.ceil(max_subdivisions)) * each)


def _refine(kernel, arrays, numbers, region, f, atol, rtol, splits, nothing):
    """Run a kernel on a function of any shape.  `numbers(m, parts, atol, rtol, splits, bytes)`: the kernel's; `region(m)`: the bytes
    of a region; `nothing()`: points to ask the function's shape at when nothing is to be integrated.
    Gives the estimates, their errors, whether they meet the tolerances, the bisections, and the regions' geometry, estimates
    and errors (None: nothing was integrated)."""
    low, high = _tolerances(atol, rtol)

    def values(x):
        y = f(x)
        if y.ndim == 0 or y.shape[0] != len(x):
            # (SciPy takes one row, or one number, for the values at all points; it is a slip like x[0] or a sum without axis=-1
            # more often than a constant, and then the result is wrong)
            raise ValueError("operands could not be broadcast together with shapes (%s) %s : f must give a row for each point" % (
                ",".join([str(len(x))] + ["1"] * (y.ndim - 1)) + ("," if y.ndim < 2 else ""), str(y.shape).replace(" ", "")))
        return np.asarray(y)

    def catch(x):
        raise _FirstBlock(x)

    try:
        _algos.call("cubature", kernel, arrays, numbers(1, False, 0.0, 0.0, 0.0, _bytes(region(1))), (catch,))
        first = None
    except _FirstBlock as e:
        first = e.args[0]
    # (a copy: f may fill the same array each time)
    known = np.array(values(nothing() if first is None else first))
    shape, parts = known.shape[1:], known.dtype.kind == "c"
    kind = np.complex128 if parts else np.float64
    size = math.prod(shape)
    m = size * (2 if parts else 1)
    if first is None or size == 0:
        zeros = np.zeros(shape, kind)
        return zeros, np.zeros(shape), True, 0, None

    def numbered(y):
        """The values as the kernel takes them: m numbers in each row."""
        if y.shape[1:] != shape:
            raise ValueError(f"f gave values of shape {y.shape[1:]} for a point, and of shape {shape} before")
        if y.dtype.kind == "c" and not parts:
            raise ValueError("f gave real values at first and now complex ones")
        y = np.ascontiguousarray(y, dtype=kind).reshape(len(y), size)
        return np.stack([y.real, y.imag], axis=-1).reshape(len(y), m) if parts else y

    broken = np.zeros(size, bool)
    held = numbered(known)

    def block(x):
        nonlocal held
        if broken.all():
            return np.zeros((len(x), m))
        # (the first block is asked for again, or its beginning when there are many components)
        y = held[:len(x)] if held is not None and len(held) >= len(x) else numbered(values(x))
        held = None
        good = np.isfinite(y)
        if not good.all():
            bad = ~good.all(axis=0)
            if parts:
                bad = bad.reshape(size, 2).any(axis=1)
            if (bad & ~broken).any():
                broken[bad] = True
                raise _NotFinite
            y = y.copy()
            y[:, np.repeat(broken, 2) if parts else broken] = 0.0
        elif broken.any():
            y = y.copy()
            y[:, np.repeat(broken, 2) if parts else broken] = 0.0
        return np.ascontiguousarray(y)

    room = _bytes(region(m))
    while True:
        try:
            got = _algos.call("cubature", kernel, arrays, numbers(m, parts, low, high, splits, room), (block,))
        except _NotFinite:
            # (once more without the components that have no integral: they would never come to an end)
            held = numbered(known)
            continue
        if type(got) is not int:
            break
        if got == _OVERFLOW:
            raise OverflowError("cubature: the integral, or a sum on the way to it, is too large for a double")
        if got != _REGIONS_FULL:
            raise SystemError("cubature: the kernel refused the problem")
        # A call gets all its memory at the start, so it starts with little.  When that is full the refinement is made again
        # with 8 times as much: a seventh more work at most, until the machine has no more (a MemoryError).
        room *= 8
        held = numbered(known)
    estimate, error, counts, geometry, each, errors = got

    def numbers_of(v, absolute=False):
        v = v.reshape(len(v), size, 2) if parts else v
        if parts:
            v = np.hypot(v[..., 0], v[..., 1]) if absolute else v[..., 0] + 1j * v[..., 1]
        else:
            v = v.copy()
        v[:, broken] = np.nan
        return v.reshape((len(v),) + shape)

    estimate, error = numbers_of(estimate[None])[0], numbers_of(error[None], True)[0]
    with np.errstate(over="ignore"):
        # (SciPy's test, on the numbers that are returned)
        met = not broken.any() and not np.any(error > atol + rtol * np.abs(estimate))
    return estimate, error, met, int(counts[1]), (geometry, numbers_of(each), numbers_of(errors, True))


def _bytes(region):
    return float(max(1 << 18, 32 * region))


def cubature(f, a, b, rule, rtol, atol, max_subdivisions, args, workers, points):
    a, b, *points = [np.asarray(v) for v in (a, b, *([] if points is None else points))]
    for v in (a, b, *points):
        if v.dtype == object and any(x is None for x in v.reshape(-1).tolist()):
            raise TypeError("`a`, `b` and `points` must be numbers, not None")
    dtype = np.result_type(*[v.dtype if v.dtype.kind in "biufc" else np.float64 for v in (a, b, *points)])
    if dtype.kind not in "fc":
        dtype = np.dtype(np.float64)
    a, b, *points = [v if v.dtype.kind in "biufc" else v.astype(np.float64) for v in (a, b, *points)]
    try:
        shape = np.broadcast_shapes(*[v.shape for v in (a, b, *points)])
    except ValueError:
        raise ValueError("Array shapes are incompatible for broadcasting.") from None
    if 0 in shape:
        raise ValueError("`a` and `b` must be nonempty")
    if len(shape) != 1:
        raise ValueError("`a` and `b` must be 1D arrays")
    n = shape[0]
    if any(v.dtype.kind == "c" and np.any(v.imag != 0) for v in (a, b, *points)):
        raise NotImplementedError("cubature: limits and points with an imaginary part are not implemented in Sagebrush")
    a, b, *points = [np.array(np.broadcast_to(v.real, shape), dtype=np.float64) for v in (a, b, *points)]

    if isinstance(rule, str):
        if rule not in _RULES:
            raise ValueError(f"unknown rule {rule}")
        number = _RULES[rule]
        if number == 1 and n < 2:
            raise ValueError("Genz-Malik cubature is only defined for ndim >= 2")
    else:
        rule.estimate  # (an AttributeError, as SciPy's, for what isn't a rule)
        raise NotImplementedError("cubature: a rule of one's own is not implemented in Sagebrush; pass its name")
    if n > _MOST_VARIABLES[number]:
        raise MemoryError(f"cubature: the rule {rule!r} in {n} variables has more points than can be numbered; "
                          "'genz-malik' has the fewest")
    call = _mapper(workers)

    def values(x):
        return call(lambda x: f(x, *args), x)

    lo, hi = np.minimum(a, b), np.maximum(a, b)
    whole, empty = np.isinf(lo) & np.isinf(hi) & (lo != hi), lo == hi
    nan = bool(np.isnan(lo).any() or np.isnan(hi).any())
    # (SciPy ignores the points it can't cut at)
    points = [p for p in points if np.isfinite(p).all()]
    if whole.any():
        # As SciPy's, a side (-inf, inf) is cut at 0, so that f isn't asked there: sin(x)/x needs no `points`.
        points.append(np.where(whole, 0.0, np.where(np.isfinite(lo), lo, hi)))
    if nan or empty.any():
        points = []

    def nothing():
        """Points of a box without a volume, or with a NaN for a limit."""
        with np.errstate(all="ignore"):
            x = np.where(empty, lo, np.where(whole, 0.5, np.where(np.isinf(hi), lo + 1, np.where(np.isinf(lo), hi - 1, lo / 2 + hi / 2))))
        count = {1: 1 + 2 * n * (n + 1) + 2 ** n, 2: 15 ** n, 3: 21 ** n}[number]
        return np.array(np.broadcast_to(x, (min(count, _BLOCK), n)))

    # (a box without a volume is 0, also where f is infinite; the kernel is given one, since it takes no side from inf to inf)
    flat = nan or empty.any()
    arrays = ((np.zeros(n), np.zeros(n)) if flat else (np.ascontiguousarray(a), np.ascontiguousarray(b))) + (
        np.concatenate(points) if points else None,)
    each = 2 ** (n - 1)
    # How much one bisection may lower an error estimate (engine/algo-cubature-cubature/SPEC.md, "The guard").  With the pack's own
    # 2^12 and 2^18 for Gauss-Kronrod rules, peaks and kinks in two variables were wrong and "converged" in 55 of 300 integrals,
    # with SciPy in 23, with 64 in 23 too.
    guard = 0.0 if number == 1 else 4096.0 if n == 1 else 64.0
    estimate, error, met, splits, regions = _refine(
        "cubature", arrays, lambda m, parts, *rest: (n, m, number, parts, *rest, guard), lambda m: 16 * n + 24 * m + 20, values,
        atol, rtol, _most_splits(max_subdivisions, each), nothing)

    def typed(v, kind=dtype):
        with np.errstate(over="ignore"):
            return v.astype(np.result_type(kind, np.complex64) if v.dtype.kind == "c" else kind)

    real = np.empty(0, dtype).real.dtype
    estimate, error = typed(estimate), typed(error, real)
    if nan:
        estimate, error, met = np.full_like(estimate, np.nan), np.full_like(error, np.nan), estimate.size == 0
    if regions is None:
        made = [CubatureRegion(estimate[()], error[()], lo.astype(real), hi.astype(real))]
    else:
        sides, each_estimate, each_error = regions
        sides, each_estimate, each_error = sides.astype(real), typed(each_estimate), typed(each_error, real)
        if np.count_nonzero(a > b) % 2:
            # (SciPy's regions have the sign of the box turned the right way round)
            each_estimate = 0.0 - each_estimate
        made = [CubatureRegion(e, r, s[:n], s[n:]) for e, r, s in zip(each_estimate, each_error, sides)]
    return CubatureResult(estimate=estimate[()], error=error[()], status="converged" if met else "not_converged", regions=made,
                          subdivisions=-(-splits // each), atol=atol, rtol=rtol)


def simplices(f, vertices, *, degree=7, rtol=1e-8, atol=0, max_subdivisions=10000, args=()):
    """The integral of f over a simplex, or over many of them together: triangles, tetrahedra and so on.

    vertices: n + 1 points of n coordinates, or an array (count, n + 1, n) of such simplices, whose integrals are added.  Volumes
    are positive whichever way round the vertices are; a flat simplex counts nothing.  f(x, *args) takes an array (npoints, n)
    and gives an array (npoints, ...), as for scipy.integrate.cubature, and so are the tolerances and the result; its
    regions have `vertices` in place of a and b, and max_subdivisions counts halvings of a simplex.
    degree: polynomials up to it are integrated exactly by the rule of Grundmann and Moeller; odd, from 3 on."""
    given = np.asarray(vertices)
    if given.dtype.kind not in "biuf" and given.size:
        given = given.astype(np.float64)
    v = np.ascontiguousarray(given, dtype=np.float64)
    if v.ndim == 2:
        v = v[None]
    if v.ndim != 3 or v.shape[1] != v.shape[2] + 1 or v.shape[2] < 1:
        raise ValueError("`vertices` must have the shape (n + 1, n) or (count, n + 1, n)")
    if not np.isfinite(v).all():
        raise ValueError("`vertices` must be finite")
    count, n = len(v), v.shape[2]
    if degree != int(degree) or degree % 2 != 1 or degree < 3:
        raise ValueError("`degree` must be an odd whole number, 3 or more")
    s = int(degree) // 2
    if n > 22:
        raise ValueError("simplices of more than 22 dimensions have volumes that can't be computed exactly (22! is the last "
                         "factorial a double holds)")
    if not _exact(n, s):
        raise ValueError(f"the rule of degree {degree} in {n} variables has weights that can't be computed exactly")
    sizes = np.abs(v[v != 0])
    spread = math.frexp(sizes.max())[1] - math.frexp(sizes.min())[1] if sizes.size else 0

    def nothing():
        return np.array(np.broadcast_to(v[0, 0] if count else np.zeros(n), (math.comb(n + s + 1, s), n)))

    flat = count == 0
    estimate, error, met, splits, regions = _refine(
        "cubature-simplices", (np.zeros(n * (n + 1)) if flat else np.ascontiguousarray(v.reshape(-1)),),
        lambda m, parts, *rest: (n, m, s, parts, *rest, spread), lambda m: 8 * (n + 1) ** 2 + 24 * m + 36, lambda x: f(x, *args),
        atol, rtol, _most_splits(max_subdivisions, 1), nothing)
    made = []
    if regions is not None:
        geometry, each_estimate, each_error = regions
        corners = geometry[:, :-2].reshape(-1, n + 1, n + 1) / 2.0 ** 52 @ v[geometry[:, -2].astype(int)]
        made = [SimplexRegion(e, r, c) for e, r, c in zip(each_estimate, each_error, corners)]
    return CubatureResult(estimate=estimate[()], error=error[()], status="converged" if met else "not_converged", regions=made,
                          subdivisions=splits, atol=atol, rtol=rtol)


def _exact(n, s):
    """Whether the kernel has the rule's weights exactly, in 128 bits (its largest_s)."""
    d = 2 * s + 1
    return (d + n) ** d < 2 ** 128 and 4 ** s * math.factorial(d + n) // math.factorial(n) < 2 ** 128
