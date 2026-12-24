import numpy as np
import torch

# What this package refuses by name (Sagebrush's own messages: PyTorch has these): autograd, torch.nn and the other
# training modules, devices other than the CPU, and PyTorch's random streams; and what it accepts as a no-op


for f in (lambda: torch.tensor([1.0], requires_grad=True), lambda: torch.zeros(2, requires_grad=True),
          lambda: torch.tensor([1.0]).backward(), lambda: torch.tensor([1.0]).requires_grad_(),
          lambda: torch.tensor([1.0], device="cuda"), lambda: torch.device("mps"), lambda: torch.nn,
          lambda: torch.optim, lambda: torch.randn(3), lambda: torch.manual_seed(0), lambda: torch.nonexistent,
          lambda: torch.as_tensor(torch.tensor([1]), device="cuda"), lambda: torch.rand_like(torch.ones(1)),
          lambda: torch.ones(2).uniform_(), lambda: torch.utils):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
import torch.nn
import torch.optim
for f in (lambda: torch.nn.Linear, lambda: torch.optim.SGD):
    try:
        print(f())
    except NotImplementedError as e:
        print(type(e).__name__, e)
t = torch.tensor([1.0, 2.0], device="cpu", requires_grad=False)
with torch.no_grad():
    print(t.requires_grad, t.grad, t.detach(), t.requires_grad_(False), torch.cuda.is_available())
# (a factory's out= that is a view or a NumPy array's tensor the result doesn't fit: PyTorch grows the storage under it)
x = torch.zeros(3)
try:
    torch.ones(2, out=x[2])
except NotImplementedError as e:
    print(type(e).__name__, e)
# (a NumPy array's tensor: its storage is the array, which PyTorch doesn't resize: its RuntimeError, not a refusal)
n = np.zeros(2)
try:
    torch.full((3,), 4.0, out=torch.from_numpy(n))
except RuntimeError as e:
    print(type(e).__name__, e)
print(x, n)
# A complex64 as a number is the whole number (PyTorch reads its real part only, with a ComplexWarning)
z = np.complex64(2 + 1j)
print(torch.where(torch.tensor([True, False]), torch.tensor([1, 2]), z), torch.tensor([1, 2]) * z, z + torch.tensor([1.5]),
      torch.full((2,), z), torch.linspace(0, z, 2), torch.result_type(torch.tensor([1]), z))
print(torch.add(torch.tensor([1.5]), torch.tensor([1.5]), alpha=np.complex64(2)), torch.linspace(0, np.complex64(2), 3, dtype=torch.float32),
      torch.arange(np.complex64(2), dtype=torch.float32))
# In place with an operand that shares some of the memory with gaps: as if from a copy. (PyTorch refuses operands without
# gaps, and here computes with elements it has already written: [[1, 2], [1, 4]] for the first)
import operator
for op, h in (("ifloordiv", lambda q: q[:, :1]), ("ixor", lambda q: q[:, :1]), ("iadd", lambda q: q[:, :1])):
    q = torch.tensor([[1, 2], [3, 4]])
    print(op, getattr(operator, op)(q, h(q)))
for op in ("iadd", "isub", "ixor"):
    q = torch.tensor([[1, 2, 3], [4, 5, 6]])
    y, z = q[:, 1:], q[:, :-1]
    print(op, getattr(operator, op)(y, z), q)
# alpha=-2**63 in a float: the number (PyTorch negates it in an int64, where it stays negative)
print(torch.sub(torch.tensor([1.0]), torch.tensor([1.0]), alpha=-2**63))
# A tensor of one number that bounds a small integer dtype: that number, as if given itself (PyTorch wraps it into the dtype)
x = torch.tensor([0, 1, 200], dtype=torch.uint8)
print(torch.clamp(x, torch.tensor(-1)), torch.clamp(x, max=torch.tensor(300)))
for kw in ({"min": torch.tensor(300)}, {"max": torch.tensor(-1)}):
    try:
        print(torch.clamp(x, **kw))
    except RuntimeError as e:
        print(type(e).__name__, e)
