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

`from numba import njit` falls back to a no-op shim when there is no numba, as the course helper does. On the
Sagebrush CLI, numba is the optional package `optional/numba` (the notebooks' package set carries it), so the compiled
runs pass a package set built from this branch:

    node scripts/optional-packages.mjs build --out build/pkgnumba numba
    node build/cli/pyjs.cjs --pkgset build/pkgnumba/pkgset/<id>.json bench/njit/boot.py jit-loop 20000 3
    node bench/njit/run.mjs --runs 7 --reps 20000     # the table below

Every runtime prints the same checksum for the same seed and iteration count (`run.mjs` checks it): the compiled code
draws the same numbers from np.random's global stream and computes the same medians.

## Results

Microseconds per iteration on the node CLI, the median of 7 runs, each run the best of 3 timed rounds of 20000
iterations after a 200-iteration warm-up (the plain-Python insertion-sort variants: 400 iterations a round). Measured
Dec 8 2026, one host: 32 CPUs (Intel Xeon @ 2.80GHz), Linux, node v26.14.0, CPython 3.14.10 with NumPy 2.5.1. The
host was shared with other work: load average 5.3 to 7.2 during the runs (the spread of the 7 runs is in `run.mjs`'s
stderr; for the compiled `jit-loop` it was 3.78 to 3.85 µs).

| runtime | py-loop | py-loop-sort | jit-loop | jit-loop-sort |
|---|---:|---:|---:|---:|
| CPython 3.14 + NumPy 2.5.1, **numba not installed** (the shim: plain Python) | 36.99 | 269.5 | 36.03 | 267.1 |
| master `559929f06b` (no #6414, no njit) | 77.40 | 2962 | 77.09 | 3359 |
| #6414 alone (`c3b4426cd1`) | 21.18 | 1047 | 20.99 | 1046 |
| #6414 + njit, `SAGEBRUSH_NJIT=0` (the compiler off) | 21.66 | 1057 | 20.79 | 1058 |
| **#6414 + njit prototype** | **16.52** | **22.64** | **3.80** | **12.45** |

The CLI bundles `build/cli/pyjs-master.cjs` and `build/cli/pyjs-6414.cjs` were built (`pnpm run build && node
scripts/build-cli.mjs`) at those commits and copied aside; they run without a package set, so boot.py's shim (what the
old optional numba's no-op decorators also were). `build/cli/pyjs.cjs` is this branch.

numba itself was not measured: it is not installed on this host, and CPython's row runs the shim. The lab's own
figures (#6414's description) are CPython + numba 6.0 min for the whole lab and 14.8 s for its largest cell, against
Sagebrush with #6414 7.3 min and 30.4 s.

## What the numbers say

- **The loop compiled (`jit-loop`): 20.99 -> 3.80 µs, 5.5x faster than #6414 alone and 9.5x faster than CPython +
  NumPy without numba.** What is left is the work itself: in a profile of 200000 iterations the medians' selection and
  copy are 30% of the time and the 100 draws (MT19937 and the masked rejection) 17%; no per-operation dispatch is
  left. The gathered arrays are refilled from one iteration to the next (nothing else can see them), so an iteration
  allocates nothing.
- **Only the median compiled (`py-loop`, the loop still plain Python): 21.18 -> 16.52 µs (1.28x).** The compiled
  median is about 0.6 µs a call; the rest is the Python loop's own calls, which @njit on the helper doesn't touch: in
  a profile, numpy.ts `empty` (a new typed array, about 1 µs each, four a pass) is 25% of the time and the RandomState
  draw's WebAssembly path 12% (`_nprandom.bounded`'s fill copies the 624-word MT19937 key in and out at each call, even
  for 40 draws). Those are runtime costs outside the compiler: a JavaScript draw loop below a few hundred draws, and
  cheaper small-array allocation, would shrink them for plain Python too.
- **A hand-written median (`py-loop-sort`): 1047 -> 22.6 µs (46x)**, and called from compiled code (`jit-loop-sort`)
  1046 -> 12.5 µs (84x): plain Python's element-by-element insertion sort becomes typed-array code.
- With the compiler off, the dispatcher costs nothing measurable (21.66 / 20.79 against 21.18 / 20.99, within the
  runs' spread).

Whether this closes the lab's gap depends on where the lab's loop is. If its resampling loop is inside the `@njit`
function (the `jit-loop` shape), the measured 5.5x would bring the 30.4 s cell to about 5.5 s by proportion, below
numba's 14.8 s (an estimate by scaling, not a measurement of the lab; numba was not measured here, and would also be
faster than 14.8 s on that shape). If only the median helper is decorated (`py-loop`), the measured 1.28x gives about
24 s by the same proportion: not enough, and the remaining cost is the runtime's randint and small-array allocation in
the Python loop, not anything @njit compiles.
