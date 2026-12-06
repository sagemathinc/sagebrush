# odeint in the runtime: TypeScript output and step loop (spec)

Status: spec for review, **revision 3** (Dec 6, 2026). Steps 3 and 4 of `design/odeint-lsoda.md` section 6.5 (#4280;
speed tracking #4220). Owner: ode2. Author: Codex. Target: merged by **Dec 18**. The parent spec is "the parent"
below. Its section numbers are written P3.2, P4.5, and so on, and refer to its revision 4; its revision 5, in progress,
adopts 2.3's triangular-solve order. `design/odeint-trace.md` revision 2 is "the trace spec".

## Revision 3

Revision 3 answers Codex's HOLD of revision 2 (at 3e694c8f) and makes numeric review's three edits (CLEAR at
3e694c8f).

| item | what changed | where |
|---|---|---|
| Codex 1: the triangular solves | `getrs` uses **successive subtraction**: ascending $k$ in the unit-lower solve, descending $k$ in the upper solve, then the division by the diagonal. Accumulation stays in `getrf` only. `getrs` gets its own bit pins: Codex's probes, where SciPy returns −1 at sizes 3 and 9 and an accumulated dot product returns 0. | 2.3, 3.2 |
| Codex 2: byte-level comparison | Every comparison is on canonical bytes: `tobytes()` and `struct.pack("<d")`. `view(np.uint64)` raises `TypeError` in Sagebrush. | 3.2 |
| Codex 2: the cores really ran | Entry counters on `_odeint` and `_lsoda`, asserted per case. An explicitly requested core never falls back on a failed import. | 3.2, 3.3 |
| Codex 2: operation order beyond literals | An expression-tree mirror check (Python `ast` against the TypeScript compiler API, per anchor block). Each `stoda` attempt's anchor path goes into the step log, and the suite must cover every anchor. | 3.1, 3.2 |
| Codex 3, numeric edit 1: one trace binding | The trace spec's revision 2 contract: `f instanceof Trace` at entry, `args` from `trace.bindArgs` once per solve, `trace.eval(t, y, args, out)`, validation and replay on `trace.fn`. `_sb_bound`, `RhsSlot` and `BoundRhs` are gone. The traced differential test must observe traced evaluations. | 4, 3.2 |
| Codex 4: interrupts | Stop is requested **after** builtin entry, from inside an RHS call. The test asserts the poll site that observed it and that the builtin was entered once. Polls are bounded inside `prja`, `getrf` and `getrs`. | 2.6 |
| Codex 5: scratch | One `scratchBytes(n)` counts every allocation of `solve`, checked against the actual allocations. Revision 2's formula counted 15n linear doubles where its own list has 17n. Admission happens in the shared Python front end, so both cores refuse alike. | 2.3 |
| numeric edit 2: `math.sqrt` | `msqrt` mirrors Sagebrush's domain check (`ValueError` on a negative argument, NaN passes), or the use carries a `// nn:` note. | 3.1 |
| numeric edit 3: `max()`/`min()` | `pymax` and `pymin` mirror Python's builtins: the first argument wins ties, and NaN behaves by comparison order. | 3.1 |
| Codex: schedule | The G1 corpus must exist by Dec 7 for the early start, and the port is reconciled by Dec 9. Codex's independent bridge measurement (1.41 µs) widens F18's step 4 to 0.86-1.4×. | 5.2, 6.4 |

## Revision 2

Revision 2 follows the parent's revision 4, which turns the Python core into a credited port of SciPy 1.18.1's
`lsoda.c` (P2). It answers the parent's section 11 and the coordinator's note on #4191 part B.

| item | what changed | where |
|---|---|---|
| P11.1: what the TypeScript mirrors | The TS core mirrors `lib/scipy/_lsoda.py` (`odeint_drive`, `_lsoda`, `_stoda` and their helpers) statement by statement, with the C's label anchors. It carries P2's credit lines, and NOTICE.md names the TS file. | 1, 2.1, 3.1 |
| P11.1: the differential test | It compares the TS core with the Python port **and** with G1's committed SciPy reference (P3.2). Both comparisons must be exact. | 3.2 |
| P11.2: tables and constants | `tables` are `_cfode`'s `elco`/`tesco`/`cm1`/`cm2`, computed once in Python. `lsoda.c`'s constants stay literals, as in the C, and a lint compares them. Revision 1's tuned constants no longer exist. | 2.4, 3.1 |
| P11.3: data layout | `yh`, `wm`, the **reciprocal** `ewt`, `savf`, `acor` and `ipiv`, with the port's indexing. The scalar state is a class with `lsoda_common_struct_t`'s field names. | 2.3 |
| P11.4: the LU | One LU for every $n$: `_getrf`/`_getrs` in the left-looking, accumulated order. The $n \ge 9$ inverse path is dropped. The LU bit-pin test also runs on the TS LU. | 2.3, 3.2 |
| P11.5, P11.6: measured costs, exact counts | The Python port costs 55-80 µs per step (measured, P6.3). The counts are exactly SciPy's: F3 loop 2,454 calls and 1,202 steps; F18 521,029 calls and 255,384 steps. | 5.2 |
| coordinator: #4191 B | The bridge benchmark was re-run on a build of part B (3ebc8f07). F1/F18's Lorenz RHS costs **1.32-1.33 µs per call all-in from the TS loop**, against 4.0-4.15 µs through the Python thunk. The projection is redone for F3 and F18. **Steps 3-4 plus B reach 2× on F18 without tracing** (projected 0.86-1.4×). | 2.5, 5 |
| P11.7: output | Step 3 is the TS form of `_intdy_batch`, with its operation order, used only on the `itask = 1` path. Each batch's infodict rows take the snapshot from the exit block, written into the 9 infodict arrays in place. | 2.4 |
| P11.8: time controls and termination | `solve` mirrors `odeint_drive`: the `tcrit` index rule, `itask` 4 then 1, "Illegal input", the overshoot past `t[-1]`, `hmin` ignored, `t0count`. It returns `istate`, and Python maps that to `_msgs`. | 2.4 |
| P11.9: routing | `Dfun` (`jt = 1`) stays on the Python port. `ml`/`mu` stay refused in both cores. | 3.3 |
| P11.10: the RHS copy | Kept, to stay equal to the port. Its cost with B is now measured: 0.18-0.28 µs per call. | 2.5 |
| `odeint-trace.md` | Section 4 adopts its `RhsSlot`, `BoundRhs` and `rhsCall`. | 4 |
| `math.pow` | Sagebrush's `math.pow` is `libm.ts`'s `glibcPow` with CPython's domain and range checks, not the JS engine's `Math.pow`. That corrects P4.4 and P4.7. The TS calls the same function. | 3.1 |
| schedule | Step 4 is now F18's critical path. It can start Dec 7 from the prototype, checked against G1 from the first day. | 6.4, 7 |

Every measured number is wall time on the parent's development host (shared 16-vCPU EPYC 7B13, load average 10-12),
medians of 5 runs.
- Builds: master-now 5147cb7a, and the #4191 B commit 3ebc8f07. The code was read at master c00bbff8.
- The probes (`driver.cjs`, `bench.py`, `pystep.py`, `exc.py`, `alias_probe.py`) are committed in the PR under
  `bench/odeint/runtime/`.
- `driver.cjs` registers a private builtin module in the CLI's own process. So its numbers come from the runtime's
  real call path, not from a model of it.

## 1. Scope and staging

| step | what moves to TypeScript | what Python keeps | ships as |
|---|---|---|---|
| 3 | P4.5's batched output: `_intdy_batch` (Horner from `yh`) written straight into the result's `Float64Array`, and the batch's infodict rows | the whole port: `odeint_drive`, `_lsoda`, `_stoda` | commit 1 |
| 4 | everything `odeint_drive` does and calls (`_lsoda`, `_stoda` and its helpers, `_prja`, `_solsy`, `_getrf`/`_getrs`, `_intdy`/`_intdy_batch`, `_ewset`, `_vmnorm`, `_fnorm`, `_mark_error`), calling the user's Python RHS once per evaluation through the runtime's call path | argument handling, `cfode` (at import), `lenrw`/`leniw`, `_msgs`, `ODEintWarning`, `printmessg`, infodict assembly, routing | commit 2 |

- **The Python port stays the reference.** It isn't deleted, it remains selectable (3.3), and any behaviour change
  is made in `_lsoda.py` first and mirrored second.
- **Nothing public changes.** Signature, results, messages, warnings, refusals and infodict all stay as they are. The
  one rule is **identical bits** to the Python port, and so to SciPy where G1 holds (3.2).
- Not in scope:
  - `solve_ivp`, `ode` and VODE (`design/delay-lab-speed.md` may reuse this loop later);
  - `ml`/`mu`;
  - the tracer itself (step 5, `design/odeint-trace.md`). Section 4 fixes only the slot it plugs into.

## 2. The interface

### 2.1 Files

| file | change | lines (est.) |
|---|---|---|
| `src/runtime/odeint.ts` (new) | the private builtin module `_odeint` (`init`, `admit`, `out`, `solve`, `getrf`, `getrs`, `counters`), the mirrored port | 1,150-1,350 |
| `src/runtime/odetrace.ts` | only if this PR lands before the trace PR: the `Trace` class declaration of section 4, never instantiated here | 10 |
| `src/runtime/index.ts` | `import "./odeint";`, beside `./numpy_linalg` | 1 |
| `lib/scipy/integrate.py` | routing (3.3) and admission (2.3): `_odeint.solve` in place of `_lsoda.odeint_drive` | 30-50 |
| `lib/scipy/_lsoda.py` | the `out` call in `odeint_drive`'s `itask = 1` path (step 3); the entry counter; the step-log hook with anchor paths, if #4280 lacks them | 20-40 |
| `NOTICE.md` | the SciPy paragraph drafted in P2 also names `src/runtime/odeint.ts` | 1 |
| `scripts/odeint-mirror.mjs`, `scripts/odeint_mirror_ast.py` (new; not shipped) | the expression-tree mirror check of 3.1 | 250-350 |
| `test/odeint-core.test.ts` (new) | 3.2's differential tests, the protocol tests (2.5, 2.6), the lint (3.1) | 450-550 |
| `test/odeint-timing.test.ts` | section 5's budgets | +40 |
| `scipy-tests/test_odeint_lsoda_pycore.py` (new) | the oracle suite on the Python port (6.3) | 10 |
| `bench/odeint/runtime/` | this spec's probes | — |

- **The module.** `_odeint` follows the `_nplinalg` pattern (`src/runtime/numpy_linalg.ts`):
  `newBuiltinModule("_odeint", (m) => …)`, with each function wrapped by `Obj.builtin`.
  - Builtin modules whose names start with `_` are the runtime's own (`modules.ts`).
  - `src/pkgset.ts` reserves the name through `isBuiltinModule`.
- **Credit.**
  - Every function of `odeint.ts` that mirrors a ported one starts with P2's header line, plus the port it mirrors:
    `// Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3): scipy/integrate/src/lsoda.c, stoda; mirrors lib/scipy/_lsoda.py _stoda.`
  - The LU carries P2's LU line.
  - The file header names both sources and NOTICE.md.

### 2.2 How Python calls TypeScript, and TypeScript calls Python

- **Python → TS** is a builtin call. Runtime values arrive as follows:
  - a Python float is a JS `number`, or a `FloatBox` when it is integral (`O.mkfloat`, `O.fv`);
  - `np.float64` is a `PrimBox`;
  - a list is a JS array, and a tuple is a JS array with `$t`;
  - an ndarray is an `NDArray` whose `.data` is a `Float64Array` (float64) or an `Int32Array` (int32).
- **TS → Python** is `Obj.callObj(f, [Y, t, ...args])`. A Python function compiles to a JS function, so this is a
  direct JS call. Measured: **0.015-0.029 µs** for an empty `f()` called from a TS loop.
- **Exceptions** from the RHS are JS throws and pass through the builtin unchanged. Measured (`exc.py`): an exception
  raised at call 7 reaches the caller after exactly 7 calls, with the RHS's frame in the traceback.
- **No blocker found.** The runtime calls Python from a TS loop with no setup per call, no re-entry cost and no
  marshalling beyond what the protocol below chooses.

### 2.3 Data layout: the port's, per `solve` call

The TS uses the port's layout (P4.4), so indices read the same in `lsoda.c`, `_lsoda.py` and `odeint.ts`.
- **`yh`:** `Float64Array(13 * n)`, `yh[i + j*n]`. This is revision 1's `z`; `lsoda.c` writes it `yh[i + j*nyh]`.
- **`wm`:** `Float64Array(n*n + 2)`, with `wm[0] = sqrt(uround)` and the matrix column-major from `wm[2]`.
  `ipiv = Int32Array(n)`.
- **`ewt`:** `Float64Array(n)` holding the **reciprocal** weights, as LSODA inverts them after `ewset`. `savf` and
  `acor`: `Float64Array(n)` each. The `y` work vector likewise. These are the port's 17n linear doubles:
  `yh` 13n, plus `y`, `ewt`, `savf`, `acor`.
- **The adapter's two vectors** (2.5): the RHS result buffer `fout`, `Float64Array(n)`, and the fresh call copy of
  `y`, n doubles per call. Only one copy is live at a time, so it is counted once.
- **The scalar state** is a class `Common`, with the fields of `lsoda_common_struct_t` under the same names as the
  port's state object (`conit`, `crate`, `el`, `elco`, `tesco`, `h`, `hmin`, `hmxi`, `hu`, `rc`, `tn`, `tsw`,
  `pdest`, `pdlast`, `ratio`, `cm1`, `cm2`, `pdnorm`, `nst`, `nfe`, `nje`, `nqu`, `nq`, `l`, `meth`, `miter`,
  `mused`, `icount`, `irflag`, …). It also holds the driver's `itask`, `istate` and `tcrit` index.
  - P11.3 suggests a packed `Float64Array(240)`/`Int32Array(48)` pair. A class is chosen instead, because the state
    never crosses into Python mid-solve.
  - Named fields keep the TS diffable against the C and the port line by line, and V8 keeps a fixed-shape class's
    fields inline.
- **The LU.** `getrf` and `getrs` mirror `_getrf` and `_getrs` exactly. The parent's revision 5 adopts the same
  order. There is one path for every $n$, and JS has no FMA, so the plain form is the only form.
  - **`getrf` (factorization):** left-looking. Each dot product is accumulated, then subtracted. The pivot column is
    scaled by the reciprocal of the pivot.
  - **`getrs`, the unit-lower solve:** for $i$ ascending, `b[i]` receives `b[i] -= L[i,k] * b[k]` once per $k$, in
    **ascending** $k$. That is successive subtraction, not an accumulated dot product.
  - **`getrs`, the upper solve:** for $i$ descending, `b[i] -= U[i,k] * b[k]` in **descending** $k$, **then**
    `b[i] = b[i] / U[i,i]`. This is the column-oriented order (`b[k]` final, then subtracted from every row above
    it), which gives each `b[i]` the same sequence of roundings.
  - The row pivots are applied first, in ascending order, as `dgetrs` does.
  - **Codex's probes show the order matters.** Take a unit lower $L$ with `L[2,0] = L[2,1] = 1` and
    `b = [1e16, 1, 1e16]`.
    - SciPy 1.18.1 returns `x[2] = -1`, at size 3 and at size 9 padded with the identity. Successive subtraction
      gives $(10^{16} - 10^{16}) - 1 = -1$.
    - An accumulated dot product gives $10^{16} - \mathrm{fl}(10^{16} + 1) = 0$.
    - The upper probe likewise separates descending subtraction (−1) from ascending (0).
  - `_odeint.getrf(a, n)` and `_odeint.getrs(lu, ipiv, b, n)` expose the TS LU for the bit pins only (3.2).
- **Scratch: counted in full, admitted before anything is allocated.**
  - One function, `scratchBytes(n, k)`, sits beside the allocations and returns the sum of the `byteLength` of
    every typed array `solve` allocates. With the list above, that is
    $8\,(n^2 + 2) + 8 \cdot 17n + 8 \cdot 2n + 8\,(13 + k) + 4n$:
    - `wm`;
    - the port's 17n linear doubles;
    - `fout` and the call copy;
    - the per-solve `el` (13 doubles) and the trace's bound `args` ($k$ doubles, section 4);
    - `ipiv`.
  - Revision 2's `(15n + n² + 2) · 8 + 4n` left out 2n of the port's own 17n. At $n = 23{,}162$ it counted
    4,294,698,056 bytes, under the browser's 4 GiB work limit (4,294,967,296). The listed arrays alone need
    4,295,068,648 bytes, over it (Codex's check).
  - **Admission happens in the shared Python front end**, before routing, for every core:
    `_odeint.admit(n, k)` calls `admitWork(scratchBytes(n, k), "odeint")`. So the Python port and the TS core raise
    the same `MemoryError` text, before any allocation and before any RHS call.
  - `solve` asserts at entry that admission happened for this `n` (a `SystemError` otherwise), then allocates.
  - **The test:**
    - in a counting build flag, every allocation goes through `alloc(kind, len)`;
    - on every fixture, the sum of the recorded `byteLength` values equals `scratchBytes(n, k)`;
    - at the smallest $n$ whose `scratchBytes` exceeds the host's `ARRAY_LIMITS.bytes` (23,162 under 4 GiB), both
      cores raise `MemoryError` with 0 allocations and 0 RHS calls.
  - Python allocates the result and infodict arrays itself (`np.empty`, which admits them) before the call.
- **No module-level mutable state in a solve.** Everything above is allocated per `solve` call, so the core is
  re-entrant (2.6). The only module-level values are `init`'s immutable tables and `counters()`'s diagnostic counts
  (3.2), which nothing in a solve reads.

### 2.4 Signatures

```
_odeint.init(elco, tesco, cm1, cm2) -> None
```
- Called once per process, at the first routed solve, with `_cfode`'s tables as Python computed them at import.
- **One source:** the TS never computes `cfode`.
- **`lsoda.c`'s literal constants stay literals in both files**, exactly as the C writes them: `sm1`, `ccmax` 0.3,
  `maxcor` 3, `msbp` 20, `mxncf` 10, `ratio` 5, `icount` 20, the `rmax` values, the 1.2/1.3/1.4 factors, `100 * uround`.
  - P11.2 suggests passing them in. Literals are kept because a port has no tuned constants, and the lint of 3.1
    compares each anchor block's numeric literals across the two files. Passing them would add indirection without
    removing a risk.
- A second `init` with different tables raises `SystemError`.

```
_odeint.out(yh, nq, tn, h, T, i0, i1, res, snap, info) -> None          (step 3)
```
- This is the TS form of `_intdy_batch`, called by `odeint_drive` on its `itask = 1` path, in place of the NumPy
  batch.
- **Arguments:**
  - `yh`: the port's flat list (`yh[i + j*n]`);
  - `nq`, `tn`, `h`: the state's values, the ones `_intdy_batch` uses;
  - `T`: the float64 output times;
  - `i0`, `i1`: the batch, as `odeint_drive` computed it, including `intdy`'s `tp` interval check at the batch's
    ends.
- **Each row** `i` in `[i0, i1)` is computed in `_intdy_batch`'s operation order, and in no other:
  `s = (T[i] - tn) / h`, then `d = yh[nq*n + k]`, then `d = yh[j*n + k] + s * d` for `j = nq-1 … 0`.
- **The infodict.**
  - `snap`: the exit-block snapshot, the same 9 values the driver assigns to the batch's slots: `hu`, `tcur`,
    `tolsf`, `tsw`, `nst`, `nfe`, `nje`, `nqu`, `mused`.
  - `info`: `None`, or the 9 infodict ndarrays themselves (float64 and int32, length `m - 1`).
  - Slots `i0-1 … i1-2` are written in place, so no `astype` is needed later.
- While `tcrit` is active (`itask = 4`), the driver keeps one `_lsoda` call per output (P4.5). Step 3 leaves that
  path in Python.

```
_odeint.solve(f, args, tfirst, y0, T, itol, rtol, atol, iopt, h0, hmax, hmin, mxstep, mxordn, mxords,
              tcrit, res, info, conv, log) -> (istate, i_done, imxer)                                 (step 4)
```
- It mirrors `odeint_drive`: the same arguments, with arrays passed as float64 ndarrays. The exact list is fixed when
  `_lsoda.py` lands on Dec 9, and it is `odeint_drive`'s, so routing is a one-line switch (3.3).
- **Inputs:**
  - `f`, `args` and `tfirst` form the RHS slot (section 4). `f` is the user's `func`, or a `Trace` from the trace
    spec's `_odetrace.wrap`. There is no separate trace argument.
  - `rtol` and `atol` are float64 scalars-as-arrays or vectors per `itol` 1-4;
  - `tcrit` is the float64 array as the wrapper gives it.
- **What it reproduces:**
  - the wrapper's `tcrit` rule (P3.5): `itask = 4` while values remain, the index advancing once per output when
    `tout > tcrit[ci]`, then `itask = 1`, and NaN in place of SciPy's out-of-bounds read;
  - the "Illegal input" returns, `t0count`, the overshoot past `t[-1]`, and `hmin` ignored;
  - the `mxstep` count per output interval;
  - the snapshot at the exit block only;
  - the partial-result row at a failing output, and the deterministic fill of undefined slots (P3.4).
- **Outputs:** `res` and the infodict arrays are written in place. It returns `lsoda`'s final `istate`, the last
  defined output index, and `imxer`.
- **Python then does the rest:** the `message` (`_msgs[istate]`), `ODEintWarning`, `printmessg`, `lenrw`/`leniw` and
  the infodict dict. It uses the same code that follows `odeint_drive` today, so the TS never formats a user-visible
  string.
- `conv` is the port's `_rhs_thunk` conversion half (2.5). `log` is `None` or the step-log list (3.2).

### 2.5 The RHS callback protocol

**How `y` is passed: a fresh float64 ndarray per call**, as the port's `_rhs_thunk` does (P4.6). Measured from a TS
loop, in µs per call. The Python-thunk column is what the Python port pays per call.

| RHS (n = 3) | build | Python thunk (`np.array` in, list out), from a Python loop | TS, reused ndarray | TS, new view over one shared buffer | **TS, fresh ndarray (chosen)** | TS, list of floats |
|---|---|---|---|---|---|---|
| constant `[0.0]*3` (the bridge alone) | master | 3.03-3.23 | 0.30-0.44 | 0.30-0.63 | **0.47-0.62** | 0.25-0.31 |
| | + B | 2.64-2.80 | 0.25-0.31 | 0.31-0.34 | **0.46-0.48** | 0.29-0.32 |
| F1's Lorenz (`x, y, z = Y`, list return) | master | 26.1-26.4 | 23.3-23.5 | 22.8 | 23.0-23.4 | 0.60-0.61 |
| | + B | 4.02 | 1.04-1.07 | 1.13-1.16 | **1.32-1.33** | 0.47-0.49 |
| F18's Lorenz (globals `s`, `b`; `args = (r,)`) | + B | 4.08-4.15 | 1.05-1.06 | 1.15 | **1.32-1.33** | 0.40-0.41 |
| Lorenz returning `np.array` | + B | 6.62-6.69 | 3.20 | 3.15-3.21 | 3.34-3.40 | 2.32 |
| `-k * y` (whole array) | + B | 5.71 | 2.02 | 2.05 | 2.18 | fails |

- **With B, F18's RHS costs 1.32-1.33 µs per call from the TS loop, against 4.08-4.15 µs through the Python thunk.**
  The RHS body alone is about 0.86 µs (1.33 − 0.47), which matches the coordinator's 0.85 µs.
- **A list is refused.** It changes the RHS's semantics: `-k * y` fails, and Python floats raise where `np.float64`
  gives `inf` (P10).
- **The copy is kept** (P11.10). It costs 0.18-0.28 µs per call more than a reused buffer, which is 14-21% of the
  Lorenz call, or 0.09-0.15 s on F18.
  - A view over one shared call buffer (a new object per call, as SciPy does; `alias_probe.py`) would recover
    0.17 µs. But stored `y` values would then change later, as in SciPy.
  - Black-box probe: SciPy itself passes views of its internal buffer, and an RHS that writes `y[0] = 5` changes
    SciPy's state (output `[1., 4.]`). The port and Sagebrush today copy, giving `[1.0, 2.2e-16]`.
  - That would be a change to P4.6 for **both** cores. It is not needed for 2× (5.2), so it is noted, not proposed.
- **The call itself:**
  - `Y = new NDArray(F64, Float64Array.from(y), [n], [1])`;
  - `t` as `O.mkfloat(t)`;
  - `callObj(fn, tfirst ? [t, Y, ...args] : [Y, t, ...args])`, where `fn` is `func`, or `trace.fn` when `f` is a
    `Trace` (section 4), and `args` is the Python tuple;
  - `nfe` counted as the port counts it.

**Reading results back.** These fast paths have exactly `_rhs_thunk`'s semantics:
1. **A plain list** (no `$cls`, not a tuple) **of length n.** The elements:
   - a JS `number` is taken as is;
   - a `FloatBox`, its `.v`;
   - a `PrimBox` whose class is exactly `np.float64` (registered by `init`), its value. That equals `float(v)`, and
     avoids `floatCall`'s `__float__` lookup, which would cost about 0.1 µs per element now that the body is
     0.86 µs.
2. **A float64 ndarray of shape `(n,)`**, read through its strides and offset.
3. **Anything else** (a tuple, an int array, a 0-d array, a scalar for $n = 1$, a wrong size, complex) goes through
   `callObj(conv, [r, n])`. That is the port's conversion, which returns a list of floats or raises SciPy's exact
   error ("The size of the array returned by func (2) does not match the size of y0 (1).").

So every message stays in Python.

### 2.6 Exceptions, interrupts, re-entrancy

- **RHS exceptions propagate unchanged.** The TS catches nothing, and `res` keeps the rows written so far, as the
  port does.
  - **No silent switch to the Python port after an exception.** That would re-run a possibly side-effecting RHS and
    hide core bugs.
  - The core is chosen before the first RHS call and never changes during a solve.
- **Interrupts.** Compiled Python polls `INTR[0] & 17` only at loop back-edges (`src/emit.ts` `INTR_CHECK`), so an
  RHS without loops never polls. The TS polls through `O.pollInterrupt()` (as `ops.ts`'s `forEach` does), at named
  **poll sites**. Each costs one `Int32Array` read.

  | site | where |
  |---|---|
  | `drive` | once per output in `odeint_drive`'s loop |
  | `stoda` | once per `stoda` attempt |
  | `corrector` | before each corrector iteration's RHS call |
  | `prja` | before each column's RHS call of the finite-difference Jacobian |
  | `getrf` | once per column $j$ of the factorization |
  | `getrs` | at entry, and every 64 rows of each triangular sweep |
  | `out` | every 1,024 rows |

  - **The bound:** between two polls, the core does at most one RHS call plus $O(n^2)$ floating-point work. The
    longest stretch is one `getrf` column, $n \cdot j$ multiply-adds, under $n^2$. On every path, a Stop is seen
    within one RHS call and one LU column of being requested.
  - **When the poll raises,** it records its site name in `counters()` (3.2), a diagnostic that nothing in a solve
    reads.
- **The test: Stop requested after the builtin is entered, never before.**
  - Codex showed why the order matters: with Stop already set before the program starts, Python's own setup can
    consume the request and raise `KeyboardInterrupt` with **zero** builtin entries, so such a test passes even
    when the core never polls.
  - The test file registers a test-only builtin (as `bench/odeint/runtime/driver.cjs` registers its module) that
    sets the interrupt flag exactly as the notebook's Stop does (`interrupt.ts`).
  - The RHS calls it at a chosen evaluation, then returns normally. The RHS has no loop, so Python never polls
    inside it.
  - The cases, each asserting the `solve` entry count (exactly 1), the raising site, and the number of RHS calls
    after the request:

    | the request is made in | expected site | RHS calls after the request |
    |---|---|---|
    | a BDF corrector call on a step without a Jacobian refresh (F1 after its switch) | `getrs` | 0 |
    | a non-final Adams corrector call (F7) | `corrector` | 0 |

    The evaluation index for each case is chosen from the step log of a first, uninterrupted run, which is
    deterministic (G1).
    | the next-to-last column of a Jacobian (n = 50, a linear stiff system) | `prja` | 0 |
    | the last column of that Jacobian | `getrf` | 0 |

  - **`out`,** which calls no RHS, gets a timed Stop: 100 ms into one `_odeint.out` call of $10^7$ rows ($n = 1$),
    with the arrays allocated before the timer starts. The test asserts site `out`. A request that arrived before
    entry would raise elsewhere and fail the assertion, never pass it.
  - **The Python port** runs the same RHS-request cases. It must raise `KeyboardInterrupt` at most one RHS evaluation
    after the request, since it polls at its own loop back-edges.
- **Re-entrancy.** All state is per call, and an RHS that calls `odeint` itself works. Measured: a nested TS call
  loop inside the RHS (`exc.py`).
- **Internal errors** (a broken invariant) raise `SystemError("odeint core: …")`, never caught.

## 3. Equivalence

### 3.1 Identical floating-point operation order

Both cores run in the same JS engine, and a Python float is a JS double. JS forbids FMA contraction and
reassociation, and V8 does neither. So identical expression trees give identical bits. The rules, all checked by
`test/odeint-core.test.ts`:

1. **Statement-by-statement mirroring of `_lsoda.py`, with the C's labels as anchors.**
   - The port keeps `lsoda.c`'s label comments (`# 450`, `# 478`, …; P4.2), and the TS has `// 450` at the same
     statement.
   - Each anchor block keeps the same operand order and parenthesization. Python's `a + b + c` is `(a + b) + c` in JS
     too. There is no hoisting that changes rounding.
   - **The lint** checks that every ported function has the same anchor sequence in both files, and the same
     multiset of numeric literals per anchor block. That catches a changed constant, **but not a moved one**:
     swapping `1.2` and `1.3` between two operands keeps the multiset and changes the result (Codex).
   - **The expression-tree mirror check** (`scripts/odeint-mirror.mjs`) covers operation order.
     - It parses `_lsoda.py` with Python's `ast` (`scripts/odeint_mirror_ast.py`, under CPython in the checks job)
       and `odeint.ts` with the TypeScript compiler API (a repository dependency, already used by
       `scripts/arraybuffer-sites.mjs`).
     - Within each anchor block, it compares, statement by statement, the trees of every floating-point assignment,
       augmented assignment, condition and return:
       - the operator at each node;
       - the operand order;
       - the literals, as exact values;
       - the leaves, as names.
     - Names are mapped by a short table: the state prefixes `self.`/`st.` against `S.`; `math.pow` against
       `mpow`; `_fmax` against `fmax`; `max(` against `pymax(`; `a // b` against `Math.floor(a / b)`; `a / b`
       against `pdiv(a, b)` or a `// nz:`-noted `/`. Any other difference fails, with both trees printed.
     - So a moved literal, swapped operands, a regrouping or a hoisted product all fail before any test runs.
   - **Coverage of the paths:** 3.2's step log carries each attempt's anchor path, and the suite must reach every
     anchor (below).
2. **Only IEEE-exact operations inline:** `+ - * /`, unary minus, comparisons and `Math.abs` (Sagebrush's
   `math.fabs`).
   - **`math.sqrt` → `msqrt`**, never a bare `Math.sqrt`. Sagebrush's `math.sqrt` (`modules.ts`) raises
     `ValueError("math domain error")` on a negative argument and lets NaN and −0.0 through, where `Math.sqrt`
     gives NaN for a negative argument. So `msqrt(x)` raises exactly when `!(x >= 0) && x === x`, then returns
     `Math.sqrt(x)`.
   - A use whose argument is provably non-negative may call `Math.sqrt` directly, with a `// nn:` note saying why (for
     example `Math.sqrt(uround)`). The lint requires one of the two forms.
3. **Everything else calls the runtime's own implementation:**
   - **`math.pow` → `glibcPow`** (`libm.ts`), with `math.pow`'s domain and range checks;
   - `math.copysign` and `math.nextafter` → the `math` module's functions.

   **Correction to P4.4 and P4.7:** Sagebrush's `math.pow` is not the JS engine's. `modules.ts` implements it with
   `glibcPow`, a port of glibc's `pow` that gives the same results in every engine. So the parent's
   "Sagebrush `pow` against glibc's" risk is smaller than stated. G1 remains the check.

   The lint bans `Math.pow|exp|log|log1p|expm1|hypot|cbrt|max|min|fround`, the `**` operator, `Float32Array` and
   `Math.fma` in `odeint.ts`.
4. **Two different max/min rules, each with its own mirror.** The lint bans `Math.max` and `Math.min`, and the
   mirror check maps each port function to exactly one of these:
   - **C's `fmax`/`fmin`** (where the port calls `_fmax`/`_fmin`, as in `vmnorm`): a NaN argument is ignored, so
     `fmax(NaN, x) = x`. TS: `fmax`/`fmin`, written from the port's definitions.
   - **Python's builtins `max()`/`min()`** (wherever the port calls them on floats): left to right, the first
     argument wins ties, and a later value replaces the current one only if it compares strictly greater (or
     smaller). TS: `pymax(a, b, …)` is `r = a; if (b > r) r = b; …`, and `pymin` is the same with `<`.
     - `pymax(NaN, 1) = NaN`, but `pymax(1, NaN) = 1`.
     - `pymax(0.0, -0.0) = 0.0`, but `pymax(-0.0, 0.0) = -0.0`.
     - A Python `int` in either argument is the same JS number, so the arithmetic it feeds is unchanged.
   - Node tests pin both rules on NaN, ±0.0 and ties, against the port's functions and the builtins.
5. **Python semantics the JS doesn't have:**
   - `//` becomes `Math.floor(a / b)` (all operands are small integers);
   - a float `/` whose divisor can be zero is written `pdiv(a, b)`, which raises `ZeroDivisionError` as Python does.
     Every other `/` carries a `// nz:` note saying why the divisor is nonzero, and the lint requires one or the
     other.
6. **Integers** (orders, counters, indices) are JS numbers, well inside $2^{53}$.

### 3.2 The differential test

**The step log.** It is the port's hook (P3.3: "the hook of revision 3 is kept"). Both cores append the same record
at each `stoda` attempt: `[tn, h, nq, meth, kflag, m, nfe, nje, nst, yh[0..n-1]]`, with C names, plus the attempt's
**anchor path**: the labels it passed, in order, as a tuple of ints. The field list follows `_lsoda.py`'s hook as
merged.

**Comparisons are on canonical bytes.**
- Arrays: `a.tobytes()` of the C-contiguous float64 or int32 array.
- Floats: `struct.pack("<d", x)`; ints: `struct.pack("<q", i)`.
- Byte comparison separates −0.0 from +0.0 and NaN payloads from each other, in Sagebrush and CPython alike
  (measured: `np.array([-0.0]).tobytes()` ends in `\x80` in both; `struct.pack` agrees).
- `view(np.uint64)` is not used: Sagebrush's `view` takes no dtype argument and raises `TypeError` (measured), and a
  `==` on floats would equate −0.0 with 0.0.

**Each requested core must have run.**
- `_odeint.counters()` returns this process's entry counts of `init`, `out`, `solve` and the traced evaluations
  (section 4), plus the last poll site that raised (2.6). `_lsoda` keeps `_entries`, a count of `odeint_drive`
  calls.
- Every differential case reads the counters before and after each side. It asserts:
  - the `"ts"` side entered `solve` exactly once and `odeint_drive` zero times;
  - the `"py"` side the reverse;
  - `"py-tsout"` entered `odeint_drive` once and `out` at least once on every case with a batch.
- Together with 3.3's strict flag, this means an import fallback can't send both sides through Python and pass.
- Separately, the suite asserts that `import _odeint` succeeds in Sagebrush and that the default core is `"ts"`.

**Three equalities, all byte for byte:**
1. **TS against the Python port:**
   - every log record, including its anchor path;
   - `res`;
   - every infodict array;
   - `(istate, i_done, imxer)`;
   - the `(i0, i1)` batches;
   - `message` and the warning text, as strings.
2. **TS against G1's committed SciPy reference** (`test/data/odeint-counts.json`, P8.2):
   - `nfe`/`nst`/`nje`/`nqu`/`mused` at every defined slot;
   - `tsw`/`hu`/`tcur`;
   - the row hash.

   `test/odeint-port.test.ts` (P8.1) runs on the default core, so this needs no new file. With
   `_ODEINT_CORE = "py"` it runs a second time, on the port.
3. **The LU pins, `getrf` and `getrs` separately.**
   - **`getrf`:** `_odeint.getrf` and `_getrf` give the committed bytes on P8.1's fixed 3×3 and 9×9 matrices.
   - **`getrs`:** `_odeint.getrs` and `_getrs` on Codex's probes, all at size 3 and at size 9 (padded with the
     identity):
     - the unit-lower probe (`L[2,0] = L[2,1] = 1`, `b = [1e16, 1, 1e16]`) must give `x[2] = -1`, as SciPy 1.18.1
       does;
     - the upper probe must give −1, which descending subtraction gives and ascending gives as 0;
     - each probe's expected value comes from SciPy at generation time, through `scipy.linalg.lu_solve` on the same
       factors.
   - These pins fail in one place when the order changes, rather than on a chaotic fixture.

**Cases:**
- every P3.0 fixture, F1-F18 (F8 and F18 on the full tier), each also with `full_output=1`;
- P8.3's matrix:
  - `tfirst`;
  - `tcrit` in every P3.5 layout, including the "Illegal input" layouts and descending `t`;
  - `hmax`, `hmin` (no effect), `mxstep` exceeded and `mxstep=1`;
  - a signed `h0`, repeated times (including a repeated first time), a single time;
  - `itol` 1-4;
  - every P3.6 failure probe;
- **randomized:** seeded linear and Lorenz-family problems with random tolerances ($10^{-3}$ to $10^{-11}$), random
  grids (with repeats), random $n \le 12$ and random `tcrit`. 100 on the default tier, 2,000 on the full tier. A
  failure prints the seed and the first differing record with its anchor.
- **Step 3 alone:** the port with `_intdy_batch` against the port with `_odeint.out`, on the same matrix.
- **Anchor coverage.** The union of the anchor paths over the default-tier suite must contain every anchor of
  `_stoda`, `_lsoda`, `_prja`, `_solsy` and the driver. The test lists any anchor never reached.
  - Rare paths get targeted cases: `mxncf` corrector failures, repeated error-test failures (`kflag` −1 and −2),
    error weight zero, excess accuracy, `ialth` order changes in both methods, both switch directions, and the
    `tcrit` stop inside a step.
  - An anchor that is unreachable from odeint (such as an `itask` the driver never uses) is listed by name in the
    test, with the reason.
- **A traced RHS.** Covered in section 4.

### 3.3 Selecting a core

`lib/scipy/integrate.py` has a private `_ODEINT_CORE`, with three values:

| value | driver and loop | `itask = 1` output |
|---|---|---|
| `"py"` | `_lsoda.odeint_drive` | `_intdy_batch` (NumPy) |
| `"py-tsout"` | `_lsoda.odeint_drive` | `_odeint.out` |
| `"ts"` | `_odeint.solve` | in TS |

- The default is `"py-tsout"` after commit 1 and `"ts"` after commit 2.
- **Strict when requested:**
  - only the **default** falls back to `"py"` if `import _odeint` fails (a tool loading `lib/` without the runtime);
  - a flag **set** to `"ts"` or `"py-tsout"` with `_odeint` missing raises `ImportError`, so it can never quietly run
    the port.
- Tests set the flag. It starts with `_`, so it is outside the Core API surface.
- **Per-feature routing.** `_odeint_route()` sends calls with **`Dfun`** (`jt = 1`) to the Python port in every mode.
  - TS support for `jt = 1` would be about 40 lines (`_jac_thunk`'s call, `col_deriv`'s transpose, the `miter = 1`
    branch of `prja`). No fixture in the speed path uses `Dfun`, so it can follow later.
  - A test checks that `Dfun` calls give the same results under every flag value.
  - `ml`/`mu` stay refused before routing.

## 4. Step 5 (traced RHS): the RHS slot

**One binding contract: the trace spec's revision 2** (its section 10, CLEARed at 9d440033), with its one requested
amendment adopted. Revision 2's `_sb_bound` lookup, `RhsSlot` and `BoundRhs` are withdrawn.
- Codex showed they disagreed: a `Trace` with `args = (25,)` evaluates `y = [2.0]` to `[50.0]` on the trace side,
  while the runtime's `_sb_bound` lookup returned `None` and silently chose the Python callback.

**The object.** `Trace` is a builtin type of the private module `_odetrace`, defined in `src/runtime/odetrace.ts`.
`lib/scipy/_odetrace.wrap(func, n, args, tfirst, Dfun)` returns one, or returns `func` unchanged when it can't trace.
The members this core uses:

```ts
class Trace {
  fn: any;                                               // the real func
  bindArgs(args: any): Float64Array | null;              // once per solve; null: don't trace this solve
  eval(t: number, y: Float64Array, args: Float64Array, out: Float64Array): 0 | 1;   // 1: deopt, out unspecified
  check(t: number, y: Float64Array, real: Float64Array): boolean;                  // the bitwise comparison
}
```

**The choice, made once, at `solve` entry:**
1. `f instanceof Trace` is false: the RHS is 2.5's adapter on `f`.
2. `f instanceof Trace` is true: `argsF = f.bindArgs(args)`, the per-solve Float64Array (the amendment).
   - `null` (an argument type differs from the trace's specialization, or $|int| > 2^{53}$): the adapter on
     `f.fn` for the whole solve.
   - Otherwise the traced RHS, `f.eval(t, y, argsF, fout)`, under the trace spec's rules, implemented once in the
     core's `rhs(t, y, fout)`:
     - **validation:** for the first 3 evaluations, the adapter on `f.fn` runs too, and its result is the one used.
       `check` compares the two bit for bit. A mismatch makes the rest of the solve untraced, and is counted;
     - **deopt** (`eval` returned 1, which covers both non-finite values and the Python-semantics cases): the adapter
       on `f.fn` runs **exactly once** for this evaluation (the replay), and the adapter is used for the rest of the
       solve. A deopt during validation is not a mismatch;
     - `nfe` counts one per logical evaluation.
- The adapter always calls the real callable in `tfirst` order, with the Python tuple `args`. `eval`'s order is fixed
  as `(t, y)`, whatever `tfirst` is.
- **Every RHS evaluation in the TS core** goes through `rhs`: the initial `f0`, the corrector, and `prja`'s finite
  differences.
- The optional exact-Jacobian `jac` slot stays `null`.

**The Python port** uses `trace(t, ylist)` (`Trace.__call__`), behind the same 3-call validation and replay rules, in
the trace spec's shared helper. Both cores therefore take the same `Trace` and give the same results.

**Observed, not assumed.**
- `counters()` (3.2) counts the traced evaluations, adapter evaluations, deopts, validation calls and mismatches of
  each solve. The port's helper keeps the same five counts.
- **The traced differential test:**
  - runs 3.2's matrix with `f = _odetrace.wrap(...)` on the RHS forms the trace spec lowers (F1, F7, F9 and F18's
    RHS among them);
  - asserts per case that the traced evaluations are more than 0 and the mismatches 0, in both cores, and that the
    two cores' five counts are equal;
  - checks byte equality as in 3.2.

  A case that never traced fails, instead of passing as an untraced comparison.
- **A deopt case** (an RHS reaching `1.0 / y[0]` at `y[0] = 0`) asserts one replay and then adapter-only
  evaluations, in both cores.

**The order between the two PRs.** `Trace` lives in `src/runtime/odetrace.ts`, which the trace PR owns.
- If this PR lands first, it adds that file with the class declaration alone: the four members, and no way to
  construct one. `instanceof` is then always false, and the trace PR fills the class in.
- ode2 owns both specs and keeps the member signatures identical.

## 5. Costs and targets

### 5.1 Budgets, with measured baselines

| quantity | measured | budget (development host) | CI bound (`odeint-timing.test.ts`, full tier) | Python port's equivalent |
|---|---|---|---|---|
| **bridge per RHS call**: the TS adapter, constant RHS, n = 3 | 0.46-0.48 µs (+ B) | **≤ 1 µs** (n ≤ 10) | 2 µs | Python thunk 2.6-2.8 µs (+ B) |
| **one F18 RHS call, all-in** (adapter + body) | 1.32-1.33 µs (+ B); Codex's independent harness: 1.41 µs | ≤ 1.6 µs | 3.2 µs | 4.08-4.15 µs (+ B) |
| **per step**: TS work excluding RHS calls, solve average (n ≤ 5) | mock step 0.20-0.22 µs (q = 5), 0.63 µs (q = 12); 2.0 µs at n = 50 | **≤ 3 µs** | 6 µs | the port's `stoda`: **55-80 µs** (measured, P6.3) |
| **per output point**: `out`'s Horner (n = 3, q = 5) | 24-35 ns (8,300- and 100,001-point batches; 29-30 ns for 2-point ones) | ≤ 0.1 µs; ≤ 0.15 µs with `full_output` | 0.2 µs | P4.5's batch: 0.8-0.9 µs (0.08-0.09 s per 100,001 points) |
| **`solve` entry**: from the builtin call to the first RHS call (F17) | — | ≤ 10 µs | 20 µs | within P6.4's 100 µs setup |
| step 3's per-batch `out` call from Python (list `yh`) | — | ≤ 1.5 µs per batch | — | — |

**How the tests measure.**
- Per step: `(wall − nfe × (RHS call alone, same process) − output) / nst`, on F1, F4 and F18 $r = 23$.
- Per point: P8.4's difference of two F1 solves.

### 5.2 Projection for the two labs (with #4191 B)

**The inputs.**
- Counts are exactly SciPy's (G1):
  - the F3 loop ($r$ = 10, 23, 24, 25): 2,454 calls, 1,202 steps, 400,004 outputs;
  - F18: 521,029 calls, 255,384 steps, 400,004 outputs.
- Per call, measured above with B: 4.0-4.2 µs through the Python thunk; 1.3-1.41 µs from the TS loop (1.32-1.33
  here, 1.41 in Codex's independent harness).
- Per step: 55-80 µs in the Python port (measured), 1-3 µs in TS (the budget).
- Output:
  - the Python batch costs 0.32-0.36 s per 4 × 100,001 points on F3. On F18 it is about 0.3-0.5 s, since P6.5 puts
    it under 2%;
  - TS: 24-35 ns per point, about 0.01-0.014 s for 400,004 points, plus step 3's per-batch call (≤ 1.5 µs × the
    batches).
- CPython: F3 loop 0.077 s; F18 1.10 s.

| step | F3 loop: steps + calls + output | F3 loop | **vs CPython** | F18: steps + calls + output | F18 | **vs CPython** |
|---|---|---|---|---|---|---|
| today | | 5.8 s | 76× | | 43-54 s | 39-49× |
| 1. the port (P6.5; F18 measured unbatched: 29.3 s) | | 0.48-0.72 s | 6-9× | | 26-29 s | 24-26× |
| 2. + #4191 B | 0.066-0.096 + 0.010 + 0.32-0.36 | 0.40-0.47 s | 5.2-6.1× | 14.0-20.4 + 2.1-2.2 + 0.3-0.5 | 16.4-23.1 s | 15-21× |
| **3. + output in TS** | 0.066-0.096 + 0.010 + 0.012-0.016 | 0.088-0.122 s | **1.1-1.6×** | 14.0-20.4 + 2.1-2.2 + 0.15-0.4 | 16.3-23.0 s | 15-21× |
| **4. + loop in TS** | 0.0012-0.0036 + 0.0032-0.0034 + 0.010-0.014 | 0.015-0.022 s | **0.19-0.29×** | 0.26-0.77 + 0.68-0.735 + 0.014 | **0.95-1.52 s** | **0.86-1.4×** (Codex: 0.86-1.37×) |
| 5. + traced RHS (about 0.1-0.4 µs per call) | | about 0.012-0.019 s | 0.16-0.25× | 0.26-0.77 + 0.05-0.21 + 0.014 | 0.33-0.99 s | 0.3-0.9× |

**Does F18 reach 2× with steps 3-4 plus B, without tracing? Yes, on this projection: 0.86-1.4× CPython, across the
whole range.**
- The margin is wide. 2× is 2.20 s, so step 4 stays under 2× as long as:
  - the TS step costs ≤ 5.7 µs at 1.4 µs per call, or
  - the call costs ≤ 2.7 µs at 3 µs per step.

  Both are about 2× the budgets of 5.1.
- **B is what moves 2× from step 5 to step 4.** P6.5 assumed 10-25 µs per call after step 2. The measured 1.3 µs
  makes F18's calls 0.7 s instead of 5-13 s.
- **Step 4 is necessary.** Steps 1-3 with B leave F18 at 15-21×, because the port's 55-80 µs per step × 255,384 steps
  is 14-20 s. Tracing on the Python port (P10 stage 1 alone) doesn't touch that term.
- **Tracing (step 5) becomes margin for F18, not a requirement.** It takes F18 to 0.3-0.9×. Whether step 5 stays
  "required by Dec 20" is the coordinator's call. This spec only reports that, with B, step 4 carries F18's 2×.
- **F3 crosses 2× at step 3 (1.1-1.6×), and step 4 puts it under 0.3×.** Below 1× is plausible here. CPython's
  0.077 s for 2,454 calls is mostly its per-output driver and allocation, not the steps.
- **All of this is a projection.** It is confirmed only by P6.3's paired runs: master against the PR, alternating, 5
  each, medians, on the F3 loop, F16, F17 and F18. The PR reports them, and F18's number is the one that settles
  it.

**The delay-equation lab** (F16: about 3,000 short solves of 17-37 calls).
- Step 3 gives nothing.
- Step 4 removes the port's 55-80 µs per step from every short solve, about 10-20 steps each. That is likely step
  4's largest effect there, beside the bridge's 2.7 µs per call.
- What remains is the RHS (`np.interp`, `design/delay-lab-speed.md` item 1) and the per-solve setup (P6.4's 100 µs).
- No ratio is claimed until the delay-cell profile.

## 6. Size, Core API and review

### 6.1 Size

- **Where it lands.** `src/runtime/` is statically imported by `index.ts`, so the code goes into the two core runtime
  bundles: `cli/pyjs.cjs` (bun `--minify-syntax --minify-whitespace`) and `engine/sagebrush-worker.js`. It adds
  nothing to a library group except the routing lines in `engine/lib/mod-scipy.src`.
- **Calibration.** `numpy_fft.ts` (725 lines) builds to 15,673 B minified and 5,684 B gzip with the CLI's flags.
- **Estimates:**
  - step 3: about 120 lines, about 2.5 KB raw and 1 KB gzip per bundle;
  - step 4: about 1,000-1,200 lines (the port is 1,000-1,100 Python lines), about 22-26 KB raw and 8-9 KB gzip;
  - **total: about 25-29 KB raw, 9-10 KB gzip per runtime bundle.**
- **The size gate is stateless** (`design/size-gate.md`, `size-measure.mjs --gate`). It fails only on growth over
  both 2% and 50,000 B per bundle, and 29 KB is under that.
  - The merger still reads every row. The PR lists the measured deltas of `cli/pyjs.cjs`,
    `engine/sagebrush-worker.js`, `cli/lib.gen.js` and `engine/lib/mod-scipy.src`.
  - No `.growth` marker: no script on master reads one.
  - `size-budget.mjs --check` is report-only.
  - `heap-budget.mjs --check` is run and reported. It should move well under 0.1 MB.
- **No wasm or engine change.** The third-party derivation is the same as the port's, credited in the NOTICE.md line
  of 2.1.

### 6.2 Core API

- **Not a Core API change.** `core-api-surface.mjs` records public modules only. It skips any builtin module whose
  name has a part starting with `_` (`publicModules`), so `_odeint` is outside the surface, and so is
  `scipy.integrate._ODEINT_CORE`. `odeint`'s signature doesn't change.
- **What the process requires:**
  - `core-api-surface.mjs --check` passes with no additions;
  - no `core-api-changes.json` entry;
  - nothing for master's stamp job.
- P6.5's "need size and Core API review" is, under the Dec 1 rules, the size review plus this check's result in the
  PR description.
- A `src/runtime/` change triggers CI's node, modes and full checks lanes (`ci-paths.mjs` `runtimePaths`).

### 6.3 Tests

- **`test/odeint-core.test.ts` (node):**
  - 3.2's differential suite, with byte comparisons, entry counters and anchor coverage;
  - the `getrf` and `getrs` pins;
  - 3.1's lint, the expression-tree mirror check, and the `pymax`/`pymin`/`fmax`/`msqrt` pins;
  - section 4's traced differential test and its deopt case;
  - 2.3's scratch accounting and the over-limit refusal;
  - the protocol: every return shape of 2.5 gives the same value or the same exception text under both cores;
  - an RHS that stores `y` sees it unchanged afterwards, and an RHS that writes `y` doesn't affect the solve, under
    both cores;
  - an exception at call $k$ leaves exactly $k$ calls and the RHS frame in the traceback;
  - a nested `odeint`;
  - `KeyboardInterrupt` with Stop requested after entry, at each poll site (2.6);
  - `init` re-entry;
  - `Dfun` routing (3.3).
- **G1:** `test/odeint-port.test.ts` (P8.1) on the default core, and again with `"py"`.
- **The oracle, reused.** P8.1's `scipy-tests/test_odeint_lsoda.py` and `test_odeint_long.py` run on the default core
  in the modes job.
  - New `scipy-tests/test_odeint_lsoda_pycore.py` sets `scipy.integrate._ODEINT_CORE = "py"` when the attribute
    exists (CPython's SciPy lacks it), then executes `test_odeint_lsoda.py`'s body.
  - So SciPy, the TS core and the port must all print the same stdout.
- **`test/odeint-timing.test.ts`:** 5.1's CI bounds, and **F18 ≤ 3 s (CI 6 s)**, a regression guard on step 4's
  projection.

### 6.4 Work split and schedule

One PR, two commits, reviewed together. Commit 1 can merge alone if commit 2 slips.

| date | |
|---|---|
| **by Dec 7** | ode2 makes sure the **G1 corpus** (`test/data/odeint-counts.json` and its generator, P8.2) exists, from SciPy on the reference host, ahead of the port if need be. The early start depends on it (Codex). |
| Dec 7-8 | Codex starts **commit 2** from the prototype (P4.9), which is already exact. Mirroring is checked against the G1 corpus from the first day, because G1 doesn't need the Python port. |
| Dec 9 | #4280 lands. ode2 reconciles the TS with the merged `_lsoda.py` the same day: its anchors, hook and `odeint_drive` signature, with 2.4's signatures fixed to them, and the triangular-solve order of the parent's revision 5 |
| Dec 9-10 | **commit 1**, step 3 (`init`, `out`, routing): small, and it ships the F3 gain |
| Dec 10-15 | commit 2 re-synced to `_lsoda.py`; the differential suites; the `Dfun` routing |
| Dec 16 | review: a fresh Claude reviewer (mirroring against `_lsoda.py` and `lsoda.c`, the lint, 2.5/2.6) and the numeric reviewer (equivalence evidence, budgets); paired runs (P6.3) |
| Dec 17-18 | fixes; merge by **Dec 18** |

- **The fallback date:** if commit 2 misses the Dec 16 review, commit 1 merges alone on Dec 17.
- Commit 2 then follows in its own PR. In that case F18's 2× is late; F3's isn't.

## 7. Risks, and what falls back to Python

| risk | effect | mitigation |
|---|---|---|
| **Commit 2 slips past Dec 18** | F18's 2× slips with it: with B, step 4 is now F18's critical path, not step 5 | an early start from the prototype (6.4); G1 checks the TS from the first day; commit 1 ships F3's gain regardless |
| `_lsoda.py` changes after Dec 9 (review fixes) | the mirror drifts | the anchor and literal lint, the expression-tree check and the differential suite flag it at once; changes go to the port first |
| The G1 corpus is late for Dec 7 | the early start has nothing exact to check against | ode2 generates it ahead of the port (6.4); otherwise the start moves to Dec 9 and Dec 18 tightens |
| A rounding mismatch (pow, `//`, a hoisted or swapped operand, `fmax` versus `max` with NaN, `sqrt` of a negative) | the logs diverge, often late in a chaotic solve (F18 $r = 25$) | 3.1's rules, lint and expression-tree check; anchor coverage; the randomized suite; the first differing record printed with its anchor |
| The LU order (factorization and the triangular solves) | any other order breaks G1 on F18 $r = 25$ (P4.9); Codex's probes separate the solve orders | one mirrored LU; separate `getrf` and `getrs` pins |
| A trace that silently isn't used | a "traced" comparison that compares two Python calls | `instanceof Trace` with `bindArgs`, and the traced-evaluation counters asserted (section 4) |
| The RHS mutates or keeps `y` | silent state corruption with a shared buffer | a fresh copy (2.5), tested |
| An exception or interrupt mid-solve | a half-written `res` | as the port; no retry; no switch of core |
| #4191 B's 1.3 µs per call doesn't hold for other RHS shapes (`np.array` returns: 3.3 µs) | F18-like labs written that way project 1.8-2.3× | reported per shape; step 5 is then the margin |
| Size | +25-29 KB per runtime bundle | under the gate's 50,000 B; rows listed in the PR |

**What falls back to Python, and when.**
- **Always Python:**
  - argument handling and refusals;
  - `cfode`;
  - messages, warnings and `printmessg`;
  - infodict assembly and `lenrw`/`leniw`;
  - result conversions outside the fast paths (2.5);
  - the RHS itself, until step 5.
- **The Python port, entirely:** when `_ODEINT_CORE == "py"`, when the flag is left at its default and `_odeint`
  isn't importable (never when a TS core was requested explicitly), or for `Dfun` calls (3.3).
  - This is decided before the first RHS call.
  - Never after an exception, and never mid-solve.


## Implementation requirements (spec frozen Dec 6)

The spec is frozen at this revision by the coordinator's ruling. Numeric review CLEARed it. Codex's last spec review (at `5527ef6820afe8c1a6fb69662c329fd53bb7d05c`) left the items below open. Each is a requirement the implementing author must meet, with a test, and the code review checks it. Where an item conflicts with the text above, the item wins.

1. **Trace binding still disagrees (§4 and trace §10).** With `t=[0,0]`, `y0=[2]`, and `args=(25,)`, SciPy returns `[[2.0], [2.0]]` with zero RHS calls. The trace design requires zero binds. The runtime design models one bind, which can parse and trace. For an active solve, both models bind `(25,)` and evaluate `25*y[0]` as `50.0`. Bind at the first RHS evaluation. The proposed counter gate also passes if both cores evaluate the trace and always use the adapter result. Require a post-validation trace result to be consumed on active cases, and assert zero trace work on no-op cases.
2. **Working-memory admission still undercounts (§2.3).** With 23,160 states, three output times, and no trace args, the existing combined cap requires `MemoryError` for 4,295,253,720 bytes. The proposed separate Sagebrush checks admit both the 4,294,697,880-byte scratch and the 555,840-byte result. The revised scratch-only boundary is 23,161 states. Admit scratch and outputs together, and make the allocation test measure the reserved footprint. Summing every fresh RHS copy cannot equal a formula that reserves one copy.
3. **The anchor gate misses driver-only paths (§3.2).** For `t=[0,0]`, SciPy returns both initial rows with zero RHS calls. The modeled Sagebrush driver reaches its repeated-time exit and emits `[]` for the per-attempt log. Changing the driver path while returning the same rows still emits `[]`. Record driver and `_lsoda` anchors outside `stoda` attempts so the required coverage can observe those paths.
4. **The output interrupt test depends on timing (§2.6).** For the proposed 10-million-row test, the required result is `KeyboardInterrupt` at `out`. With one state and order one, the warmed Node model returned normally in 92–97 ms on three runs, before the 100 ms Stop. Trigger Stop from a synchronized in-loop hook. The RHS-triggered cases fix the previous pre-entry false positive, and an interior LU case should also pin the promised polling cadence.
5. **The square-root helper specifies the wrong exception text (§3.1).** For `sqrt(-1.0)`, CPython 3.14.10 and pinned Sagebrush both raise `ValueError("expected a nonnegative input, got -1.0")`. The proposed helper raises `ValueError("math domain error")`. Reuse the runtime behavior and pin the message.

### Master-parity requirements (coordinator ruling, Dec 6)

6. **The step loop keeps `odeint-lsoda.md`'s items 5–7.** These preserve master's behaviour where SciPy differs: no RHS call beyond `tcrit` on a descending (or ascending) solve; scalar `y0` normalized to shape `(1,)`; the dense workspace allocated and admitted only at the first switch to BDF, so item 2's combined admission covers the nonstiff workspace and the outputs until then. The tests repeat those cases against the runtime core.
