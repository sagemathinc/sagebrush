"""The parts of CPython's C module _functools that Sagebrush has: none of its names.
lib/functools.py (copied unchanged from CPython) imports cmp_to_key, partial,
_lru_cache_wrapper and reduce from here, finds none (an ImportError, as with no
_functools at all), and keeps its pure-Python ones.

CPython's partial is a C type there, whose call has no Python frame (a warning's
stacklevel doesn't count it). Here it is functools.py's own class, and functools.py
asks for partial just after defining it: that class's __call__ is marked then as
standing for C (_pyjs_types.stands_for_c), once, whatever functools.partial is
bound to later."""
import sys as _sys

import _pyjs_types

_partial_marked = False


def __getattr__(name):
    global _partial_marked
    if name == "partial" and not _partial_marked:
        # (functools, still importing: its namespace's own partial, the class just defined, and its own __call__)
        functools = _sys.modules.get("functools")
        cls = vars(functools).get("partial") if type(functools) is type(_sys) else None
        call = vars(cls).get("__call__") if isinstance(cls, type) else None
        if call is not None and getattr(call, "__module__", None) == "functools":
            _pyjs_types.stands_for_c(call)
            _partial_marked = True
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
