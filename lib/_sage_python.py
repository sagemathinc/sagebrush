"""`import sage` in a Python program (src/runtime/modules.ts importModule, once no other sage was found): Sage's names, with
Python's syntax and numbers.  A method or a function that gives an Integer in Sage gives one here (_sage_integers); 1/2 is
0.5, for the person's own literals are ints.

Sage mode, and a session with a Sage cell before, have loaded the library already, in its form for them: there an int is
an Integer, and _sage_shim answers `import sage` without this module.
"""
import sys as _sys

import _sage_integers
import _sbengine

_sbengine.python_layer(_sage_integers.install)
# (the modules of the layer that a figure or a table loaded before)
for _m in list(_sys.modules.values()):
    if getattr(_m, "__name__", None) in _sage_integers.METHODS:
        _sage_integers.install(_m)

import _sage_names  # noqa: E402
import sage_all  # noqa: E402

_sage_integers.functions({k: getattr(sage_all, k) for k in _sage_names.ALL})
