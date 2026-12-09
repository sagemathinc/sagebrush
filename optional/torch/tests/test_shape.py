# Shapes: reshape and view (views, -1 inferred, PyTorch's errors), T, mT, t, transpose, permute, unsqueeze, squeeze,
# flatten, contiguous, cat (dtype promotion, the legacy empty 1-D rule) and stack; writes through views
import torch, warnings
warnings.simplefilter("always")
x = torch.arange(6.).reshape(2, 3)
y = torch.arange(24).reshape(2, 3, 4)
def s(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            print(r if not isinstance(r, torch.Tensor) else (r, r.shape, r.dtype))
        except Exception as e:
            print(type(e).__name__, str(e).split("\n")[0])
        for x_ in w:
            print("W", x_.category.__name__, str(x_.message)[:60])
for g in (lambda: x.reshape(3, 2), lambda: x.reshape(-1), lambda: x.reshape((3, -1)), lambda: x.reshape(4, 2),
          lambda: x.reshape(-1, -1), lambda: x.reshape(0, -1), lambda: torch.zeros(0, 3).reshape(-1, 0),
          lambda: x.view(3, 2), lambda: x.t().view(6), lambda: x.t().reshape(6), lambda: x.view(-1, 2),
          lambda: x.T, lambda: y.T, lambda: torch.tensor(5.).T, lambda: torch.arange(3).T, lambda: y.mT, lambda: torch.arange(3).mT,
          lambda: x.t(), lambda: y.t(), lambda: x.transpose(0, 1), lambda: y.transpose(-1, 0), lambda: x.transpose(0, 2),
          lambda: y.permute(2, 0, 1), lambda: y.permute((2, 0, 1)), lambda: y.permute(0, 1), lambda: y.permute(0, 0, 1),
          lambda: x.unsqueeze(0), lambda: x.unsqueeze(-1), lambda: x.unsqueeze(3), lambda: torch.zeros(1, 3, 1).squeeze(),
          lambda: torch.zeros(1, 3, 1).squeeze(0), lambda: torch.zeros(1, 3, 1).squeeze(1), lambda: torch.zeros(1, 3, 1).squeeze((0, 2)),
          lambda: y.flatten(), lambda: y.flatten(1), lambda: y.flatten(0, 1), lambda: torch.tensor(3.).flatten(), lambda: y.flatten(2, 1),
          lambda: torch.cat([x, x]), lambda: torch.cat((x, x), dim=1), lambda: torch.cat([x, torch.arange(3).reshape(1, 3)]),
          lambda: torch.cat([x, torch.tensor([])]), lambda: torch.cat([x, torch.zeros(2, 2)]), lambda: torch.cat([]),
          lambda: torch.cat([x, y]), lambda: torch.concat([x, x], 1), lambda: torch.stack([x, x]), lambda: torch.stack([x, x], dim=2),
          lambda: torch.stack([x, x.t()]), lambda: torch.stack([]), lambda: torch.stack([x, x], dim=3),
          lambda: x.t().is_contiguous(), lambda: x.t().contiguous().is_contiguous(), lambda: x.swapaxes(0, 1), lambda: x.swapdims(0, 1),
          lambda: torch.reshape(x, (6,)), lambda: torch.transpose(x, 0, 1), lambda: torch.permute(x, (1, 0)), lambda: torch.flatten(x),
          lambda: torch.unsqueeze(x, 1), lambda: torch.squeeze(x), lambda: torch.t(x), lambda: x.size(1), lambda: x.size(-3)):
    s(g)
v = x.view(6); v[0] = 100.; print(x[0, 0].item())
r = x.reshape(3, 2); r[0, 1] = -1.; print(x[0, 1].item())
t = x.T; t[2, 1] = 9.; print(x[1, 2].item())
u = x.unsqueeze(0); u[0, 1, 1] = 7.; print(x[1, 1].item())

# more: views of permuted and sliced tensors, 0-d and empty tensors, cat's dtype promotion
def s(f):
    try:
        r = f()
        print(r.tolist() if isinstance(r, torch.Tensor) else r, getattr(r, "shape", ""), getattr(r, "dtype", ""))
    except Exception as e:
        print(type(e).__name__, str(e).split("\n")[0])
x = torch.arange(24.).reshape(2, 3, 4)
p = x.permute(2, 0, 1)
b = torch.tensor([True, False])
for g in (lambda: p.view(4, 6), lambda: p.reshape(4, 6), lambda: x[:, 1].view(8), lambda: x[:, :, 0].view(6),
          lambda: x[0].view(-1), lambda: x[:, ::1].view(24), lambda: p.flatten(), lambda: p.flatten(1),
          lambda: torch.zeros(0, 3).flatten(), lambda: torch.zeros(2, 0, 3).flatten(0, 1),
          lambda: x.squeeze((0, 1)), lambda: torch.zeros(1, 1).squeeze(-1), lambda: torch.tensor(5.).squeeze(),
          lambda: torch.tensor(5.).unsqueeze(0), lambda: torch.tensor(5.).unsqueeze(-1), lambda: torch.tensor(5.).unsqueeze(1),
          lambda: torch.cat([b, torch.tensor([1, 2])]), lambda: torch.cat([torch.tensor([1, 2], dtype=torch.int32), torch.tensor([1.5])]),
          lambda: torch.cat([torch.tensor([1j]), torch.tensor([2.0])]), lambda: torch.cat([torch.tensor([]), torch.tensor([], dtype=torch.int64)]),
          lambda: torch.cat([torch.tensor(1.), torch.tensor(2.)]), lambda: torch.cat([x, x], -1).shape, lambda: torch.stack([b, b], -1),
          lambda: torch.stack([torch.tensor(1), torch.tensor(2)]), lambda: torch.stack([x[0], x[1]], dim=-2).shape,
          lambda: torch.tensor(5.).t(), lambda: torch.tensor([1., 2.]).t(), lambda: torch.tensor(5.).transpose(0, -1),
          lambda: torch.tensor(5.).permute(), lambda: torch.tensor([[1, 2]]).mT, lambda: x.transpose(1, 1).shape,
          lambda: x.view(2, -1, 2).shape, lambda: x.reshape([4, 6]).shape, lambda: x.view((24,)).shape,
          lambda: x.reshape(2, 3, 4, 1, 1).squeeze(4).shape, lambda: torch.reshape(x, [-1]).shape,
          lambda: torch.cat((x[0], x[1]), dim=0).shape, lambda: x.view_as(torch.zeros(4, 6)).shape):
    s(g)
y = torch.arange(6.).reshape(2, 3)
z = y.t().contiguous(); z[0, 0] = 50.; print(y[0, 0].item())
w = y.flatten(); w[0] = 9.; print(y[0, 0].item())
q = y.permute(1, 0); q[0, 1] = 8.; print(y[1, 0].item())
