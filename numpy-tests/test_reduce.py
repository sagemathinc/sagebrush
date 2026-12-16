import numpy as np
m = np.arange(24, dtype=float).reshape(2, 3, 4) * 0.1
for ax in [None, 0, 1, 2, -1, (0, 2), (1, 2)]:
    print(ax, repr(m.sum(axis=ax)), repr(m.mean(axis=ax)), repr(m.max(axis=ax)), repr(m.min(axis=ax)))
    print(repr(m.std(axis=ax)), repr(m.var(axis=ax, ddof=1)), repr(m.prod(axis=ax)))
print(repr(m.sum(axis=1, keepdims=True)), repr(m.mean(axis=(0, 1), keepdims=True)))
r = np.arange(1000) * 0.1
print(repr(r.sum()), repr(r.mean()), repr(r.std()), repr(np.sum(r ** 2)), repr((r * 1.1).sum()))
z = np.linspace(0, 1, 1001)
print(repr(z.sum()), repr(np.sin(z).sum()), repr(np.cos(z * 7).mean()), repr(np.var(z)))
i = np.arange(12).reshape(3, 4)
print(repr(i.sum()), repr(i.sum(axis=0)), repr(i.mean()), repr(i.mean(axis=1)), repr(i.prod(axis=1)), repr(i.std()), repr(i.var(axis=0)))
print(repr(i.argmax()), repr(i.argmax(axis=0)), repr(i.argmin(axis=1)), repr(np.argmax(np.array([1, 5, 5, 2]))))
print(repr(i.cumsum()), repr(i.cumsum(axis=0)), repr(i.cumprod(axis=1)), repr(np.cumsum(np.array([0.1] * 10))))
print(repr(np.all(i > -1)), repr(np.any(i > 10)), repr(i.all(axis=0)), repr((i % 2 == 0).any(axis=1)))
print(repr(np.median(np.array([3, 1, 4, 1, 5]))), repr(np.median(i, axis=1)), repr(np.percentile(np.arange(10), [10, 50, 90])))
print(repr(np.quantile(np.array([1.0, 2, 4, 8]), 0.3)), repr(np.average(np.array([1, 2, 3]), weights=[3, 2, 1])))
print(repr(np.ptp(i)), repr(np.count_nonzero(i)), repr(np.nansum(np.array([1, np.nan, 2]))), repr(np.nanmean(np.array([1, np.nan, 3]))))
print(repr(np.nanmax(np.array([1, np.nan, 3]))), repr(np.max(np.array([1, np.nan, 3]))), repr(np.sum(np.array([True, True, False]))))
b = np.array([1, 2, 3], dtype=np.int8)
print(repr(b.sum()), repr(b.sum().dtype), repr(np.array([1.5], dtype=np.float32).sum()), repr(np.array([], dtype=float).sum()))
print(repr(np.cov(np.array([[1, 2, 3], [2, 4, 7]]))), repr(np.corrcoef(np.array([1, 2, 3, 4]), np.array([2, 4, 5, 9]))))

# float32 sums accumulate in float32 (pairwise), as NumPy; var/std with no
# temporaries; length-1 axes dropped before reducing
np.random.seed(4)
f = np.random.rand(100003).astype(np.float32)
print(repr(f.sum()), repr(f[:7].sum()), repr(f[:100].sum()), repr(f.reshape(-1, 1).sum(axis=0)))
print(repr(f[:100000].reshape(1000, 100).sum(axis=0)[:3]), repr(f[:100000].reshape(1000, 100).sum(axis=1)[:3]))
print(repr(f.mean()), repr(np.cumsum(f)[-1]), repr(np.float32(49986.254) / 100003), repr(np.var(np.array([1, 2, 3.5], np.float32))))
g = np.random.rand(100003)
print(repr(g.reshape(-1, 1).sum(axis=0)), repr(g.reshape(-1, 1, 1).sum(axis=(0, 1))), repr(np.sum(g.reshape(-1, 1), axis=0, keepdims=True)))
for n in [1, 5, 8, 9, 100, 128, 129, 1000, 4097, 100003]:
    x = np.random.randn(n) * 1e3 + 7
    print(n, repr(x.var()), repr(x.std()), repr(np.var(x, ddof=1)), repr(x.reshape(-1, 1).std()))

# var/std when the mean is a whole number (an integral float is boxed: it
# must not become NaN), and floats refused where an integer is needed
for k in range(1, 10):
    a = np.array([float(i) for i in range(k)])
    print(k, repr(np.var(a)), repr(np.std(a)), repr(np.var(a + 0.5)), repr(np.std(a, ddof=1) if k > 1 else 0.0))
print(repr(np.arange(5.0).std()), repr(np.arange(5.0).var()), repr(np.array([2.0, 4.0, 6.0]).std()), repr(np.zeros(4).var()))
for f in (lambda: np.zeros([2.0, 3]), lambda: np.zeros((2, 3.5)), lambda: np.arange(6.0).reshape([2.0, 3]),
          lambda: np.arange(6.0).reshape(2, 3).item(1.0), lambda: np.arange(6.0).reshape(2, 3).sum(axis=1.0),
          lambda: np.arange(6.0).reshape(2, 3).argmax(axis=1.0)):
    try:
        print(repr(f()))
    except TypeError:
        print("TypeError")

# cumsum and cumprod of complex arrays (and real ones accumulated as complex)
zc = np.array([2 + 3j, 4 + 5j, 1 - 1j])
print(np.cumsum(zc), np.cumprod(zc), np.add.accumulate(zc), zc.cumsum())
print(np.cumsum(zc.astype(np.complex64)), np.cumprod(zc.astype(np.complex64)))
zm = np.array([[1 + 1j, 2, 3j], [3, 4j, -1]])
print(np.cumsum(zm, axis=0), np.cumsum(zm, axis=1), np.cumsum(zm), np.cumprod(zm, axis=1))
print(np.cumsum(np.array([1, 2, 3]), dtype=complex), np.cumsum(zm[:, ::2], axis=0))

# the first element is copied, not combined with 0 or 1 (+0.0 + -0.0 is +0.0;
# (1 + 0j) * (inf + 1j) has a nan)
inf, nan = float("inf"), float("nan")
for first in [complex(inf, 1), complex(-inf, 1), complex(1, inf), complex(1, -inf), complex(nan, 2), complex(2, nan),
              complex(inf, inf), complex(-0.0, -0.0), complex(0.0, -0.0)]:
    for dt in [np.complex128, np.complex64]:
        zf = np.array([first, 2 + 1j], dtype=dt)
        print(np.cumprod(zf), np.cumsum(zf), np.cumprod(zf[:1]), np.cumsum(zf[:1]))
for first in [inf, -inf, nan, -0.0]:
    rf = np.array([first, 2.0])
    print(np.cumprod(rf, dtype=complex), np.cumsum(rf, dtype=complex), np.cumprod(rf), np.cumsum(rf),
          np.cumsum(rf.astype(np.float32)), np.cumsum(rf[:1]))
zm2 = np.array([[complex(inf, 1), 1j], [complex(nan, 2), 2]])
print(np.cumprod(zm2, axis=0), np.cumprod(zm2, axis=1), np.cumsum(zm2, axis=0), np.cumprod(zm2.T, axis=1))
print(np.cumsum(np.array([-0.0, -0.0])), np.cumsum(np.array([[-0.0], [-0.0]]), axis=0), np.cumprod(np.array([], dtype=complex)), np.cumsum(np.zeros((2, 0)), axis=1))
# np.average computes in the result dtype (float64 at least for integer or bool values): integer weights never wrap
print(repr(np.average(np.array([100, 100], dtype=np.int8), weights=np.array([100, 100], dtype=np.int8))))
print(repr(np.average(np.array([3, 5]), weights=np.array([2**62, 2**62], dtype=np.int64))))
print(repr(np.average(np.array([2**30, 2**30], dtype=np.int32), weights=np.array([4, 4], dtype=np.int32))))
print(repr(np.average([1, 1], weights=np.array([2**63, 2**63], dtype=np.uint64))))
print(repr(np.average(np.array([True, False, True]), weights=np.array([True, True, False]))))
print(repr(np.average(np.array([1.5, 2.5], dtype=np.float32), weights=np.array([1, 3], dtype=np.float32))))
print(repr(np.average(np.array([1.5, 2.5], dtype=np.float32), weights=[1, 3])))
print(repr(np.average(np.arange(6).reshape(2, 3), axis=0, weights=[1, 2], returned=True)))
for w in ([0, 0], [1, -1]):
    try:
        np.average([1, 2], weights=w)
    except ZeroDivisionError as e:
        print("ZeroDivisionError", e)
