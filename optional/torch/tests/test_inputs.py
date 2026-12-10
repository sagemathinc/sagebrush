import warnings

import numpy as np
import torch

# What torch.tensor, the factories, torch.Size, torch.device and the dtypes accept: numpy scalars by their dtype,
# sequences of arrays and 0-d tensors, ranges, unsigned dtypes, PyTorch's errors for bad dtypes, overflow, bad fills
# and sizes, negative strides and pinned memory; read-only dtype and device attributes; number conversions


def s(f):
    try:
        r = f()
        print(repr(r) if not isinstance(r, torch.Tensor) else "%r %s" % (r, r.dtype))
    except Exception as e:
        print(type(e).__name__, e)


for g in (lambda: torch.tensor(np.float64(1)), lambda: torch.tensor(np.int16(3)), lambda: torch.tensor(np.complex128(1 + 2j)),
          lambda: torch.tensor([np.float64(1.2), 1.0]), lambda: torch.tensor([np.float32(1.5), 2]), lambda: torch.tensor(range(3)),
          lambda: torch.tensor([np.array([1, 2], dtype=np.int16), np.array([3, 4], dtype=np.int16)]),
          lambda: torch.tensor([torch.tensor(1.5), 2]), lambda: torch.tensor([torch.tensor([1, 2]), torch.tensor([3, 4])]),
          lambda: torch.tensor(["a"]), lambda: torch.tensor([1, "x"]), lambda: torch.tensor([1], dtype="float32"),
          lambda: torch.tensor([1], dtype=False), lambda: torch.tensor([128], dtype=torch.int8),
          lambda: torch.tensor([300.0], dtype=torch.uint8), lambda: torch.tensor([-1.5], dtype=torch.uint8),
          lambda: torch.tensor([1e40], dtype=torch.float32), lambda: torch.tensor([1j], dtype=torch.float32),
          lambda: torch.tensor([float("nan")], dtype=torch.int64), lambda: torch.tensor([2.5e9], dtype=torch.int32),
          lambda: torch.from_numpy(np.array([65535], dtype=np.uint16)), lambda: torch.tensor(np.array([1], dtype=np.uint32)),
          lambda: torch.tensor(np.array([1, 2])[::-1]), lambda: torch.from_numpy(np.array([1, 2])[::-1]),
          lambda: torch.tensor([1], pin_memory=True), lambda: torch.ones(2, dtype=torch.uint16),
          lambda: torch.full((2,), [1, 2]), lambda: torch.full((2,), 128, dtype=torch.int8),
          lambda: torch.full((2,), 1 + 2j, dtype=torch.float32), lambda: torch.full((2,), True),
          lambda: torch.full_like(torch.tensor([0, 0]), [1, 2]), lambda: torch.full((1,), np.float64(1.25)),
          lambda: torch.full((1,), np.int16(7)), lambda: torch.full((1,), np.bool_(True)), lambda: torch.ones(size=(2,)), lambda: torch.zeros(),
          lambda: torch.full(2, 7), lambda: torch.zeros(2, -1), lambda: torch.Size([2.5, 3]),
          lambda: torch.Size([True, np.int64(2), torch.tensor(3)]), lambda: torch.Size([1, 2])[0:1],
          lambda: torch.Size([1]) + (2,), lambda: torch.Size([1]) * 2, lambda: torch.Tensor(), lambda: torch.Tensor(torch.Size([2, 3])).shape,
          lambda: torch.Tensor(2, 3).shape, lambda: torch.device("cpu:0"), lambda: torch.device("cpu", 3).index,
          lambda: torch.device("cpu") == "cpu", lambda: torch.device("cpu") == torch.device("cpu:0"),
          lambda: torch.device("cpu") == torch.device("cpu"), lambda: torch.int32.to_complex(), lambda: torch.float32.to_complex(),
          lambda: complex(torch.tensor(1 + 2j)), lambda: int(torch.tensor(1 + 0j)), lambda: torch.tensor([[1, 2]]).size(torch.tensor(1)),
          lambda: bool(torch.tensor([])), lambda: format(torch.tensor([1, 2]), ">30"), lambda: format(torch.tensor([1, 2]), "")):
    s(g)
for f in (lambda: setattr(torch.float32, "is_floating_point", False), lambda: setattr(torch.tensor(1).device, "type", "x")):
    try:
        f()
    except AttributeError:
        print("AttributeError")
print(torch.float32.is_floating_point, torch.tensor(1.0).device.type)

# A NumPy complex64 fill is read as PyTorch reads a Scalar, through float(): its real part, with NumPy's ComplexWarning,
# the default float when no dtype is given; a NumPy complex128 is a Python complex, checked as one
for g in (lambda: torch.full((1,), np.complex64(1 + 2j), dtype=torch.float32), lambda: torch.full((1,), np.complex64(1 + 2j)),
          lambda: torch.full((1,), np.complex64(1 + 0j)), lambda: torch.full((1,), np.complex64(1 + 2j), dtype=torch.complex64),
          lambda: torch.full((1,), np.complex64(1 + 2j), dtype=torch.int8), lambda: torch.full((1,), np.complex64(-1 + 2j), dtype=torch.uint8),
          lambda: torch.full((1,), np.complex64(300 + 2j), dtype=torch.int8), lambda: torch.full((1,), np.complex64(1 + 2j), dtype=torch.bool),
          lambda: torch.full((1,), np.complex64(complex("nan+1j")), dtype=torch.int32),
          lambda: torch.full((1,), np.complex64(complex("inf+1j")), dtype=torch.float64),
          lambda: torch.full((1,), np.complex128(1 + 2j), dtype=torch.float32), lambda: torch.full((1,), np.complex128(1 + 2j)),
          lambda: torch.full((1,), np.complex128(1 + 0j), dtype=torch.float32),
          lambda: torch.full_like(torch.tensor([0.0, 0.0]), np.complex64(1 + 2j)), lambda: torch.full_like(torch.tensor([0]), np.complex64(1 + 2j)),
          lambda: torch.full_like(torch.tensor([0j]), np.complex64(1 + 2j)), lambda: torch.full_like(torch.tensor([0.0]), np.complex128(1 + 2j)),
          lambda: torch.full((1,), np.float32(1.5)), lambda: torch.full((1,), np.float32(1e30), dtype=torch.int32),
          lambda: torch.full((1,), torch.tensor(1 + 2j, dtype=torch.complex64), dtype=torch.float32)):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        s(g)
    print([type(x.message).__name__ for x in w])


@torch.no_grad
def f():
    return 1


print(f())


# A complex64 fill keeps its float32 real part (16777217.25 is 16777218, 2**-151 is 0); a float goes into an integer
# dtype from its minimum up to, not including, its maximum plus one; NumPy scalar subclasses are read by their class,
# not their item(); a bad size element is refused before the fill's warning
class C64(np.complex64):
    pass


class C128(np.complex128):
    pass


class F32(np.float32):
    pass


class F32Item(np.float32):
    def item(self):
        return 7.0


for g in (lambda: torch.full((1,), np.complex64(16777217.25 + 0j), dtype=torch.complex128),
          lambda: torch.full_like(torch.zeros(1, dtype=torch.complex128), np.complex64(16777217.25 + 0j)),
          lambda: torch.full((1,), np.complex64(16777217.25 + 1j), dtype=torch.float64),
          lambda: torch.full((1,), np.complex64(complex(2 ** -151, 1)), dtype=torch.bool),
          lambda: torch.full((1,), np.complex64(127.25 + 1j), dtype=torch.int8),
          lambda: torch.full_like(torch.zeros(1, dtype=torch.int8), np.complex64(127.25 + 1j)),
          lambda: torch.full((1,), np.complex64(255.25 + 1j), dtype=torch.uint8),
          lambda: torch.full((1,), np.complex64(65535.25 + 1j), dtype=torch.uint16),
          lambda: torch.full((1,), 127.99, dtype=torch.int8), lambda: torch.full((1,), 128.0, dtype=torch.int8),
          lambda: torch.full((1,), -128.0, dtype=torch.int8), lambda: torch.full((1,), -128.01, dtype=torch.int8),
          lambda: torch.full((1,), -0.01, dtype=torch.uint8), lambda: torch.full((1,), -0.0, dtype=torch.uint8),
          lambda: torch.full((1,), 2147483647.99, dtype=torch.int32), lambda: torch.full((1,), 2.0 ** 63, dtype=torch.int64),
          lambda: torch.full((1,), 9.223372036854775e18, dtype=torch.int64),
          lambda: torch.full((1,), 1.844674407370955e19, dtype=torch.uint64), lambda: torch.tensor([127.5], dtype=torch.int8),
          lambda: torch.tensor([255.5], dtype=torch.uint8), lambda: torch.tensor([128.0], dtype=torch.int8),
          lambda: torch.full_like(torch.zeros(1), C64(1 + 0j)), lambda: torch.full((1,), C64(1 + 2j)),
          lambda: torch.full_like(torch.zeros(1), C128(1 + 0j)), lambda: torch.full((1,), C128(1 + 0j)),
          lambda: torch.full_like(torch.zeros(1), F32(1.5)), lambda: torch.full((1,), F32(1.5)),
          lambda: torch.full_like(torch.zeros(1), F32Item(1.5)), lambda: torch.full((1,), F32Item(1.5)),
          lambda: torch.full(("x",), np.complex64(1 + 0j)), lambda: torch.full((2.5,), 1), lambda: torch.full((True,), 1),
          lambda: torch.full((None,), 1), lambda: torch.full((np.float64(2),), 1), lambda: torch.full((2, "x"), 1),
          lambda: torch.full((np.int64(2),), 1), lambda: torch.full((torch.tensor(2),), 1)):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        s(g)
    print([type(x.message).__name__ for x in w])


def st(v, d):
    t = torch.zeros(2, dtype=d)
    t[0] = v
    return t


for g in (lambda: st(127.5, torch.int8), lambda: st(128.0, torch.int8), lambda: st(255.5, torch.uint8)):
    s(g)
with warnings.catch_warnings():
    warnings.simplefilter("error")
    s(lambda: torch.full(("x",), np.complex64(1 + 0j)))
    s(lambda: torch.full_like(torch.zeros(1), np.complex64(1 + 0j)))
