"""hasattr() / getattr(x, name, default) microbenchmark: misses and hits.

Run with a Sagebrush CLI (or CPython for reference): one sample per row,
process CPU time (time.process_time_ns) in nanoseconds per iteration, as
"label<TAB>ns".  There is deliberately no timing gate: run master and the
branch interleaved, several times each, and compare medians (the host's other
load moves wall-clock time far more than CPU time).  A miss on a plain
instance, a module or an ndarray builds no AttributeError; a class whose
__getattr__ raises AttributeError still builds that one exception (user code
raises it).  The loop rows are NumPy-style code whose cost was an
AttributeError per iteration: operator.index probing a NumPy scalar's type
with getattr(type(a), name, None), as a[i] = x and range(np.int64(n)) do.

    python3 bench/getattr_default.py [N] [LOOP_N]
"""

import operator
import sys
import time
import types

N = int(sys.argv[1]) if len(sys.argv) > 1 else 1_000_000
LOOP_N = int(sys.argv[2]) if len(sys.argv) > 2 else 100_000


class Plain:
    def __init__(self):
        self.x = 1


class Hook:
    def __getattr__(self, name):
        raise AttributeError(name)


plain = Plain()
hook = Hook()
mod = types.ModuleType("m")
mod.x = 1
import numpy as np

arr = np.arange(3)


def has(o, name, n):
    for _ in range(n):
        hasattr(o, name)


def get(o, name, n):
    for _ in range(n):
        getattr(o, name, None)


def setitem_float64(n):
    a = np.zeros(n)
    for i in range(n):
        a[i] = np.float64(i)


def index_int64(n):
    for i in range(n):
        operator.index(np.int64(i))


def sample(label, f, *args):
    n = args[-1]
    t = time.process_time_ns()
    f(*args)
    print(f"{label}\t{(time.process_time_ns() - t) / n:.1f}", flush=True)


for label, o, miss, hit in (("instance", plain, "nope", "x"), ("module", mod, "nope", "x"), ("class with __getattr__", hook, "nope", "__init__"), ("ndarray", arr, "nope", "shape")):
    for fname, f in (("hasattr", has), ("getattr default", get)):
        sample(f"{label} {fname} miss", f, o, miss, N)
        sample(f"{label} {fname} hit", f, o, hit, N)
sample("loop a[i] = np.float64(i)", setitem_float64, LOOP_N)
sample("loop operator.index(np.int64(i))", index_int64, LOOP_N)
