import torch

# Element-wise functions (integers become the default float dtype), clamp, where, maximum and minimum, rounding, and
# arange and linspace as PyTorch computes them (arange in double then cast; linspace from both ends in the dtype)


def s(f):
    try:
        r = f()
        print(repr(r), r.dtype if isinstance(r, torch.Tensor) else "")
    except Exception as e:
        print(type(e).__name__, e)


f = torch.tensor([0.25, 1.0, 2.5])
i = torch.tensor([1, 4, 9])
for g in (lambda: torch.exp(f), lambda: torch.sqrt(i), lambda: torch.sin(f), lambda: torch.cos(f), lambda: torch.tanh(f),
          lambda: torch.log(torch.tensor([0.0, 1.0, 10.0])), lambda: torch.sigmoid(f), lambda: f.exp(), lambda: i.sqrt(),
          lambda: torch.relu(torch.tensor([-1.0, 0.0, 2.0])), lambda: torch.floor(torch.tensor([1.5, -2.5, 0.5])),
          lambda: torch.ceil(torch.tensor([1.5, -2.5])), lambda: torch.round(torch.tensor([0.5, 1.5, 2.5, -0.5])),
          lambda: torch.clamp(f, 0.5, 2.0), lambda: f.clamp(min=1.0), lambda: torch.clamp(i, max=5),
          lambda: torch.where(f > 1, f, torch.zeros(3)), lambda: torch.where(i > 3, i, 0.5),
          lambda: torch.maximum(f, torch.tensor([1.0, 0.0, 3.0])), lambda: torch.minimum(i, torch.tensor([2, 2, 2])),
          lambda: torch.abs(torch.tensor([-1, 2])), lambda: torch.neg(f), lambda: torch.pow(i, 2), lambda: torch.pow(2, i),
          lambda: torch.arange(5), lambda: torch.arange(1, 4), lambda: torch.arange(0, 1, 0.1), lambda: torch.arange(0.0, 3),
          lambda: torch.arange(0, 1, 0.3), lambda: torch.arange(10.0) / 3, lambda: torch.arange(5, dtype=torch.float32),
          lambda: torch.arange(1, 2.5, 0.5), lambda: torch.arange(-1, 1, 0.25), lambda: torch.arange(5, 0, -2),
          lambda: torch.arange(0, 5, 0), lambda: torch.linspace(0, 1, 5), lambda: torch.linspace(-2, 4, 7),
          lambda: torch.linspace(0, 1, 3, dtype=torch.float64), lambda: torch.linspace(3, 3, 1), lambda: torch.linspace(0, 10, 0),
          lambda: torch.arange(0, 1, 0.1).tolist(), lambda: torch.linspace(0, 1, 7).tolist(),
          lambda: torch.linspace(-3.3, 7.1, 9).tolist(), lambda: torch.linspace(0, 1, 11, dtype=torch.float64).tolist()):
    s(g)
