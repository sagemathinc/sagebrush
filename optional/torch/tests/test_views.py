import numpy as np
import torch

# Indexing and assignment as PyTorch's: integer indices give views (a 0-d tensor that writes through), byte masks,
# index tensor dtypes, negative steps refused, PyTorch's errors; assignments checked for overflow and type; numpy()
# and from_numpy share data but not shape; np.array(t) honours copy=


def s(f):
    try:
        r = f()
        print(repr(r))
    except Exception as e:
        print(type(e).__name__, e)


x = torch.tensor([1, 2, 3])
y = x[0]
y[...] = 7
z = next(iter(x))
w = x[torch.tensor(2)]
print(x, y, z, w)
x[0] = 9
x[2] = 4
print(y.item(), z.item(), w.item())
m = torch.tensor([[1.0, 2.0], [3.0, 4.0]])
r = m[1]
m[1, 0] = 30
print(r, m[:, 1], m[-1, -1])
v = torch.tensor([10, 20, 30])
s(lambda: v[torch.tensor([1, 0, 1], dtype=torch.uint8)])
s(lambda: v[torch.tensor([True, False, True])])
s(lambda: v[torch.tensor([1], dtype=torch.int16)])
s(lambda: v[torch.tensor([1.0])])
s(lambda: v[::-1])
s(lambda: v[0, 0])
s(lambda: v[5])
s(lambda: v[torch.tensor([True, False])])
s(lambda: v[[0, 2]])
s(lambda: v[1:])
s(lambda: m[None, 1])
s(lambda: m[..., 0])
s(lambda: m[0, ..., 1])


def assign(t, k, value):
    try:
        t[k] = value
        print(repr(t))
    except Exception as e:
        print(type(e).__name__, e)


assign(torch.tensor([1, 2], dtype=torch.int8), 0, 128)
assign(torch.tensor([1, 2], dtype=torch.int8), 0, -128)
assign(torch.tensor([1, 2], dtype=torch.uint8), 0, -1)
assign(torch.tensor([1.0, 2.0]), 0, 1e40)
assign(torch.tensor([1.0, 2.0]), 0, 4 + 1j)
assign(torch.tensor([1.0, 2.0]), 0, float("inf"))
assign(torch.tensor([1, 2]), 0, 2.7)
assign(torch.tensor([1.0, 2.0]), 1, True)
assign(torch.tensor([1, 2, 3]), slice(None), [3, 4, 5])
assign(torch.tensor([1, 2, 3]), slice(None), np.array([3, 4, 5]))
assign(torch.tensor([1, 2, 3]), torch.tensor([True, False, True]), 0)
assign(torch.tensor([1.0, 2.0]), 0, torch.tensor(5))
a = np.array([1, 2, 3, 4])
t = torch.from_numpy(a)
a.shape = (2, 2)
a[0, 0] = 100
print(t.shape, t)
n = t.numpy()
n.shape = (4, 1)
print(t.shape, n.shape)
q = torch.tensor([1, 2])
c = np.array(q, copy=True)
q[0] = 9
print(c.tolist(), np.asarray(q).tolist())
s(lambda: np.array(q, dtype=np.float64, copy=False))
s(lambda: torch.Tensor(q).dtype)
y = torch.tensor([[1, 2], [3, 4]])
y[0, True] = 9
print(y.tolist())
