# odeint in the runtime: TypeScript output and step loop (spec)

Status: spec for review, revision 1 (Dec 5, 2026). Steps 3 and 4 of `design/odeint-lsoda.md` section 6.5 (#4280;
speed tracking #4220). Owner: ode2. Author: Codex, after the Python Adams/BDF core (the #4280 PR, due Dec 9) lands.
Target: merged by **Dec 18**. The parent spec is "the parent" below; its section numbers are written P4.4, P6.5, and
so on.

Every measured number here is wall time on the parent's development host (shared 16-vCPU EPYC 7B13, load average
11-12 during the runs), Sagebrush CLI master-now 5147cb7a, medians of 5 runs; the code was read at master c00bbff8.
The probes are on the development host (`driver.cjs`, `bench.py`, `pystep.py`, `exc.py`, `alias_probe.py`). They move to
`bench/odeint/runtime/` in the PR. `driver.cjs` registers a private builtin module in the CLI's process, so its
numbers come from the real runtime's call path, not from a model of it.

## 1. Scope and staging

| step | what moves to TypeScript | what Python keeps | ships as |
|---|---|---|---|
| 3 | P4.9's output batches: Horner from the accepted Nordsieck array, written straight into the result's `Float64Array`, and the `full_output` info rows | the whole step loop (the Python core) | commit 1 |
| 4 | the whole accept/reject loop: predict, correct (functional and Newton), error test, step and order selection, Jacobian and LU, switching, time controls, termination; calling the user's Python RHS once per evaluation through the runtime's call path | validation, the API surface, refusals, warnings and messages, `infodict` assembly, routing and the fallback | commit 2 |

- **The Python core stays the reference implementation.** It isn't deleted, it isn't simplified, and it remains
  selectable through a private flag (3.3). Any behaviour change is made in Python first and mirrored second.
- **Nothing public changes**: not `odeint`'s signature, results, messages, warnings, refusals, nor `infodict`'s keys
  and dtypes. One rule: **identical bits** to the Python core (section 3).
- `solve_ivp` and `ode` are out of scope. The same core could serve `solve_ivp(method="LSODA")` later.
- Not in scope: the tracer and the bytecode evaluator (step 5, P10). This spec fixes only the slot step 5 plugs into
  (section 4).

## 2. The interface

### 2.1 Files

| file | change | lines (est.) |
|---|---|---|
| `src/runtime/odeint.ts` (new) | the private builtin module `_odeint` (`init`, `out`, `solve`), the core and the output routine | 1,000-1,150 |
| `src/runtime/index.ts` | `import "./odeint";`, beside `./numpy_linalg` | 1 |
| `lib/scipy/integrate.py` | routing (3.3), the glue that calls `_odeint`, status → message/warning (shared with the Python core) | 80-120 |
| `test/odeint-core.test.ts` (new) | section 3's differential tests, the protocol tests, the lint | 400-500 |
| `test/odeint-timing.test.ts` | the budgets of section 5 | +40 |
| `scipy-tests/test_odeint_lsoda_pycore.py` (new) | the oracle suite on the Python core (6.3) | 10 |
| `bench/odeint/runtime/` | this spec's probes | — |

`_odeint` follows the `_nplinalg` pattern (`src/runtime/numpy_linalg.ts`): `newBuiltinModule("_odeint", (m) => …)`,
with functions wrapped by `Obj.builtin`. Python imports it as `import _odeint` inside `lib/scipy/integrate.py`.
Builtin modules whose names start with `_` are the runtime's own (`modules.ts`); `src/pkgset.ts` reserves the name
through `isBuiltinModule`.

### 2.2 How Python calls TypeScript, and TypeScript calls Python

- **Python → TS:** a builtin call. Arguments arrive as runtime values:
  - a Python float is a JS `number`, or a `FloatBox` when it is integral (`O.mkfloat`, `O.fv`);
  - an `np.float64` is a `PrimBox` (`O.fv` reads it);
  - a list is a JS array, and a tuple is a JS array with `$t`;
  - an ndarray is an `NDArray` whose `.data` is a `Float64Array` for float64.
- **TS → Python:** `Obj.callObj(f, [Y, t, ...args])`. A Python function compiles to a JS function, so this is a
  direct JS call. Measured: **0.015-0.027 µs** for a call of an empty `f()` from a TS loop.
- **Exceptions** from the RHS are JS throws and pass through the builtin unchanged. Measured (`exc.py`): the
  `ValueError` raised at call 7 reaches the caller after exactly 7 calls, with the RHS's frame in its traceback.
- **No blocker found.** The runtime calls Python from a TS loop with no setup per call, no re-entry cost and no
  marshalling beyond what the protocol below chooses.

### 2.3 Data layout (step 4's per-solve state, allocated once per `solve`)

- **Nordsieck array:** `z = Float64Array(13 * n)`, flat, row-major by derivative order: $z_j[i]$ = `z[j*n + i]`. It
  is sized for $q_{max} = 12$ whatever the method. `zs`, the accepted copy for rollback (P4.4), has the same shape.
  Rollback is `z.set(zs)`, bit for bit.
- **Vectors** `Float64Array(n)`: `y`, `ewt` (the weights $w_i$), `acor` ($e_n$), `savf`, `ftem`, `ytmp`.
- **Matrices:** `J` and `M` as `Float64Array(n*n)`, row-major (`J[i*n + k]` $= \partial f_i/\partial y_k$), and
  `piv = Int32Array(n)`.
  - For $n \ge 9$ (P4.6's inverse path), `Minv` holds the result of **the same `inv` builtin the Python core calls**
    (`_nplinalg.inv`, looked up once), and the product calls the runtime's own `matmul`. Never a TypeScript
    reimplementation (3.1).
- **Scalars** live in one per-solve object (`h`, `q`, `meth`, `nq`-age, counters, the switch state). There is **no
  module-level mutable state**, so the core is re-entrant (2.6).
- Scratch is admitted at entry with `admitWork((26n + 2n² + 12n) · 8, "odeint")`, as `numpy_linalg.ts` does. The
  result and info arrays are allocated by Python (`np.empty`, which admits them).

### 2.4 Signatures

```
_odeint.init(tables, consts) -> None
```
- Called once per process, at the first routed solve.
- `tables`: the Python core's method tables (the Adams and BDF $l$ vectors and error constants by order, the Pascal
  rows) as lists of floats.
- `consts`: the tuned constants of P4.5/P4.7 ($N_J$, $c_\gamma$, $\rho_{AB}$, $\rho_{BA}$, $N_{hyst}$, the
  retry/failure limits and factors) as one flat list, in an order fixed by a `_CONST_NAMES` tuple in Python.
- **The TypeScript has no numeric constants of its own.** One source, with nothing to drift. The provenance records
  of P2 stay in Python.

```
_odeint.out(z, q, tn, hn, T, i0, res, stats, info) -> i1          (step 3)
```
- `z`: the Python core's own Nordsieck rows (a list of `q+1` lists of `n` floats; no conversion in Python).
- `T`: the float64 ndarray of output times, shape `(m,)`.
- `res`: the result, a float64 C-contiguous `(m, n)`.
- `i0`: the first output index not yet written.
- The call writes every row `i >= i0` whose time lies in the step $(t_n - h_n, t_n]$, direction-aware. It uses the
  rule "advance while `dir * (T[i] - tn) <= 0`", which is the Python core's `bisect` boundary (the differential test
  checks the `(i0, i1)` pairs per step). It returns `i1`.
- **With `info`** (float64 `(m, K)`, `K = 9` columns: `hu, tcur, tolsf, tsw, nst, nfe, nje, nqu, mused`), the call
  copies `stats` (the same 9 values for this step, a list) into rows `i0..i1-1`. Python later splits the columns and
  casts the integer ones to `int32`, one `astype` per column.
- Row `i` gets, per component $k$: `s = (T[i] - tn) / hn`, then `acc = z[q][k]` and, for `j = q-1 … 0`,
  `acc = acc * s + z[j][k]`. A time equal to `tn` takes `z[0][k]` exactly (P4.4).
- One path for every batch size. P4.9's buffered/vectorized cutoff is a Python-only detail; it must give the same
  bits, which 3.2 tests.

```
_odeint.solve(f, args, tfirst, y0, T, rtol, atol, tcrit, ctl, res, info, conv, log) -> tuple   (step 4)
```
- `f`: the RHS slot (section 4); `args`: a tuple; `tfirst`: a bool.
- `y0`, `rtol`, `atol`: float64 `(n,)`, already validated and broadcast by Python. `T`: float64 `(m,)`.
- `tcrit`: float64 `(k,)`, already in the order the Python core consumes it.
- `ctl`: float64 `[h0, hmax, hmin, mxstep, mxordn, mxords, ixpr]`.
- `res` and `info`: as for `out`. Python writes `res[0] = y0`.
- `conv`: the Python function `_rhs_result(r, n)`, the conversion half of `_wrap_fun`, factored out (2.5).
- `log`: `None`, or a list the core appends one record to per step attempt (3.2).
- **Returns** `(status, i_done, nst, nfe, nje, nqu, mused, hu, tcur, tolsf, tsw, imxer)`.
  - `status` is one of the Python core's termination codes, from a shared `_STATUS` table.
  - Python builds every message, `ODEintWarning`, partial-result fill (P3.6) and `infodict` from the return value,
    **with the same function the Python core uses for its own termination.** So the TypeScript never formats a
    user-visible string.

### 2.5 The RHS callback protocol

**How `y` is passed: a fresh float64 ndarray per call.** Measured from a TS loop, µs per call; the Python-loop
columns are what the Python core pays:

| RHS (n = 3) | Python loop, today's `_wrap_fun` | TS, reused ndarray | TS, new view, shared buffer | **TS, fresh ndarray (chosen)** | TS, list of floats | TS → Python `_wrap_fun` |
|---|---|---|---|---|---|---|
| constant `[0.0]*3` (the bridge alone) | 3.03-3.23 | 0.30-0.44 | 0.30-0.63 | **0.47-0.62** | 0.25-0.31 | 2.57-2.95 |
| `x, y, z = X` only | 2.94 | 0.41 | 0.48 | 0.61 | 0.10 | 2.88 |
| unpack + one product | 8.39 | 5.68 | 5.65 | 5.88 | 0.21 | 8.44 |
| course Lorenz, list return | 26.1-26.4 | 23.3-23.5 | 22.8 | 23.0-23.4 | 0.60-0.61 | 26.1-26.5 |
| Lorenz, indexing `X[i]` | 27.4-27.7 | 23.7-24.4 | 23.8-24.1 | 24.2-24.3 | 0.67-0.68 | 27.1-32.2 |
| Lorenz, returns `np.array` | 28.7-29.4 | 24.9-26.2 | 24.9-26.1 | 25.3-26.0 | 2.41-2.46 | 28.8 |
| `-k * y` (whole array) | 5.93 | 2.21 | 2.27 | 2.42 | fails | 5.90 |

- **The bridge from TypeScript costs 0.47 µs per call, against 3.0 µs from the Python loop: 2.5 µs saved per call.**
- **The RHS body dominates.** The course Lorenz spends about 22 µs on `np.float64` scalar arithmetic: about 2.7 µs per
  operation, since one product costs 5.3 µs over unpacking. That is #4191 B's term, not this spec's.
- **A list is refused** even though it is fastest. It changes the RHS's semantics: `-k * y` fails, `x / 0.0` raises
  instead of giving `inf` (P10), and the 0.6 µs Lorenz is a different program.
- **A reused ndarray is refused.** It saves 0.17 µs per call (under 1% of an F1 solve), but an RHS that stores `y`
  would see it change later.
  - Black-box probe (`alias_probe.py`): SciPy passes a new view over **one shared buffer** each call. Stored `y`
    values change, and an RHS that writes `y[0] = 5` changes SciPy's state (output `[1., 4.]`).
  - Sagebrush today and the Python core copy each time (`[1.0, 2.2e-16]`; stored values stay put).
  - The TS core must match the Python core, so it copies:
    `new NDArray(F64, Float64Array.from(y), [n], [1])`.
- **`t`** is passed as `O.mkfloat(t)` (a Python float; a `FloatBox` when integral). The call order is
  `[Y, t, ...args]`, or `[t, Y, ...args]` with `tfirst`.

**Reading results back.** These fast paths have exactly `_wrap_fun`'s semantics:
1. **A plain list** (no `$cls`, not a tuple) **of length n.** Each element is converted:
   - a JS `number`, as is;
   - a `FloatBox`, its `.v`;
   - anything else, `Ty.floatCall(v)` then `O.fv`.

   This is `float(v)`, including `__float__`, for `np.float64` and ints. If `floatCall` raises `TypeError`, the call
   falls to path 3, as `_wrap_fun`'s `except TypeError` does.
2. **A float64 ndarray of shape `(n,)`.** It is read through its strides and offset, with no copy object.
3. **Anything else** (a tuple, an int array, a 0-d array, a scalar for n = 1, a wrong shape, complex):
   `callObj(conv, [r, n])`. That is the Python `_rhs_result`, which returns a list of floats or raises the exact
   error the Python core raises (P3.6).

So every refusal message stays in Python. Measured: the slow path is taken 0 times on all seven RHS shapes above
except `-k*y` (an ndarray, fast) and the deliberate `"xyz"` probe (raises `could not convert string to float`
through `conv`).

### 2.6 Exceptions, interrupts, re-entrancy

- **RHS exceptions propagate unchanged.** The TS core catches nothing, holds no global state, and leaves `res` with
  the rows written so far, as the Python core does. **No silent fallback to the Python core after an exception:**
  that would re-run a possibly side-effecting RHS and hide core bugs. The core is chosen before the first RHS call
  and never changes during a solve.
- **Interrupts.** Compiled Python polls `INTR[0] & 17` only at loop back-edges (`src/emit.ts` `INTR_CHECK`), so an
  RHS without loops never polls. The TS core polls once per step attempt and once per 1,024 output rows inside
  `out`, with the same test, raising through `O.pollInterrupt()` as `ops.ts`'s `forEach` does.
  - Cost: one `Int32Array` read per step.
  - Test: `interrupt-builtins.test.ts`'s pattern (the stop request is there before the program starts) on an F1
    solve with `mxstep = 10**9`, which must raise `KeyboardInterrupt`.
- **Re-entrancy.** All state is per `solve` call. An RHS that itself calls `odeint` (or anything else) works.
  Measured with a nested TS call loop inside the RHS (`exc.py`).
  - `init`'s tables are immutable after the first call; a second `init` with different values raises
    `SystemError`.
- **Internal errors** (an invariant broken) raise `SystemError("odeint core: …")`. They are never caught.

## 3. Equivalence

### 3.1 Identical floating-point operation order

Both cores run in the same JS engine, and a Python float is a JS double, so identical expression trees give
identical bits. JS forbids FMA contraction and reassociation, and V8 does neither. The rules, all checked by
`test/odeint-core.test.ts`:

1. **Mirrored statements.** The Python core's step-loop functions carry anchors `# [L12]` at each numeric block,
   and the TS has `// [L12]` at the same block, with the same operand order and the same parenthesization:
   - `a * b + c` stays `a * b + c`;
   - Python's left-to-right `a + b + c` is `(a + b) + c` in JS too;
   - no common-subexpression hoisting that changes rounding (`h * l[j] * e` must not become `(h * l[j]) * e` if the
     Python was `h * (l[j] * e)`).

   A lint in the test checks that both files have the same anchor sequence.
2. **Only IEEE-exact primitives inline:** `+ - * /`, unary minus, comparisons, `Math.abs`, `Math.sqrt`. Both are
   correctly rounded, and Sagebrush's `math.sqrt` and `math.fabs` are these (`modules.ts`).
3. **Everything else calls the runtime's own implementation:**
   - Python `**` → `O.pow` (glibc's `pow`; `Math.pow` is the platform's and differs);
   - `math.exp` and `math.log` → `glibcExp` and `glibcLog` (`libm.ts`);
   - `sum` of floats → the runtime's Neumaier `sum` (`builtins.ts`);
   - `inv` and `@` → the same builtins.

   The lint bans `Math.pow|exp|log|log1p|expm1|hypot|cbrt|max|min|fround`, the `**` operator, and `Float32Array` in
   `odeint.ts`.
4. **Python's `max`/`min` semantics,** NaN included: `max(a, b)` is `b > a ? b : a`. Python's `ZeroDivisionError`
   on a float `/ 0`: the Python core guards every division whose divisor can be zero, and the TS mirrors the guard.
   Where the core relies on the raise, the TS raises the same exception.
5. **Integers** (orders, counters, ages, indices) are JS numbers, well inside $2^{53}$.

**Requests to the Python core**, so that the port is mechanical. ode2 checks these against the #4280 PR on Dec 9-10
and lands any missing piece as a small follow-up to it:
- the loop is a function `_lsoda_loop(state) -> status`, separate from validation and reporting;
- the tables and constants live in the two module-level objects `init` takes;
- the step log of 3.2 is emitted under the private hook;
- inside the loop there are no `sum()`, no `math.fsum` and no NumPy calls, except the named P4.6 `inv`/`@` path and
  the P4.9 output;
- explicit guards before divisions;
- the anchors.

### 3.2 The differential test

A step-log record per step attempt, both cores, the same layout: `[t, h, q, meth, outcome, newton_iters,
jac_refreshed, refactored, y_0 … y_{n-1}]`.
- `outcome`: 0 accepted, 1 error test, 2 corrector failure, 3 singular $M$, 4 switch.
- The Python core appends tuples of floats. The TS core appends to a list passed as `log`.

**Equality is bit-for-bit** (`struct.pack("<%dd")` of each record), plus:
- the whole `res` (`res.view(np.uint64)` equal);
- every `infodict` array;
- `(status, i_done)`;
- the `(i0, i1)` batch boundaries.

Cases, all in `test/odeint-core.test.ts`:
- **Fixtures:** every P3.0 fixture, F1-F17. F8 runs only on the full tier.
- **Options:** each fixture with `full_output=1`, plus P8.3's matrix:
  - `tfirst`; `tcrit` in every P3.5 layout; `hmax`; `mxstep` exceeded and `mxstep=1`;
  - descending `t` with a signed `h0`; repeated times; a single time;
  - vector `rtol`/`atol`; F9 against F10;
  - the P4.6 cutoff systems at $n = 8, 9, 20, 50$;
  - the order-increase polynomial (P4.4);
  - every failure probe of P3.6 (messages and partial rows compared as strings).
- **Randomized:** seeded linear and Lorenz-family problems with random tolerances ($10^{-3}$-$10^{-10}$), random
  grids (including repeats) and random $n \le 12$. 100 problems on the default tier and 2,000 on the full tier. A
  failure prints the seed and the first differing record.
- **Step 3 alone:** the Python core with Python output against the Python core with `_odeint.out`, on the same
  matrix. This checks that P4.9's buffered and vectorized paths and the TS Horner agree bit for bit.

### 3.3 Selecting a core

`lib/scipy/integrate.py` has a private module attribute `_ODEINT_CORE` with three values:

| value | loop | output |
|---|---|---|
| `"py"` | Python | Python |
| `"py-tsout"` | Python | `_odeint.out` |
| `"ts"` | `_odeint.solve` | TS |

- The default is `"py-tsout"` after commit 1 and `"ts"` after commit 2.
- If `import _odeint` fails, the default falls back to `"py"`. That can't happen in the shipped runtime, but it
  keeps `lib/` importable by tools that load it without the runtime.
- Tests set the attribute. It starts with `_`, so it is outside the Core API surface.
- **Per-feature routing.** If the Python core ever supports something the TS core doesn't yet (say `Dfun` or the
  banded `ml`/`mu`, refused today), `_odeint_route()` sends those calls to `"py"`. Each such entry gets a test, and
  the list is empty at merge.

## 4. Step 5 (traced RHS, P10): the RHS slot

The core reaches the RHS only through one per-solve function, chosen at entry:
`rhs(t: number, y: Float64Array, out: Float64Array): void`.
- **A Python callable** gets the 2.5 adapter: a fresh ndarray, `callObj`, read back, `conv`.
- **A compiled trace** (P10's register bytecode, a TS object step 5 adds; `f instanceof Trace`) gets
  `trace.eval(t, y, args, out)`, which writes `out` directly, with no ndarray and no call.
  - P10's non-finite rule: if `eval` reports a non-finite result, the core calls the Python adapter for **that
    evaluation** and switches `rhs` to the adapter for the rest of the solve.
  - P10's three-call validation runs the trace and the real `f` side by side, and requires bit equality.
  - `nfe` counts logical evaluations, once each.
- The Jacobian keeps finite differences through `rhs`. P10's exact $J$ (opt-in) adds an optional `jac(t, y, J)` slot,
  `null` until then.
- **The same loop serves both,** so the 3.2 differential test runs unchanged with a traced `f`. A trace is also
  callable from Python (`__call__`), so the Python core can use it too, for the same comparison.
- Step 5's own runtime pieces (the evaluator and the side-effect guard) are its own review. This spec only commits
  `odeint.ts` to the `rhs` indirection: one indirect call per evaluation, inside the per-call budget.

## 5. Costs and targets

### 5.1 Budgets, with measured baselines

| quantity | measured | budget (dev host) | CI bound (`odeint-timing.test.ts`, full tier) | Python baseline |
|---|---|---|---|---|
| **bridge per RHS call**: the TS core's call, excluding the RHS body (constant RHS, n = 3) | 0.47-0.62 µs | **≤ 1 µs** (n ≤ 10) | 2 µs | 3.0 µs (`_wrap_fun` from the Python loop) |
| **per step**: TS core work excluding RHS calls (n = 3, solve average including Newton/LU on BDF steps) | mock step 0.20 µs (q = 5), 0.63 µs (q = 12); 2.0 µs at n = 50 | **≤ 3 µs** (n ≤ 5) | 6 µs | mock in Python 6.3 µs (q = 5), 15.6 µs (q = 12); the real core is measured on Dec 10 |
| **per output point**: Horner into `res` (n = 3, q = 5; with `info`, + 9 stores) | 24-36 ns (8,300-point and 100,001-point batches; 29 ns for 2-point ones) | **≤ 0.1 µs**; ≤ 0.15 µs with `full_output` | 0.2 µs | P4.9's chosen design 0.8-0.9 µs (0.08-0.087 s per 100,001 points) |
| **solve entry**: `solve` call to the first RHS call (F17) | — | ≤ 10 µs | 20 µs | within P6.4's 100 µs setup |
| step 3's per-step `out` call from Python (list rows → TS) | — | ≤ 1.5 µs per accepted step | — | — |

How the tests measure:
- **Per step:** `(wall − nfe × (bridge + RHS alone) − output) / nst` on F1 and F4. The RHS cost is measured alone in
  the same process, as P6.2 does.
- **Per point:** P8.4's difference of two F1 solves.

### 5.2 Projection for the two labs

These revise P6.5 with the measured terms above. The F3 loop is 4 F1-like solves of 100,001 points; CPython takes
0.077 s.

Per solve:
- 692-1,384 RHS calls ($C$) and 338-676 steps ($N$);
- RHS body $R$: 23 µs measured today, about 10 µs after #4191 B (P6.5 step 2);
- Python core step cost $S_{py}$ = **20-60 µs** (an estimate: the mock's 6.3 µs × 3-10 for control flow, Newton and
  bookkeeping). The parent assumed 100-200 µs from today's Runge-Kutta Python. This changes where the gain lands, so
  **ode2 measures $S_{py}$ on the #4280 core on Dec 10** and replaces this row.

| step | per solve: output + $N \cdot S$ + $C \cdot (R + \text{bridge})$ | per solve | F3 loop vs CPython | P6.5 said |
|---|---|---|---|---|
| 1+2. Python core, #4191 B | 85 ms + 7-41 + 9-18 | 101-144 ms | 5.2-7.5× | 6-15× |
| **3. + output in TS** | 3 + 7-41 + 9-18 | 19-62 ms | **1.0-3.2×** | 2-9× |
| **4. + loop in TS** | 3 + 0.3-2 + 7-15 | 11-20 ms | **0.55-1.0×** | 0.5-2× |
| 4 without #4191 B ($R$ = 23 µs) | 3 + 0.3-2 + 16-33 | 20-38 ms | 1.0-2.0× | — |

- **Step 3 is the bigger single gain:** it removes 80+ ms of output per solve.
- **Step 4 secures 2×:** it puts the whole range under 2× with #4191 B, and at or under 2× without it. It removes
  the uncertain $S_{py}$ term entirely, whatever Dec 10 measures.
- **After step 4, the RHS body is 60-75% of what is left.** Further gains are #4191 B's and step 5's.
- Everything is an estimate until the paired end-to-end runs of P6.3 (master against the PR, alternating, 5 each,
  medians), which the PR reports for the F3 loop, F16 and F17.

**The delay-equation lab** (F16: about 3,000 short solves of 14-37 calls, RHS dominated by `np.interp`):
- Step 3 gives nothing (few output points per solve).
- Step 4 saves the bridge (about 2.5 µs × calls) and the Python step cost per short solve.
- The RHS and Python's validation remain.
- No new ratio is claimed. P6.5's "10-25× by Dec 20" stands until the Dec 7 profile of a delay cell. That profile
  decides whether step 4's per-solve saving matters there.

## 6. Size, Core API and review

### 6.1 Size

- **Where it lands.** `src/runtime/` is statically imported by `index.ts`, so the code lands in the two core runtime
  bundles: `cli/pyjs.cjs` (CLI, bun `--minify-syntax --minify-whitespace`) and `engine/sagebrush-worker.js` (the
  browser engine). It adds nothing to a library group.
- **Calibration.** `numpy_fft.ts` (725 lines) builds to 15,673 B minified and 5,684 B gzip with the CLI's flags.
- **Estimates:**
  - step 3: about 150 lines, about 3 KB raw and 1 KB gzip per bundle;
  - step 4: about 1,000 lines, about 20 KB raw and 7.5 KB gzip;
  - Python glue: about 100 lines, about 2 KB in `cli/lib.gen.js`, `cli/pyjs.cjs` and `engine/lib/mod-scipy.src`;
  - **total: about 22-26 KB raw, 8-9 KB gzip per runtime bundle.**
- **The size gate is stateless** (`design/size-gate.md`, `size-measure.mjs --gate`): it fails only on growth over
  both 2% and 50,000 B per bundle. 26 KB is under that.
  - The merger still reads every row. The PR description lists the measured deltas of `cli/pyjs.cjs`,
    `engine/sagebrush-worker.js`, `cli/lib.gen.js` and `engine/lib/mod-scipy.src` from CI's size table.
  - No `.growth` marker: no script on master reads one. (P7's marker reference predates the stateless gate.)
  - `size-budget.mjs --check` is report-only.
  - `heap-budget.mjs --check` (Magma mode's load heap) is expected to move by well under 0.1 MB. It is run, and the
    result is reported.
- **No wasm, engine or third-party change.**

### 6.2 Core API

- **Not a Core API change.** `core-api-surface.mjs` records public modules only. It skips any builtin module whose
  name has a part starting with `_` (`publicModules`), so `_odeint` is outside the surface, and so are
  `scipy.integrate._ODEINT_CORE` and `_rhs_result`. `odeint`'s signature doesn't change.
- **What the process requires:**
  - `core-api-surface.mjs --check` passes, reporting no additions;
  - no `core-api-changes.json` entry;
  - nothing for master's stamp job to record.
- P6.5 said steps 3-4 "need Core API review". That isn't so under the Dec 1 rules; the PR states this check's result
  instead.
- The runtime-change review that still applies is the ordinary one. Any `src/runtime/` change triggers CI's node,
  modes and full checks lanes (`ci-paths.mjs` `runtimePaths`).

### 6.3 Tests

- **`test/odeint-core.test.ts` (node):**
  - section 3.2's differential suite and the 3.1 lint;
  - the protocol: every return shape of 2.5 gives the same value or the same exception text under both cores;
  - an RHS that stores `y` sees it unchanged afterwards, and an RHS that writes `y` doesn't affect the solve (both as
    the Python core);
  - an exception at call $k$ leaves exactly $k$ calls and the RHS frame in the traceback;
  - a nested `odeint` inside the RHS;
  - `KeyboardInterrupt` (2.6);
  - `init` re-entry.
- **The oracle, reused.** P8.1's `scipy-tests/test_odeint_lsoda.py` and `test_odeint_long.py` run unchanged on the
  default core (`"ts"`) in the modes job.
  - New `scipy-tests/test_odeint_lsoda_pycore.py`: it sets `scipy.integrate._ODEINT_CORE = "py"` when the attribute
    exists (CPython's SciPy lacks it, and the line is skipped there), then executes `test_odeint_lsoda.py`'s body.
  - The same stdout is therefore required from SciPy, from the TS core and from the Python core.
- **`test/odeint-timing.test.ts`** (full tier): 5.1's CI bounds, beside P8.4's.

### 6.4 Work split and schedule

One PR, two commits, reviewed together. Commit 1 can merge alone if commit 2 slips.

| date | |
|---|---|
| Dec 9 | #4280 lands (the Python core) |
| Dec 10 | ode2: the 3.1 checklist against the merged core; measure $S_{py}$ and update 5.2; any core follow-up (anchors, loop/report split, log) as a small PR |
| Dec 10-12 | Codex: **commit 1**, step 3 (`out`, `init`, routing, step-3 tests) |
| Dec 12-15 | Codex: **commit 2**, step 4 (`solve`, the RHS slot, the differential suites) |
| Dec 16 | review: a fresh Claude reviewer (mirroring, the lint, 2.5/2.6) and the numeric reviewer (equivalence evidence, budgets); paired runs (P6.3) |
| Dec 17-18 | fixes; merge by **Dec 18** |

- **Fallback date:** if commit 2's differential suite isn't green on Dec 16, commit 1 merges alone on Dec 17, and
  commit 2 follows in its own PR.
- Dec 18 for step 4 remains **at risk** (P6.5): it is 1,000 lines against a core that is 9 days old.

## 7. Risks, and what falls back to Python

| risk | effect | mitigation |
|---|---|---|
| The Python core keeps changing (review fixes, retuning) after Dec 9 | the port chases a moving target | port from a pinned commit; tables and constants come from Python (`init`), so retuning needs no TS change; the differential suite flags any drift at once |
| A rounding mismatch (pow, libm, `sum`, `max`, hoisting) | logs diverge, usually late in a long solve | 3.1's rules and lint; the randomized differential test; the first differing record is printed with its anchor |
| $n \ge 9$ inverse path: `inv`/`@` may run on wasm or engine/nd with host-dependent bits | none between cores (the same process calls the same builtin), but a TS copy would differ | the TS calls the builtins, never a copy (2.3) |
| The RHS mutates or keeps `y` | silent state corruption with a shared buffer | a fresh copy per call (2.5), tested |
| An exception or interrupt mid-solve | a half-written `res` | as the Python core does; no retry, no switch of core |
| $S_{py}$ is small (≤ 20 µs) | step 4 gains less than P6.5 assumed | measured Dec 10; step 4 still removes the bridge's 2.5 µs per call and is step 5's prerequisite |
| Schedule (1,000 lines in 6 days) | step 4 misses Dec 18 | commit 1 ships alone (6.4) |
| Size | +26 KB per runtime bundle | under the gate's 50,000 B; rows listed in the PR |

**What falls back to Python, and when:**
- **Always Python:**
  - validation, refusals, broadcasting of `y0`/`rtol`/`atol`/`t`;
  - every message, warning and `infodict` assembly;
  - the RHS result conversions outside the two fast paths (2.5);
  - the RHS itself, until step 5.
- **The Python core, entirely:** when `_ODEINT_CORE == "py"`, when `_odeint` isn't importable, or when a call needs
  a feature on 3.3's (empty) per-feature list.
  - This is decided before the first RHS call.
  - Never after an exception, and never mid-solve.
