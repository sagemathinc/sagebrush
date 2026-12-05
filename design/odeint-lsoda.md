# odeint: an Adams/BDF integrator with automatic stiffness switching (spec)

Status: spec for review (Dec 5, 2026). Issue #4276; speed tracking #4220. Owner: the numeric lead.
Per the coordinator's ruling, no code is written until this spec has been reviewed by one fresh Claude reviewer
and by Codex.

## 1. Why

`scipy.integrate.odeint` with a Python right-hand side (RHS) runs 25-60× slower than CPython on two course B labs
(#4276). The measurements are in section 6. There are two causes:

1. **Far more RHS calls.** Sagebrush's odeint is an explicit Dormand-Prince 5(4) Runge-Kutta pair. SciPy's is
   LSODA, which starts with variable-order Adams and switches to BDF when the problem turns stiff. At odeint's
   default tolerance ($rtol = atol = 1.49012 \times 10^{-8}$), on the course-like Lorenz case, Sagebrush makes
   **30,764 calls to LSODA's 692 (44×)**. The trajectory settles onto a stable equilibrium by $t \approx 5$. From
   there an explicit method is limited by stability rather than accuracy, and LSODA's BDF takes very large steps.
   Stiff problems (Robertson, Van der Pol with $\mu = 1000$) fail outright today with "excess work done".
2. **Each call costs about 30× CPython's.** About 37% of that is the RHS's own `np.float64` arithmetic (fixed
   separately by the scalar fast path, #4191 part B). About 36% is the Runge-Kutta solver's per-stage Python, and
   about 14% is the bridge.

Cause 1 needs an implicit (BDF) method with a Newton iteration and stiffness detection. No per-call speedup closes
a 44× gap in calls.

## 2. Clean room

This implementation is written from published method descriptions and from **black-box** SciPy behaviour only.
**Not read:** ODEPACK's or LSODA's Fortran, SciPy's `_odepack` wrapper or its Python sources for odeint and
`solve_ivp` (`_ivp/bdf.py`, `_ivp/lsoda.py`), and any other port (for example Julia, Octave or Boost). Reviewers:
please hold the implementation to this.

Sources used, each to be cited in the code where it is used:
- A. C. Hindmarsh, "ODEPACK, a systematized collection of ODE solvers", in *Scientific Computing*, R. S. Stepleman
  et al. (eds.), North-Holland, 1983, pp. 55-64. The structure of the solver family and the interface semantics:
  `itask`, `rtol`/`atol`, `mxstep`, `h0`/`hmax`/`hmin`, `tcrit`.
- K. Radhakrishnan and A. C. Hindmarsh, *Description and Use of LSODE, the Livermore Solver for Ordinary
  Differential Equations*, LLNL Report UCRL-ID-113855 / NASA RP-1327, 1993. The published description of:
  - the Nordsieck history array;
  - the Adams-Moulton and BDF coefficient families and their error constants;
  - the local error test with the weighted RMS norm;
  - the corrector convergence test;
  - step and order selection;
  - interpolation of output points from the history array.
- L. R. Petzold, "Automatic selection of methods for solving stiff and nonstiff systems of ordinary differential
  equations", *SIAM J. Sci. Stat. Comput.* 4 (1983) 136-148. The stiffness detection and the switching criteria
  between Adams and BDF.
- E. Hairer and G. Wanner, *Solving Ordinary Differential Equations II*, 2nd ed., Springer 1996, Ch. III.5-III.7
  (BDF, variable-step and variable-order implementation, Newton iteration) and IV.2 (stiffness). E. Hairer,
  S. P. Nørsett and G. Wanner, *Solving ODEs I*, 2nd ed., III.1-III.5 (Adams methods, Nordsieck form).
- Black-box SciPy 1.18.1 (`odeint` with `full_output=True`; `scipy.integrate.ode` with `vode`) for the oracle
  numbers in section 6 and for the tests.

## 3. Target: what "matches SciPy" means here

LSODA's exact step-size, order and switching heuristics are not fully specified in the papers, so the results will
agree **to tolerance, not bit for bit**. The oracle checks are:

1. **Values.** On each test problem, compare Sagebrush's and SciPy's solutions with a high-accuracy reference
   (SciPy `odeint`, `rtol = atol = 10^{-13}`, `mxstep` large). The test passes when
   $$|y_{sb} - y_{ref}| \le K \cdot \max(|y_{sci} - y_{ref}|,\; rtol \cdot |y_{ref}| + atol)$$
   componentwise at every output time, with $K = 100$. That is, no worse than SciPy's own global error, up to a
   factor of 100.

   The course repro's system (#4276, called "Lorenz" there) is not the chaotic Lorenz system. Its second equation
   is $x(r - y) - xz$, and it settles onto a stable equilibrium, so it's compared over the whole interval. The tests
   also add the standard, chaotic Lorenz system. Its error grows exponentially with time, so it's compared over its
   first Lyapunov times only ($t \le 15$ for $s = 10$, $r = 28$, $b = 8/3$). After that, only the attractor's
   statistics are checked: the mean and variance of $z$ over $t \in [100, 1000]$, within 5%.
2. **Work.** On the course repro (section 6) and the stiff cases, Sagebrush's RHS call count is within **2×** of
   SciPy's `nfe`. Steps are within 2× of `nst`.
3. **Switching.**
   - Robertson must switch to BDF and finish (today it fails).
   - Van der Pol with $\mu = 1000$ must run on BDF over most of the interval and finish.
   - Van der Pol with $\mu = 1$ must stay on Adams (`mused` all 1, as SciPy's).
   - Lorenz must end on BDF, as SciPy does.
   - Switch counts may differ from SciPy's (they're heuristic), but there must be no oscillation: at most
     SciPy's count + 3 on each case.
4. **`full_output` fields.**
   - **Returned with LSODA's meaning:** `hu`, `tcur`, `tolsf`, `tsw`, `nst`, `nfe`, `nje`, `nqu`, `mused`,
     `message`.
   - **Refused by name:** `imxer`, `lenrw`, `leniw`. They describe LSODA's Fortran work arrays, which this
     implementation doesn't have. As today, a refusal never silently drops a field.
   - **Still refused:** `Dfun` (a user Jacobian), `ml` and `mu` (banded Jacobians) and `ixpr`, as now.
     `Dfun` can follow in a separate change; the finite-difference Jacobian covers the course labs.
   - **Now accepted:** `mxordn` and `mxords`, which bound the Adams and BDF orders (defaults 12 and 5, as SciPy's).
5. **Errors.** "Excess work done" (`mxstep`), "repeated error test failures" and "repeated convergence failures"
   follow odeint's behaviour: a warning, the partial result, and `message` in `full_output`. The test pins each
   one against SciPy black-box output.

## 4. Design

- **Where it lives:** `lib/scipy/integrate.py`, in Python, replacing `odeint`'s Dormand-Prince core. `solve_ivp`
  keeps its explicit Runge-Kutta methods; its `"LSODA"` and `"BDF"` methods can use the same core later, but that's
  not in this change. Python, not the Rust engine, because the cost is dominated by calling the user's Python RHS:
  - A Rust core would still cross into Python once per RHS call, and per step for the Jacobian.
  - The per-step linear algebra is small (the course systems have 1-5 equations).

  If a later profile shows the per-step Python dominating once call counts match, the Nordsieck update and the
  LU solve can move to `engine/nd` (it already has LU) behind the same Python driver. That would be a separate PR
  with its own size review.
- **State:** the Nordsieck array $z$, of shape $(q_{max}+1) \times n$, held as lists of floats (the same
  convention as today's solver) to avoid creating 0-d arrays on every step.
- **Adams (non-stiff):** Adams-Moulton orders 1-12 in Nordsieck form, with functional (fixed-point) corrector
  iteration and the convergence test of the LSODE report.
- **BDF (stiff):** orders 1-5, with a modified Newton corrector.
  - **Jacobian:** the matrix $I - h\,l_0\,J$, with $J$ by forward differences (one RHS call per column, the
    increment as in the LSODE report).
  - **LU:** a small dense LU with partial pivoting in Python ($n \le 5$ in the labs). For $n > 20$, `numpy.linalg`.
  - **Reuse:** $J$ is reused across steps until the convergence rate or a step-size change calls for a new one
    (the LSODE report's rules). This is what keeps `nje` small: SciPy's runs show 5-225 Jacobians per problem.
- **Error test and step and order selection:** the weighted RMS norm with $w_i = rtol_i |y_i| + atol_i$, the
  per-order error constants, and the step ratio limits, all as in the LSODE report.
- **Switching (Petzold 1983):**
  - **Adams to BDF:** when the step size Adams can take is limited by stability. This is estimated from the
    corrector's convergence rate, the Lipschitz estimate $\|J\|$, and the step the BDF error estimate would allow.
  - **BDF to Adams:** when the non-stiff step estimate exceeds the stiff one by a margin.
  - **Hysteresis:** a minimum number of steps between switches.

  The constants are chosen by black-box comparison against SciPy's `mused` and `tsw` on the test problems, not
  taken from LSODA's source.
- **Output:** values at the requested times are interpolated from the Nordsieck array, as LSODA's `itask = 1`
  does. `tcrit` and `hmax`/`hmin`/`h0` keep today's semantics.
- **Bridge:** `_wrap_fun`'s ndarray-in, list-out conversion stays. For one-dimensional problems, the scalar
  fast path (#4191 B) makes the RHS's arithmetic cheap.

## 5. Fallback, if the full port slips

The fallback is **BDF orders 1-5 with Newton iteration, without Adams or switching**, behind the same interface.
It is not an Adams-only path. Black-box evidence (SciPy's `ode`/`vode`, same tolerance, section 6):

| problem | Adams only (functional iteration) | BDF with Newton | LSODA (odeint) |
|---|---|---|---|
| Lorenz, $t \in [0, 1000]$ (course-like) | 34,549 calls | **1,300** | 688 |
| Robertson, $t \in [0, 10^5]$ | fails (1.9M calls) | 10,193 | 1,072 |
| Van der Pol, $\mu = 1$, $t \in [0, 20]$ | 1,109 | 1,156 | 1,241 |

An Adams-only path would **not** help the Lorenz-like course cells: 34,549 calls, about today's 30,764. BDF with
Newton alone gets within 2× of LSODA there, and stays close on non-stiff problems.

So the fallback stages the work: (1) BDF with Newton (smaller, about 60% of the code); (2) Adams and switching on
top. The fallback alone should already meet the course target (section 6). It would set `mused` to 2 throughout,
which is honest about the method used, and it differs from SciPy's `mused` only on non-stiff stretches.

## 6. Numbers and projection

Black-box SciPy 1.18.1 measurements (`odeint`, `full_output=True`, default tolerances):

| problem | SciPy calls | steps | `nje` | method used |
|---|---|---|---|---|
| Lorenz $s=10$, $r=28$, $b=8/3$, $t \in [0, 1000]$, 100,001 points | 692 | 338 | 6 | Adams, then BDF (1 switch) |
| Lorenz $r=10$ | 514 | 252 | 5 | Adams, then BDF |
| Robertson, $t \in [0, 10^5]$, 201 points | 1,072 | 567 | 85 | Adams, then BDF |
| Van der Pol $\mu=1000$, $t \in [0, 3000]$ | 4,320 | 2,334 | 225 | BDF |
| Van der Pol $\mu=1$, $t \in [0, 20]$ | 1,241 | 581 | 0 | Adams |

Sagebrush master 9e9b0afb on the same problems (CPU time, the shared host):

| problem | calls | steps | CPU per call | result |
|---|---|---|---|---|
| Lorenz $r=28$ | 30,764 | 4,420 | 74 µs | correct, 44× the calls |
| Lorenz $r=10$ | 25,592 | 3,671 | 69 µs | correct |
| Robertson | | | | fails: excess work done |
| Van der Pol $\mu=1000$ | | | | fails: excess work done |
| Van der Pol $\mu=1$ | 2,078 | 310 | 67 µs | correct |

**Projection for the course cells:**

| | today | after #4191 B (scalar fast path) | after this spec |
|---|---|---|---|
| RHS calls (Lorenz-like cell) | 30,764 | 30,764 | about 700-1,300 (BDF with Newton: 1,300 measured on VODE) |
| CPU per RHS call (including solver share) | about 70 µs | about 40 µs | about 50-80 µs (adds the Newton and LU per step; $n \le 5$) |
| CPU per solve | 2.27 s | about 1.2 s | **about 0.05-0.1 s** |

The course cell with 4 solves, which today takes 114 s wall on the spot VM against CPython's 2.0 s (57×), becomes a
few seconds: within the #4220 goal of 2× CPython by Dec 20. That assumes the cell's other costs (output arrays of
100,001 points) stay as now; the projection will be re-measured on the spot-VM table after the PR. The delay-equation
lab (25-60×) calls odeint many times on short intervals, so per-call setup matters too: the PR measures it
separately and reports it.

## 7. Size and wasm impact

- **No wasm change and no engine change.** Python only, in `lib/scipy/integrate.py`.
- About 700-900 lines of Python replace about 250 lines of the Dormand-Prince odeint core.
- The scipy library chunk grows by about 6-9 KB gzip. Offline size ceilings: the size reviewer's usual rule
  (measured + 64).
- No new third-party code, so no notice change: clean room, with the papers cited.

## 8. Tests

`test/scipy_odeint_cases.py` against black-box SciPy, with the section 3 tolerances. It covers:
- the five problems above;
- a 1-D decay and a 1-D logistic problem;
- a delay-equation driver like the course's (many short solves with an interpolated history);
- `tfirst=True`; `tcrit`; `hmax` and `hmin`; `mxstep` exceeded;
- `full_output` fields; refusals by name;
- `rtol`/`atol` as vectors;
- complex `y0` refused (as now);
- a non-monotone `t` refused (as now).

Call counts and switching are checked by a node test with the section 3 bounds. A timing test uses CPU time,
master alongside, a generous bound, and runs on the long tier only.

## 9. Plan and ETA

1. This spec: reviewed by one fresh Claude reviewer and by Codex (Dec 6).
2. Codex writes stage 1 (BDF with Newton, section 5), then stage 2 (Adams and switching), from this spec only.
   Claude (a fresh reviewer) reviews each.
3. PR with stage 1 and 2 by **Dec 9**. If stage 2 slips, stage 1 ships alone, as the fallback.

## 10. Follow-on (design only, not in this PR): a traced-callback fast path

Added at the coordinator's request, with William's "mini compiler" suggestion. This section changes neither the
Adams/BDF PR's scope nor its Dec 9 date.

**Idea.** Course right-hand sides are small, self-contained arithmetic on `y` and `t`. Call `f` once with tracer
objects for `y` and `t`, record what it does as an expression DAG, compile the DAG, and let the solver evaluate the
RHS without the interpreter.

**What the tracer records:**
- `+ - * / **`, unary minus, and `abs`;
- the NumPy elementwise math functions on scalars: `np.exp`, `log`, `sin`, `cos`, `tan`, `sqrt`, `tanh`, `arctan`,
  `power`;
- `y[i]` with constant `i`, unpacking `x, y, z = Y`, and constants (closed-over floats and ints, read once at
  trace time);
- the return value as a list, a tuple or a 1-D array of DAG nodes.

**Bail-outs.** Any of these makes `f` fall back silently to the normal Python call, for the whole solve:
- `bool()` or a comparison on a tracer (a data-dependent branch);
- an attribute or call not on the allowlist, which covers user functions called inside `f` unless they too trace;
- a side effect: any print or I/O, or a write to a global, a closure cell, a container or an attribute;
- a dtype other than float64, or a shape mismatch;
- an exception during the trace.

Side effects are detected by running the trace under a guard that records writes.

**Validation.** For the first 3 RHS calls, both the traced and the real `f` run and their results must be identical
bit for bit. On any mismatch, the solver falls back. Closed-over values that might change between calls are read
by reference, not snapshotted, or else they trigger a bail-out.

**Compilation.** The pages' Content-Security-Policy has no `unsafe-eval` (and wasm compilation would need
`wasm-unsafe-eval`). So the default target is a **register bytecode run by a tight interpreter loop in the
runtime (TypeScript)**: no `new Function`, no codegen. About 20-50 ns per operation, so a 10-operation Lorenz RHS
evaluates in well under 1 µs. A wasm backend can come later if the policy allows it.

**Exactness.** Bit-identical to the untraced path:
- the same operation order;
- IEEE float64 for `+ - * /`;
- `**` and the math functions dispatched to **the same implementations** the interpreter's NumPy scalars use (one
  shared function table), so no second libm.

Tests: the oracle corpus, plus a randomized differential test (generated RHS DAGs, random states; traced and
untraced results must be equal bit for bit).

**Jacobian.** Forward-mode differentiation over the DAG gives the exact $J$ for BDF's Newton matrix. That saves
$n$ RHS calls per Jacobian (a small share: SciPy's runs show 5-225 Jacobians per solve) and improves Newton
convergence. Results then differ from finite-difference Jacobians in the last bits; that's within section 3's
tolerances, but call counts may differ from SciPy's. So it's opt-in until measured.

**Expected speedup, separate from the Adams/BDF change.** Today one RHS call costs about 132 µs, of which:
- about 49 µs is the RHS's Python arithmetic;
- about 19 µs is the bridge;
- about 48 µs is the solver's per-step Python;
- the rest is overhead.

Two stages:
1. **The traced RHS called from the Python solver:** the arithmetic and the bridge go (68 µs → under 1 µs), so
   about **2×** per call. The solver's Python remains.
2. **The solver core (the Nordsieck update, error test, Newton step, LU) in the runtime, over traced DAGs:** the
   whole solve runs without the interpreter, at about 1-3 µs per step. That is **faster than CPython's odeint**,
   which calls a Python RHS from Fortran at about 4 µs per call. It also means a TypeScript port of the stage-1
   Python core, sharing the tests.

**Which course labs it reaches.**
- **Course A:** about 15 notebooks (Labs 1-4, 6, 7, 9, 10 and their variants). They call odeint with small
  arithmetic right-hand sides: the tracer's best case.
- **Course B:** Labs 1 and 4 and the example code.
- **Course B's delay-equation helper (`ddeint.py`) does not benefit.** Its RHS queries an interpolated history
  that it updates on every step: a side effect, so a bail-out. It gets the Adams/BDF speedup only.
- `solve_ivp`, `quad`, `minimize`, `root` and `curve_fit` take the same tracer for free, but no course notebook
  uses them today (checked by grep across courses A, B and C).

**Size.**
- The tracer (Python, in `lib/scipy`): about 300 lines.
- The bytecode compiler and evaluator (TypeScript, in the runtime): about 400-600 lines, about 4-6 KB gzip in the
  core bundle. That is a Core API and runtime change, so it needs a size review and the Core API process.
- Stage 2's solver core in TypeScript: about 800 more lines.
- No wasm change.

**Order.** After the Adams/BDF PR lands and is measured on the spot VM. Stage 1 first (a small, contained change),
then stage 2 only if the course table still shows odeint above #4220's target.
