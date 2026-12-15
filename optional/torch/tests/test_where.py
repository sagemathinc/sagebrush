import torch

# torch.where(condition), torch.nonzero and Tensor.nonzero: the indices of the nonzero elements as int64 tensors, for
# bool, integer, byte, floating (NaN is nonzero, -0.0 isn't) and complex inputs, 0-d and empty ones; and their errors


c = torch.tensor([[True, False], [False, True]])
w = torch.where(c)
print(w, type(w).__name__, w[0].dtype, [i.tolist() for i in w])
print(torch.where(condition=c), torch.nonzero(c, as_tuple=True), c.nonzero(as_tuple=True))
print(torch.nonzero(c), torch.nonzero(c).shape, c.nonzero(), torch.nonzero(c, as_tuple=False).dtype)
for t in (torch.tensor([0, 1, 2]), torch.tensor([0.0, float("nan"), -0.0, 2.5]), torch.tensor([0j, 1j]),
          torch.tensor([[[1, 0], [0, 1]]], dtype=torch.uint8), torch.tensor(5), torch.tensor(0), torch.tensor(True),
          torch.zeros(0), torch.zeros(2, 0, 3), torch.zeros(2, 3), torch.tensor([-3, 0], dtype=torch.int8)):
    print(torch.where(t), torch.nonzero(t))
x = torch.tensor([[1.0, -2.0], [0.0, 4.0]])
print(x[torch.where(torch.tensor([[True, False], [False, True]]))])
for f in (lambda: torch.where([True, False]), lambda: torch.where(3), lambda: torch.where(None),
          lambda: torch.where(c, torch.tensor([1])), lambda: torch.where(c, 1), lambda: torch.where(),
          lambda: torch.where(c, input=torch.tensor([1])), lambda: torch.where(c, c, c, c),
          lambda: torch.nonzero([1, 0])):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
# (nonzero's index matrix is column-major, as PyTorch lays it out; as_tuple takes only a bool; the wide unsigned
# dtypes are refused, as PyTorch's CPU nonzero; and the argument errors with keywords)
t = torch.tensor([[0, 5, 2], [1, 0, 0]])
n = torch.nonzero(t).numpy()
print(n.strides, n.reshape(-1, order="A").tolist(), [i.numpy().strides for i in torch.where(t)])
for f in (lambda: torch.nonzero(t, as_tuple="False"), lambda: t.nonzero(as_tuple=None),
          lambda: torch.nonzero(t, as_tuple=1), lambda: t.nonzero(True),
          lambda: torch.where(t, input=t, out=t), lambda: torch.where(t, input=t, othre=t),
          lambda: torch.where(condition=t, input=t), lambda: torch.where(cond=t), lambda: torch.where(input=t),
          lambda: torch.where(t, foo=1), lambda: torch.where(condition=t, foo=1), lambda: torch.where(t, 1, x=2),
          lambda: torch.where(c, c, input=c), lambda: torch.where(torch.zeros(1).numpy())):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
for d in (torch.uint16, torch.uint32, torch.uint64):
    u = torch.tensor([[0, 1, 1], [1, 0, 0]], dtype=d)
    for f in (lambda: torch.where(u), lambda: torch.nonzero(u), lambda: u.nonzero(as_tuple=True)):
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__, e)
# (the three-argument form by keyword, input also as self)
print(torch.where(c, input=c, other=~c), torch.where(condition=c, self=1, other=c), torch.where(c, 2.5, other=0))
