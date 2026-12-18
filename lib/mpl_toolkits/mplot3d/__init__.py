"""mpl_toolkits.mplot3d: Matplotlib 3.11.1's 3-D Axes (Axes3D), made by projection='3d'.

Ported from Matplotlib 3.11.1 (matplotlib License, PSF-based; Copyright (c) 2012- Matplotlib Development Team): NOTICE.md."""
from mpl_toolkits.mplot3d.axes3d import Axes3D

__all__ = ["Axes3D"]


try:
    __import__("_not_yet").install(__name__, "art3d", "axes3d")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
