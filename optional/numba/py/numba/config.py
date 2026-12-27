"""numba.config: the settings numba reads from NUMBA_* environment
variables, as Sagebrush's numba has them: the JIT compiler (Sagebrush's) is on
unless NUMBA_DISABLE_JIT is set to a nonzero integer (DISABLE_JIT, numba's
switch that makes its decorators return the Python function unchanged, read
when a function is decorated), and there is one thread.  Changing another
value changes nothing."""

import os as _nb_os

try:
    import _njit as _nb_compiler
except ImportError:
    _nb_compiler = None


def _nb_disabled():
    # (as numba reads it: an integer, 0 when unset; no compiler is a disabled JIT)
    try:
        flag = int(_nb_os.environ.get("NUMBA_DISABLE_JIT", "0") or "0")
    except ValueError:
        flag = 0
    return 1 if flag or _nb_compiler is None else 0


DISABLE_JIT = _nb_disabled()
NUMBA_NUM_THREADS = 1
NUMBA_DEFAULT_NUM_THREADS = 1
THREADING_LAYER = "default"
DEBUG = 0
OPT = 3
BOUNDSCHECK = None
ENABLE_CUDASIM = 0
DISABLE_PERFORMANCE_WARNINGS = 0
CACHE_DIR = ""
USING_SVML = False
