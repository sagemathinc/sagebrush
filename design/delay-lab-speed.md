# The delay-equation lab: solve-only time within 2× of CPython (spec)

Status: spec for review, revision 1 (Dec 5, 2026). Owner: **ode1**. Authors: Codex, one PR per work item, after this
spec is reviewed (one fresh Claude reviewer and Codex). Speed tracking: #4220. Target: **2× by Dec 20**, as the
aggregate solve-only time of the lab's seven solve cells against CPython 3.14 + SciPy 1.18.1.

Code was read at master c00bbff8; the probes ran on the CLI at master 9e9b0afb (`wt-delay-9e9`) and on the CPython
oracle (CPython 3.14.4, NumPy 2.5.5, SciPy 1.18.1, `-I`). The measurements are wall time on the shared development
host, with medians of 3. The probe scripts are in `/scratch/numeric-lead-tmp/perf/vode-proto/` and move to
`bench/delay/` in the gates PR (section 6). The course material is private, so this spec describes its patterns only.

## 0. Decisions

| # | item | decision | target |
|---|---|---|---|
| 1 | `np.interp` | A TypeScript port of NumPy 2.5.1's `arr_interp` and `binary_search_with_guess`, reading the float64 buffers; no lists | scalar `x`: ≤ 3 µs at any `len(xp)` (now 44-251 µs; CPython 1.1) |
| 2 | `interp1d(x)` with a scalar `x` | A fused fast path in `interp1d.__call__` that returns SciPy's 0-d array, with a slow-path fallback for anything unusual | ≤ 4 µs (now 92-469 µs; CPython 5.5) |
| 3 | `interp1d` build | O(N) sortedness check in TypeScript, so a sorted `x` skips argsort and take; memcpy copies; a 1-D concatenate fast path | append-and-rebuild at n = 6000: ≤ 80 µs (now 1,204; CPython 44) |
| 4 | `ode('vode')` | **Port VODE** (Adams first, then BDF), carrying its state across `integrate()` calls. Carrying RK45's state is **rejected** (4.1) | SciPy's call counts; ≤ 15 µs per step |
| 5 | RHS bridge | One lean bridge for `ode` and `solve_ivp`, with direct handling of scalar and 0-d returns | ≤ 3 µs per call (now 18-23 µs for scalar returns) |
| 6 | gates | An oracle harness, value ceilings, live call-count matching and a solve-only timing test on a generic driver | section 6 |

Items 1-5 project **2.4×**, using the profile's attribution of the RHS arithmetic, or **1.8×**, using the
microbenchmark's (section 7). The gap is decided at the **Dec 12 checkpoint**. If the re-profile after items 1-3 and
5 projects worse than 1.9×, the 0-d array arithmetic fast path (#4191 B extended to 0-d arrays) becomes required.

## Background: the workload

The course's helper solves a delay equation by subclassing `scipy.integrate.ode` (default integrator: `vode`,
Adams, `MF = 10`). It calls `integrate()` once per output point (3,000-9,000 calls per cell, 43,000 in all). After
each call it appends `(t, y)` to the history by `np.hstack`-ing the old interpolator's `x` and `y` into a new
`interp1d(kind='linear', bounds_error=False, fill_value=y)`, O(N) per rebuild and O(N²) per run. The RHS reads the
history at `t` and `t - tau`, does arithmetic on the **0-d arrays** `interp1d` returns, and returns a 0-d array.
Beyond the last output the history returns `fill_value` (the last output), so the RHS the solver sees depends on
the solver's own stage times.

Profile (`perf/delay/REPORT.md`): Sagebrush 198.7 s against CPython's 9.46 s (21.0×). Of the solve time, `np.interp`
takes 38%, the `interp1d` call wrapper 22%, the history rebuild 22%, the bridge 8.4%, the RHS arithmetic 3.9%,
per-solve setup 2.5% and the solver's own steps 1.5%.

Sagebrush's `ode.integrate` builds a new RK45 on each call. That costs 8 RHS calls for one step: the first
evaluation, the initial-step probe, and 6 stages. SciPy's `vode` keeps its state.

**The integrator decides the printed answers.** The history is stale inside each step, so values depend on the
method. On the generic driver (6.4) with `tau = 2`, SciPy gives `x[-1] = 0.70194910` with `vode`, 0.67054683 with
`lsoda` and 0.71898958 with `dopri5`. **Sagebrush gives 0.7189895774, which is SciPy's `dopri5` bit for bit**
(8,000 calls on both, `perf/vode-proto/dp.py`). The lab's printed peak-to-peak amplitudes differ from CPython's
today, for example 0.0002 against 0.0095. Only a VODE with SciPy's step sequence fixes that. Item 4 is about
correctness as well as speed.

## Licenses and provenance

Downloads are kept as data in `/scratch/numeric-lead-tmp/vode-src/` (sha256 in brackets).

| source | license, as confirmed from the files | use |
|---|---|---|
| NumPy 2.5.1 `numpy/_core/src/multiarray/compiled_base.c` (`arr_interp`, `arr_interp_complex`, `binary_search_with_guess`) [bfeb3a97] and `numpy/lib/_function_base_impl.py` `interp` [000d045b] | BSD-3-Clause: `LICENSE.txt` "Copyright (c) 2005-2025, NumPy Developers" [1be1df33] | item 1, ported |
| SciPy 1.18.1 `scipy/interpolate/_interpolate.py` [92c50167] | BSD-3-Clause, SciPy's `LICENSE.txt` [221e59f5]; the file has no header of its own | items 2-3 (already followed by `lib/scipy/interpolate.py`) |
| SciPy 1.18.1 `scipy/integrate/_ode.py` [911f6ee3] | BSD-3-Clause, as above | item 4: interface, MF selection, messages |
| SciPy 1.18.1 `scipy/integrate/src/vode.c` [a8038cb0] | **No file header.** `LICENSES_bundled.txt` lists no separate license for it, so SciPy's BSD-3 `LICENSE.txt` applies | item 4: **the primary port source** (it is the oracle's own code) |
| netlib `ode/vode.f` [76b3858b] (Brown, Byrne, Hindmarsh) | **No license or public-domain statement in the file** (3,813 lines), nor in the netlib `ode/` index | cross-reference only, if the coordinator confirms its status |

**Finding:** the "VODE is public domain" premise is not stated in `vode.f` itself. Its authors were at LLNL, a
contractor-operated laboratory, and at IIT, so the file is not self-evidently a US-government work. The port
therefore follows SciPy's BSD-3 `vode.c`, which is also the code whose call counts must be matched. The coordinator
is asked to confirm that `vode.c` falls under the ruling. Its own list names only "the vode wrapper", although the
general BSD rule covers the file.

Credit, per the ruling: each ported file starts with a header line (`# ported from SciPy 1.18.1
scipy/integrate/src/vode.c, BSD-3-Clause`; `// ported from NumPy 2.5.1 numpy/_core/src/multiarray/compiled_base.c,
BSD-3-Clause`); `NOTICE.md` gets an entry in its NumPy section (item 1) and a SciPy VODE paragraph modelled on the
QUADPACK one (item 4: what is translated, from which file, under the BSD text below it); each PR body says what was
ported.

GPL, LGPL, AGPL and proprietary sources are not read. Section 4.3 restates the separation from the LSODA clean
room.

## 1. Item 1: `np.interp` in TypeScript

**Today:** `lib/numpy/__init__.py` `interp` calls `_floats(xp).tolist()` and `asarray(fp).tolist()` on every call,
then runs `bisect` in Python. That makes it O(N) per call (`mkfloat` alone is 10% of the lab). Probes
(`edges.py`, `t0.py`) also show nine divergences from NumPy: a length mismatch returns a value (NumPy: "fp and xp
are not of the same length."); an empty `xp` and a 2-D `fp` raise IndexError (NumPy: "array of sample points is
empty", "object too deep for desired array"; empty `x` and `xp` give `array([])`); `left=1j`, `left='a'` and
`left=np.array([3.])` raise the wrong errors or none (NumPy's `PyFloat_AsDouble`: "must be real number, not
complex/str", "only 0-dimensional arrays can be converted to Python scalars"); a NaN `x` loses its sign (NumPy
returns `x` itself); an unsorted `xp` (NumPy 144.0, Sagebrush 0.0) and a NaN in `xp` give other values.

**Design.** A runtime function `_np.interp(x, xp, fp, left, right)` in `src/runtime/numpy.ts`. It is a port of
`arr_interp`, `arr_interp_complex` and `binary_search_with_guess`, kept line for line: the `len ≤ 4` scan, the guess
clamp to `[1, len-3]`, the guess-1..guess+2 probes, the `LIKELY_IN_CACHE_SIZE = 8` window, bisection on
`key >= arr[imid]`, and the guess carried from point to point from 0. That keeps NumPy's values on unsorted,
duplicate and NaN knots, which its documentation leaves undefined but users hit. The Python `interp` keeps
`asarray(fp)`, the `iscomplexobj` dispatch and the `period` preprocessing exactly as NumPy's Python (`% period`,
default-kind `argsort`, two `concatenate`s; its "fp and xp are not of the same length" has no full stop), then calls
the runtime function.

- **Buffers:** a contiguous float64 `NDArray` (any offset) is read through its `Float64Array` with no copy. Anything
  else is converted once as `PyArray_ContiguousFromAny(·, NPY_DOUBLE, 1, 1)` for `xp`/`fp` (ndim errors as NumPy's)
  and `(·, 0, 0)` for `x`. A complex `x` raises NumPy's safe-cast TypeError, and a string `x` raises "could not
  convert string to float: 'a'".
- **Results:** the shape of `x`. A 0-d result is returned as a **NumPy scalar** (`np.float64`, or `np.complex128`
  for complex `fp`), whether `x` was a Python number, an `np.float64` or a 0-d ndarray. This is
  `PyArray_Return`, verified on the oracle.
- **left/right:** `None` means `fp[0]`/`fp[-1]`. Otherwise `PyFloat_AsDouble`'s rules, or the complex variant's rules
  for complex `fp` (the author reads `arr_interp_complex`).
- **NaN:** a NaN `x` returns that `x`, sign and payload included (checked with `copysign`). The two-sided retry
  ("if we get nan in one direction, try the other", then equal knot values) and "an exact knot gives its own value"
  are kept, along with the `lenxp == 1` branch and the slope precomputation when `lenxp <= lenx`.
- The existing `numpy-tests/test_interp_knots.py` must keep passing.

**Target:** `np.interp(float, xp, fp)` with float64 ndarrays at **≤ 3 µs at any `len(xp)`**, and a 1-element array
`x` (`interp1d`'s call) at ≤ 3 µs. A vector `x` of length m costs ≤ 3 µs + 0.05 µs·m. Today: 44 / 63 / 251 µs at
`len(xp)` = 100 / 1k / 10k; CPython 1.1 µs.

## 2. Item 2: the `interp1d` call path for a scalar `x`

**Today:** `__call__` → `_prepare_x` (asarray, issubdtype, ravel; 6.6 µs) → `_evaluate` (asarray; `_call_linear_np`
→ `np.interp` on a 1-element array; two comparisons, two `.any()` and two masked stores, about 17 µs) →
`_finish_y` (reshape). That's 238 µs at n = 6000, nearly all of it `np.interp`, against CPython's 5.6 µs. The
vector-valued history (`y` of shape `(k, n)`) takes `_call_linear`: 259 µs against CPython's 50 µs.

**Design.** `interp1d.__call__` gets a fast path, taken only when **all** of these hold (each check is cheap and
made on every call; nothing derived is cached):
- `type(self)` is `interp1d` or a subclass overriding none of `__call__`, `_evaluate`, `_prepare_x`, `_finish_y`,
  `_check_bounds` or `_call_*` (decided once per class);
- `type(x)` is `float`, `int`, `np.float64` or a 0-d float64 ndarray (`bool` and all else go the slow way);
- `self._call`, read live, is `interp1d._call_linear_np` or `_call_linear`, and `not self._extrapolate`;
- `self.x`, `self.y` and both fill arrays (`_fill_value_below`, `_fill_value_above`) are float64.

A runtime helper `_np.interp1d_scalar(x, xs, ys, below, above, mode)` does the work in one call:
- linear-np mode is item 1's kernel;
- linear mode ports SciPy's `_call_linear` for one `x`. That is `searchsorted(side='left')`, the clip to
  `[1, n-1]`, then `(x - x_lo)/(x_hi - x_lo) * y_hi + (x_hi - x)/(x_hi - x_lo) * y_lo` per component, in that order.
  The rounding is not `np.interp`'s;
- then the bounds: `x < xs[0]` stores the below fill and `x > xs[-1]` the above fill, so a NaN passes through.

If `self.bounds_error` is true and `x` is out of bounds, the helper returns a sentinel and the Python falls back to
the slow path, which raises SciPy's exact message: "A value (5.0) in x_new is above the interpolation range's maximum
value (2)." (`str` of the NumPy scalars).

**Results to keep, as verified on the oracle:** a **fresh, writeable, owning 0-d float64 ndarray** (never
`np.float64`, never shared between calls); shape `(k,)` for a `(k, n)` history with `axis=-1` (other axes' transpose
rules stay on the slow path); `fill_value` as a scalar, an array or a `(below, above)` tuple, NaN by default;
`bounds_error=None` meaning True unless extrapolating; `int` and `np.float32` `x` converted to float64; a list `x` on
the slow path (shape `(1,)`).

Keeping the 0-d type matters for speed as well: the lab's RHS costs 6.4-7.0 µs on 0-d arrays but 13-15 µs on
`np.float64` in Sagebrush (`rhs0d.py`).

**Target:** **≤ 4 µs** per scalar call at any n (CPython 5.5), and ≤ 6 µs for `k ≤ 10` components (CPython 50). The
other kinds (`nearest`, `previous`, `next`) are unchanged.

## 3. Item 3: a cheap `interp1d` build

**Today** at n = 6000 (`m1.py`, `m2.py`; CPython in parentheses): `np.hstack([x, [t]])` 88-109 µs (3.3);
`np.array(x, copy=True)` 55-71 µs (1.5), because `copy()` goes through the strided `assign`; mergesort `argsort`
188-199 µs (7.2), `x[ind]` 172 µs (6.0), `np.take(y, ind, axis)` 218 µs (5.1); `np.moveaxis` on a 1-D array
63-72 µs (2.6), a fixed cost in the axis normalization; and a fixed constructor overhead of about 150 µs even at
n = 2 (13). The constructor totals 883 µs, or 284 µs with `assume_sorted=True`.

**Design:**
1. **Runtime:** `copy()` of a C-contiguous array to its own dtype uses `TypedArray.slice`; `concatenate` of 1-D
   arrays of one numeric dtype (float lists converted once) uses `TypedArray.set`; a new `_np.is_nondecreasing(a)`
   checks `a[i] <= a[i+1]` in O(N) on a real 1-D array (any NaN makes it false).
2. **`interp1d.__init__`:** when `assume_sorted` is false, `x` is 1-D and real, and `x` is non-decreasing, skip the
   argsort, the `x[ind]` and the `take`. A stable mergesort of a non-decreasing array is the identity, so this is
   exact, ties and `-0.0`/`0.0` included. NaN, unsorted, non-1-D (to keep SciPy's error order) and complex `x` keep
   today's path.
   **Identity:** with `copy=False`, SciPy's fancy indexing still makes new arrays, so the skip copies once
   (`x.copy()`, `y.copy()`) wherever SciPy's `ip.x is x` would be false; `copy=True` copies once, not twice; and
   `assume_sorted=True, copy=False` keeps the caller's arrays, as SciPy does.
3. **`_reshape_yi`:** for `y.ndim == 1`, `moveaxis` is the identity, so call `reshape` directly. That is the same
   view and the same result. `_normalize_axis_tuple` gets an `int` fast path with no raise-and-catch. The general
   runtime fix to `getattr` with a default (5% of the lab, lever G') is tracked separately.
4. **Fixed overhead:** `np.issubdtype` checks become `dtype.kind` tests (3.8 µs each today); the `fill_value`
   setter gets a fast path for a float, an `np.float64` or a size-1 float64 array; the `kind` checks are one lookup.

**Targets:** the constructor at n = 6000 **≤ 50 µs** (n = 2: ≤ 30 µs); `hstack` of 6000 + 1 floats ≤ 10 µs; one
append-and-rebuild step (two `hstack` + constructor) **≤ 80 µs** at n = 6000 (now 1,204 µs; CPython 44). Stretch:
60 µs.

## 4. Item 4: `ode('vode')`

### 4.1 Measure and decide

Probes on the generic driver: `carry_rk45.py`, `nst.py`, `fixtures.py`. Columns are RHS calls per `integrate()`
and the maximum |x − x_vode| over the run.

| tau (T, dt) | SciPy vode | SciPy lsoda | SciPy dopri5 (= Sagebrush today) | RK45 carried across calls |
|---|---|---|---|---|
| 2 (30, 0.01) | 5.68 / 0 | 0.44 / 3.2e-2 | 8.00 / 2.1e-2 | 1.70 / **2.0e-1** |
| 0.5 (30, 0.005) | 1.36 / 0 | 0.21 / 1.7e-2 | 8.00 / 1.4e-2 | 0.77 / 2.9e-2 |
| 17 (300, 0.1) | 18.67 / 0 | 11.58 / 0.99 | 13.50 / 1.0 | 28.75 / 0.93 |

- **Carrying RK45's state is rejected.** It matches no SciPy integrator: values are off by up to 0.2 on the
  non-chaotic case, and it costs more calls than VODE on the long-delay case.
- **SciPy's `dopri5` and `dop853` restart on every call** (`_ode.py`: no `istate` is carried). Sagebrush's restart
  is already right for them, and they stay unchanged.
- **VODE's work:** steps per `integrate()` 0.64-7.2, RHS calls per step 2.15-2.61, mean order 2.3-3.8, maximum
  order 7 (iwork NST/NFE/NQU; NFE equals the counted calls).
- **Python can afford VODE's step:** a step-shaped Adams kernel (coefficient update, predict, one corrector, norm;
  `step_cost.py`) costs 5.5 / 6.3 / 9.1 µs at q = 2 / 5 / 8 in Sagebrush (CPython 2.0 / 4.3 / 7.5), and Sagebrush
  calls cost 8-38 ns. So the port is **Python**, as the LSODA core is (odeint-lsoda.md 4.1): a new
  `lib/scipy/_vode.py` in the scipy group, imported on first `vode` use, with its state in lists of floats.

### 4.2 The port

- **Source:** SciPy 1.18.1's `vode.c`: `dvode`, `dvhin`, `dvindy`, `dvstep`, `dvset`, `dvjust`, `dvnlsd`, `dvjac`,
  `dvsol`, `dewset`, `dvnorm` (weighted RMS). Routine structure, constants, counters and messages are kept, so that
  NST, NFE, NJE and NQU match.
- **`ode` semantics, from `_ode.py`:**
  - `itask = 1`: step past `tout`, then interpolate (`dvindy`). The RHS may be called beyond `tout`; for a delay
    history that is the fill-value region, which is why the step sequence matters.
  - `istate` goes from 1 to 2 after the first success and carries the state; `set_initial_value` and
    `set_integrator` call `reset`, which starts over; `t == self.t` returns at once; backward is allowed.
  - **MF selection as `_determine_mf_and_set_bands`:** `adams` gives 10; `bdf` without `with_jacobian` gives **20
    (functional iteration, as SciPy does)**; `with_jacobian` gives 12/22; a user `jac` gives 11/21; `lband`/`uband`
    give 13/23 (both 0), 14/24 or 15/25.
  - Options: `rtol`, `atol` (scalars or arrays: ITOL 1-4), `order` (MAXORD, capped at 12 for Adams and 5 for BDF),
    `nsteps` (MXSTEP), `max_step`, `min_step`, `first_step`.
  - Return codes -1 to -6 with SciPy's warning texts; a wrong-length return raises "DVODE function must return
    array of length NEQ"; `None` becomes NaN; the C code's printed MXHNIL diagnostics are matched by probes.
- **Linear algebra (E2 only):** SciPy calls LAPACK `dgetrf`/`dgetrs` and `dgbtrf`/`dgbtrs`. Sagebrush uses its
  LAPACK-faithful LU (engine/nd, which has LAPACK fixtures) and a banded equivalent. Bits may differ from SciPy's
  OpenBLAS here, so the BDF gates are on tolerance (6.3).
- **A private mirror** `r._integrator.iwork` (indices 10-13: NST, NFE, NJE, NQU) and `rwork[10]` (HU), as SciPy
  exposes them. The tests read both engines the same way.
- **Staging:** **E1** is Adams (`MF = 10`), interpolation, carried state, messages and return codes: the lab's path.
  **E2** is BDF, the chord iterations, MF 11-15 and 20-25 and banded matrices; it removes today's RuntimeWarning
  for `vode(method='bdf')`.
- **Budget:** ≤ 15 µs per step (n = 1, Adams, excluding the RHS and the bridge) and ≤ 10 µs per `integrate()` call.

### 4.3 Which integrators, and the LSODA port

| `set_integrator` | SciPy 1.18.1 | Sagebrush today | after this spec |
|---|---|---|---|
| `vode`, adams (default) | VODE, state carried | RK45, restarted per call | E1 |
| `vode`, bdf | VODE (MF 20 unless jac/with_jacobian/bands) | RK45 + RuntimeWarning | E2 |
| `dopri5`, `dop853` | restarted per call | the same (bit for bit on the probe) | unchanged |
| `lsoda` | LSODA, state carried | RK45 + RuntimeWarning | the LSODA core (odeint-lsoda.md), when it lands |
| `zvode` | complex VODE | NotImplementedError | unchanged (could reuse E1/E2 later) |

**Relation to the LSODA port.** VODE is a variable-coefficient, fixed-leading-coefficient form from EPISODE. LSODE
and LSODA use fixed-coefficient Nordsieck arrays with interpolatory rescaling and Petzold switching. VODE's error
norm is the weighted RMS norm; the LSODA spec chose the max norm (its 4.3). So the step, error and order machinery
**is not shared code**. Moreover, odeint-lsoda.md section 2 forbids its implementers and reviewers to read SciPy's
`ode`/`vode` sources or any ODEPACK port. VODE shares authors and conventions with ODEPACK. Therefore:
- no code from `_vode.py` goes into the LSODA core;
- the VODE port has its own Codex author and reviewers, none of them in the LSODA clean room. ode1 does not review
  LSODA PRs. This spec's author has read `_ode.py` and parts of `vode.c` and is outside the clean room too;
- whether that clean room is still needed under the new ruling is the coordinator's decision, not this spec's.

**What is shared:** item 5's bridge, offered to odeint too (the LSODA spec's 4.10 keeps `_wrap_fun`); a
resumable-core interface in `ode`, `reset(n, has_jac)` and `run(f, jac, y, t0, t1, f_params, jac_params) -> (y, t,
istate)`, which is SciPy's `IntegratorBase` contract (BSD-3), so `ode('lsoda')` can later route to the LSODA core
with its state carried; engine/nd's dense LU (neither side writes one); the oracle conventions (a counting RHS,
live SciPy counts); and later, odeint-runtime-core.md's TypeScript step loop if VODE's Python step misses its
budget.

## 5. Item 5: the bridge

**Today:** `ode` reaches the RHS through `OdeSolver`'s `counted` wrapper and `_wrap_fun(..., "solve_ivp")`. A
scalar or 0-d return goes through `np.asarray`, `broadcast_to` and `tolist`, costing 18-23 µs (`bridge.py`); lists
and 1-D arrays cost 2.1-3.8 µs. The profile, which includes the adapters, puts the bridge at 44-48 µs per call.

**Design.** A single `_rhs_bridge(fun, n, args, who)`, with the call counter folded in. `y` arrives as a list of
floats and is passed as a fresh float64 `(n,)` ndarray (SciPy passes a fresh array each call). A list or tuple of n
floats is returned as is; a contiguous float64 `(n,)` ndarray through `tolist()`; for `n == 1`, a Python float or
int, an `np.float64`, a 0-d or a size-1 array as `[float(r)]`. Anything else takes the general path with each
caller's errors: `vode`'s "DVODE function must return array of length NEQ" and NaN for `None`; `solve_ivp`'s
current messages.

**Budget: ≤ 3 µs per call** for n ≤ 10, excluding `fun` itself, for every return kind above. That matches odeint's
Python bridge (2.6 µs; odeint-runtime-core.md measures a TypeScript-hosted one at 0.47 µs, its later option).

## 6. Item 6: correctness gates

**6.1 `numpy-tests/test_interp_scalar.py`** (NumPy oracle harness, identical output): every case of `edges.py`;
the result types (`np.float64` for Python, NumPy-scalar and 0-d-array `x`, `np.complex128` for complex `fp`,
ndarray otherwise); unsorted, duplicate and NaN knots through the guess path at `len(xp)` = 3, 4, 5, 13 and 1000;
`period` with negative periods and ties; NaN sign and payload (`copysign`, `.hex()`); non-contiguous, read-only,
int, bool and float32 inputs; random sweeps printed as hex.

**6.2 `scipy-tests/test_interp1d_fast.py`** (exact): the scalar call for each `x` type, inside, at and beyond both
ends, and NaN; every `fill_value` form and `bounds_error` True, False and None, with the error text; `(k, n)` and
`(n, k)` histories with each `axis`; mutation after construction (`ip.x[...] =`, a new `fill_value`, a replaced
`_call`) and a subclass overriding `_evaluate`; the build with sorted, unsorted, tied, `-0.0`, NaN and int `x`,
`copy` × `assume_sorted` identity (`ip.x is x`), complex `y` and 2-D `x` errors.

**6.3 `scipy-tests/test_ode_vode.py`**, with fixtures V1-V8 and D1-D3:
   - **V1-V8:** decay; a harmonic oscillator on a 1,000-point grid; Lorenz on [0, 5]; `set_f_params` changed
     mid-run; `set_initial_value` restart; backward `t`; `nsteps=20` exceeded (code -1 and the warning); illegal
     input (-3); E2's Robertson with MF 22, 21 and 25.
   - **Call counts:** printed from the counting RHS and from `iwork[10:14]` on both engines.
     - Adams (MF 10): NST, NFE and NQU **equal** to SciPy's on V1-V5, and NFE within 0.5% on D1-D3;
     - BDF: NFE and NST within 2%, NJE within ±2 (live counts, `CHECK` lines).
   - **Values:**
     - Adams V fixtures: |Δ| ≤ 1e-12·(1 + |y|) (bitwise is expected; the ceiling allows a last-bit `pow`
       difference);
     - BDF: ≤ 10·rtol;
     - D1, D2 and D3: max |Δ| over every output ≤ 1e-10, 1e-9 and 1e-9. Today: 1.4e-2 (D1, maximum), and
       1.6e-2 and 1.8e-2 at the last point of D2 and D3. They enter `scipy-tests/expected-pass.json` as expected
       failures and flip with E1.
   - The failure probes of `bb.py` (wrong length, `None`, the warnings) print the same on both engines.

**6.4 The generic driver, `bench/delay/driver.py`:** a Mackey-Glass-type equation,
`x' = 2·x(t−τ)/(1 + x(t−τ)^9.65) − x(t)`, history 0.5; the history is an `interp1d` over all outputs, rebuilt after
each `integrate()`; the RHS reads `H(t)` and `H(t − τ)`.
   - **D1:** τ = 0.5, T = 30, dt = 0.005 (6,000 calls; CPython 0.44 s, 8,190 RHS calls);
   - **D2:** τ = 1, T = 60, dt = 0.01 (CPython 1.02 s, 39,964 calls; Sagebrush 25.7 s, 25×);
   - **D3:** a two-component delayed predator-prey system with a vector history (CPython 0.96 s; Sagebrush 9.3 s).

**6.5 Timing:** `test/delay-timing.test.ts`, full tier, solve-only wall time.
   - **Release criterion:** paired medians of 5 on the development host, D2 ≤ 2.0× and D1 ≤ 2.5× CPython's.
   - **CI bound:** 3× the recorded CPython times in `bench/delay/cpy-times.json`.
   - **Per-item microbenchmarks in CI, at 2× slack:** `np.interp` scalar ≤ 6 µs, `interp1d` scalar ≤ 8 µs, rebuild
     at n = 6000 ≤ 160 µs, bridge ≤ 6 µs, VODE step ≤ 30 µs.

**6.6 The lab itself** is private and stays out of the tree. ode1 reruns the profile harness after each PR and reports
   per-cell ratios by cell number only.

## 7. Item 7: projection

Each row is cumulative. Profile shares scaled to the 198.7 s solve time: `np.interp` 75.7 s, `interp1d` wrapper
43.6 s, rebuild 43.6 s, bridge 16.7 s, RHS arithmetic 7.7 s, setup 5.1 s, other 3.3 s, steps 2.9 s.

Counts: 384,282 RHS calls in Sagebrush and 392,192 in SciPy, two lookups per call, and 42,999 `integrate()` calls.
VODE takes 2.4 calls per step (4.1).

| after | change | Sagebrush s | ratio |
|---|---|---|---|
| baseline | | 198.7 | 21.0× |
| 1 `np.interp` | 768k lookups × 2.5 µs | 124.9 | 13.2× |
| 2 `interp1d` call | lookup 4.5 µs, wrapper included | 82.9 | 8.8× |
| 3 build | 43k × 80 µs | 42.8 | 4.5× |
| 5 bridge | 3 µs per call | 27.2 | 2.9× |
| 4 VODE (E1) | SciPy's counts (+2%); setup 5.1 → 0.4 s; steps 163k × 15 µs | **22.4** | **2.37×** |
| + 0-d arithmetic (#4191 B on 0-d arrays, 20 → 3 µs per call) | | 15.7 | 1.66× |
| alternative: build at 50 µs and "other" halved, instead of the line above | | 19.5 | 2.06× |
| sensitivity: RHS arithmetic at the measured 7 µs (`rhs0d.py`), not the profile's 20 µs | | 17.3 | 1.83× |
| sensitivity: VODE step at 30 µs | | +2.4 s | +0.26× |

The profile's 20 µs per call for "RHS own arithmetic" is three times the microbenchmark's 6.4-7.0 µs. The
difference is probably attribution: comparisons of `t` against an `np.float64` and adapter frames. The **Dec 12
checkpoint** re-profiles after items 1-3 and 5:
- if E1 projects at or under 1.9×, nothing more is required;
- otherwise #4191 B's 0-d coverage becomes required for Dec 20. ode1 asks its owner for it on Dec 12 and tightens
  item 3's target to 60 µs.

Per cell: the cells with few RHS calls per `integrate()` (0.7-3.2) are bound by the rebuild and project at about 2.1×.
The criterion is the aggregate; per cell, ≤ 3×.

## 8. Item 8: size, Core API, owners, dates

**Size** (estimates; each PR measures with `scripts/size-measure.mjs --record`, `offline-size-gate.mjs --check` and
`size-budget.mjs --check`, and adds a reviewed `.growth/<date>-<item>.json` like `2026-11-14-scipy-interpolate.json`):
- item 1: about 150 TypeScript lines in `numpy.ts` (core bundle, about 1.5-2 KB gzip); net Python −40 lines;
- items 2 and 3: about 60 TypeScript and 30-40 Python lines each;
- item 4: about 1,100-1,400 Python lines in `lib/scipy/_vode.py` (about 12-16 KB gzip in `engine/lib/mod-scipy.src`;
  E1 about 60% of that). There is no wasm or engine change, and the Dormand-Prince helpers stay for `solve_ivp`
  and `dopri5`;
- item 5: about 40 Python lines.

**Core API.** No public signature changes. `numpy.interp`, `scipy.integrate.ode` (since 61) and
`scipy.interpolate.interp1d` (since 104) keep their entries in `core-api-surface.json`. The new runtime functions
live in the private `_numpy` module, which is not in the surface; `scripts/core-api-surface.mjs` confirms it.

Behaviour changes, all toward NumPy/SciPy, each named in its PR body: `np.interp`'s nine divergences (section 1);
`ode('vode')` results and call counts become VODE's (the docstring's "embedded Runge-Kutta pair" paragraph is
rewritten); the BDF RuntimeWarning goes with E2.

**Owners and PRs.** ode1 owns the spec, the gates and the checkpoints. Each PR has its own Codex author and is
reviewed by a fresh Claude reviewer and by Codex.

| PR | content | author | depends on | merged by |
|---|---|---|---|---|
| G | gates: driver, fixtures, harness programs, timing test, expected failures | Codex G (or ode1) | — | Dec 8 |
| A | item 1 (`np.interp`) | Codex A | G | Dec 9 |
| B | item 2 (call path) | Codex B | A's kernel | Dec 10 |
| D | item 5 (bridge) | Codex D | G | Dec 10 |
| C | item 3 (build) | Codex C | G | Dec 11 |
| — | checkpoint: re-profile, decide on 0-d arithmetic | ode1 | A-D | Dec 12 |
| E1 | item 4, Adams | Codex E (not in the LSODA clean room) | D, G | Dec 16 |
| E2 | item 4, BDF and banded | Codex E | E1 | Dec 19 (not on the 2× path) |
| — | paired end-to-end runs, the lab's re-profile, 2× confirmed | ode1 | E1 | **Dec 20** |

## 9. Item 9: risks

| risk | effect | mitigation |
|---|---|---|
| The coordinator rules that `vode.c` is outside the ruling, and `vode.f`'s status stays unconfirmed | E1 cannot start | ask on Dec 6; fall back to a clean-room VODE from Jackson and Sacks-Davis (1980) and Brown, Byrne and Hindmarsh (1989), with counts gated at 2% instead of exact |
| The VODE port leaks into the LSODA clean room | LSODA's provenance claim breaks | separate authors and reviewers; no imports from `_vode.py` (4.3); the coordinator decides |
| The profile's RHS arithmetic figure is right (20 µs per call) | E1 lands at 2.37× | Dec 12 checkpoint; #4191 B's 0-d coverage; item 3 at 60 µs |
| VODE's Python step exceeds 15 µs | +0.26× at 30 µs | profile E1 on D2; move the step to TypeScript through odeint-runtime-core.md's loop (after Dec 20) |
| `pow` or LU last-bit differences shift VODE's step sequence | counts or values drift on long delay runs | exact-count gates on short fixtures, tolerances on long ones, a 1e-12 ceiling; the bisection is reported in the PR |
| The fast paths change semantics in unusual uses (subclasses, mutated attributes, complex fills, object `fill_value`) | silent differences from SciPy | live checks with no caching; fall back to the slow path for anything outside 2's list; tests in 6.2 |
| The sortedness skip changes array identity or tie order | `ip.x is x` differs | the copy rules of 3.2; identity tests |
| `ode('vode')` users relying on today's RK45 numbers | changed outputs | they become SciPy's; release note; existing tests pinned to RK45 values are re-pinned in E1 |
| E1 slips past Dec 16 | 2× at risk (items 1-3 and 5 give 2.9×) | E1 is the long pole and starts on Dec 8 from this spec; E2 is off the critical path |
| The oracle has NumPy 2.5.5 while CI pins 2.5.1 | output differences in the harness | sources are ported from the 2.5.1 tag; the harness runs CI's pins |

## Appendix: probes (`/scratch/numeric-lead-tmp/perf/vode-proto/`)

`mg_driver.py` and `fixtures.py` (the generic driver, D1-D3); `carry_rk45.py` (4.1's table); `nst.py` (VODE's
NST/NFE/NQU); `dp.py` (Sagebrush's `ode` equals SciPy's `dopri5`); `step_cost.py` (the Adams-shaped step);
`t0.py`, `edges.py` (types and edge cases); `m1.py`, `m2.py` (`interp1d` call and build parts); `bridge.py`, `bb.py`
(the bridge, and what VODE passes and accepts); `calls.py`, `rhs0d.py` (call overheads, RHS arithmetic by type).
