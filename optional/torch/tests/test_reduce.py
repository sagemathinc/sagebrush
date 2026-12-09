import torch

# Reductions: sums and products (integers and bools to int64), means (floating only), std and var (unbiased by
# default, correction=), max and min with and without dim (values and indices), argmax/argmin, all/any,
# count_nonzero, cumsum, and the norms; with PyTorch's errors


def s(f):
    try:
        r = f()
        print(repr(r))
    except Exception as e:
        print(type(e).__name__, e)


f = torch.tensor([[1.5, -2.0, 3.0], [4.0, 0.5, -6.0]])
i = torch.tensor([[1, 2, 3], [4, 5, 6]])
b = torch.tensor([True, False, True])
for g in (lambda: f.sum(), lambda: i.sum(), lambda: b.sum(), lambda: f.sum(0), lambda: f.sum(dim=1, keepdim=True),
          lambda: torch.sum(f), lambda: f.sum(dim=(0, 1)), lambda: i.sum(dtype=torch.float32),
          lambda: torch.tensor([1, 2], dtype=torch.int32).sum(), lambda: f.mean(), lambda: i.mean(), lambda: f.mean(1),
          lambda: f.mean(dim=0, keepdim=True), lambda: torch.mean(f, 1), lambda: f.prod(), lambda: i.prod(),
          lambda: f.std(), lambda: f.var(), lambda: f.std(unbiased=False), lambda: f.std(0), lambda: f.std(correction=0),
          lambda: f.max(), lambda: f.max(0), lambda: f.max(dim=1).values, lambda: f.max(dim=1).indices,
          lambda: f.max(1, keepdim=True), lambda: f.argmax(), lambda: f.argmax(1), lambda: f.min(), lambda: torch.max(f, 1),
          lambda: f.min(dim=0), lambda: torch.argmin(f), lambda: torch.max(i), lambda: torch.tensor([2.0, 1.0, 2.0]).argmax(),
          lambda: torch.tensor([float("nan"), 1.0]).max(), lambda: torch.max(f, torch.tensor(2.5)), lambda: f.cumsum(0),
          lambda: i.cumsum(1), lambda: f.abs().sum(-1), lambda: f.mean(dim=5), lambda: torch.tensor([]).sum(),
          lambda: torch.tensor([]).max(), lambda: f.all(), lambda: b.any(), lambda: torch.count_nonzero(b),
          lambda: f.norm(), lambda: torch.linalg.norm(f), lambda: torch.norm(f, dim=1), lambda: torch.linalg.norm(f, ord=1),
          lambda: torch.linalg.norm(torch.tensor([3.0, 4.0])), lambda: torch.linalg.vector_norm(f, ord=1),
          lambda: torch.linalg.matrix_norm(f), lambda: torch.norm(i), lambda: f.norm(p=1)):
    s(g)
m = f.max(1)
v, k = m
print(type(m).__name__, v, k, m[0], len(m))
print(torch.tensor([0.25] * 10).sum().item(), f.sum().item(), round(f.std().item(), 4))
