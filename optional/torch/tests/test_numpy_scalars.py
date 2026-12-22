import operator

import numpy as np
import torch

# A NumPy scalar as a number: PyTorch reads its kind and not its dtype (an integer is an int64, a float or a bool the
# default float, a complex128 the default complex), in torch.where, the operators on either side, clamp, full, arange
# and linspace.  A tensor made from one has its dtype.  (test_refuse.py has complex64.)


def show(name, f):
    try:
        r = f()
        print(name, r.dtype, r.tolist())
    except Exception as e:
        print(name, type(e).__name__, str(e).split("\n")[0])


c = torch.tensor([True, False])
print(torch.where(c, torch.tensor([1, 2]), np.float64(0.1)), torch.where(c, input=torch.tensor([1, 2]), other=np.float64(0.1)))
scalars = [np.bool_(True), np.int8(3), np.uint8(3), np.int32(3), np.int64(3), np.uint64(3), np.float32(0.1),
           np.float64(0.1), np.complex128(2 + 1j)]
others = [torch.tensor([True, False]), torch.tensor([1, 2], dtype=torch.uint8), torch.tensor([1, 2], dtype=torch.int8),
          torch.tensor([1, 2]), torch.tensor([1.5, 2.5]), torch.tensor([1.5, 2.5], dtype=torch.float64),
          torch.tensor([1j, 2.0]), torch.tensor(2, dtype=torch.int16), torch.tensor(2.5, dtype=torch.float64),
          True, 2, 0.1, 1j]
for v in scalars:
    n = type(v).__name__
    for t in others:
        show("where %s %s" % (n, t.dtype if isinstance(t, torch.Tensor) else repr(t)), lambda: torch.where(c, v, t))
    for w in scalars:
        show("where %s %s" % (n, type(w).__name__), lambda: torch.where(c, v, w))
torch.set_default_dtype(torch.float64)
for v in scalars:
    show("float64 where %s" % type(v).__name__, lambda: torch.where(c, torch.tensor([1, 2]), v))
torch.set_default_dtype(torch.float32)

t = torch.tensor([1, 2])
f = torch.tensor([1.5, 2.5])
for v in scalars:
    n = type(v).__name__
    for op in ("add", "sub", "mul", "truediv", "eq", "ne", "lt", "ge"):
        g = getattr(operator, op)
        show("%s %s" % (op, n), lambda: g(t, v))
        # (divisors with exact reciprocals: PyTorch multiplies by the reciprocal, a last bit off for others)
        show("%s %s, first" % (op, n), lambda: g(v, f if op != "truediv" else torch.tensor([2.0, 4.0])))
    show("alpha " + n, lambda: torch.add(f, f, alpha=v))
    show("clamp " + n, lambda: torch.clamp(t, v))
    show("full " + n, lambda: torch.full((2,), v))
    show("full_like " + n, lambda: torch.full_like(t, v))
    show("arange " + n, lambda: torch.arange(v) if type(v) is not np.complex128 else torch.tensor(0))
    show("linspace " + n, lambda: torch.linspace(0, v, 2) if type(v) is not np.complex128 else torch.tensor(0))
    print("result_type", n, torch.result_type(t, v))
for v in (np.int8(3), np.float64(0.1), np.float32(0.5), np.complex128(1j), np.bool_(True)):
    print("tensor", type(v).__name__, torch.tensor(v).dtype)
t += np.int8(3)
print(t, t == np.int64(4), t[t == np.int64(4)])
# (out of an int64's range, as an argument)
for g in (lambda: torch.where(c, t, np.uint64(2**63)), lambda: torch.full((2,), np.uint64(2**63)), lambda: torch.clamp(t, np.uint64(2**64 - 1)),
          lambda: torch.where(c, f, np.float64(1e300)), lambda: torch.where(c, torch.tensor([1, 2], dtype=torch.uint8), np.int64(300))):
    show("range", g)
big = np.uint64(2**63)
print("beyond", t == big, t != big, big == t)

# The functions with a number first (a Python one too), and with two
u = torch.tensor([5, 7], dtype=torch.uint8)
for v in scalars + [True, 2, 0.5, 1j]:
    n = type(v).__name__
    for w in (torch.tensor([1, 2]), torch.tensor([1.0, 2.0]), torch.tensor([True, False]), u, torch.tensor(2, dtype=torch.uint8),
              torch.tensor(2.0), 2, 0.5):
        k = str(w.dtype) if isinstance(w, torch.Tensor) else repr(w)
        for g in (torch.add, torch.sub, torch.mul):
            show("%s(%s, %s)" % (g.__name__, n, k), lambda: g(v, w))
    show("div(%s, t)" % n, lambda: torch.div(v, torch.tensor([2, 4])))
    show("add(2, 3, alpha=%s)" % n, lambda: torch.add(2, 3, alpha=v))
for a in (0, 1, 2, -1, np.int8(2)):
    print("sub alpha", a, torch.sub(u, u, alpha=a), torch.sub(u, 3, alpha=a), torch.add(u, u, alpha=a), torch.sub(t, t, alpha=a))

# In place: the tensor's other names see it, and its dtype stays
for v in (np.int8(3), np.float64(2), np.bool_(True), np.complex128(1j), 3, 2.0, True, torch.tensor([3, 2]), torch.tensor(2.0)):
    for d in (torch.int64, torch.float32, torch.uint8, torch.bool):
        for op in ("iadd", "isub", "imul", "itruediv", "ifloordiv", "imod", "ipow", "iand", "ior", "ixor"):
            if op == "ipow" and d is torch.bool:
                continue  # (PyTorch has bool ** True)
            a = x = torch.tensor([7, 1]).to(d)

            def g():
                y = getattr(operator, op)(x, v)
                assert y is a
                return a
            show("%s %s %s" % (op, d, type(v).__name__), g)
print("clamp", torch.tensor([1.0, 3.0]).clamp(np.complex128(2)), torch.tensor([1.0, 3.0]).clamp(max=2 + 0j), torch.tensor(1.0).clamp(2 + 0j))
print("pow", torch.tensor([1, 2]) ** np.float64(1e300), torch.tensor([1, 2]) ** 1e300, 1e300 ** torch.tensor([1.0, 0.0]),
      np.int16(300) ** torch.tensor([1, 3], dtype=torch.uint8), torch.tensor([0.5, 2.0]) ** 1e300)
show("pow", lambda: torch.tensor([1, 3], dtype=torch.uint8) ** 300)
b = torch.tensor([False, True])
b[0] = np.complex128(1j)
print(b)
for g in (torch.maximum, torch.minimum):
    show(g.__name__, lambda: g(2, torch.tensor([1, 3])))

# alpha in the result's range, and operands that share memory in place
for v in (300, -200, 2**40, 1e300, float("inf"), 2 + 0j):
    for d in (torch.uint8, torch.int8, torch.float32, torch.float64, torch.complex64):
        w = torch.tensor([5, 3]).to(d)
        show("alpha %r %s" % (v, d), lambda: torch.sub(w, w, alpha=v))
for name, h in (("shift", lambda q: (q[1:], q[:-1])), ("interleaved", lambda q: (q[::2], q[1::2])), ("halves", lambda q: (q[:3], q[3:])),
                ("gaps", lambda q: (q[:3], q[::2])), ("same", lambda q: (q[1:4], q[1:4])), ("element", lambda q: (q, q[1])),
                ("0-d", lambda q: (q[1], q[1])), ("one", lambda q: (q[1:2], q[1])), ("added dim", lambda q: (q[None], q))):
    for op in ("iadd", "itruediv", "ifloordiv", "ipow"):
        q = torch.tensor([8.0, 4.0, 2.0, 3.0, 5.0, 6.0])
        show(op + " " + name, lambda: getattr(operator, op)(*h(q)))
        print(q)
