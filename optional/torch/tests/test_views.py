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


def partial(t, k, value):
    # (PyTorch writes the elements before the first out-of-bounds index, in its iteration order, then raises)
    try:
        t[k] = value
    except IndexError as e:
        print(type(e).__name__, e)
    print(t.tolist())


partial(torch.tensor([1, 2, 3]), [0, 8], 5)
partial(torch.tensor([1, 2, 3]), [8, 0], 5)
partial(torch.tensor([1, 2, 3]), [0, 1, -4, 2], 5)
partial(torch.tensor([1, 2, 3]), [0, 0, 9], torch.tensor([7, 8, 9]))
partial(torch.tensor([1.0, 2.0, 3.0]), torch.tensor([1, 0, 9]), torch.tensor([7.0, 8.0, 9.0]))
partial(torch.tensor(np.arange(12).reshape(3, 4)), [0, 8], -1)
partial(torch.tensor(np.arange(12).reshape(3, 4)), [0, 8], torch.tensor([7, 8, 9, 10]))
partial(torch.tensor(np.arange(12).reshape(3, 4)), (slice(None), [1, 8]), -1)
partial(torch.tensor(np.arange(12).reshape(3, 4)), ([[0], [1]], [1, 2, 8]), -1)
partial(torch.tensor(np.arange(12).reshape(3, 4)), (torch.tensor([True, False, True]), [0, 8]), -1)
partial(torch.tensor(np.arange(12).reshape(3, 4)), (8, [0, 1]), -1)
partial(torch.from_numpy(np.arange(12).reshape(4, 3).T), [0, 8], -1)
partial(torch.from_numpy(np.arange(24).reshape(4, 3, 2).transpose(2, 1, 0)), (slice(None), [0, 9]), -1)
partial(torch.tensor(np.arange(12).reshape(3, 4)), [0, 8], torch.from_numpy(np.array([[7, 1], [8, 2], [9, 3], [10, 4]]).T))


def state(t, k, value):
    # (the tensor left behind, whatever is raised: where PyTorch refuses before it writes, nothing is written)
    try:
        t[k] = value
    except Exception:
        pass
    print(t.tolist())


x = torch.tensor([1, 2, 3])
state(x, [0, 8], torch.tensor([5.5, 6.5]))
state(x, [0, 8], x[1:])
state(x, [0, 8], x[0])
x = torch.tensor([0, 8, 3])
state(x, x[:2], 5)
state(torch.tensor(np.arange(18).reshape(2, 3, 3)), (0, slice(None), [0, 8]), torch.tensor([[20, 21, 22], [23, 24, 25]]))
state(torch.tensor([1, 2, 3]), (None,) * 33 + ([0, 8],), 5)
state(torch.tensor([1, 2, 3]), np.array([8, 0])[::-1], 5)
state(torch.tensor([1, 2, 3]), [0, 8], torch.tensor([[5, 6]]))
state(torch.from_numpy(np.arange(8).reshape(2, 2, 2).transpose(1, 2, 0)), (slice(1, None, 2), [0, 8], slice(None)), -1)
state(torch.tensor(np.arange(24).reshape(2, 3, 4)), (slice(None), 1, [0, 8]), -1)
state(torch.tensor([[1, 2], [3, 4]]), ([0, 8], True), 5)
state(torch.tensor([[1, 2], [3, 4]]), ([0, 8], torch.tensor(True)), 5)
state(torch.tensor([[1, 2], [3, 4]]), (True, [0, 8], slice(None)), 5)
state(torch.tensor([[1, 2], [3, 4]]), ([0, 8], False), 5)
state(torch.tensor([[1, 2], [3, 4]]), ([True, True], [0, 8]), 5)
state(torch.tensor([1, 2, 3]), [[0, 8]], 5)
state(torch.tensor([1, 2, 3]), ([[0, 8]],), 5)
state(torch.tensor([[1, 2], [3, 4]]), [[0, 1], [1, 9]], 5)
state(torch.tensor([[1, 2], [3, 4]]), ([[0, 1], [1, 9]],), 5)
y = torch.tensor([[1, 2, 3], [4, 5, 6]])
s(lambda: y[[[0, 1], [1, 2]]])
s(lambda: y[[0, slice(None)]])
s(lambda: y[True, 0, 1])

# (a tuple inside the key indexes as a list does: written in place, and an out-of-bounds one is IndexError after
# PyTorch's writes up to it)
x = torch.tensor([[1, 2, 3], [4, 5, 6]])
try:
    x[:, (0, 8)] = 9
except Exception as e:
    print(type(e).__name__)
print(x.tolist())
x = torch.tensor([[1, 2, 3], [4, 5, 6]])
x[[0, (1, 2)]] = 9
print(x.tolist())

# (an integer is selected before the other indices: the slice's axis stays first, for a tuple and a list alike)
x = torch.tensor([[[1, 2, 3], [4, 5, 6]]])
print(x[0, :, (0, 2)].tolist(), x[0, :, [0, 2]].tolist(), x[:, 1, [0, 2]].tolist(), x[0, [1, 0], 2].tolist())
x[0, :, (0, 2)] = torch.tensor([[10, 11], [12, 13]])
print(x.tolist())

# (a boolean list mask indexes as many axes as it has, beside an integer: Codex's narrow check on #10458)
m = [[True, False], [False, True]]
x = torch.tensor([[[0, 1], [2, 3]], [[4, 5], [6, 7]]])
print(x[m, 1].tolist(), x[m, None, 1].tolist(), x[None, m, 0].tolist(), x[m, :].tolist())
x[m, 1] = -1
print(x.tolist())

# (a 0-d bool adds an axis and indexes none, after the integers are selected; an empty mask indexes all its axes; a mask
# of the wrong shape is refused: Codex's narrow check on #10458)
x = torch.tensor([[1, 2], [3, 4]])
keep = x[0, 0] > 0
print(x[keep, 1].tolist(), x[1, keep].tolist(), x[keep, 1, keep].tolist())
x[keep, 1] = -1
print(x.tolist())
y = torch.tensor([[[0, 1, 2], [3, 4, 5]], [[6, 7, 8], [9, 10, 11]]])
print(y[-1, :, True].tolist(), y[0, ..., np.array(True)].tolist())
z = torch.zeros((2, 0, 3), dtype=torch.int64)
e = torch.zeros((2, 0), dtype=torch.bool)
print(z[e, 1].tolist(), tuple(z[e, 1].shape))
try:
    y[0, e]
except IndexError as err:
    print("IndexError", err)
