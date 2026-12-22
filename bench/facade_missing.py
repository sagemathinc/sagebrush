"""Attribute misses on the library's modules and objects: the microbenchmark
for the _not_yet module (src/runtime/modules.ts), whose AttributeError for a
public name Sagebrush lacks makes its "not in Sagebrush yet" hint only when
the error is shown.

    node build/cli/pyjs.cjs bench/facade_missing.py [N]
    node build/cli/pyjs.cjs --pkgset SET bench/facade_missing.py [N]   (the DataFrame row too)

There is deliberately no timing gate: compare two builds (before and after a
change), alternating their order.  Each row is the median of 9 runs' process
CPU time (user+sys, time.process_time) per iteration, steadier than wall time
on a shared machine.
"""

import sys
import time

import numpy as np

N = int(sys.argv[1]) if len(sys.argv) > 1 else 100_000
arr = np.zeros(3)
try:
    import pandas as pd
    df = pd.DataFrame({"a": [1, 2]})
except ImportError:
    df = None


def hasattr_module(n):
    for _ in range(n):
        hasattr(np, "nope")


def getattr_module(n):
    for _ in range(n):
        getattr(np, "nope", None)


def hasattr_array(n):
    for _ in range(n):
        hasattr(arr, "nope")


def getattr_frame(n):
    for _ in range(n):
        getattr(df, "nope", 0)


def hit_module(n):
    for _ in range(n):
        np.zeros


def median_ns(f):
    samples = []
    for _ in range(9):
        start = time.process_time()
        f(N)
        samples.append((time.process_time() - start) * 1e9 / N)
    return sorted(samples)[4]


for label, f in (("hasattr(np, 'nope')", hasattr_module), ("getattr(np, 'nope', None)", getattr_module),
                 ("hasattr(arr, 'nope')", hasattr_array), ("getattr(df, 'nope', 0)", getattr_frame),
                 ("np.zeros (a hit)", hit_module)):
    if f is getattr_frame and df is None:
        print("%-28s (no pandas: run with --pkgset)" % label)
        continue
    print("%-28s %8.1f ns" % (label, median_ns(f)))
