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
