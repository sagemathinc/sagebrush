"""numba.config: the settings numba reads from NUMBA_* environment
variables, as Sagebrush's numba has them: the JIT compiler is off
(DISABLE_JIT, numba's switch that makes its decorators return the Python
function unchanged) and there is one thread.  Changing a value changes nothing."""

DISABLE_JIT = 1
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
