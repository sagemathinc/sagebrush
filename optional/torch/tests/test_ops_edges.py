import torch

# Arithmetic at its edges as PyTorch's: alpha (fused, integral and boolean rules), integer division by a divisor that
# wraps to zero, checked power exponents, bool and complex operands PyTorch refuses, in-place broadcasting, to()'s
# forms, relu/maximum/minimum/clamp keeping NaN and -0.0, clamp's dtype, where's checks, and arange and linspace for
# integer, complex, empty and reversed ranges, to the bit


def s(f):
    try:
        r = f()
        print(repr(r), r.dtype if isinstance(r, torch.Tensor) else "")
    except Exception as e:
        print(type(e).__name__, e)


t = torch.tensor
a16, b8 = t([1], dtype=torch.int16), t([100], dtype=torch.int8)
b, c, c2 = t([True]), t([1j]), t([2j])
u = t([0, 5, 7], dtype=torch.uint8)
for g in (lambda: a16.add(b8, alpha=2), lambda: a16.sub(b8, alpha=2), lambda: a16.clone().add_(b8, alpha=2),
          lambda: t([1]).add(t([2]), alpha=1.0), lambda: t([1]).add(t([2]), alpha=True), lambda: t([1]).add(t([2]), alpha=3),
          lambda: torch.add(t([0.0]), 1e50, alpha=0.0), lambda: t([-1 - 2 ** -22]).add(t([1 + 2 ** -23]), alpha=1 + 2 ** -23).tolist(),
          lambda: t([7], dtype=torch.uint8) // 256, lambda: t([7], dtype=torch.uint8) % 256, lambda: t([], dtype=torch.int64) // 0,
          lambda: t([-1, 2], dtype=torch.int8) ** 255, lambda: t([True]) - t([3]), lambda: t([True]) - t([False]), lambda: abs(b),
          lambda: b // b, lambda: b % b, lambda: b ** t([False]), lambda: torch.round(b), lambda: torch.floor(b), lambda: torch.ceil(b),
          lambda: torch.relu(b), lambda: c < c2, lambda: torch.relu(c), lambda: torch.floor(c), lambda: torch.maximum(c, c2),
          lambda: t([1.0], dtype=torch.float64) & 1, lambda: t([1j]) | 1, lambda: t([1]).add_(t([[2], [3]])),
          lambda: torch.where(t([True, False]), t([3, 4]), t([5, 6, 7])), lambda: torch.where(t([1, 0]), t([3, 4]), t([5, 6])),
          lambda: torch.where(t([True, False]), t([3, 4], dtype=torch.uint8), 256), lambda: torch.where(t([True, False]), t([3, 4]), 9.5),
          lambda: t([1]).to("cpu", torch.float64), lambda: t([1]).to(t([0.0], dtype=torch.float64)), lambda: t([1]).to(dtype=torch.float32),
          lambda: torch.relu(t([float("nan"), -0.0, -1.0, 2.0])), lambda: torch.maximum(t([-0.0, 0.0, float("nan")]), t([0.0, -0.0, 1.0])),
          lambda: torch.minimum(t([-0.0, 0.0, 1.0]), t([0.0, -0.0, float("nan")])), lambda: torch.clamp(t([-0.0]), min=0.0),
          lambda: torch.clamp(u, min=-1, max=5.5), lambda: torch.clamp(u, min=-1), lambda: torch.clamp(t([1])),
          lambda: torch.clamp(b, min=False), lambda: torch.clamp(t([1.0, 5.0, float("nan")]), 2.0, 4.0),
          lambda: torch.arange(0.8, 4.6, 1.5, dtype=torch.int64), lambda: torch.arange(254, 259, dtype=torch.uint8),
          lambda: torch.arange(0, 2 ** 53 + 1, 2 ** 53).tolist(), lambda: torch.arange(3, 0), lambda: torch.arange(float("nan")),
          lambda: torch.arange(0, 1, float("inf")), lambda: torch.arange(float("inf")), lambda: torch.arange(0.0, 2e-170, 1e-170, dtype=torch.float64).tolist(),
          lambda: torch.arange(2, dtype=torch.bool), lambda: torch.arange(2, dtype=torch.complex64), lambda: torch.linspace(0, 1, 2, dtype=torch.bool),
          lambda: torch.arange(end=3), lambda: torch.arange(5, 1, -1), lambda: torch.arange(0, 0),
          lambda: torch.linspace(0.9, 4.9, 4, dtype=torch.int32), lambda: torch.linspace(254, 258, 5, dtype=torch.uint8),
          lambda: torch.linspace(1j, 3j, 3), lambda: torch.linspace(-1, 1, 7).tolist(),
          lambda: torch.arange(1.0, -0.9, -0.3, dtype=torch.float64).tolist(), lambda: torch.linspace(0, 1, 7, dtype=torch.float64).tolist(),
          lambda: torch.arange(0, 1, 0.1, dtype=torch.float64).tolist(), lambda: torch.linspace(-3.3, 7.1, 9).tolist()):
    s(g)

# final-round rows: alpha cast to the dtype then one fused multiply-add; arange's length in double unless int64
# with integer bounds, and its vectorized kernel's fused steps; linspace's integer kernel in double, complex
# componentwise and fused, and its signed zeros
def h(t):
    return [v.hex() if isinstance(v, float) else (v.real.hex(), v.imag.hex()) if isinstance(v, complex) else v
            for v in t.tolist()]


print(h(torch.tensor([0.]).add(torch.tensor([1e38]), alpha=1e-50)))
a = torch.tensor([-1e308], dtype=torch.float64)
print(h(a.add(torch.tensor([1e308], dtype=torch.float64), alpha=2)))
a.add_(torch.tensor([1e308], dtype=torch.float64), alpha=2)
print(h(a), h(torch.tensor([1.0, 2.0]).sub(torch.tensor([3.0, 4.0]), alpha=0.1)))
print(h(torch.tensor([1e-30, 3.0], dtype=torch.float64).add(torch.tensor([0.1, 1e300], dtype=torch.float64), alpha=1e10)))
for d in (torch.float64, torch.int32, torch.int64):
    print(h(torch.arange(0, 2 ** 53 + 1, 2 ** 53, dtype=d)))
print(h(torch.arange(0.1, 9, 0.3, dtype=torch.float64)), h(torch.arange(-3.7, 5, 0.45)))
print(h(torch.linspace(16777217, 16777219, 3, dtype=torch.int32)), h(torch.linspace(-7.9, 3.9, 5, dtype=torch.int64)))
print(h(torch.linspace(-0.0, -0.0, 4, dtype=torch.float64)), h(torch.linspace(-0.0, -0.0, 5)))
print(h(torch.linspace(0.1 + 0.2j, 1.7 - 0.9j, 7, dtype=torch.complex64)))
print(h(torch.linspace(0.1 + 0.2j, 1.7 - 0.9j, 6, dtype=torch.complex128)))
print(h(torch.linspace(-300.25, 271.5, 23, dtype=torch.float64)))
# integer linspace: the bounds cast (wrapped) to the dtype first, then the double kernel, truncated
print(torch.linspace(-3, 3, 7, dtype=torch.uint8).tolist(), torch.linspace(250, -5, 11, dtype=torch.uint8).tolist())
print(torch.linspace(-3, 3, 100, dtype=torch.int64).tolist()[30:36], torch.linspace(-3.0, 3.0, 100, dtype=torch.int8)[66].item())
print(torch.linspace(-10, 10, 61, dtype=torch.int64).tolist()[18:43:3], torch.linspace(3, -3, 100, dtype=torch.int32)[33].item())
print(torch.linspace(-2 ** 31, 2 ** 31 - 1, 9, dtype=torch.int32).tolist())
# alpha products near underflow: one rounding of the exact a + alpha * b, signed zeros included
u = 2.0 ** -1074
for x in (u, -u, 0.0, 3 * u):
    print([torch.tensor([x], dtype=torch.float64).add(torch.tensor([y], dtype=torch.float64), alpha=al).item().hex()
           for y, al in ((u, 0.5), (u, 1.5), (u, 1e-300), (2.0 ** -1000, 2.0 ** -60), (1e-310, -0.5))])
