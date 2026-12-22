"""torch.optim: importable, so that a module that imports it loads, but refused by name at its first use (Sagebrush's
torch is CPU tensors without autograd only)."""


def __getattr__(name):
    raise NotImplementedError("torch.optim.%s is not in Sagebrush's torch (CPU tensors without autograd only)" % name)
