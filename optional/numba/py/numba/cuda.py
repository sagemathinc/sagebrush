"""numba.cuda: Sagebrush has no GPU, so is_available() is False, as numba's
is on a computer without one, and every other name raises NotImplementedError:
a CUDA kernel can't run as plain Python."""

__all__ = ["is_available"]


def is_available():
    """Whether a CUDA GPU can be used: never, in Sagebrush."""
    return False


def __getattr__(name):
    if name.startswith("__"):
        raise AttributeError("module 'numba.cuda' has no attribute %r" % name)
    raise NotImplementedError("numba.cuda.%s is not supported by Sagebrush's numba: Sagebrush has no GPU "
                              "(numba.cuda.is_available() is False); write the computation with NumPy" % name)
