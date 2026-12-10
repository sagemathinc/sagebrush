import numpy as np
import torch

# torch.round and Tensor.round(_) with the keyword-only decimals: half to even in the input's dtype (float32's
# rounding error kept), negative decimals, nan, inf and -0, a power of ten the dtype can't hold (nan), integer
# tensors copied only without decimals, bool and complex refused, and PyTorch's errors for a bad decimals or input


def s(f):
    try:
        r = f()
        print("%r %s %r" % (r, r.dtype, r.tolist()))
    except Exception as e:
        print(type(e).__name__, e)


t = torch.tensor([1.234])
s(lambda: torch.round(t, decimals=2))
s(lambda: t.round(decimals=2))
h = [0.5, 1.5, 2.5, -0.5, -2.5, 0.35, 2.675, 1234.5678, -1350.0, float("nan"), float("inf"), -0.0, 3e38]
for dt in (torch.float32, torch.float64):
    x = torch.tensor(h, dtype=dt)
    s(lambda: torch.round(x))
    for d in (0, 1, 2, 8, -1, -2, -38, 38, 39, -39, 308, 309, -309, 2 ** 40):
        print(dt, d)
        s(lambda: torch.round(x, decimals=d))
s(lambda: torch.round(torch.tensor(2.567), decimals=np.int64(2)))
s(lambda: torch.round(torch.tensor(2.567), decimals=torch.tensor(1)))
s(lambda: torch.round(torch.zeros(0, 3), decimals=2))
for dt in (torch.int64, torch.uint8, torch.bool, torch.complex64):
    x = torch.tensor([1, 0, 1], dtype=dt)
    s(lambda: torch.round(x))
    s(lambda: x.round(decimals=0))
    s(lambda: torch.round(x, decimals=-1))
x = torch.tensor([1.25, 2.5])
y = x.round()
y[0] = 9
print(x, y)
v = torch.tensor([[1.26, 2.5], [3.5, 4.5]])
c = v[:, 0]
print(c.round_(decimals=1) is c, v)
i = torch.tensor([3, 4])
print(i.round_() is i, i)
for f in (lambda: torch.round(t, 2), lambda: torch.round(t, 2, 3), lambda: torch.round(t, decimals=2.0),
          lambda: torch.round(t, decimals=True), lambda: torch.round(t, decimals=torch.tensor(2.0)),
          lambda: torch.round(t, decimals=2 ** 63), lambda: t.round(decimals=2.0), lambda: t.round(decimals=None),
          lambda: torch.round([1.5]), lambda: torch.round(np.array([1.5])), lambda: torch.tensor([True]).round_()):
    s(f)
