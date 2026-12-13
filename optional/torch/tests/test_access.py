import torch

# Reading a tensor: its size and dimensions, indexing to rows, columns and 0-d tensors, item and tolist, the number
# conversions and their errors, len and iteration, and writing through an index


x = torch.tensor([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])
print(x[0], x[0, 1], x[:, 1], x[-1], x[0][1], x[1, ::2], x[None].shape, x[..., 0])
print(x[0, 1].item(), type(x[0, 1].item()).__name__, x.tolist(), x.size(), x.size(1), x.size(-2), x.dim(), x.ndim)
print(x.numel(), len(x), x.numpy().dtype, x.element_size(), x.is_floating_point(), x.dtype)
for row in x:
    print(row, row.shape)
print(f"{torch.tensor(3.14159):.2f}", float(torch.tensor(2.5)), int(torch.tensor(3)), bool(torch.tensor([0.0])))
i = torch.tensor([7, 8, 9])
print(i[1], i[1].item(), type(i[2].item()).__name__, [1, 2, 3, 4][torch.tensor(2)], i.element_size())
for f in (lambda: bool(torch.tensor([1.0, 2.0])), lambda: torch.tensor([1.0, 2.0]).item(), lambda: x.size(2),
          lambda: len(torch.tensor(1.0)), lambda: x[5], lambda: [1, 2][torch.tensor(1.0)]):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
x[0, 0] = 10
x[1] = torch.tensor([7.0, 8.0, 9.0])
print(x)
b = torch.tensor([True, False])
print(b[0], b.tolist(), b.dtype)
