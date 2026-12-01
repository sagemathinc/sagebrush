"""Sagebrush's stand-in for CPython's C module _functools: only its reduce, the builtin form that
lib/functools.py makes of its Python reduce, whose __module__ names this module as CPython's does,
so that pickle finds functools.reduce here.  Any other name, or reduce before functools has made it
a builtin, is missing, so functools' own `from _functools import ...` attempts fall back to its
Python code as before."""
import sys as _sys


def __getattr__(name):
    if name == "reduce":
        functools = _sys.modules.get("functools")
        if functools is None:
            import functools
        reduce = getattr(functools, "reduce", None)
        if type(reduce).__name__ == "builtin_function_or_method":
            return reduce
    raise AttributeError(f"module '_functools' has no attribute {name!r}")
