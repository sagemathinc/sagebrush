import torch

# Element-wise arithmetic and comparisons with PyTorch's type promotion (dimensioned tensors, then 0-d tensors, then
# Python numbers, each by category), true division of integers, floor division and remainder signs, integer
# wrap-around, powers, broadcasting and its error, and the in-place forms


def s(f):
    try:
        r = f()
        print(repr(r), r.dtype if isinstance(r, torch.Tensor) else "")
    except Exception as e:
        print(type(e).__name__, e)


i = torch.tensor([4, -7, 9])
f = torch.tensor([0.5, 2.0, -3.25])
d = torch.tensor([1.0, 2.0, 3.0], dtype=torch.float64)
b = torch.tensor([True, False, True])
i32 = torch.tensor([5, 6, 7], dtype=torch.int32)
u8 = torch.tensor([250, 3, 4], dtype=torch.uint8)
for g in (lambda: i + 2.5, lambda: i / 2, lambda: i // 2, lambda: i % 3, lambda: i * 3, lambda: i + f, lambda: f + d,
          lambda: b + b, lambda: b + 1, lambda: b * 1.5, lambda: i32 + 1, lambda: i32 + torch.tensor(5),
          lambda: i32 + torch.tensor(5.0), lambda: f + torch.tensor(1.0, dtype=torch.float64), lambda: u8 + 10,
          lambda: u8 * 2, lambda: u8 + 300, lambda: i ** 2, lambda: i ** -1, lambda: f ** 2, lambda: 2 ** i,
          lambda: 2.0 ** i, lambda: -i, lambda: abs(f), lambda: -b, lambda: i / 0, lambda: i // 0, lambda: f / 0,
          lambda: i % 0, lambda: f > 0, lambda: i == torch.tensor([4.0, 0.0, 9.0]), lambda: f + torch.tensor([1.0, 2.0]),
          lambda: torch.tensor([[1.0], [2.0]]) * torch.tensor([10.0, 20.0, 30.0]), lambda: ~b, lambda: ~i,
          lambda: b & torch.tensor([True, True, False]), lambda: i & 1, lambda: f & 1, lambda: 10 - f, lambda: 1 / f,
          lambda: torch.tensor([7.0, -7.0]) % 3, lambda: torch.tensor([-7.5]) // 2, lambda: torch.tensor(3) / torch.tensor(2),
          lambda: torch.tensor([0.1, 0.2]) + torch.tensor([0.2, 0.1]), lambda: (f * 0.1).tolist(), lambda: f + 1j):
    s(g)
print(torch.result_type(u8, torch.tensor([1], dtype=torch.int8)), torch.result_type(i32, 2.5),
      torch.promote_types(torch.int32, torch.float32))
x = torch.tensor([1.0, 2.0, 3.0])
x += 1
x.mul_(2)
print(x, x.add(1, alpha=3), torch.add(x, x, alpha=2), torch.sub(x, 1), torch.mul(x, 2), torch.div(x, 4))
n = torch.tensor([1, 2])
s(lambda: n.add_(1.5))
n += 3
print(n, n.float(), n.double(), x.long(), x.int(), x.to(torch.float64), x.type(), n.type(), x.clone())
