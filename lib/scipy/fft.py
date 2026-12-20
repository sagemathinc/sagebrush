"""Frequency shifts shared with numpy.fft."""
import numpy.fft as _fft

__all__ = ["fftshift", "ifftshift"]


def fftshift(x, axes=None):
    return _fft.fftshift(x, axes)


def ifftshift(x, axes=None):
    return _fft.ifftshift(x, axes)


# (only the two shifts the signal tutorial needs; every other scipy.fft name says it is not in Sagebrush yet,
# until the full module replaces this file)
try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
