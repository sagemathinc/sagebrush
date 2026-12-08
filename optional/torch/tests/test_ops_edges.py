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
