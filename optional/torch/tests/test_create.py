import numpy as np
import torch

# Tensors made from Python data and numpy arrays, by the factories, and their dtypes, shapes and reprs: PyTorch's
# float32 default, its integer and boolean dtypes, its print forms (integer-valued, fixed, scientific, nan and inf,
# empty, nested, summarized) and its errors for ragged or non-numeric data


def show(f):
    try:
        t = f()
        print(repr(t), t.dtype, t.shape)
    except Exception as e:
        print(type(e).__name__, e)


for d in ([0.5, 2.0], [3, 4], [False, True], [2, 0.25], [[5, 6], [7, 8]], 2.5, 9, False, [], [[]], [2 - 1j],
          [[0.1, 20.0, 300.5], [4.0, -5.0, 6.0]], [1e-6, 1.0], [2e9, 1.0], [float("nan"), float("-inf"), 0.5],
          [0.0, -0.0], [987654321.0], [[[1, 2], [3, 4]], [[5, 6], [7, 8]]], [3.0, -1.75, 250.125], -0.0):
    show(lambda: torch.tensor(d))
for d in (np.array([0.5, 1.5]), np.array([1, 2], dtype=np.int32), np.array([7, 8], dtype=np.uint8),
          np.array([[True, False]])):
    show(lambda: torch.tensor(d))
show(lambda: torch.tensor([[1, 2], [3]]))
show(lambda: torch.tensor([1, "x"]))
show(lambda: torch.tensor([1, 2], dtype=torch.float64))
show(lambda: torch.tensor([1.5, 2.5], dtype=torch.int32))
show(lambda: torch.zeros(2, 3))
show(lambda: torch.ones((2,), dtype=torch.int64))
show(lambda: torch.full((2, 2), 7))
show(lambda: torch.full((3,), 1.5))
show(lambda: torch.eye(3))
show(lambda: torch.eye(2, 3, dtype=torch.float64))
show(lambda: torch.zeros(0))
show(lambda: torch.zeros(0, 3))
show(lambda: torch.zeros(0, dtype=torch.int64))
show(lambda: torch.ones_like(torch.tensor([[1, 2]])))
show(lambda: torch.zeros_like(torch.tensor([1.5]), dtype=torch.float64))
show(lambda: torch.tensor(np.arange(1500.0)))
show(lambda: torch.tensor(np.arange(1200).reshape(40, 30)))
show(lambda: torch.Tensor([1, 2]))
show(lambda: torch.from_numpy(np.array([1.0, 2.0])))
print(repr(torch.float32), torch.float is torch.float32, torch.double is torch.float64, torch.long is torch.int64)
print(torch.float32.is_floating_point, torch.int64.is_floating_point, torch.complex64.is_complex, torch.float64.itemsize)
print(torch.get_default_dtype(), repr(torch.Size([3, 4])), torch.Size([3]) == (3,), torch.Size([2, 3]).numel())
print(repr(torch.device("cpu")), torch.tensor([1.0]).device, torch.cuda.is_available())

# The factories' out=: the result written into out, which is returned, in out's dtype (an explicit dtype must match
# it); out resized to the result's shape in place, keeping its data when it shrinks (its views see the result)
a = torch.zeros(2)
print(torch.full((2,), 3, out=a) is a, a)
b = torch.zeros(2, 2)
print(torch.eye(2, out=b) is b, b)
c = torch.ones(2)
print(torch.zeros(2, out=c) is c, c)
print(torch.ones(2, 2, out=c) is c, c)
show(lambda: torch.full((2,), 2.5, out=torch.zeros(2, dtype=torch.int64)))
show(lambda: torch.full((2,), -3.7, out=torch.zeros(2, dtype=torch.int32)))
show(lambda: torch.full((2,), -1, out=torch.zeros(2, dtype=torch.uint8)))
show(lambda: torch.full((2,), True, out=torch.zeros(2)))
show(lambda: torch.full((2,), 2.5, out=torch.zeros(2, dtype=torch.complex128)))
show(lambda: torch.full((2,), np.int16(5), out=torch.zeros(2)))
show(lambda: torch.full((2,), torch.tensor(2.5), out=torch.zeros(2, dtype=torch.int32)))
show(lambda: torch.full((2,), 2.5, dtype=torch.float32, out=torch.zeros(2)))
show(lambda: torch.full((2,), 300, out=torch.zeros(2, dtype=torch.uint8)))
show(lambda: torch.full((2,), float("nan"), out=torch.zeros(2, dtype=torch.int64)))
show(lambda: torch.full((2,), 1 + 2j, out=torch.zeros(2)))
show(lambda: torch.full((2,), 300, dtype=torch.float64, out=torch.zeros(2, dtype=torch.uint8)))
show(lambda: torch.zeros(2, dtype=torch.float64, out=torch.zeros(2)))
show(lambda: torch.eye(2, dtype=torch.int64, out=torch.ones(2, 2)))
show(lambda: torch.ones(1, dtype=torch.float32, out=torch.zeros(1, dtype=torch.uint16)))
show(lambda: torch.ones(3, out=torch.zeros(2, dtype=torch.int64)))
show(lambda: torch.ones(3, out=torch.zeros(0)))
show(lambda: torch.ones(2, 3, out=torch.zeros(6)))
show(lambda: torch.ones(size=(2,), out=torch.zeros(2, dtype=torch.bool)))
show(lambda: torch.eye(2, 3, out=torch.ones(1)))
show(lambda: torch.eye(3, out=torch.ones(3, 3, dtype=torch.int64)))
show(lambda: torch.eye(2, out=torch.ones(2, 2, dtype=torch.bool)))
show(lambda: torch.eye(2, 0, out=torch.ones(2, 2)))
show(lambda: torch.empty(2, out=torch.tensor([5.0, 6.0])))
show(lambda: torch.zeros(2, out=None))
show(lambda: torch.full((), 2.0, out=torch.zeros(())))
show(lambda: torch.zeros(2, out=[1, 2]))
show(lambda: torch.full((2,), 1, out=np.zeros(2)))
x = torch.zeros(4)
y = x[1:3]
print(torch.full((2,), 5.0, out=y) is y, x)
x = torch.zeros(2, 3)
print(torch.full((2,), 9.0, out=x[:, 1]), x)
x = torch.zeros(4)
y = x[2:]
print(torch.full((3,), 9.0, out=x), y, x.shape)
n = np.zeros(4)
t = torch.from_numpy(n)
print(torch.full((2,), 4.0, out=t), n)
n = np.zeros(4)
t = torch.from_numpy(n)
print(torch.full((2, 2), 4.0, out=t), n)
x = torch.ones(2)
print(torch.zeros(5, out=x), x.shape)

# out= resized within its storage, as PyTorch keeps it: a shrunk tensor grown back, a view grown into its base, a
# strided view given a new shape (contiguous from its first element); a grown tensor keeps its data (empty shows it)
a = torch.tensor([3, 4, 5, 6])
print(torch.empty(2, out=a), torch.empty(4, out=a), a.shape)
a = torch.tensor([3, 4])
print(torch.empty(4, out=a)[:2], a.shape)
x = torch.zeros(3)
print(torch.ones(2, out=x[0]), x)
x = torch.tensor([[1, 2, 3], [4, 5, 6]])
print(torch.ones(1, 2, out=x[:, 1]), x)
x = torch.tensor([[1, 2, 3], [4, 5, 6]])
print(torch.zeros(3, out=x[:, 1]), x)
print(torch.eye(1, 2, out=x[1]), x)
n = np.array([1.0, 2.0, 3.0, 4.0])
t = torch.from_numpy(n)
print(torch.empty(2, out=t), torch.full((4,), 7.0, out=t), n)
# (full: out resized before its fill is range-checked; the fill's type checked before dtype and out)
a = torch.tensor([7, 8, 9], dtype=torch.uint8)
show(lambda: torch.full((2,), 300, out=a))
print(a)
show(lambda: torch.full((2,), "x", dtype=torch.float64, out=torch.zeros(2)))
show(lambda: torch.full((2,), "x", out=[]))
show(lambda: torch.full((2,), None, dtype="x"))
show(lambda: torch.eye(2, out=[]))
show(lambda: torch.eye(2, 3, out=np.zeros(2)))
# (a number in a dtype as PyTorch converts it: a float truncated into an integer range, a complex into bool when
# nonzero, complex64 range-checked)
for v, d in ((127.9, torch.int8), (128.0, torch.int8), (-128.5, torch.int8), (255.9, torch.uint8), (-0.5, torch.uint8),
             (2147483647.5, torch.int32), (1j, torch.bool), (0j, torch.bool), (1e40 + 0j, torch.complex64),
             (1e40, torch.complex64), (1e40j, torch.complex64), (float("inf"), torch.complex64), (1e40, torch.complex128),
             (np.float64(127.9), torch.int8), (torch.tensor(127.9, dtype=torch.float64), torch.int8)):
    show(lambda: torch.full((2,), v, dtype=d))
show(lambda: torch.full((2,), 127.9, out=torch.zeros(2, dtype=torch.int8)))
show(lambda: torch.full_like(torch.zeros(2, dtype=torch.int8), 127.9))
show(lambda: torch.tensor([127.9], dtype=torch.int8))
show(lambda: torch.tensor([1j, 0j], dtype=torch.bool))
show(lambda: torch.tensor([1e40], dtype=torch.complex64))
x = torch.tensor([1, 2], dtype=torch.int8)
x[0] = 127.9
b = torch.tensor([False, False])
b[0] = 1j
c = torch.zeros(1, dtype=torch.complex64)
show(lambda: c.__setitem__(0, 1e40))
print(x, b, c)
print(torch.ones(2, out=torch.tensor(np.asfortranarray(np.zeros((2, 2))))))

# (out= on a tensor from_numpy made of a slice: its storage is that slice, so a result that doesn't fit is PyTorch's
# not-resizable error and the whole NumPy array is kept; a view of a whole array's tensor may grow within the array)
def np_slice(label, fn, part):
    n = np.array([2, 3, 99, 100])
    a = torch.from_numpy(n[part])
    try:
        fn(a)
        print(label, "ok", n.tolist())
    except Exception as e:
        print(label, type(e).__name__, e, n.tolist())


np_slice("ones slice", lambda a: torch.ones(3, out=a), slice(0, 2))
np_slice("zeros slice", lambda a: torch.zeros(3, out=a), slice(0, 2))
np_slice("full slice", lambda a: torch.full((3,), 7, out=a), slice(0, 2))
np_slice("eye slice", lambda a: torch.eye(2, out=a), slice(0, 2))
np_slice("ones offset slice", lambda a: torch.ones(3, out=a), slice(1, 3))
np_slice("ones view of whole", lambda a: torch.ones(3, out=a[:2]), slice(0, 4))

# (each tensor keeps the storage of its own from_numpy call, though another tensor wraps the whole array first: the
# slice's out= is still PyTorch's not-resizable error, the whole array kept; the whole array's tensor may be written)
for label, part in (("ones slice after whole", slice(0, 2)), ("ones offset slice after whole", slice(1, 3))):
    n = np.array([2, 3, 99, 100])
    whole = torch.from_numpy(n)
    a = torch.from_numpy(n[part])
    try:
        torch.ones(3, out=a)
        print(label, "ok", n.tolist())
    except Exception as e:
        print(label, type(e).__name__, e, n.tolist())
    torch.full((4,), 5, out=whole)
    print(label, "whole", n.tolist())

# (a view keeps the storage of the tensor it views, whatever other tensors wrap the array; a strided array's storage
# runs from its first element to its last: Codex's narrow check on #10457)
def np_case(label, regs, fn):
    n = np.array([2, 3, 4, 99])
    ts = [torch.from_numpy(n[p]) for p in regs]
    try:
        fn(ts)
        print(label, "ok", n.tolist())
    except Exception as e:
        print(label, type(e).__name__, e, n.tolist())


np_case("view of a slice beside an overlapping slice", (slice(0, 3), slice(2, None)), lambda ts: torch.ones(2, out=ts[0][2:]))
np_case("view of the whole beside a slice", (slice(None), slice(0, 2)), lambda ts: torch.ones(3, out=ts[0][:1]))
np_case("a slice registered before the whole", (slice(0, 2), slice(None)), lambda ts: torch.ones(3, out=ts[1]))
np_case("a strided slice", (slice(None, None, 2),), lambda ts: torch.ones(3, out=ts[0]))
np_case("a strided slice past its last element", (slice(None, None, 2),), lambda ts: torch.ones(4, out=ts[0]))
