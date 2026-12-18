# The delay-equation lab: solve-only time within 2× of CPython (spec)

Status: spec for review, **revision 2** (Dec 6, 2026), on PR #4280. Owner: **ode1**. Authors: Codex, one PR per work
item, after review (the numeric review CLEARed revision 1; Codex HOLD at 2b1fa852 is answered below). Speed tracking:
#4220. Target: **2× by Dec 20**, as the aggregate solve-only time of the lab's seven solve cells against CPython 3.14
+ SciPy 1.18.1.

Code was read at master c00bbff8. The probes ran on the Sagebrush CLI at master 9e9b0afb and on the CPython oracle
(CPython 3.14.4, NumPy 2.5.5, SciPy 1.18.1, `-I`). Times are wall time on the shared development host, medians of 3.
The probes and the gate driver are committed under `bench/delay/` by the gates PR (section 6). The course material is
private: this spec describes its patterns only, and its per-cell results are reported by cell number.

## Revision 2

| Codex item (HOLD at 2b1fa852) | what changed | where |
|---|---|---|
| 1a. `np.interp` branch order | The C branch order is written out. The one-knot branch comes before, and has no, NaN propagation: `np.interp(nan, [0.], [5.], left=-7., right=8.)` is 5.0. | 1, 6.1 |
| 1b. periodic ties | Measured: NumPy's default `argsort` is **not** stable on the oracle host (AVX2) from n = 8, so the 8-knot example gives 4.0 in NumPy and 7.0 under a stable order (Sagebrush). The period path keeps NumPy's Python (`np.argsort` of `xp % period`), so ties follow `np.argsort`'s order. Matching NumPy's tie order is an `np.argsort` change, split out with its own gate. | 1, 6.1, 9 |
| 1c. raw NaN bits | The gate compares `struct.pack('<d', v).hex()`; the payload case (`fff8000000000042`) is pinned. | 6.1 |
| 2a. result is a view | The scalar result is a fresh, writeable 0-d **view** (`owndata=False`) of a fresh one-element base, as both engines return today. | 2 |
| 2b. prepared history | Vector mode reads `self._y` (the history prepared at construction) and `self.x`, live; the 1-D mode reads `self.y` and `self.x`, live. The four replacement cases are pinned. | 2, 6.2 |
| 2c. floating-point status before fill | Vector mode reports NumPy's per-ufunc status (divide, over, under, invalid) under `np.errstate`, in `_call_linear`'s operation order and before the fill. Sagebrush's array ufuncs ignore `errstate` today; that runtime gap is recorded. | 2, 6.2, 9 |
| 3a. repeated-time transitions | A transition table from the oracle (fresh `integrate(0)` then `integrate(0.1)`, repeats, `t+ε`, backward requests, failures, resets) is the gate. It follows from porting `_ode.py`'s wrapper logic exactly, and from removing Sagebrush's `t == self.t` shortcut. | 4.3, 6.3 |
| 3b. `step=` and `relax=` | E1 supports both for `vode` (VODE's ITASK 2 and 3). `dopri5`/`dop853` accept and ignore them, as SciPy does; `lsoda` keeps refusing them until it is routed to the LSODA core. | 4.3 |
| 4. callback shapes and aliasing | The callback contract is `_dzvodemodule.c`'s: `PyArray_FROM_OTF(result, NPY_DOUBLE)`, then ndim ≤ 1 and size == NEQ. Every RHS call in one `integrate()` receives a fresh view of one per-call buffer, which is also returned as `r.y`. The size-one shortcut is restricted accordingly. | 4.4, 5, 6.3 |
| 5. reproducible delay gates | The exact driver (equations, grids, histories, options) is listed in appendix A and reproduces its counts (D1 8,190; D2 39,964; D3 12,482). Counts are gated **exactly**, and at every output (callback count == `iwork[11]`). | 6.3, 6.4, A |
| license | The coordinator confirmed that SciPy 1.18.1's `src/vode.c` is BSD-3 via SciPy and may be ported with credit. The credit lines are given. | Licenses |
| projection | Codex's independent recomputation (2.34×, 1.80×, 1.64×; +0.26× at a doubled step cost) agrees with 7's within 0.03×, and the checkpoint decisions are unchanged. | 7 |

## 0. Decisions

| # | item | decision | target |
|---|---|---|---|
| 1 | `np.interp` | A TypeScript port of NumPy 2.5.1's `arr_interp`, `arr_interp_complex` and `binary_search_with_guess`, reading float64 buffers | scalar `x`: ≤ 3 µs at any `len(xp)` (now 44-251 µs; CPython 1.1) |
| 2 | `interp1d(x)` for a scalar `x` | One fused runtime call that returns SciPy's 0-d view, reads the live attributes SciPy reads, and reports floating-point status; anything else takes the slow path | ≤ 4 µs (now 92-469 µs; CPython 5.5) |
| 3 | `interp1d` build | An O(N) sortedness check skips the argsort and take; memcpy copies; a 1-D concatenate fast path | append and rebuild at n = 6000: ≤ 80 µs (now 1,204; CPython 44) |
| 4 | `ode('vode')` | **A credited port of SciPy 1.18.1's `vode.c` and of `_ode.py`'s vode wrapper**, with state carried across `integrate()` calls. Carrying RK45's state is rejected (4.1) | SciPy's exact counts; ≤ 15 µs per step |
| 5 | RHS bridge | One bridge with a mode per caller (`vode`, `solve_ivp`) and each caller's exact return rules | ≤ 3 µs per call (now 18-23 µs for scalar returns) |
| 6 | gates | An oracle harness, exact counts at every output, value ceilings and a solve-only timing test on the driver of appendix A | section 6 |

Items 1-5 project **2.37×** with the profile's attribution of the RHS arithmetic and **1.83×** with the
microbenchmark's (section 7). The **Dec 12 checkpoint** decides: if the re-profile after items 1-3 and 5 projects
worse than 1.9×, the 0-d array arithmetic fast path (#4191 B extended to 0-d arrays) becomes required for Dec 20.

## Background: the workload

The course's helper solves a delay equation by subclassing `scipy.integrate.ode`, with the default integrator: `vode`,
Adams, `MF = 10`. It calls `integrate()` once per output point (3,000-9,000 calls per cell, 43,000 in all). After each
call it appends `(t, y)` to the history by `np.hstack`-ing the old interpolator's `x` and `y` into a new
`interp1d(kind='linear', bounds_error=False, fill_value=y)`: O(N) per rebuild, O(N²) per run. The RHS reads the
history at `t` and `t - tau`, does arithmetic on the **0-d arrays** that `interp1d` returns, and returns a 0-d array.
Beyond the last output the history returns `fill_value` (the last output), so the RHS the solver sees depends on the
solver's own stage times.

The Dec 5 profile: Sagebrush 198.7 s against CPython's 9.46 s (21.0×). Of the solve time, `np.interp` takes 38%,
the `interp1d` call wrapper 22%, the history rebuild 22%, the bridge 8.4%, the RHS arithmetic 3.9%, per-solve setup
2.5% and the solver's own steps 1.5%. Sagebrush's `ode.integrate` builds a new RK45 on every call, at 8 RHS calls per
output point; SciPy's `vode` keeps its state.

**The integrator decides the printed answers.** On the driver (appendix A, the scalar equation at τ = 2, T = 30,
dt = 0.01), SciPy ends at 0.70194910 with `vode`, 0.67054683 with `lsoda` and 0.71898958 with `dopri5`. **Sagebrush
ends at 0.7189895774, SciPy's `dopri5` bit for bit** (8,000 calls on both). The lab's printed peak-to-peak amplitudes
differ from CPython's today (for example 0.0002 against 0.0095); only a VODE with SciPy's step sequence fixes that.

## Licenses and provenance

Downloads are kept as data outside the repository (sha256 prefixes in brackets).

| source | license | use |
|---|---|---|
| NumPy 2.5.1 `numpy/_core/src/multiarray/compiled_base.c` [bfeb3a97], `numpy/lib/_function_base_impl.py` `interp` [000d045b] | BSD-3-Clause, NumPy's `LICENSE.txt` "Copyright (c) 2005-2025, NumPy Developers" [1be1df33] | item 1, ported |
| SciPy 1.18.1 `scipy/interpolate/_interpolate.py` [92c50167] | BSD-3-Clause, SciPy's `LICENSE.txt` [221e59f5] | items 2-3 (already followed by `lib/scipy/interpolate.py`) |
| SciPy 1.18.1 `scipy/integrate/_ode.py` [911f6ee3] | BSD-3-Clause, as above | item 4: the `ode` driver, the `vode` wrapper's state logic, MF selection, messages; ported |
| SciPy 1.18.1 `scipy/integrate/src/vode.c` [a8038cb0] | **BSD-3-Clause via SciPy**, confirmed by the coordinator on Dec 6 (the file has no header of its own, and `LICENSES_bundled.txt` lists no other license for it) | item 4: **the port source** |
| SciPy 1.18.1 `scipy/integrate/_dzvodemodule.c` | BSD-3-Clause, as above | item 4: the callback contract (4.4), ported |
| netlib `ode/vode.f` [76b3858b] | no license or public-domain statement in the file or in the netlib `ode/` index | not used |

**Credit lines.** `lib/scipy/_vode.py` starts with:

    # Ported from SciPy 1.18.1, BSD-3-Clause: scipy/integrate/src/vode.c (VODE, by P. N. Brown, G. D. Byrne and
    # A. C. Hindmarsh, as translated to C by the SciPy developers), and the vode wrapper and callback handling of
    # scipy/integrate/_ode.py and scipy/integrate/_dzvodemodule.c. See NOTICE.md.

The `np.interp` kernel in `src/runtime/numpy.ts` starts with
`// Ported from NumPy 2.5.1, BSD-3-Clause: numpy/_core/src/multiarray/compiled_base.c (arr_interp, arr_interp_complex, binary_search_with_guess). See NOTICE.md.`

`NOTICE.md` gets two entries. The NumPy section lists the kernel. A new SciPy VODE paragraph, modelled on the
QUADPACK one, says: "`lib/scipy/_vode.py` is a code translation of SciPy 1.18.1's `scipy/integrate/src/vode.c`, a C
translation of VODE (Brown, Byrne and Hindmarsh, 1989) distributed under SciPy's BSD license below, keeping its
routine structure, constants, counters and messages so that step and evaluation counts are SciPy's; its `ode`
wrapper logic and callback handling follow `_ode.py` and `_dzvodemodule.c`." Each PR body says what was ported.
GPL, LGPL, AGPL and proprietary sources are not read. Section 4.5 restates the separation from the LSODA clean
room.

## 1. Item 1: `np.interp` in TypeScript

**Today:** `interp` in `lib/numpy/__init__.py` calls `.tolist()` on `xp` and `fp` on every call, then runs `bisect`
in Python: O(N) per call. Nine divergences from NumPy were found by probes and confirmed by Codex:

| input | NumPy 2.5.1 | Sagebrush master |
|---|---|---|
| unequal `xp`, `fp` lengths | `ValueError` "fp and xp are not of the same length." | a value |
| empty `xp`, `fp` | scalar query: `ValueError` "array of sample points is empty"; empty query: `array([])` | `IndexError` |
| 2-D `fp` | `ValueError` "object too deep for desired array" | `IndexError` or `TypeError` |
| `left=1j` | `TypeError` "must be real number, not complex" | another `TypeError` |
| `left='a'` | `TypeError` "must be real number, not str" | `ValueError` |
| `left=np.array([3.])` | `TypeError` "only 0-dimensional arrays can be converted to Python scalars" | 3.0 |
| NaN `x` with payload `0x42`, negative | the same bits, `fff8000000000042` | `7ff8000000000000` |
| `x=1.5`, `xp=[0,2,1,3]`, `fp=[0,192,0,0]` | 144.0 | 0.0 |
| `x=.5`, `xp=[0,nan,2]`, `fp=[1,1,4]` | 1.0 | NaN |

**Design.** A runtime function `_np.interp(x, xp, fp, left, right)` ports `arr_interp`, `arr_interp_complex` and
`binary_search_with_guess` line for line. **The branch order is NumPy's, and is a requirement:**
1. Convert `fp`, then `xp`, as `PyArray_ContiguousFromAny(·, NPY_DOUBLE or NPY_CDOUBLE, 1, 1)`, then `x` as
   `(·, 0, 0)`. Errors come in that order. A contiguous float64 `NDArray` is read through its `Float64Array` without
   a copy.
2. `len(xp) == 0` with `len(x) != 0`: "array of sample points is empty". Then a size mismatch: "fp and xp are not of
   the same length." Then allocate the result, and **return it at once if `len(x) == 0`**, before `left` and
   `right` are converted.
3. `left`, `right`: `None` means `fp[0]`, `fp[-1]`; otherwise `PyFloat_AsDouble` (the complex variant's conversion
   for complex `fp`).
4. **`len(xp) == 1`: for each `x`, `x < xp[0]` gives left, `x > xp[0]` gives right, otherwise `fp[0]`. There is no
   NaN test**, so a NaN `x` gives `fp[0]`.
5. Otherwise, for each `x`: a NaN `x` gives **`x` itself** (its bits). Then the search with the guess carried from
   point to point from 0: the `len ≤ 4` scan, the clamp to `[1, len-3]`, the probes around the guess, the
   `LIKELY_IN_CACHE_SIZE = 8` window, and bisection on `key >= arr[imid]`. Then `j == -1` gives left; `j == len`
   gives right; `j == len-1` gives `fp[j]`; `xp[j] == x` gives `fp[j]`; otherwise the slope, with slopes precomputed
   when `len(xp) <= len(x)`. A NaN is retried from the right knot, then the equal knot values are used.
6. The result has the shape of `x`. A 0-d result is returned as a NumPy scalar (`np.float64` or `np.complex128`) for
   any 0-d `x`, as `PyArray_Return` does.

The Python `interp` keeps NumPy's Python: `asarray(fp)`, the `iscomplexobj` dispatch, and the `period` path. That
path raises "period must be a non-zero value", then "Data points must be 1-D sequences", then "fp and xp are not of
the same length" (no full stop); then computes `x % period` and `xp % period`, **`np.argsort(xp)`**, and the two
`concatenate`s.

**Periodic ties.** `xp % period` can tie, and the result then depends on `np.argsort`'s order of equal keys. On the
oracle host, NumPy's default `argsort` is **not stable** from n = 8. For `xp = [0, 361, 722, 1080, 1441, 1802, 2160,
2521]` it orders the keys `[0, 3, 6, 1, 7, 4, 2, 5]` (stable: `[0, 3, 6, 1, 4, 7, 2, 5]`), so
`np.interp(1, xp, range(8), period=360)` is 4.0. Sagebrush's stable `argsort` gives 7.0. The order comes from
NumPy's SIMD argsort on AVX2; introsort's small-array insertion sort would be stable, so other CPUs may differ (not
probed). Item 1 calls `np.argsort` exactly as NumPy does and **does not change tie order**. Matching it means
matching NumPy's default `argsort` for every caller. That is a separate change, owned by the `np.argsort` owner and
outside the 2× path: a port of the SIMD sort's tie order (BSD-3) for the reference dispatch that CI pins
(`NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR"`), gated in 6.1. Until it lands, the tied case is an
expected failure.

**Target:** `np.interp(float, xp, fp)` with float64 ndarrays at **≤ 3 µs at any `len(xp)`**; a one-element array
`x` (as `interp1d` passes) at ≤ 3 µs; ≤ 3 µs + 0.05 µs·m for m points. Today: 44 / 63 / 251 µs at
`len(xp)` = 100 / 1k / 10k; CPython 1.1 µs.

## 2. Item 2: the `interp1d` call path for a scalar `x`

**Today:** `__call__` → `_prepare_x` → `_evaluate` (`_call_linear_np` → `np.interp` on a one-element array; two
comparisons, two `.any()`, two masked stores) → `_finish_y`. That costs 238 µs at n = 6000 against CPython's 5.6.
A vector history (`y` of shape `(k, n)`) takes `_call_linear`: 259 µs against 50.

**Fast-path conditions** (checked on every call; nothing derived is cached):
- `type(self)` is `interp1d`, or a subclass overriding none of `__call__`, `_evaluate`, `_prepare_x`, `_finish_y`,
  `_check_bounds` or `_call_*` (decided once per class);
- `type(x)` is `float`, `int`, `np.float64` or a 0-d float64 ndarray;
- `self._call`, read live, is `interp1d._call_linear_np` (the 1-D mode) or `interp1d._call_linear` (the vector mode
  with `axis` the last axis), and `not self._extrapolate`;
- the arrays the mode reads (below) and both fill arrays are float64 and contiguous.

**What each mode reads, live, as SciPy does** (verified on both engines):
- the **1-D mode** reads `self.x` and `self.y`, the arrays `np.interp(x_new, self.x, self.y)` reads. Replacing
  `ip.y` by `10*ip.y` changes `ip(.5)` from 0.5 to 5.0, and replacing `ip.x` changes it too;
- the **vector mode** reads `self.x` and **`self._y`**, the `(n, k)` history prepared at construction, never
  `self.y`. For the history `[[0,10,20],[0,20,40]]`, replacing `ip.y` leaves `ip(.5)` at `[5, 10]`, while replacing
  `ip._y` by ten times its values gives `[50, 100]`;
- both modes read `self._fill_value_below`, `self._fill_value_above` and `self.bounds_error`.

**The kernel** `_np.interp1d_scalar(x, mode, ...)`:
- the 1-D mode is item 1's kernel; NumPy's interpolation reports no floating-point status;
- the vector mode ports `_call_linear` for one `x`: `searchsorted(x_arr, x, 'left')`, clipped as `clip(1, n-1)`
  (for n = 1 this gives index 0, so `lo = -1` and `hi = 0`), then
  `(x - x_lo)/(x_hi - x_lo) * y_hi + (x_hi - x)/(x_hi - x_lo) * y_lo` per component, in that order;
- **floating-point status is reported before the fill.** SciPy's vector expression is nine ufunc calls:
  subtract, subtract, divide, multiply, subtract, subtract, divide, multiply, add. After each operation the kernel
  checks for divide by zero, overflow, underflow and invalid, in NumPy's order, and reports them as the ufunc would
  under the current `np.errstate`: raise `FloatingPointError`, issue `RuntimeWarning` "divide by zero encountered
  in divide", or ignore. Only then are the bounds and fill applied. Codex's case is a one-knot history `[[1],[2]]`
  with fill 7 at `x = -1`. Under `errstate(divide='raise')` it raises "divide by zero encountered in divide". Under
  `warn` it gives two "divide by zero encountered in divide" warnings and "invalid value encountered in add", then
  `[7., 7.]`. lib/numpy's `seterr` today mirrors only the `invalid` mode into the runtime, so this item mirrors all
  four modes;
- bounds: `x < x_arr[0]` stores the below fill and `x > x_arr[-1]` the above fill, so a NaN passes through. If
  `bounds_error` is true and `x` is out of range, the Python takes the slow path, which raises SciPy's exact message.

**The result** is a fresh, writeable **0-d view** (`owndata=False`) whose base is a fresh, owning one-element
float64 array, or shape `(k,)` in the vector mode, also with `owndata=False`. It is never `np.float64` and never
shared between calls. Keeping the 0-d type also matters for speed: the RHS costs 6.4-7.0 µs on 0-d arrays but
13-15 µs on `np.float64`.

**Known runtime gap.** Sagebrush's array ufuncs ignore `np.errstate` today: `np.array([1.])/np.array([0.])` under
`errstate(divide='raise')` returns `[inf]`. So the slow path, for a list `x`, still differs from SciPy in this one
respect. The gates PR files that as its own issue, and 6.2 marks those cases as expected failures; the fast path is
not held back to match it.

**Target:** **≤ 4 µs** per scalar call at any n (CPython 5.5), ≤ 6 µs for k ≤ 10 (CPython 50). Other kinds are
unchanged.

## 3. Item 3: a cheap `interp1d` build

**Today** at n = 6000 (CPython in parentheses):
- `np.hstack([x, [t]])` 88-109 µs (3.3);
- `np.array(x, copy=True)` 55-71 µs (1.5), through the strided `assign`;
- mergesort `argsort` 188-199 µs (7.2), `x[ind]` 172 µs (6.0), `np.take(y, ind, axis)` 218 µs (5.1);
- a one-dimensional `np.moveaxis` 63-72 µs (2.6);
- a fixed constructor overhead of about 150 µs even at n = 2 (13).

The constructor totals 883 µs, or 284 µs with `assume_sorted=True`.

**Design:**
1. **Runtime:** `copy()` of a C-contiguous array to its own dtype uses `TypedArray.slice`. `concatenate` of 1-D
   arrays of one numeric dtype uses `TypedArray.set`. A new `_np.is_nondecreasing(a)` checks `a[i] <= a[i+1]` in O(N)
   on a real 1-D array; any NaN makes it false.
2. **`interp1d.__init__`:** when `assume_sorted` is false and a 1-D real `x` is non-decreasing, skip the argsort,
   `x[ind]` and `take`. A stable mergesort of a non-decreasing array is the identity, ties and `-0.0`/`0.0`
   included. NaN, unsorted, non-1-D (SciPy's error order) and complex `x` keep today's path.
   **Identity:** with `copy=False`, SciPy's fancy indexing still makes new arrays, so the skip copies once wherever
   SciPy's `ip.x is x` would be false. `copy=True` copies once, not twice. `assume_sorted=True, copy=False` keeps the
   caller's arrays.
3. **`_reshape_yi`:** for `y.ndim == 1`, `moveaxis` is the identity, so `reshape` directly: the same view.
   `_normalize_axis_tuple` gets an `int` fast path with no raise and catch.
4. **Fixed overhead:** `dtype.kind` tests instead of `np.issubdtype` (3.8 µs each); a `fill_value` setter fast path
   for a float, an `np.float64` or a size-1 float64 array.

**Targets:** constructor at n = 6000 **≤ 50 µs** (n = 2: ≤ 30 µs); `hstack` of 6000 + 1 floats ≤ 10 µs; append and
rebuild (two `hstack` + constructor) **≤ 80 µs** at n = 6000 (now 1,204; CPython 44). Stretch: 60 µs.

## 4. Item 4: `ode('vode')`

### 4.1 Measure and decide

On the driver's scalar equation, the columns are RHS calls per `integrate()` / max |x − x_vode| over the run:

| τ (T, dt) | SciPy vode | SciPy lsoda | SciPy dopri5 (= Sagebrush today) | RK45 carried across calls |
|---|---|---|---|---|
| 2 (30, 0.01) | 5.68 / 0 | 0.44 / 3.2e-2 | 8.00 / 2.1e-2 | 1.70 / **2.0e-1** |
| 0.5 (30, 0.005) | 1.36 / 0 | 0.21 / 1.7e-2 | 8.00 / 1.4e-2 | 0.77 / 2.9e-2 |
| 17 (300, 0.1) | 18.67 / 0 | 11.58 / 0.99 | 13.50 / 1.0 | 28.75 / 0.93 |

- **Carrying RK45's state is rejected.** It matches no SciPy integrator.
- **SciPy's `dopri5` and `dop853` restart on every call**, so Sagebrush's restart is already right for them.
- **VODE's work:** 0.64-7.2 steps per `integrate()`, 2.15-2.61 RHS calls per step, mean order 2.3-3.8, maximum 7.
- **Python can afford the step:** a step-shaped Adams kernel costs 5.5 / 6.3 / 9.1 µs at q = 2 / 5 / 8 in
  Sagebrush (CPython 2.0 / 4.3 / 7.5). The port is Python, as the LSODA core is (odeint-lsoda.md 4.1): a new
  `lib/scipy/_vode.py` in the scipy group, imported on first `vode` use.

### 4.2 The port

- **Source:** `vode.c`'s `dvode`, `dvhin`, `dvindy`, `dvstep`, `dvset`, `dvjust`, `dvnlsd`, `dvjac`, `dvsol`,
  `dewset` and `dvnorm` (weighted RMS), keeping routine structure, constants, counters and messages so that NST,
  NFE, NJE and NQU are SciPy's. `_ode.py`'s `ode.integrate`, `vode.__init__`, `reset`, `run`, `step`, `run_relax`
  and `_determine_mf_and_set_bands` are ported as written (4.3).
- **MF:** `adams` gives 10. `bdf` without `with_jacobian` gives **20** (functional iteration, as SciPy). With
  `with_jacobian`: 12/22; with a user `jac`: 11/21; `lband`/`uband`: 13/23 (both 0), 14/24 or 15/25.
- **Options:** `rtol` and `atol` (scalars or arrays), `order`, `nsteps`, `max_step`, `min_step`, `first_step`.
  Return codes -1 to -6 come with SciPy's warning texts.
- **Linear algebra (E2):** SciPy calls LAPACK `dgetrf`/`dgetrs` and `dgbtrf`/`dgbtrs`. Sagebrush uses engine/nd's
  LAPACK-faithful LU and a banded equivalent. Last bits may differ from SciPy's OpenBLAS, so BDF counts are gated
  with a tolerance (6.3).
- **A private mirror** `r._integrator.iwork` (indices 10-13: NST, NFE, NJE, NQU) and `rwork[10]` (HU), as SciPy
  exposes them.
- **Staging.** **E1:** Adams (MF 10), interpolation, carried state, the transitions and modes of 4.3, the callback
  contract of 4.4, messages and codes. **E2:** BDF, the chord iterations, MF 11-15 and 20-25, banded matrices. E2
  removes today's RuntimeWarning for `vode(method='bdf')`.
- **Budget:** ≤ 15 µs per step (n = 1, Adams, excluding the RHS and the bridge) and ≤ 10 µs per `integrate()`.

### 4.3 Transitions and modes

The state machine is `_ode.py`'s, unchanged:
- `run` upgrades the wrapper's ISTATE from 1 to 2 after **any** non-negative return;
- a failure sets `success = 0`, and only `reset` clears it;
- `set_initial_value` and `set_integrator` call `reset`.

Sagebrush's `if t == self.t: return` shortcut in `ode.integrate` is **removed**: SciPy has none, and the first row
below depends on it. Oracle results for `y' = -y`, `y(0) = 1`, default options (calls are cumulative; these rows
are the gate):

| sequence | t after | code | `successful()` | calls | Sagebrush today |
|---|---|---|---|---|---|
| fresh `integrate(0)` | 0 | 2 | True | 0 | same |
| … then `integrate(0.1)`, then `integrate(0.2)` | 0, 0 | -3, -3 ("Illegal input detected") | False | 0 | advances, 14 and 28 calls |
| fresh `integrate(0.1)` | 0.1 | 2 | True | 21 | 14 |
| … again `0.1`, then `0.100001`, then `nextafter(0.100001, 1)` | as asked | 2 | True | **21** (interpolated) | 14, 22, 30 |
| … then `0.05` (behind the last step) | unchanged | -3 | False | 21 | integrates back |
| … then `1.0` | 1.0 | 2 | **False** (sticky) | 37 | True |
| fresh `1e-300`; fresh `1e-10` | as asked | 2 | True | 6 | 8 |
| fresh `integrate(-0.1)`, then `+0.1` | −0.1 | 2, then −3 | True, then False | 21 | advances |
| `nsteps=3`, `integrate(10)` twice | 0.0033979, 0.0067958 | −1 ("Excess work done…") | False | 11, 22 | other values |
| `step=True` twice, then `integrate(0.1)` | 7.071071e-4, 1.414214e-3, 0.1 | 2 | True | 5, 7, 21 | `NotImplementedError` |
| `relax=True` (to 0.1), then `integrate(0.1)` | 0.10403307, then 0.1 | 2 | True | 21, 21 | `NotImplementedError` |

**Which release supports what.**
- **E1:** `vode` (Adams) supports `step=True` (one internal step, ITASK 2) and `relax=True` (stop at the first
  internal mesh point at or beyond `t`, ITASK 3), with `ode.integrate`'s dispatch as `_ode.py`'s:
  `step and supports_step`, then `relax and supports_run_relax`, else `run`.
- **E1** also changes `dopri5`/`dop853` to **accept and ignore** `step` and `relax`, as SciPy does (verified: both
  return at `t = 0.1`).
- **E2:** the same modes for BDF.
- **`lsoda`** keeps raising `NotImplementedError` for `step`/`relax` until it is routed to the LSODA core (4.5),
  which owns that change; `zvode` stays refused.

### 4.4 The callback contract

From `_dzvodemodule.c`, verified on the oracle:
- **The buffer.** Each `run` copies `y0` into one fresh float64 buffer (`ENSURECOPY`); the caller's `y0` is never
  written. Every RHS call during that `integrate()` gets a **fresh 1-D ndarray viewing that buffer** (`owndata=False`,
  writeable), because every `f` call in `vode.c` passes `dvode`'s `y`, `dvhin`'s probe included. The same buffer is
  returned as `r.y`. Views from different `integrate()` calls do not share memory.
- **Writes are seen where `vode.c` reads `y`.** A write `y[0] = 4` on the first call of a zero-derivative solve
  gives `[4.0]`. The same write on the third call is overwritten by the corrector and gives `[1.0]`. The port keeps
  the buffer as the authority for `y`: it writes its list mirror into the buffer where `vode.c` writes `y` and
  re-reads it after each `f` returns (n element copies per call).
- **The return.** It is converted as `PyArray_FROM_OTF(result, NPY_DOUBLE, NPY_ARRAY_IN_ARRAY)`. An existing ndarray
  must cast safely: complex and object arrays raise "Cannot cast array data from dtype('complex128') to
  dtype('float64') according to the rule 'safe'". Other objects convert as an array would: `None` becomes NaN,
  `'2'` becomes 2.0, `np.complex128` keeps its real part with a ComplexWarning. **Then `ndim > 1` or `size != NEQ`
  raises `ValueError("DVODE function must return array of length NEQ")`.** So for n = 1, `[[2.]]` and `[2., 3.]`
  are rejected, while `None` is accepted (and fails later with code −5); for n = 2, `None`, `3.0`, `[[1, 2]]` and
  `[[1], [2]]` are rejected.

### 4.5 Which integrators, and the LSODA port

| `set_integrator` | SciPy 1.18.1 | Sagebrush today | after this spec |
|---|---|---|---|
| `vode` adams (default) | VODE, state carried | RK45 restarted per call | E1 |
| `vode` bdf | VODE (MF 20 unless jac, `with_jacobian` or bands) | RK45 + RuntimeWarning | E2 |
| `dopri5`, `dop853` | restarted per call; `step`/`relax` ignored | restarted; `step`/`relax` refused | E1: ignored |
| `lsoda` | LSODA, state carried | RK45 + RuntimeWarning | the LSODA core, when it lands |
| `zvode` | complex VODE | `NotImplementedError` | unchanged |

VODE uses a variable-coefficient, fixed-leading-coefficient form with an RMS norm. LSODA uses a fixed-coefficient
Nordsieck form, Petzold switching and a max norm. **No step, error or order code is shared.** The LSODA spec's
clean room (odeint-lsoda.md section 2) is the coordinator's to keep or lift. Until then, no code from `_vode.py`
goes into the LSODA core; VODE's author and reviewers are outside that clean room; ode1 does not review LSODA PRs;
and this spec's author, who read `_ode.py` and `vode.c`, is outside it too.

**Shared:**
- the bridge (item 5), in its `solve_ivp` mode;
- `_ode.py`'s resumable `IntegratorBase` interface (`reset`, `run`, `step`, `run_relax`), so `ode('lsoda')` can be
  routed to the LSODA core with its state carried;
- engine/nd's LU;
- the oracle conventions (a counting RHS, exact live counts);
- later, odeint-runtime-core.md's TypeScript step loop, if the Python step misses its budget.

## 5. Item 5: the bridge

**Today:** `ode` reaches the RHS through `OdeSolver`'s `counted` wrapper and `_wrap_fun(..., "solve_ivp")`. Scalar
and 0-d returns cost 18-23 µs (`np.asarray`, `broadcast_to`, `tolist`); lists and 1-D arrays cost 2.1-3.8 µs.

**Design.** `_rhs_bridge(fun, n, args, mode)` with the call counter folded in, and one mode per caller:
- **`vode` mode (used by E1):**
  - the argument is the per-call buffer's fresh view (4.4);
  - fast cases: a Python float or int, an `np.float64` or a float64 0-d array when n = 1; a float64 1-D ndarray of
    length n; a list or tuple of n Python floats;
  - everything else, including any `ndim > 1` result whatever its size, takes 4.4's general rule and its errors.
- **`solve_ivp` mode:** today's semantics exactly, including its messages and its broadcasting of a 0-d result. The
  same fast cases apply, but only where they give the general path's result. A 2-D result never takes a fast case.

**Order of work:** PR D lands the bridge with `solve_ivp` mode wired and behaviour-preserving, and with `vode` mode
unit-tested against 4.4's table. E1 wires `vode` mode. **The bridge is offered to odeint only after 6.3's callback
gates pass in both modes.**

**Budget: ≤ 3 µs per call** for n ≤ 10, excluding `fun` itself and including the buffer re-read.

## 6. Item 6: correctness gates

**6.1 `numpy-tests/test_interp_scalar.py`** (identical output). It prints every float result as raw bits,
`struct.pack('<d', v).hex()`, never `float.hex` or `copysign`, so NaN payloads are compared (two negative NaNs with
different payloads look alike in hex). It covers:
- Codex's nine divergences;
- the branch order of item 1, including NaN with one knot (5.0) and an empty `x` with a bad `left`;
- the result types for every 0-d `x` kind;
- unsorted, duplicate and NaN knots at `len(xp)` = 3, 4, 5, 13 and 1000;
- `period`, tie-free cases exactly, and the tied 8-knot case as an expected failure until the `argsort` change
  (item 1);
- non-contiguous, read-only, int, bool and float32 inputs; random sweeps.

**6.2 `scipy-tests/test_interp1d_fast.py`** (exact). It covers:
- the scalar call for each `x` type, at and beyond both ends, and NaN;
- the result's `owndata`, `writeable`, `base` and identity across calls;
- every `fill_value` form and `bounds_error` value, with the message;
- the four live-attribute cases of item 2;
- a subclass overriding `_evaluate`;
- the one-knot vector history under `errstate` `raise`, `warn` (with the three messages, under
  `warnings.simplefilter("always")`) and `ignore`;
- the build's sorted, unsorted, tied, `-0.0`, NaN and int `x`, the `copy` × `assume_sorted` identity matrix, complex
  `y`, and 2-D `x` errors.

List-`x` floating-point cases are expected failures (the runtime gap of item 2).

**6.3 `scipy-tests/test_ode_vode.py`:**
- **Transitions and modes:** every row of 4.3's table, printing `t`, `y` (raw bits), code, `successful()`, the
  counted calls and the warning text.
- **Callback contract:** every return of 4.4 (n = 1 and n = 2), with the error type and message; the four
  aliasing facts (first-call write kept, third-call write lost, all views of one call sharing memory with `r.y`, no
  sharing across calls, `y0` unchanged).
- **Fixtures V1-V8:** decay; a harmonic oscillator on a 1,000-point grid; Lorenz on [0, 5]; `set_f_params` changed
  mid-run; restart; backward integration; illegal input; E2's Robertson with MF 22, 21 and 25.
- **Delay fixtures D1-D3** (appendix A).
- **Counts.** **Adams: NST, NFE and NQU equal SciPy's on every fixture.** At every output of D1-D3, the counted
  calls equal `iwork[11]` on each engine, and each engine's per-output call deltas equal SciPy's. Oracle totals:
  D1 8,190, D2 39,964, D3 12,482 (Sagebrush today: D1 48,000). **BDF:** NFE and NST within 2%, NJE within ±2,
  against live counts.
- **Values:** Adams, raw bits are expected. The ceiling is |Δ| ≤ 1e-12·(1 + |y|) on V and at every output of
  D1-D3, which allows a last-bit `pow` difference only if the counts still match exactly. BDF: ≤ 10·rtol. Today's
  D fixtures fail (max |Δ| 1.4e-2 on D1) and enter `expected-pass.json` as expected failures until E1.

**6.4 The driver,** `bench/delay/driver.py`, is listed in appendix A. Its oracle times: D1 0.45 s, D2 1.02 s, D3
0.95 s. Sagebrush today: D1 25.7 s, D2 25.7 s, D3 9.3 s.

**6.5 Timing,** `test/delay-timing.test.ts`, full tier, solve-only:
- **Release criterion:** paired medians of 5 on the development host: D2 ≤ 2.0× and D1 ≤ 2.5× CPython's.
- **CI bound:** 3× the recorded CPython times (`bench/delay/cpy-times.json`).
- **Microbenchmarks, at 2× slack:** `np.interp` scalar ≤ 6 µs; `interp1d` scalar ≤ 8 µs; rebuild at n = 6000
  ≤ 160 µs; bridge ≤ 6 µs; VODE step ≤ 30 µs.

**6.6 The lab itself** stays out of the tree. ode1 reruns the private profile after each PR and reports per-cell
ratios by cell number.

## 7. Item 7: projection

Each row is cumulative. Profile shares scaled to the 198.7 s: `np.interp` 75.7 s, `interp1d` wrapper 43.6 s,
rebuild 43.6 s, bridge 16.7 s, RHS arithmetic 7.7 s, setup 5.1 s, other 3.3 s, steps 2.9 s. Counts: 384,282 RHS
calls in Sagebrush and 392,192 in SciPy, two lookups per call, 42,999 `integrate()` calls, and 2.4 calls per VODE
step.

| after | change | Sagebrush s | ratio |
|---|---|---|---|
| baseline | | 198.7 | 21.0× |
| 1 `np.interp` | 768k lookups × 2.5 µs | 124.9 | 13.2× |
| 2 `interp1d` call | 4.5 µs per lookup, wrapper included | 82.9 | 8.8× |
| 3 build | 43k × 80 µs | 42.8 | 4.5× |
| 5 bridge | 3 µs per call | 27.2 | 2.9× |
| 4 VODE (E1) | SciPy's counts (+2%); setup 5.1 → 0.4 s; 163k steps × 15 µs | **22.4** | **2.37×** |
| + 0-d arithmetic (#4191 B on 0-d arrays, 20 → 3 µs per call) | | 15.7 | 1.66× |
| alternative: build at 50 µs and "other" halved | | 19.5 | 2.06× |
| sensitivity: RHS arithmetic at the measured 7 µs | | 17.3 | 1.83× |
| sensitivity: VODE step at 30 µs | | +2.4 s | +0.26× |

Codex's recomputation from the same inputs gives 22.17 s (2.34×), 17.07 s (1.80×) and 15.50 s (1.64×), plus 2.45 s
(0.26×) at a doubled step cost: within 0.03× of this table. The 4.4 re-read adds about 0.4 s (1 µs per call), inside
the bridge's 3 µs.

The **Dec 12 checkpoint** re-profiles after items 1-3 and 5. If E1 then projects at or under 1.9×, nothing more is
required. Otherwise #4191 B's 0-d coverage becomes required for Dec 20, and item 3's target tightens to 60 µs.
Cells with few calls per `integrate()` are bound by the rebuild and project at about 2.1×. The criterion is the
aggregate; per cell, ≤ 3×.

## 8. Item 8: size, Core API, owners, dates

**Size** (estimates). Each PR measures with `scripts/size-measure.mjs --record`, `offline-size-gate.mjs --check` and
`size-budget.mjs --check`, and adds a reviewed `.growth/<date>-<item>.json`.
- item 1: about 150 TypeScript lines (core bundle, 1.5-2 KB gzip); net Python −40 lines;
- items 2 and 3: about 60-90 TypeScript and 30-40 Python lines each. Item 2 includes the status checks and the
  errstate mirror;
- item 4: about 1,200-1,500 Python lines in `lib/scipy/_vode.py` (12-17 KB gzip in `engine/lib/mod-scipy.src`;
  E1 about 60%). No wasm or engine change;
- item 5: about 60 Python lines.

**Core API.** No public signature changes. `numpy.interp`, `scipy.integrate.ode` and `scipy.interpolate.interp1d`
keep their surface entries. The new runtime functions live in the private `_numpy` module (checked by
`scripts/core-api-surface.mjs`).

Behaviour changes, all toward NumPy/SciPy, are named in each PR body:
- `np.interp`'s nine divergences;
- `interp1d`'s floating-point status in the fast path;
- `ode('vode')` results, counts and transitions, and `step`/`relax` support;
- `dopri5`/`dop853` accepting `step`/`relax`;
- the BDF RuntimeWarning going with E2.

**Owners and PRs.** ode1 owns the spec, gates and checkpoints. Each PR has its own Codex author, a fresh Claude
reviewer and Codex review.

| PR | content | author | depends on | merged by |
|---|---|---|---|---|
| G | gates: driver, probes, harness programs, timing test, expected failures, the ufunc-errstate issue | Codex G (or ode1) | — | Dec 8 |
| A | item 1 | Codex A | G | Dec 9 |
| B | item 2 | Codex B | A's kernel | Dec 10 |
| D | item 5 | Codex D | G | Dec 10 |
| C | item 3 | Codex C | G | Dec 11 |
| — | checkpoint: re-profile; decide on 0-d arithmetic | ode1 | A-D | Dec 12 |
| E1 | item 4, Adams, transitions, modes, callback contract | Codex E (outside the LSODA clean room) | D, G | Dec 16 |
| E2 | item 4, BDF and banded | Codex E | E1 | Dec 19 (off the 2× path) |
| — | paired end-to-end runs, the lab re-profiled, 2× confirmed | ode1 | E1 | **Dec 20** |
| — | `np.argsort` tie order as NumPy's reference dispatch (item 1) | the `np.argsort` owner | — | not on the 2× path |

## 9. Item 9: risks

| risk | effect | mitigation |
|---|---|---|
| The VODE port leaks into the LSODA clean room | LSODA's provenance claim breaks | separate authors and reviewers; no imports from `_vode.py`; the coordinator decides (4.5) |
| The profile's RHS arithmetic figure is right (20 µs per call) | E1 lands at 2.37× | Dec 12 checkpoint; #4191 B's 0-d coverage; item 3 at 60 µs |
| VODE's Python step exceeds 15 µs | +0.26× at 30 µs | profile E1 on D2; the TypeScript step loop later |
| `pow` or LU last bits shift VODE's step sequence | counts drift on long runs | exact-count gates catch it; the PR bisects to the operation and matches its rounding |
| The callback re-read (4.4) costs more than 1 µs | bridge over budget | measured in 6.5; for n = 1 it is two element copies |
| Fast paths change semantics in unusual uses | silent differences from SciPy | live reads, no caching, slow-path fallback outside item 2's conditions; 6.2 |
| NumPy's tie order in `argsort` differs by CPU | the periodic tie gate is host-dependent | gate on CI's pinned dispatch only; split out of item 1 |
| The runtime ignores `errstate` in array ufuncs | slow-path `interp1d` differs from SciPy under `errstate` | a separate issue filed by G; expected failures in 6.2 |
| Users relying on today's RK45 numbers from `ode('vode')` | changed outputs | they become SciPy's; release note; tests pinned to RK45 values are re-pinned in E1 |
| E1 slips past Dec 16 | 2× at risk (items 1-3 and 5 give 2.9×) | E1 is the long pole and starts Dec 8; E2 is off the critical path |
| The oracle host has NumPy 2.5.5; CI pins 2.5.1 | harness differences | ports from the 2.5.1 tag; the harness runs CI's pins |

## Appendix A: the gate driver (`bench/delay/driver.py`)

Generic, written for this spec. `--check` asserts at every output that the counted calls equal VODE's NFE.

```python
import sys, time
import numpy as np, scipy.integrate, scipy.interpolate

FIX = {"D1": (0.5, 30.0, 6001), "D2": (1.0, 60.0, 6001), "D3": (0.5, 20.0, 2001)}  # (tau, T, number of outputs)

def run(name, check=False):
    tau, T, npts = FIX[name]
    x0 = 0.5 if name != "D3" else np.array([1.0, 2.0])     # scalar fixtures keep a 1-D history (0-d lookups)
    ip = [scipy.interpolate.interp1d(np.array([-1.0, 0.0]), np.array([x0, x0]).T, kind="linear",
                                     bounds_error=False, fill_value=x0)]
    calls = [0]

    def H(t):
        return x0 if t <= 0.0 else ip[0](t)

    def rhs(t, y):
        calls[0] += 1
        if name == "D3":                                    # a delayed two-component predator-prey system
            (x, z), (xd, zd) = H(t), H(t - tau)
            return np.array([0.5 * x * (1 - zd), -0.5 * z * (1 - xd)])
        xd = H(t - tau)                                     # Mackey-Glass type
        return 2.0 * xd / (1.0 + xd ** 9.65) - 1.0 * H(t)

    r = scipy.integrate.ode(rhs)          # default integrator: vode, adams, rtol 1e-6, atol 1e-12, nsteps 500
    r.set_initial_value(x0, 0.0)
    ts = np.linspace(0.0, T, npts)
    out, bad = [np.atleast_1d(x0).copy()], 0
    t0 = time.perf_counter()
    for t in ts[1:]:
        y = r.integrate(t)
        ip[0] = scipy.interpolate.interp1d(np.hstack([ip[0].x, [r.t]]),
                                           np.hstack([ip[0].y, y if name != "D3" else np.array([y]).T]),
                                           kind="linear", bounds_error=False, fill_value=y)
        out.append(y.copy())
        if check:
            bad += int(r._integrator.iwork[11]) != calls[0]
    el = time.perf_counter() - t0
    print("%s outputs=%d rhs=%d solve=%.3f s last=%s per-output counter mismatches=%d"
          % (name, npts - 1, calls[0], el, [float(v).hex() for v in np.array(out)[-1]], bad))

if __name__ == "__main__":
    run(sys.argv[1], "--check" in sys.argv)
```

Oracle output (twice, identical):
- D1: 8,190 calls, last `0x1.e6e0d1752b9b7p-1`;
- D2: 39,964 calls, last `0x1.6b7d051559bc2p-1`;
- D3: 12,482 calls, last `[0x1.128ee2e016d8dp-35, 0x1.ca86c992fdabdp+0]`.

All have 0 per-output mismatches. The gate prints raw bits (6.1) and the full per-output call sequence; the
summary line above is for humans.

## Appendix B: probes (committed under `bench/delay/probes/` by PR G)

- `carry_rk45.py`: 4.1's table;
- `nst.py`: VODE's NST, NFE and NQU;
- `dp.py`: Sagebrush's `ode` equals SciPy's `dopri5`;
- `step_cost.py`: the Adams-shaped step;
- `edges.py`, `ties.py`: item 1's branches and the periodic ties;
- `i1d.py`, `fpe.py`: item 2's views, live attributes and floating-point status;
- `m1.py`, `m2.py`: build parts;
- `trans.py`: 4.3's table;
- `cb.py`, `alias2.py`: 4.4's returns and aliasing;
- `bridge.py`: bridge costs;
- `calls.py`, `rhs0d.py`: call overheads and RHS arithmetic by type.


## Implementation requirements (spec frozen Dec 6)

The spec is frozen at this revision by the coordinator's ruling. Numeric review CLEARed it. Codex's last spec review (at `473a7d6a64f08ee3566150efbd5a5957b4e75c0d`) left the items below open. Each is a requirement the implementing author must meet, with a test, and the code review checks it. Where an item conflicts with the text above, the item wins.

1. **D1–D3 do not reproduce the published oracle results.** I ran Appendix A verbatim. Both CPython versions produced the same counts and endpoints. The callback count equaled VODE’s NFE at all 14,000 outputs.

   | Input | SciPy RHS calls | SciPy final value in hex | Revision 2 RHS calls |
   |---|---:|---|---:|
   | D1 | 8,709 | `0x1.e6aeb438abb79p-1` | 8,190 |
   | D2 | 39,716 | `0x1.6b942564de113p-1` | 39,964 |
   | D3 | 12,459 | `0x1.057f89619542fp-35`, `0x1.cc1599e8e9d3fp+0` | 12,482 |

   The published endpoints also exceed the stated value ceiling on every fixture. On the first 100 outputs of the exact grids, Sagebrush used 800 RHS calls each, compared with SciPy’s 457, 448, and 482. With a deliberately broken counter, Appendix A’s `--check` printed 100 mismatches and exited successfully. Make the driver, expected results, and exit status agree before using it as a gate.

2. **The scalar `interp1d` fast path loses the output shape.** With `x=[0.,1.,2.]`, `y=[[[0.,1.,2.],[10.,12.,14.]],[[20.,23.,26.],[30.,34.,38.]]]`, `axis=-1`, C-contiguous prepared history, and query `.5`, SciPy and Sagebrush both return a writable `(2,2)` view containing `[[0.5,11.0],[21.5,32.0]]`. The proposed `(k,)` result is `(4,)`. Preserve the output shape or limit the fast path to two-dimensional histories.

3. **The out-of-bounds fallback changes which exception wins.** For `interp1d([0.], [[1.],[2.]], bounds_error=True)(-1.)` under `np.errstate(divide='raise')`, SciPy raises `FloatingPointError: divide by zero encountered in divide`. Sagebrush raises the bounds `ValueError`, which is also what the specified fallback would do. Gate floating-point status before the bounds check as well as before fill assignment.

4. **The VODE callback conversion rule misses an observable error.** For two states and an RHS returning `np.complex128(2+1j)`, SciPy emits `ComplexWarning` and raises `ValueError: Function to integrate must not return a tuple.` Sagebrush raises `TypeError: can't convert complex to float`. The proposed rule predicts the length-NEQ `ValueError`. Pin the warning and final exception together.

5. **A file-wide expected failure can hide required checks.** In a program containing the one-knot NaN query and the eight-knot periodic tie, NumPy returns `5.0` and `4.0`. Sagebrush returns NaN and `7.0`. The current corpus ratchet accepted the exempt program both with the one-knot regression and with that row corrected. Give deferred cases their own programs or compare expected failures per case.

### Master-parity requirement (coordinator ruling, Dec 6)

Codex's final-round HOLD at `7e68c79d` names a case where this frozen design would regress Sagebrush master. A spec must not mandate a regression against master; where SciPy differs from master here, master wins (correctness over cloning; the project owner, Dec 5). This case is excluded from VODE's SciPy-count parity. Like items 1–5, it overrides any conflicting text above, including any test expectation that pins SciPy's behaviour here.

6. **After an `integrate(t0)` no-op, the next `integrate(t1)` proceeds.** On a fresh `ode(f).set_integrator("vode")` for $y' = -y$, $y(0) = 1$, call `integrate(0)` and then `integrate(0.1)`. Master reaches `t = 0.1` with about `[0.9048374181]` and return code `2`. SciPy 1.18.1 stays at `t = 0` with `[1.0]`, code `-3` and zero RHS calls. Keep master's result. Test: `integrate(0)` returns `[1.0]` and leaves the solver usable; `integrate(0.1)` then gives `successful()` true, `t == 0.1`, return code `2`, and a value within the value ceiling of the D fixtures against $e^{-0.1}$. The carried-state design (state kept across `integrate()` calls) must treat a zero-length step as a no-op that does not mark the solver failed.
