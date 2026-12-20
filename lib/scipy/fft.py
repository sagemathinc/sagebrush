"""Frequency shifts shared with numpy.fft."""
import numpy.fft as _fft

__all__ = ["fftshift", "ifftshift"]


def fftshift(x, axes=None):
    return _fft.fftshift(x, axes)


def ifftshift(x, axes=None):
    return _fft.ifftshift(x, axes)
