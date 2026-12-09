import torch

# Products: dot, @/matmul (vector, matrix, batched), mm, mv, outer and einsum, and PyTorch's errors for mismatched
# shapes and dtypes


def s(f):
    try:
        r = f()
        print(repr(r))
    except Exception as e:
        print(type(e).__name__, e)


f = torch.tensor([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])
i = torch.tensor([[1, 2], [3, 4]])
for g in (lambda: torch.dot(torch.tensor([1.0, 2.0, 3.0]), torch.tensor([4.0, 5.0, 6.0])),
          lambda: torch.dot(torch.tensor([1, 2]), torch.tensor([3, 4])),
          lambda: torch.dot(torch.tensor([1, 2]), torch.tensor([3.0, 4.0])), lambda: torch.dot(f, f),
          lambda: torch.dot(torch.ones(3), torch.ones(4)), lambda: f @ torch.tensor([1.0, 0.0, -1.0]),
          lambda: torch.mm(f, torch.ones(3, 2)), lambda: torch.mv(f, torch.ones(3)), lambda: torch.matmul(f, torch.ones(3)),
          lambda: torch.outer(torch.tensor([1.0, 2.0]), torch.tensor([3.0, 4.0])), lambda: torch.einsum("ij->j", f),
          lambda: torch.einsum("ij,kj->ik", f, f), lambda: f @ torch.ones(2),
          lambda: i @ torch.tensor([[1.0, 2.0], [3.0, 4.0]]), lambda: i @ i, lambda: torch.mv(i, torch.tensor([1.0, 2.0])),
          lambda: torch.tensor([1.0, 2.0]) @ torch.tensor([3.0, 4.0]), lambda: torch.ones(3) @ torch.ones(4),
          lambda: torch.matmul(torch.ones(2, 3, 4), torch.ones(4, 5)).shape, lambda: f.mm(torch.eye(3)),
          lambda: f[0].dot(f[1]), lambda: torch.tensor([0.1, 0.2, 0.3]) @ torch.tensor([0.3, 0.2, 0.1])):
    s(g)
