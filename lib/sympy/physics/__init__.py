"""sympy.physics in Sagebrush: only sympy.physics.wigner."""

try:
    __import__("_not_yet").install(__name__, "wigner")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
