# @njit prototype: the resampling loop of the power-analysis lab (#4191)

`boot.py` is a generic reconstruction of the lab's loop shape (from #6414's description): per iteration two
`np.random.randint(0, m, n)` draws, two gathers `pooled[idx]` from a 1-D float64 array, two medians and a store
`out[i] = x` into a float64 array. `pooled` holds 100 values; the draws are of 40 and 60 indices. Four variants:

| variant | the loop | the median |
|---|---|---|
| `py-loop` | plain Python | an `@njit` helper `return np.median(x)` |
| `py-loop-sort` | plain Python | an `@njit` helper with its own insertion sort |
| `jit-loop` | `@njit` | `np.median` inline |
| `jit-loop-sort` | `@njit` | the `@njit` insertion-sort helper, called from compiled code |

`from numba import njit` falls back to a no-op shim when numba is missing, as the course helper does. Every runtime
prints the same checksum for the same seed and iteration count (`run.mjs` checks it).

    node bench/njit/run.mjs --runs 7 --reps 20000     # the table below

## Results

Microseconds per iteration, node CLI (`node build/cli/*.cjs bench/njit/boot.py VARIANT 20000 3`), the median of 7 runs,
each run the best of 3 timed rounds of 20000 iterations after a 200-iteration warm-up (the plain-Python insertion sort
variants: 400 iterations a round). Measured Dec 8 2026 on one host: 32 CPUs (Intel Xeon @ 2.80GHz), Linux, node
v26.14.0, CPython 3.14.10 with NumPy 2.5.1; the host was shared, load average 3.8 to 11 during the runs (the
`#6414 alone` row was measured again after a burst of load had disturbed its first measurement; its runs were then
within 20.4 to 23.7 µs).

| runtime | py-loop | py-loop-sort | jit-loop | jit-loop-sort |
|---|---:|---:|---:|---:|
| CPython 3.14 + NumPy 2.5.1, **numba not installed** (the shim: plain Python) | 35.95 | 267.6 | 36.03 | 266.3 |
| master `559929f06b` (no #6414, no njit) | 77.11 | 3069 | 76.23 | 3100 |
| #6414 alone (`c3b4426cd1`) | 21.47 | 1046 | 21.15 | 1042 |
| #6414 + njit, `SAGEBRUSH_NJIT=0` (the JIT off) | 21.27 | 1047 | 20.77 | 1042 |
| **#6414 + njit prototype** | **16.93** | **23.16** | **3.84** | **12.59** |

The CLI bundles: `build/cli/pyjs-master.cjs` and `build/cli/pyjs-6414.cjs` were built (`pnpm run build && node
scripts/build-cli.mjs`) at those commits and copied aside; `build/cli/pyjs.cjs` is this branch.

numba itself was not measured: it is not installed on this host (CPython's row runs the shim). The lab's own figures
(#6414's description) are CPython + numba 6.0 min for the whole lab and 14.8 s for its largest cell, against
Sagebrush with #6414 7.3 min and 30.4 s.

## What the numbers say

- **The loop compiled (`jit-loop`): 21.15 -> 3.84 µs, 5.5x faster than #6414 alone and 9.4x faster than CPython +
  NumPy without numba.** What is left is the work itself: in a profile of 200000 iterations the median's selection
  and copy are 30% of the time, the 100 draws (MT19937 and the masked rejection) 17%; there is no per-operation
  dispatch left in it. The gathered arrays are reused from one iteration to the next (nothing else can see them),
  so an iteration makes no new array.
- **Only the median compiled (`py-loop`, the loop still plain Python): 21.47 -> 16.93 µs (1.27x).** The compiled
  median is about 0.6 µs a call; the rest is the Python loop's own calls, which @njit on the helper doesn't touch:
  in a profile, numpy.ts `empty` (a new typed array, about 1 µs each, four a pass) is 25% and the RandomState
  draw's WebAssembly path (`_nprandom.bounded`'s fill copies the 624-word MT19937 key in and out each call, even
  for 40 draws) 12%. Those are runtime costs outside the compiler: a JavaScript draw loop below a few hundred
  draws, and cheaper small-array allocation, would shrink them for plain Python too.
- **A hand-written median (`py-loop-sort`): 1046 -> 23 µs (45x)**, and called from compiled code
  (`jit-loop-sort`) 1042 -> 12.6 µs (83x): plain Python's element-by-element insertion sort becomes typed-array
  code.

Whether this closes the lab's gap depends on where the lab's loop is. If the lab's resampling loop is itself in the
`@njit` function (the `jit-loop` shape), the measured 5.5x would take the 30.4 s cell to about 5.5 s by
proportion, below numba's 14.8 s (an estimate by scaling, not a measurement of the lab; numba was not measured
here). If only the median helper is decorated (`py-loop`), the measured 1.27x gives about 24 s by the same
proportion: not enough, and the remaining cost is in the runtime's randint and small-array allocation, not in
anything @njit compiles.
