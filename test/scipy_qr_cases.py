"""Exact SciPy 1.18.1 output, Haswell, one BLAS thread (scipy-tests/run.py settings)."""
import sys
sys.tracebacklimit = 0
import json
import zlib
import numpy as np
from scipy import linalg as la


def bits(x):
    if isinstance(x, tuple):
        return tuple(bits(y) for y in x)
    if x.size <= 16:
        return x.dtype.name, x.shape, x.tolist()
    # Include every byte of the large arrays, including zero signs.
    data = x.tobytes()
    return x.dtype.name, x.shape, zlib.crc32(data), zlib.adler32(data)


def sums(x):
    # A real matrix without pivoting runs numpy.linalg.qr's compiled routine
    # (blocked in another way than SciPy's OpenBLAS, float32 in double): the
    # same factors and signs, but for rounding. Every entry counts in two sums.
    if isinstance(x, tuple):
        return [sums(y) for y in x]
    d = x.astype("f8")
    return [x.dtype.name, x.shape, int((x == 0).sum()), d.sum(axis=0).tolist(), d.sum(axis=1).tolist() if d.ndim > 1 else d.tolist()]


def near(label, a, mode):
    print("near", label, mode, json.dumps(sums(la.qr(a, mode=mode, check_finite=False))))


def case(label, a, mode="full", rq=False, pivoting=True):
    try:
        if rq:
            result = la.rq(a, mode=mode)
        else:
            result = la.qr(a, mode=mode, pivoting=pivoting, check_finite=False)
        print(label, mode, bits(result))
    except Exception as e:
        print(label, type(e).__name__, str(e))


# A fresh norm would tie columns 1 and 2. After downdating, 2 wins.
case("downdate", [[10., 1., 3.], [0., 1., 1.], [0., 0., 0.]], "raw")
case("unblocked-rounding", [[10., 1., 4.], [0., 1., 1.]], "r")
case("ties", [[0., -5., 3., 0.], [5., 0., 4., 0.]])
case("idamax", [[2., np.nan, 1.]], "r")
case("recompute", [[1.e12, 1.e11, 1.e10], [0., 1., 2.], [0., 0., 0.]], "r")
# The extended-precision sum and square root round down at the
# binary64 midpoint. A correctly rounded exact norm is one ulp higher.
case("extended-norm", np.array([[0., -0.24732247820085748, 0.7795430797679663,
                                 -0.44238927928209215, 0.37552446873604833,
                                 -1.3063709437498046, 0.7120748319385211,
                                 -0.5592608900002738, -0.912271397808984]]).T, "raw")
case("rescale", [[-1.e-310, 0.], [2.e-310, 0.], [3.e-310, 0.]], "raw")
case("scaled", [[1.e150, -1.e-150], [4.e150, 2.e-150], [-3.e150, 1.e-150]], "economic")
case("complex-tiny", [[1.e-310j, 0j], [2.e-310, 1.e-311j]], "raw")
case("signed-zero", [[1., -0., 2.], [0., 0., 2.], [0., 1., 0.]], "raw")
case("complex-zero", np.zeros((3, 2), dtype=complex))
case("complex-signed", np.eye(10, 2, dtype=complex))
case("rq-zero", np.zeros((2, 3), dtype=complex), rq=True)
case("rq-rescale", [[3.e-310, -1.e-310, 2.e-310]], rq=True)
case("rq-signed", np.eye(2, 3, dtype=complex), rq=True)
case("rq-dependent", [[1., 2., 3.], [-1., -2., -3.], [0., 0., 0.]], rq=True)
case("empty", np.zeros((0, 3)))
case("rq-empty", np.zeros((0, 3)), rq=True)

# Trigger early termination of the first LAQPS panel and a refresh.
panel = np.eye(130)
panel[0, :3] = [1.e12, 1.e11, 1.e10]
panel[2, 2] = 2.
case("panel-refresh", panel, "raw")
panel[0, :3] = [10., 1., 4.]
panel[2, 2] = 1.
case("panel-rounding", panel, "r")

rng = np.random.default_rng(3217)
for kind in ("real", "complex"):
    for m, n in [(5, 3), (3, 6), (19, 19), (128, 128), (129, 130), (161, 160)]:
        a = rng.standard_normal((m, n))
        if kind == "complex":
            a = a + 1j * rng.standard_normal((m, n))
        label = "%s-%dx%d" % (kind, m, n)
        for mode in (("full", "economic", "r") if m < 128 else ("economic",)):
            case("qr-" + label, a, mode)
            case("rq-" + label, a, mode, rq=True)
        case("qr-" + label, a, "raw")


# The complex block reflector splits its long inner products here.
a = rng.standard_normal((195, 195)) + 1j * rng.standard_normal((195, 195))
case("qr-long-product", a)
case("rq-long-product", a, rq=True)

# Signed zeros in the strided and unit-stride updates, with equal
# columns and an early end to a panel.
a = np.round(rng.standard_normal((133, 133))) + 1j * np.round(rng.standard_normal((133, 133)))
a[rng.random(a.shape) < 0.55] = 0
a[:, 1] = a[:, 0]
case("qr-sparse", a, "raw")
case("qr-sparse-q", a, "economic")
case("rq-sparse", a, "economic", rq=True)


# scipy.optimize tutorial, constrained Rosenbrock, x0 = [.5, 0].
# Recorded by wrapping scipy.linalg.qr and rq during trust-constr
# with exact derivatives, linear and nonlinear constraints and bounds.
# All calls were economic pivoted QR. The repeated x and seven diagonal entries varied.
guide = [
    [1.0, 1.0, 1.125, 1.125, 1.0, 3.000000000000001, 1.0, 1.0],
    [0.7920632241535878, 0.47466552203371937, 0.8082322527028851, 1.0654899680389356, 0.7319232373697699, 1.9528034212326506, 0.6032943797017447, 0.7962376662037822],
    [0.8448005835271085, 0.2672008752906631, 0.6670738843135958, 0.9774727172593785, 0.5775997082364459, 1.8448005835271093, 0.42240029176355437, 0.6551994164728914],
    [0.831982533082839, 0.24797379962425842, 0.6589748748484026, 0.9950098086827247, 0.5840087334585806, 1.8319825330828394, 0.4159912665414195, 0.6680174669171611],
    [0.831982533082839, 0.24797379962425842, 0.6589748748484026, 0.9950098086827247, 0.5840087334585806, 1.8319825330828394, 0.4159912665414195, 0.6680174669171611],
    [0.8301557975365941, 0.24523369630489106, 0.6578669697313785, 0.9975553746581902, 0.5849221012317032, 1.8301557975365945, 0.41507789876829704, 0.6698442024634061],
    [0.8301557975365941, 0.24523369630489106, 0.6578669697313785, 0.9975553746581902, 0.5849221012317032, 1.8301557975365945, 0.41507789876829704, 0.6698442024634061],
    [0.8299387495930958, 0.24490812438964366, 0.6577391793515104, 0.9978616801653188, 0.5850306252034524, 1.829938749593096, 0.4149693747965479, 0.6700612504069043],
    [0.8299387495930958, 0.24490812438964366, 0.6577391793515104, 0.9978616801653188, 0.5850306252034524, 1.829938749593096, 0.4149693747965479, 0.6700612504069043],
    [0.8298986164415634, 0.24484792466234495, 0.6577156884513256, 0.9979184555681989, 0.5850506917792185, 1.8298986164415638, 0.4149493082207817, 0.6701013835584367],
    [0.8298986164415634, 0.24484792466234495, 0.6577156884513256, 0.9979184555681989, 0.5850506917792185, 1.8298986164415638, 0.4149493082207817, 0.6701013835584367],
    [0.8298906268300392, 0.24483594024505875, 0.6577110137209089, 0.9979297600608303, 0.5850546865849806, 1.8298906268300397, 0.4149453134150196, 0.670109373169961],
]
for i, row in enumerate(guide):
    x = row[0]
    a = np.zeros((9, 8))
    a[0] = [2., 1., x, x, 1., 0., -1., -0.]
    a[1] = [1., 2., 1., -1., 0., 1., -0., -1.]
    for j in range(1, 8):
        a[j + 1, j] = row[j]
    case("guide-%d" % i, a, "economic")


# Keep the first maximum on exact ties, including complex norms.
case("complex-ties", np.array([[3+4j, 0], [0, 5j]], dtype=np.complex128))
for dt in ("f4", "c8"):
    phase = 1j if dt == "c8" else 1
    case("ties-" + dt, np.array([[3, 0], [4 * phase, 5 * phase]], dtype=dt))

    # Both trailing norms downdate to 3 in single precision.
    case("downdate-tie-" + dt, np.array([[4, 1, 2], [0, 3, 0], [0, 0, 3 * phase]], dtype=dt), "r")
    # Here the last estimate falls just below 1 in single precision
    # and just above 1 in double precision, reversing the pivot order.
    a = np.array([[2, 0, 1], [0, 1, 0], [0, 0, 1]], dtype=dt)
    for mode in ("full", "qr", "economic", "r", "raw"):
        case("downdate-rounding-" + dt, a, mode)

    # sqrt(1 + 2**-24) rounds to 1. Squaring the scaled components
    # directly in single precision would overflow or lose the small term.
    for exp in (0, 70, -80):
        scale = 2. ** exp
        a = np.array([[scale, scale], [0, phase * scale * 2. ** -12]], dtype=dt)
        case("rounded-tie-%s-2^%d" % (dt, exp), a, "economic")
    for ulps in (1, 2):
        a = np.array([[1, 0], [0, phase * (1 + ulps * 2. ** -23)]], dtype=dt)
        case("near-tie-%s-%d" % (dt, ulps), a, "economic")

# The single precision norm downdate estimates .00500346 for the
# second column. SLAMCH epsilon triggers a refresh and the third wins.
case("single-refresh", np.array([[10, 1, 0], [0, .005, .0050005], [0, 0, 0]], dtype=np.float32), "raw")
case("single-rescale", np.array([[1.e-40, 2.e-40, -3.e-40]], dtype=np.float32), rq=True)
case("complex-single-rescale", np.array([[1.e-40j], [2.e-40], [1.e-41j]], dtype=np.complex64),
     "raw", pivoting=False)
case("single-signed", np.eye(10, 2, dtype=np.complex64), pivoting=False)
case("small-integer", np.arange(12, dtype=np.int16).reshape(4, 3), "qr", pivoting=False)
case("empty-integer-rq", np.empty((0, 3), dtype=np.int16), rq=True)
case("empty-batch-core", np.empty((2, 0, 3), dtype=np.float32), "raw")

# Both sides of the GEQRF crossover. Exercise the GER and GEMM
# remainders as well as the explicit Q and the packed reflectors.
rng = np.random.default_rng(181)
for dt in ("f4", "c8", "f8", "c16"):
    for m, n in [(37, 43), (145, 137)]:
        a = rng.standard_normal((m, n))
        if dt.startswith("c"):
            a = a + 1j * rng.standard_normal((m, n))
        a = a.astype(dt)
        label = "%s-%dx%d" % (dt, m, n)
        for mode in ("economic", "raw"):
            if dt.startswith("f"):
                near("plain-" + label, a, mode)
            else:
                case("plain-" + label, a, mode, pivoting=False)
        if dt in ("f4", "c8"):
            case("pivot-" + label, a, "full")
            case("right-" + label, a, "economic", rq=True)

# Four columns left after the six-column tiles, across packed row blocks.
a = rng.standard_normal((225, 228)) + 1j * rng.standard_normal((225, 228))
case("plain-packed-fringe", a, "r", pivoting=False)
