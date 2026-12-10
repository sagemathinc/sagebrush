# A draw's size as NumPy reads it: NumPy integers are sizes (scikit-learn
# passes them), bools, floats and negative sizes are refused, with NumPy's
# errors, by RandomState, the module functions and Generator alike; one past
# intp is NumPy's "Maximum allowed dimension exceeded".
import numpy as np


def show(name, f):
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


r = np.random.RandomState(0)
g = np.random.default_rng(0)
for name, f in [
    ("rand", lambda: r.rand(np.int64(2))),
    ("rand-two", lambda: r.rand(np.int32(2), 2)),
    ("randn", lambda: r.randn(np.int64(3))),
    ("random_sample", lambda: r.random_sample(np.int64(2))),
    ("random_sample-tuple", lambda: r.random_sample((np.int64(2), np.uint8(1)))),
    ("randint", lambda: r.randint(5, size=np.int64(3))),
    ("randint-tuple", lambda: r.randint(0, 9, size=(2, np.int64(2)))),
    ("randint-list", lambda: r.randint(3, size=[np.int16(2), 1])),
    ("choice", lambda: r.choice(np.arange(10), np.int64(3), replace=False)),
    ("choice-replace", lambda: r.choice(np.arange(10), np.int64(3))),
    ("choice-p", lambda: r.choice(4, np.int64(2), p=[0.1, 0.2, 0.3, 0.4])),
    ("uniform", lambda: r.uniform(0, 1, np.int64(2))),
    ("normal", lambda: r.normal(0, 1, size=np.int64(2))),
    ("standard_normal", lambda: r.standard_normal(np.int64(2))),
    ("exponential", lambda: r.exponential(1.0, np.int64(2))),
    ("poisson", lambda: r.poisson(3.0, np.int64(2))),
    ("zero", lambda: r.rand(0)),
    ("module", lambda: (np.random.seed(1), np.random.rand(np.int64(2)), np.random.randint(4, size=np.int64(2)))[1:]),
    ("g.random", lambda: g.random(np.int64(2))),
    ("g.integers", lambda: g.integers(0, 5, size=np.int64(3))),
    ("g.normal", lambda: g.normal(size=(np.int64(2),))),
    ("g.choice", lambda: g.choice(5, size=np.int64(2))),
    # refused
    ("bool.rand", lambda: r.rand(True)),
    ("bool.random_sample", lambda: r.random_sample(True)),
    ("bool.randint", lambda: r.randint(5, size=True)),
    ("bool.randn", lambda: r.randn(True)),
    ("bool.normal", lambda: r.normal(size=True)),
    ("bool.choice", lambda: r.choice(5, True)),
    ("bool.tuple", lambda: r.random_sample((True, 2))),
    ("bool.numpy", lambda: r.rand(np.bool_(True))),
    ("bool.g.random", lambda: g.random(True)),
    ("float.rand", lambda: r.rand(2.0)),
    ("float.randint", lambda: r.randint(5, size=2.0)),
    ("float.tuple", lambda: r.random_sample((2, 1.5))),
    ("float.uniform", lambda: r.uniform(size=2.5)),
    ("float.choice", lambda: r.choice(5, 2.0)),
    ("float.g.integers", lambda: g.integers(5, size=1.0)),
    ("negative.rand", lambda: r.rand(-1)),
    ("negative.randint", lambda: r.randint(3, size=-2)),
    ("negative.tuple", lambda: r.random_sample((2, -1))),
    # past intp: "Maximum allowed dimension exceeded", every dimension read before any is refused as negative (#6429)
    ("big.randint", lambda: r.randint(0, 5, 2**63)),
    ("big.randint-tuple", lambda: r.randint(0, 5, (2**63,))),
    ("big.randint-2**64", lambda: r.randint(0, 5, 2**64)),
    ("big.randint-uint64", lambda: r.randint(0, 5, np.uint64(2**63))),
    ("big.randint-low", lambda: r.randint(0, 5, -2**63 - 1)),
    ("big.randint-int8", lambda: r.randint(0, 5, 2**63, dtype=np.int8)),
    ("big.random_sample", lambda: r.random_sample(2**63)),
    ("big.rand", lambda: r.rand(2, 2**63)),
    ("big.rand-negative", lambda: r.rand(-1, 2**63)),
    ("big.randn", lambda: r.randn(2**63)),
    ("big.normal", lambda: r.normal(0, 1, (2**63, -1))),
    ("big.poisson", lambda: r.poisson(3.0, (0, 2**63))),
    ("big.choice", lambda: r.choice(5, 2**63)),
    ("big.module", lambda: np.random.randint(0, 5, 2**63)),
    ("big.g.integers", lambda: g.integers(0, 5, 2**63)),
    ("big.g.random", lambda: g.random((-1, 2**63))),
    ("big.g.normal", lambda: g.normal(size=2**63)),
    ("big.g.choice", lambda: g.choice(5, 2**63)),
    ("big.bool-first", lambda: r.random_sample((True, 2**63))),
    ("big.bool-after", lambda: r.random_sample((2**63, True))),
    ("big.float-after", lambda: r.random_sample((2**63, 1.5))),
    ("big.intp-max", lambda: r.randint(0, 5, 2**63 - 1)),
    ("big.intp-min", lambda: r.randint(0, 5, -2**63)),
    # more than 64 dimensions refused before any dimension's own error
    ("rank.rand", lambda: r.rand(2**63, *([0] * 64))),
    ("rank.g.random", lambda: g.random((2**63,) + (0,) * 64)),
    ("rank.negative", lambda: r.random_sample((-1,) + (0,) * 64)),
    ("rank.bool", lambda: r.random_sample((False,) + (0,) * 64)),
    ("rank.randint", lambda: r.randint(0, 5, (2**63,) + (0,) * 64)),
    ("rank.g.integers", lambda: g.integers(0, 5, (2**63,) + (0,) * 64)),
    # integer draws: a size with no elements is read first, any other after the bounds
    ("order.g.integers-ge", lambda: g.integers(5, 5, size=2**63)),
    ("order.g.integers-high", lambda: g.integers(0, 2**63 + 1, size=2**63)),
    ("order.g.integers-negative", lambda: g.integers(5, 5, size=(2, -1))),
    ("order.g.integers-low", lambda: g.integers(-1, 5, size=-1, dtype=np.uint8)),
    ("order.g.integers-zero", lambda: g.integers(5, 5, size=0)),
    ("order.g.integers-zero-big", lambda: g.integers(5, 5, size=(0, 2**63))),
    ("order.g.integers-zero-float", lambda: g.integers(5, 5, size=(0, 1.5))),
    ("order.g.integers-float", lambda: g.integers(5, 5, size=(2, 1.5))),
    ("order.randint-ge", lambda: r.randint(5, 5, size=2**63)),
    ("order.randint-high", lambda: r.randint(0, 2**63 + 1, size=2**63)),
    ("order.randint-high-int8", lambda: r.randint(0, 200, size=(2, -1), dtype=np.int8)),
    ("order.randint-zero", lambda: r.randint(5, 5, size=(0,))),
    ("order.randint-zero-negative", lambda: r.randint(5, 5, size=(0, -1))),
    ("order.randint-dtype", lambda: r.randint(0, 5, 2**63, dtype=float)),
    # the range checked before the size
    ("order.g.uniform-reversed", lambda: g.uniform(5, 0, size=2**63)),
    ("order.g.uniform-nan", lambda: g.uniform(float("nan"), 1, size=2**63)),
    ("order.g.uniform-reversed-negative", lambda: g.uniform(5, 0, size=-1)),
    ("order.g.uniform-array", lambda: g.uniform([5, 1], 2, size=(3,))),
    ("order.uniform-nan", lambda: r.uniform(float("nan"), 1, size=2**63)),
    ("order.uniform-inf-array", lambda: r.uniform([float("-inf"), 1], 1, size=(3,))),
    ("order.uniform-reversed", lambda: r.uniform(5, 0, size=2**63)),
    # a 1-d array is a shape
    ("array.big", lambda: r.random_sample(np.array([0, 2**63], dtype=np.uint64))),
    ("array.shape", lambda: r.random_sample(np.array([2, 3])).shape),
    ("array.randint", lambda: r.randint(0, 5, np.array([2, 2])).shape),
    ("array.g.integers-zero", lambda: g.integers(5, 5, np.array([0, 2])).shape),
    ("array.g.random-empty", lambda: g.random(np.array([], dtype=np.int64)).shape),
    ("array.negative", lambda: g.random(np.array([2, -1]))),
    ("array.float", lambda: r.random_sample(np.array([2.0, 3.0]))),
    ("array.bool", lambda: r.random_sample(np.array([True, True]))),
    ("array.2d", lambda: r.random_sample(np.array([[2, 3]]))),
    # without replacement: the shape checked before the sample is compared with the population
    ("noreplace.big", lambda: r.choice(5, (2, 2**63), replace=False)),
    ("noreplace.g.big", lambda: g.choice(5, (2, 2**63), replace=False)),
    ("noreplace.big-first", lambda: r.choice(5, (2**63, 2), replace=False)),
    ("noreplace.negative", lambda: r.choice(5, (2, -1), replace=False)),
    ("noreplace.negative-big", lambda: r.choice(5, (-1, 2**63), replace=False)),
    ("noreplace.g.negative-big", lambda: g.choice(5, (2**63, -1), replace=False)),
    ("noreplace.p", lambda: r.choice(5, (2, 2**63), replace=False, p=[0.2] * 5)),
    ("noreplace.ok", lambda: r.choice(5, (2, 2), replace=False).shape),
]:
    show(name, f)


class Size:
    """A size whose __index__ counts its calls: NumPy reads it once."""

    def __init__(self):
        self.calls = 0

    def __index__(self):
        self.calls += 1
        return 2 if self.calls == 1 else 3


r2 = np.random.RandomState(5)
s = Size()
show("stateful-index", lambda: (r2.random_sample(s).shape, s.calls, r2.random_sample()))
s2 = Size()
show("stateful-index-randint", lambda: (r2.randint(9, size=s2).shape, s2.calls))


class Index:
    """A dimension with only __index__: integer draws multiply size's entries first, so it is refused there."""

    def __init__(self, v):
        self.v = v

    def __index__(self):
        return self.v


r3 = np.random.RandomState(7)
g3 = np.random.default_rng(7)
show("index-only", lambda: (r3.randint(0, 5, size=(Index(2),)).shape, g3.integers(0, 5, size=(Index(2),)).shape))
show("index.randint", lambda: r3.randint(0, 5, size=(-1, Index(2**63))))
show("index.randint-2", lambda: r3.randint(0, 5, size=(2, Index(2))))
show("index.randint-first", lambda: r3.randint(5, 5, size=(Index(2), 0)))
show("index.g.integers", lambda: g3.integers(0, 5, size=(-1, Index(2**63))))
show("index.random_sample", lambda: r3.random_sample((2, Index(2))).shape)
show("index.state", lambda: (r3.random(), g3.random()))
