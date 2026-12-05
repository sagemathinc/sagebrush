# odeint: an Adams/BDF integrator with automatic stiffness switching (spec)

Status: spec for review, **revision 2** (Dec 5, 2026). Issue #4276; speed tracking #4220. Owner: the numeric lead.
Per the coordinator's ruling, no code is written until this spec has been reviewed by one fresh Claude reviewer
and by Codex.

## Revision 2

Revision 2 answers the two HOLDs: the numeric review at ebf9d47a and Codex's review at fdb9a590. Every number in
this revision was re-measured on Dec 5 (section 3.0 lists the inputs; section 6 gives the hosts and clocks).

| review item | what changed | where |
|---|---|---|
| numeric N1: the fallback's criteria and its stiff basis | The fallback gets its own release criteria and a stated basis for its stiff projection. VdP $\mu=1000$ is added. The claim that it beats VODE is explicit and can be checked by fixtures. | 5 |
| numeric N2: the cost of 100,001 output points | Every requested time inside one step is evaluated together, vectorized. That cost is in the projection, and the timing test has a per-output-point budget. | 4.9, 6.3, 8.4 |
| numeric N3: which "Lorenz" ends on BDF | The course system ends on BDF and chaotic Lorenz stays on Adams. Section 6 is relabelled. Chaotic Lorenz over $[0, 1000]$ (284,355 calls) moves to the full tier. | 3.3, 6, 8.3 |
| numeric gaps | LU for every $n$ (a measured cutoff), descending and repeated `t`, a non-finite RHS, and per-solve calls on a delay-equation driver | 4.6, 3.5, 3.6, 6.4 |
| coordinator: path to 2× | A cumulative table of steps, projected ratios and dates for both odeint labs, naming the step that crosses 2× | 6.5 |
| numeric section 10 notes | Dispatch by operand type, warning and errstate parity, the side-effect guard, constants versus `args`, coverage, the 132 µs vs 67-74 µs reconciliation, the output cost, and a differential test for a TypeScript port | 10 |
| Codex 1: pin every row | The literal RHS, `y0`, `t`, `args`, tolerances and `mxstep` of every row, re-measured, with how sensitive the counts are | 3.0, 6.1 |
| Codex 2: the fallback's release criteria | Accuracy, work and method reporting. 2× stays the full solver's upper bound. Wall-time claims need paired end-to-end runs. | 5, 6.3 |
| Codex 3: a calibrated value oracle | References checked by refinement and by Radau at $10^{-13}$, a ceiling for each fixture, a pinned window and statistics grid, analytic convergence checks and stiff-transition checks | 3.1 |
| Codex 4: the error test and the multistep state | The weighted max norm, with a test that a zero-padded system takes the same steps. Nordsieck rescaling, initialization on an order increase, rollback, and interpolation. | 4.3, 4.4 |
| Codex 5: Jacobian reuse and switching | Rules for refresh, refactor and retry; the factor-and-solve path and its cutoff; hysteresis, recovery and history transfer; tests of both switch directions; final BDF only for the course system | 4.5-4.7, 3.3 |
| Codex 6: time controls and failures | Signed steps, `tcrit`, `hmin`, duplicate times, diagnostics, `mxstep=1`, deterministic undefined slots, `tolsf`, `imxer` | 3.4-3.6 |
| Codex 7: the clean-room boundary | The permitted chapters of the LSODE report, the exclusions, a provenance table, and constants that record the experiment that chose them | 2 |
| Codex 8: size and the CI harness | Python placement kept. The size is an estimate, measured by the existing gates. The oracle harness is named. | 7, 8 |

## 1. Why

`scipy.integrate.odeint` with a Python right-hand side (RHS) runs 25-60× slower than CPython on two course B labs
(#4276). The measurements are in section 6. There are two causes:

1. **Far more RHS calls.** Sagebrush's odeint is an explicit Dormand-Prince 5(4) Runge-Kutta pair. SciPy's is
   LSODA, which starts with variable-order Adams and switches to BDF when the problem turns stiff. At odeint's
   default tolerance ($rtol = atol = 1.49012 \times 10^{-8}$), on the course system with $r = 28$ (fixture F1),
   Sagebrush makes **30,764 calls to LSODA's 692 (44×)**. The trajectory settles onto a stable equilibrium by
   $t \approx 7$. From there an explicit method is limited by stability rather than accuracy, and LSODA's BDF
   takes very large steps. Stiff problems (Robertson, Van der Pol with $\mu = 1000$) fail outright today with
   "excess work done".
2. **Each call costs far more than in CPython:** about 50-66 µs of wall time against 3.7 µs (section 6.2). About 37%
   of that is the RHS's own `np.float64` arithmetic (fixed separately by the scalar fast path, #4191 part B). About
   36% is the Runge-Kutta solver's per-stage Python, and about 14% is the bridge.

Cause 1 needs an implicit (BDF) method with a Newton iteration and stiffness detection. No per-call speedup closes
a 44× gap in calls. Cause 2 is not closed by this change. Section 6.3 says how much of it remains.

## 2. Clean room

This implementation is written from published method descriptions and from **black-box** SciPy behaviour only.
Reviewers: please hold the implementation, its tests and its review to this section.

**Not read, in research, implementation or review:**
- ODEPACK's, LSODA's or LSODE's Fortran;
- SciPy's `_odepack` wrapper and SciPy's Python sources for `odeint`, `ode`/`vode` and `solve_ivp` (`_ivp/bdf.py`,
  `_ivp/lsoda.py`, `_ivp/radau.py`);
- any port or translation (for example Julia, Octave, Boost, R or a C translation);
- any listing, source-linked snippet or generated artifact derived from those (f2c output, decompiled or
  disassembled code, a model's reproduction of the code).

Sage, R, Octave and Magma sources are not read either.

**Permitted sources.** Each is cited in the code where it is used.
- K. Radhakrishnan and A. C. Hindmarsh, *Description and Use of LSODE, the Livermore Solver for Ordinary
  Differential Equations*, LLNL Report UCRL-ID-113855 / NASA RP-1327, 1993. **Only chapter 1 (Introduction) and
  chapter 2 (Description and Implementation of Methods, §2.1-2.9, pp. 1-40):** linear multistep methods; corrector
  iteration (functional and Newton-Raphson, §2.2.1-2.2.2); matrix formulation; Nordsieck's history matrix; the
  local truncation error estimate; the corrector convergence test; step size and order selection; interpolation
  at output stations; the starting procedure.
  **Excluded:** chapter 3 (Description of Code, including §3.4's initial step, switching, excess-accuracy,
  numerical Jacobian and Jacobian-update descriptions), chapter 4 (Code Usage), chapter 5 (Example Problem and its
  coding), chapter 6 (Code Availability), and any appendix or listing. They describe the code, not the methods.
- A. C. Hindmarsh, "ODEPACK, a systematized collection of ODE solvers", in *Scientific Computing*, R. S. Stepleman
  et al. (eds.), North-Holland, 1983, pp. 55-64. Only the paper's description of the solver family's structure.
- L. R. Petzold, "Automatic selection of methods for solving stiff and nonstiff systems of ordinary differential
  equations", *SIAM J. Sci. Stat. Comput.* 4 (1983) 136-148. The stiffness detection and the switching criteria.
- E. Hairer and G. Wanner, *Solving Ordinary Differential Equations II*, 2nd ed., Springer 1996, Ch. III.5-III.7
  (BDF, variable step and order, Newton iteration) and IV.2 (stiffness). E. Hairer, S. P. Nørsett and G. Wanner,
  *Solving ODEs I*, 2nd ed., II.4 (the starting step) and III.1-III.5 (Adams methods, Nordsieck form).
- J. E. Dennis and R. B. Schnabel, *Numerical Methods for Unconstrained Optimization and Nonlinear Equations*,
  1983, §5.4: the forward-difference Jacobian increment.
- SciPy's **published documentation** of `odeint` (docs.scipy.org): the parameters, the `full_output` keys, and the
  error control "max-norm of (e / ewt) <= 1, … ewt = rtol * abs(y) + atol".
- **Black-box SciPy 1.18.1**: running `odeint` (with `full_output`), `ode`/`vode` and `solve_ivp`, observing their
  outputs, `full_output` info, warnings and call counts through a counting RHS. Oracle: SciPy 1.18.1 with
  NumPy 2.5.5 under CPython 3.14.4, run with `-I`.

**Provenance.** Every equation, coefficient, threshold and fixture in the code has a source of one of these kinds.
The code records it in a comment, and the PR description carries this table filled in:

| item | provenance |
|---|---|
| Adams-Moulton and BDF coefficient vectors $l$, error constants | derived from the formulas of LSODE report §2.1, §2.4 and Hairer-Nørsett-Wanner III.5. The derivation, or the script that computes them exactly with `fractions.Fraction`, is committed. No coefficient table is copied. |
| Nordsieck prediction, rescaling, order change, interpolation | LSODE report §2.4, §2.7, §2.8 |
| local error estimate | LSODE report §2.5, with SciPy's documented max norm in place of the report's RMS norm (4.3) |
| corrector convergence test | LSODE report §2.6 |
| step and order selection formulas | LSODE report §2.7. Safety factors and ratio limits are tuned constants (below). |
| starting step | LSODE report §2.9 and Hairer-Nørsett-Wanner II.4 |
| switching criteria | Petzold 1983. Ratios and hysteresis are tuned constants. |
| FD Jacobian increment | Dennis-Schnabel §5.4 |
| excess-accuracy test and `tolsf` | black box only (section 3.6) |
| failure messages, partial results, `full_output` layout | black box only (section 3.6) |
| fixtures and reference values | section 3.0, generated by `scripts/gen-odeint-refs.py` (8.2) |

**Tuned constants.** Every constant chosen by tuning, such as switch ratios, hysteresis, Jacobian age, the refactor
threshold, step-ratio bounds, safety factors and failure counts, records next to it **the black-box experiment
that chose it**: the script, the fixture, the SciPy quantity it was matched against (for example `mused`/`tsw`,
`nje`/`nst`) and the values tried. A constant without such a record, or taken from memory of any implementation,
fails review. This lets a reviewer tell derived values from remembered ODEPACK values, which matters because the
implementer works from a model that may have seen ODEPACK.

## 3. Target: what "matches SciPy" means here

LSODA's exact step-size, order and switching heuristics are not fully specified in the papers, so the results will
agree **to tolerance, not bit for bit**.

### 3.0 Pinned fixtures

Every row in sections 3, 5 and 6 uses one of these fixtures, with odeint's defaults unless stated: `rtol` and `atol`
`None` (that is, $1.49012\times10^{-8}$), `mxstep=0` (that is, 500 steps per output interval), `h0=hmax=hmin=0`, and
`tfirst=False`. The RHS is written exactly as shown (with `import math`, `import numpy as np`). Counts depend on the
literal expression: on F4, `3e7 * b ** 2` in place of `3e7 * b * b` gives 1,144 calls instead of 1,072.

| id | RHS (`func(Y, t, *args)`) | `y0` | `t` | `args` |
|---|---|---|---|---|
| F1 | course system: `x, y, z = Y; return [s * (y - x), x * (r - y) - x * z, x * y - b * z]` | `[1.0, 1.0, 1.0]` | `np.linspace(0, 1000, 100001)` | `(10.0, 28.0, 8 / 3)` |
| F2 | course system | as F1 | as F1 | `(10.0, 10.0, 8 / 3)` |
| F3 | course system: the #4276 repro, `for r in [10, 23, 24, 25]` (ints, as written there) | as F1 | as F1 | `(10.0, r, 8 / 3)` |
| F4 | Robertson: `a, b, c = Y; return [-0.04 * a + 1e4 * b * c, 0.04 * a - 1e4 * b * c - 3e7 * b * b, 3e7 * b * b]` | `[1.0, 0.0, 0.0]` | `np.concatenate([[0.0], np.logspace(-6, 5, 200)])` | `()` |
| F5 | Van der Pol: `return [Y[1], mu * ((1 - Y[0] ** 2) * Y[1]) - Y[0]]` | `[2.0, 0.0]` | `np.linspace(0, 3000, 3001)` | `(1000.0,)` |
| F6 | Van der Pol | `[2.0, 0.0]` | `np.linspace(0, 20, 2001)` | `(1.0,)` |
| F7 | chaotic Lorenz: `x, y, z = Y; return [s * (y - x), x * (r - z) - y, x * y - b * z]` | `[1.0, 1.0, 1.0]` | `np.linspace(0, 15, 1501)` | `(10.0, 28.0, 8 / 3)` |
| F8 | chaotic Lorenz (full tier) | as F7 | `np.linspace(0, 1000, 100001)` | as F7 |
| F9 | decay: `return [-Y[0]]` | `[1.0]` | `np.linspace(0, 10, 101)` | `()` |
| F10 | decay padded: `return [-Y[0]] + [0.0] * 99` | `[1.0] + [0.0] * 99` | as F9 | `()` |
| F11 | stiffness turning on: `return [-(10.0 ** t) * (Y[0] - math.cos(t)) - math.sin(t)]` | `[1.0]` | `np.linspace(0, 6, 60001)` | `()` |
| F12 | stiffness turning off: as F11 with `10.0 ** (6 - t)` | `[1.0]` | as F11 | `()` |
| F13 | a stiff bump: as F11 with `1.0 + 1e6 * math.exp(-((t - 3.0) / 0.5) ** 8)` | `[1.0]` | as F11 | `()` |
| F14 | Prothero-Robinson: `return [-1e4 * (Y[0] - math.cos(t)) - math.sin(t)]` | `[1.0]` | `np.linspace(0, 10, 101)` | `()` |
| F15 | harmonic oscillator: `return [Y[1], -Y[0]]` | `[0.0, 1.0]` | `np.linspace(0, 20, 201)` | `()` |
| F16 | delay-equation driver (6.4): Mackey-Glass by the method of steps, one `odeint(rhs, y, [a, b], full_output=True)` per step of 1.0 or 0.1 over $[0, 300]$. The RHS reads $y(t-17)$ by `np.interp` from a history that grows after each solve. | `[1.2]` | | |
| F17 | short solve: `odeint(lambda Y, t: [-Y[0]], [1.0], [0.0, 0.1])`, 2,000 times | | | |

F11-F13 have the exact solution $\cos t$, and F9 and F15 have exact solutions too. The time-control and failure
fixtures are listed with their pinned outputs in sections 3.5 and 3.6. The probe scripts (oracle only) are
committed with the PR under `bench/odeint/` and are named in each table.

**Sensitivity, and why the reviews' Robertson counts differed.** On F4's grid, returning an `np.array` or splitting
the RHS into temporaries gives the same counts. `b ** 2` does not. On `np.linspace(0, 1e5, 201)`, the `b ** 2`
literal gives 1,013 / 554 / 75, which is the numeric review's row. The `b * b` literal on the same grid gives
1,087 / 557 / 85. Codex's 1,036 / 544 / 81 and 1,023 / 523 / 79 were not reproduced by any of 16 grid-and-literal
variants. They may come from NumPy 2.5.1 (CI's) versus 2.5.5 (the oracle's), which is unverified. That is one
reason the work bounds are checked against **live** SciPy counts in CI (8.1), not against these tables. On F5, 1,001
and 3,001 points give the same 4,320 calls. With 301 points, SciPy stops with "excess work", because $mxstep = 500$
applies per output interval.

### 3.1 Values

**References.** For each fixture, the reference is SciPy `odeint` at `rtol = atol = 1e-13`, `mxstep = 10**7`, on
the fixture's grid. It is accepted only if two checks agree with it: `solve_ivp(method="Radau")` at
`rtol = atol = 1e-13` (an independent method, so the reference does not share LSODA's error pattern), and odeint at
`1e-12` (refinement). Measured:

| fixture | reference vs Radau $10^{-13}$ | reference vs odeint $10^{-12}$ | default-tolerance SciPy error (max abs, where) | **ceiling for Sagebrush** |
|---|---|---|---|---|
| F1 | 1.0e-11 | 1.0e-10 | 1.44e-6 ($t=0.35$, $z$) | **2e-5** |
| F2 | 1.9e-12 | 3.7e-11 | 5.28e-7 ($t=1.7$, $z$) | **6e-6** |
| F4 | 7.0e-12 | 4.1e-11 | 9.41e-8 ($t=793$, $c$) | **1e-6** |
| F5 | 1.9e-7 | 6.4e-7 | 4.43e-3 ($t=807$, at a fast transition) | **5e-2** |
| F6 | 8.3e-12 | 5.2e-11 | 1.00e-6 ($t=19.57$) | **1e-5** |
| F7, window $t \le 10$ | 1.8e-8 (to $t = 15$) | 9.0e-8 | 9.25e-5 | **1e-3** |
| F9 | 4.0e-13 | 3.1e-12 | 2.83e-8 | **3e-7** |

Each ceiling is about 10× SciPy's own default-tolerance error, rounded up, and at least 100× the reference's own
uncertainty. The test passes when $\max |y_{sb} - y_{ref}| \le$ ceiling, componentwise over the whole grid (F7: the
outputs with $t \le 10$). Revision 1's single rule with $K = 100$ allowed an error of 1.09 at $t = 14.08$ on F7, where
SciPy's own error is $1.09\times10^{-2}$. That rule is replaced.

**Chaotic Lorenz.**
- The value comparison window is fixed at F7's outputs with $t \le 10$. There, SciPy's default-tolerance error grows
  from $6.9\times10^{-6}$ ($t \le 5$) to $9.2\times10^{-5}$. By $t = 14.08$ it is $1.1\times10^{-2}$.
- Statistics (F8, full tier): the mean and the population variance (`np.var`, ddof 0) of $z$ over F8's outputs with
  $t \ge 100$ (90,001 points). Six SciPy runs (tolerances $10^{-4}$ to $10^{-10}$, three starting points) give a mean
  of 23.558 (spread 0.13%) and a variance of 74.21 (spread 0.68%). The bound is **within 2%** of those values.

**Analytic convergence.** F9 ($e^{-t}$), F15 ($\sin$, $\cos$), F14 and F11 ($\cos t$; F11 on
`np.linspace(0, 6, 601)` here) are run at $tol = rtol = atol \in \{10^{-4}, 10^{-6}, 1.49012\times10^{-8}, 10^{-10}\}$.
1. The max error against the exact solution must be ≤ 10× SciPy's at each tolerance. SciPy's error/tol ratios are
   1.6-2.0 on F9, 19-31 on F15, 0.7-2.0 on F14 and 1.3-12 on F11.
2. The least-squares slope of $\log_{10}$(max error) against $\log_{10} tol$ must lie in **[0.75, 1.25]**. SciPy's
   slopes are 0.98, 1.00, 1.07 and 0.88.

**Stiff transitions** (exact solution $\cos t$, default tolerance, 60,001 points). Values must be within 10× SciPy's
error: 3.4e-8 on F11, 1.6e-7 on F12, 1.0e-6 on F13. Switching is in 3.3.

### 3.2 Work

**Full solver (stage 1 + 2): an upper bound of 2×.** On every pinned fixture (F1-F15; F8 on the full tier),
Sagebrush's RHS call count must be ≤ 2× SciPy's `nfe`, and its steps ≤ 2× SciPy's `nst`. `nje` must be ≤ 3× SciPy's
plus 2. The counts are compared against live SciPy in CI (8.1). Section 6.1 records them. The stage-1 fallback has
its own bounds (section 5).

**The error norm** (Codex 4): F9 and F10 must take **identical** call and step counts, as SciPy's do (143 / 69 on
both). Today's RMS norm gives 278 against 188.

**Short solves** (F16, F17): per-solve calls ≤ 2× SciPy's. Section 6.4 has the counts and the per-solve time budget.

### 3.3 Switching

The method actually used is observed through `mused` and `tsw` at the outputs, and **inside** steps through a private
hook (`scipy.integrate._odeint_stats()`, 8.1). The hook returns the list of transitions `(t, from, to)`, accepted
and rejected steps, Jacobian refreshes, refactorizations and the factor path used. It is not in the Core API surface.

| fixture | SciPy (black box) | required of Sagebrush |
|---|---|---|
| F1, F2, F3 (**the course system**) | Adams, then BDF from $t_{sw} = 6.849$ (F1), 8.981 (F2), 7.212 ($r = 25$); 1 switch | **must end on BDF**, with 1-3 transitions |
| F7, F8 (**chaotic Lorenz**) | Adams throughout: `mused` all 1 over $t \le 15$ and over $[0, 1000]$ | **must stay on Adams** (no transition) |
| F6 | Adams throughout | Adams throughout |
| F4 | Adams, then BDF from $t_{sw} = 0.00552$ | switch to BDF before $t = 0.1$ and finish on BDF |
| F5 | BDF at every output. Internally there are 7 transitions on a 300,001-point grid: A→B at 0.0047, then B→A→B at $t \approx 807.08 \to 807.11$, $1614.28 \to 1614.31$ and $2421.48 \to 2421.51$ (the relaxation jumps). | BDF at ≥ 99% of the 3,001 outputs; at most 10 internal transitions |
| F11 | one A→B, at $t = 2.754$ (1.49-3.12 across tolerances $10^{-4}$-$10^{-10}$) | exactly one A→B, at $t \in [1, 4]$ |
| F12 | A→B before the first output ($10^{-4}$), then B→A at $t = 5.22$ | **both directions**: A→B before $t = 0.01$, B→A at $t \in [4, 6]$, ending on Adams |
| F13 | 6 transitions between $t = 2.367$ and $4.123$ (SciPy itself oscillates at the stiffness boundary) | BDF used inside $[2.5, 3.5]$, Adams at the end, at most 6 + 3 = 9 transitions |

The internal counts come from the hook, so both directions are tested even where every output shows one method.
No oscillation means at most SciPy's count + 3 transitions on each case.

### 3.4 `full_output` fields

- **Returned with LSODA's meaning** (from SciPy's documentation and the black box): `hu`, `tcur`, `tolsf`, `tsw`,
  `nst`, `nfe`, `nje`, `nqu`, `mused`, `message`, and now **`imxer`**: "index of the component of largest magnitude
  in the weighted local error vector (e / ewt) on an error return, -1 otherwise", 0-based. `imxer` doesn't depend
  on work arrays.
  - SciPy returned −1 on every return in the probes, including excess work and excess accuracy. Sagebrush sets it
    only on its repeated-error-test and repeated-convergence-failure returns (3.6), which no SciPy probe reached.
  - A single-time `t` gives `imxer = 0`, as SciPy's does.
- **Snapshots.** Each output slot records the step that produced the output: `hu` (signed: negative when
  integrating backwards, as SciPy's), `tcur`, the cumulative `nst`/`nfe`/`nje`, `nqu`, `mused`, `tsw` (the time of
  the last switch, $t_0$ if none, as SciPy's) and `tolsf` (0 unless excess accuracy). `nfe` counts every RHS call,
  including the $n$ calls of each finite-difference Jacobian. SciPy's counted calls equal its `nfe` on every row.
  - Repeated times give repeated snapshots.
- **Refused by name:** `lenrw` and `leniw`. They describe LSODA's Fortran work arrays, which this implementation
  doesn't have. (SciPy returns 36/21 for $n = 1$ and 52/22 for $n = 2$.) Asking for them raises a `KeyError` that
  says why. As today, a refusal never silently drops a field.
- **Still refused:** `Dfun` (a user Jacobian), `ml` and `mu` (banded Jacobians), `ixpr` and `mxhnil`, as now.
  `Dfun` can follow in a separate change; the finite-difference Jacobian covers the course labs.
- **Now accepted:** `mxordn` and `mxords`, which bound the Adams and BDF orders (defaults 12 and 5, as SciPy's).

### 3.5 Time controls

All of these are pinned against the black box by `bench/odeint/o_edge*.py`. "SciPy" means 1.18.1's observed
behaviour.

- **Direction and signed steps.** `t` may decrease. The step carries the direction's sign: `hu` is negative backwards.
  - `h0` is signed. With $y' = 1$, $y(2) = 2$, `t = [2.0, 1.5, 1.0, 0.0]` and `h0=-0.25`, SciPy succeeds
    (`hu[0] = -0.25`). With `h0=0` it also succeeds.
  - An `h0` whose sign is opposite to the direction (descending `t` with `h0=+0.25`, or ascending `t` with
    `h0=-0.25`) is SciPy's "Illegal input detected (internal error)." failure (3.6). Today Sagebrush raises
    `ValueError` for any negative `h0`. That changes.
- **Repeated times** are allowed: `t = [0, 1, 1, 2, 2, 2, 3]` gives repeated rows and repeated snapshots, as SciPy's.
  A repeated **first** time gives a row equal to `y0` and an undefined snapshot in SciPy (garbage `nst`/`mused`).
  Sagebrush defines it as `hu = 0`, `tcur` $= t_0$, `tsw` $= t_0$, `tolsf = 0`, and counts, `nqu` and `mused` all 0.
- **Non-monotone `t`** (`[0, 2, 1, 3]`) is refused with SciPy's `ValueError` text, unchanged. It is the only
  refusal.
- **A single time** (`t = [0]`) gives the row `y0`, `message` "Nothing was done; the integration time was 0.", empty
  info arrays and `imxer` 0, as SciPy's.
- **Overshoot past output times.** As in LSODA's normal mode, steps pass output times and the outputs are
  interpolated (4.4).
  - **Deliberate difference:** Sagebrush treats the last time `t[-1]` as a critical time and never evaluates `func`
    beyond it, as today.
  - SciPy overshoots. With `t` ending at 1.5 and a RHS that is NaN beyond 1.5, SciPy returns NaN in the last row,
    and with $y' = 1$ descending it evaluates `func` at $t = -2498.5$. Sagebrush returns finite values.
  - Only the last step and its snapshot (`tcur`, `hu`) differ; counts move by a few calls.
- **`tcrit`.** Sagebrush never steps past any `tcrit` value lying ahead in the direction of integration. It stops
  exactly on it (`tcur` = tcrit) and continues. Values behind $t_0$ or beyond `t[-1]` are ignored.
  - SciPy honours a `tcrit` value only when it coincides with an output time. With `t = [0, 1, 1.5, 2]` and
    `tcrit=[1.5]`, `tcur` = 1.5 and no evaluation beyond it. With `t = [0, 1.2, 1.6]` and `tcrit=[1.5]`, SciPy
    steps past 1.5.
  - Some multi-value layouts fail in SciPy with "Illegal input": `t = [0, 1, 2]` with `tcrit=[1.0, 1.5]` or
    `[1.5, 1.7]`, and `t = [0, 2]` with `tcrit=[1.0, 1.5]`.
  - **Deliberate difference:** Sagebrush honours every `tcrit` and never fails on a layout. This is the documented
    meaning ("critical points where integration care should be taken") and today's Sagebrush behaviour.
  - The tests pin the coinciding layouts against SciPy. For the others they check that no evaluation passes
    `tcrit`, and that values agree with the reference.
- **`hmax`** bounds $|h|$: with `hmax=0.01` SciPy's `hu` is 0.01. Sagebrush does the same.
- **`hmin`** is accepted and validated (≥ 0) but has **no effect on the steps**. In SciPy, `hmin` = 0.001, 0.5 or 5.0
  on F9-like decay, and 0.1 or 1.0 on F14, give counts and outputs identical to `hmin=0`. Steps of 0.07-0.3 were
  taken with `hmin=5.0`. A Sagebrush that enforced `hmin` would fail where SciPy succeeds. The docstring says so.
- **`mxstep`** counts the steps taken since the previous output time. The default 0 means 500, as SciPy's.

### 3.6 Errors and failure outputs

On every failure, Sagebrush follows SciPy's observed shape: an `ODEintWarning`, `message` in `full_output`, and a
partial result. Today it raises `RuntimeError` instead. That changes, and `test/scipy-integrate.test.ts`'s "failures
are errors" test is rewritten (8.1).

- **The failing output's row** is `y` at the last accepted step (`tcur`), not at the requested time, as SciPy's.
  With `mxstep=1` on F9-like decay over `np.linspace(0, 10, 6)`, row 1 is $y(1.73\times10^{-4})$. With
  $y' = y^2$, $y(0) = 1$, row 3 is $1.47\times10^{10}$ at $t = 0.9999998$.
- **Undefined output slots are deterministic.** SciPy leaves later rows and later info slots uninitialized: they
  differ between two identical runs, and the probes show $10^{-310}$-scale floats and values such as
  $-2.1\times10^{9}$ in `nje`. Sagebrush fills them:
  - rows and the float info fields (`hu`, `tcur`, `tolsf`, `tsw`) with NaN;
  - the integer fields (`nst`, `nfe`, `nje`, `nqu`, `mused`) with 0.
  The tests compare only defined slots with SciPy, and check the fill.

| case (pinned probe) | SciPy's `message` (and warning) | partial result |
|---|---|---|
| `mxstep=1`, decay | "Excess work done on this call (perhaps wrong Dfun type)." + `ODEintWarning` "… Run with full_output = 1 to get quantitative information." | row 1 at `tcur` $= 1.73\times10^{-4}$, `nst` 1, `nfe` 3 |
| blow-up $y' = y^2$ to $t = 2$ | the same excess-work message | row 3 at $t = 0.9999998$ |
| NaN from the RHS for $t \ge 0.5$ (1 component) | **"Integration successful."**, no warning | NaN rows from the first output after 0.5. SciPy switched to BDF. |
| NaN in 1 of 2 components | "Integration successful." | the other component stays accurate (0.3678794 at $t = 1$) |
| `inf` from the RHS for $t \ge 0.5$ | "Illegal input detected (internal error)." + warning | the row at the last good step, $y = 0.60661$ |
| `rtol = atol = 1e-20` (excess accuracy at the start) | "Illegal input detected (internal error)." | row = `y0`; `tolsf[0]` = 2,220,446.05 |
| excess accuracy reached mid-run ($y' = y$, `rtol=0`, `atol=1e-10`, `t = 0, 5, …, 40`) | "Excess accuracy requested (tolerances too small)." | row 2 at $t = 8.443$; `tolsf` = 2.062 |
| `rtol = atol = 0`; or `atol = 0` with `y0 = 0` (a zero weight) | "Illegal input detected (internal error)." | row = `y0` |
| `h0` of the wrong sign (3.5) | "Illegal input detected (internal error)." | row = `y0` |
| the RHS raises | the exception propagates unchanged | |
| the RHS returns the wrong length | `RuntimeError`: "The size of the array returned by func (2) does not match the size of y0 (1)." | |

- **NaN and inf.** The weighted max norm (4.3) **skips NaN components**. That reproduces SciPy's NaN rows with
  "Integration successful.", and it must be explicit, because Python's `max` with NaN depends on argument order.
  An `inf` in `f` or in the predicted `y` stops the integration with the "Illegal input" message, as in SciPy's
  `inf` probe.
- **Excess accuracy** (black box, six probes, provenance `o_edge2.py`/`o_edge3.py`): the integration stops when
  $100\,\varepsilon\,\max_i |y_i|/w_i > 1$, with $\varepsilon = 2^{-52}$. It reports
  $tolsf = 200\,\varepsilon\,\max_i |y_i|/w_i$.
  - At the first step the message is "Illegal input …". Later it is "Excess accuracy …".
  - The probes: `rtol` = 2e-14 (`atol` 0) fails with `tolsf` 2.22, while 4e-14 succeeds. With `y0 = [1, 4]` and
    `rtol = atol = 1e-20`, `tolsf` is 3,552,713.68, which is the max norm (an RMS norm would give 2.96e6).
- **Repeated error-test failures and repeated convergence failures.** SciPy produced neither in any probe, including a
  chattering RHS, a stiff square wave and `hmin` up to 1e-6. Since `hmin` has no effect, SciPy shrinks $h$ until
  `mxstep` stops it.
  - Sagebrush reaches these returns only when $|h|$ falls below $10 \cdot \mathrm{ulp}(t)$ (today's floor), or after
    10 consecutive corrector failures on one step (4.5).
  - Their texts are Sagebrush's own: "Repeated error test failures (step size below the floor)." and "Repeated
    convergence failures." They set `imxer`. **No SciPy text is pinned for them** (see section 3.4's `imxer` note).

## 4. Design

### 4.1 Placement

`lib/scipy/integrate.py`, in Python, replacing `odeint`'s Dormand-Prince body (about 180 lines). The shared
Runge-Kutta helpers stay, because `solve_ivp` uses them. `solve_ivp`'s `"LSODA"` and `"BDF"` methods can use the same
core later, but that's not in this change. Python, not the Rust engine, because the cost is dominated by calling the
user's Python RHS:
- a Rust core would still cross into Python once per RHS call, and per step for the Jacobian;
- the per-step linear algebra is small (the course systems have 1-5 equations).

If a later profile shows the per-step Python dominating once call counts match, the Nordsieck update and the solve
can move into the runtime (section 10, stage 2) behind the same Python driver. That would be a separate PR with its
own size review.

### 4.2 State

The Nordsieck array $z$, $(q_{max}+1)$ rows of $n$ floats, $z_j = h^j y^{(j)}/j!$, is held as lists of floats (the
same convention as today's solver), to avoid creating 0-d arrays on every step. Alongside it are $h$, $q$, the method
(Adams or BDF), the last correction vector $e_n$, and the Jacobian and its factorization.

### 4.3 The error test

- **Norm:** the weighted **max** norm $\|v\| = \max_i |v_i|/w_i$, with $w_i = rtol_i |y_i| + atol_i$ computed from
  the last accepted $y$. This is SciPy's documented error control, and LSODA's observed behaviour: the `tolsf` probe
  above, and F9/F10 taking the same counts.
- NaN components are skipped (3.6).
- The local error estimate is the error constant of the current method and order times $e_n$ (LSODE §2.5), in this
  norm.
- **The test:** F9 and F10 must take identical steps (3.2). Any alternative norm would need a documented reason and
  would fail this test, so none is planned.

### 4.4 Nordsieck mechanics

- **Prediction:** $z \leftarrow z P$, with $P$ the Pascal (binomial) matrix (LSODE §2.4). It is computed into a
  **working copy**. The accepted $z$ is kept until the step is accepted.
- **Correction:** $z_j \leftarrow z^{pred}_j + l_j\, e$, with $l$ the method's coefficient vector at order $q$
  (provenance: section 2).
- **Rescaling** after any change of $h$: $z_j \leftarrow r^j z_j$, $r = h_{new}/h_{old}$, $j = 1 \ldots q$. The
  powers are formed by repeated multiplication.
- **Order increase** $q \to q+1$: the new row $z_{q+1}$ is initialized from the accepted correction vector $e_n$,
  scaled so that it estimates $h^{q+1} y^{(q+1)}/(q+1)!$, as derived from LSODE §2.7. The derivation is written in
  the code. An increase is considered only after $q+1$ steps at the current order.
  - Test: $y' = 1 + 2t + 3t^2 + 4t^3$, whose solution $t + t^2 + t^3 + t^4$ is reproduced exactly once $q \ge 4$.
    After the hook shows the order reached 4, outputs must agree with it to $10^{-12}$ relative. A wrongly
    initialized new row shows up there.
- **Order decrease:** drop the last row.
- **Rollback on a rejected step** (an error-test or corrector failure): discard the working copy and restore the
  accepted $z$ **bit for bit**, from the saved copy, not by an inverse Pascal multiplication, which isn't exact in
  floating point. Then rescale for the new $h$. Test: a hook checksum of $z$ after each rejection equals the checksum
  of the last accepted $z$ (F13 and F5 have rejections).
- **Interpolation:** each output time in $(t_n - h_n, t_n]$ (direction-aware) is evaluated from the **accepted**
  $z$ at $t_n$, with that step's $h_n$ and $q_n$, before any rescaling or order change for the next step:
  $y(t) = \sum_{j \le q_n} z_j s^j$, $s = (t - t_n)/h_n$. An output time equal to $t_n$ takes $z_0$ exactly.

### 4.5 BDF, Newton, and the Jacobian

- **Adams (non-stiff):** Adams-Moulton orders 1 to `mxordn` (12) in Nordsieck form, with functional (fixed-point)
  iteration and the convergence test of LSODE §2.6.
- **BDF (stiff):** orders 1 to `mxords` (5), with a modified Newton iteration on $M = I - \gamma J$, where
  $\gamma = h\, l_0$.
- **Jacobian $J$:** forward differences, one RHS call per column, with the increment
  $\delta_j = \sqrt{\varepsilon}\, \max(|y_j|, w_j)$ (Dennis-Schnabel §5.4).
- **Refresh $J$** when:
  1. entering BDF (at a switch);
  2. a corrector failure occurred with a $J$ computed at an earlier step;
  3. $J$ is older than $N_J$ accepted steps.
  Never only because $h$ changed. $N_J$ is tuned against SciPy's `nje`/`nst`: F4 85/567, F5 225/2,334,
  F1 6/338 with 12 BDF steps.
- **Refactor $M$** (without a new $J$) when $J$ was refreshed, after any failure-driven reduction of $h$, or when
  $|\gamma/\gamma_M - 1| > c_\gamma$, where $\gamma_M$ is the $\gamma$ of the current factorization. $c_\gamma$ is
  tuned.
- **Newton iteration:** at most 3 iterations. The convergence-rate estimate and test are those of LSODE §2.6, in the
  max norm. The iteration counts as diverging when the rate exceeds 2.
- **Retry after a corrector failure:**
  1. if $J$ is stale, refresh $J$, refactor and retry at the same $h$;
  2. otherwise $h \leftarrow h/4$, refactor and retry;
  3. after 10 consecutive failures on one step, stop with "Repeated convergence failures." (3.6).
  A singular $M$ (a zero pivot, or `LinAlgError`) counts as a corrector failure. Adams's functional-iteration
  failures retry at $h/4$ and count as stiffness evidence (4.7).
- **Error-test failure:** restore $z$ (4.4), reduce $h$ by the §2.7 formula. After 3 failures on one step, drop to
  order 1 and refresh $z_1 = h f(t, y)$.
- The constants $N_J$, $c_\gamma$, 3, 1/4, 10 and 3 are tuned constants under section 2's rule.

### 4.6 The factor-and-solve path, by size

Sagebrush has no `scipy.linalg` and no `lu_factor`: only `np.linalg.solve` and `np.linalg.inv` (TypeScript or
engine/nd). Measured per call in Sagebrush (wall, µs, `bench/odeint/lu_bench.py`, master-now 5147cb7a):

| $n$ | Python-list LU factor | its solve | `np.linalg.inv` | `inv @ r` | `np.linalg.solve` |
|---|---|---|---|---|---|
| 3 | 11 | 3 | 21 | 8 | 23 |
| 5 | 17 | 3 | 19-20 | 8 | 21-22 |
| 8 | 45 | 6.5 | 21 | 9 | 26 |
| 10 | 63 | 8.5 | 25 | 10 | 28 |
| 15 | 194-226 | 35-37 | 65-70 | 32-35 | 46-54 |
| 20 | 264 | 29-32 | 56 | 16-19 | 47 |
| 50 | 2,345 | 154 | 118-120 | 29-30 | 91 |

- **$n \le 8$:** a dense LU with partial pivoting on Python lists, factored at each refactor and solved once per
  Newton iteration.
- **$n \ge 9$:** `np.linalg.inv(M)` at each refactor, then one native matrix-vector product per Newton iteration.
  Rounding in the inverse changes only the Newton iteration's convergence rate, not the converged value, because the
  residual uses the true $f$. Per refactor, the inverse also wins from $n = 10$ once the factorization serves more
  than about 27 solves, and from $n = 15$ outright.
- `np.linalg.solve` per iteration, which refactors every time, is never the best path.
- **Tests on both sides of the cutoff:** a linear stiff system $y' = A y$ with $A = -Q\,\mathrm{diag}(\lambda)\,Q^T$
  ($\lambda$ from 1 to $10^4$, $Q$ a fixed orthogonal matrix, so the exact solution is known), at $n = 8$ and $n = 9$,
  and at $n = 20$ and $n = 50$. Values are checked against the exact solution, and the hook reports the path used.

### 4.7 Switching (Petzold 1983)

- **Adams to BDF:** when Adams's step is limited by stability rather than accuracy. This is estimated from the
  functional iteration's convergence rate and a Lipschitz estimate $\|J\|$, and requires the step BDF's error
  estimate would allow to exceed the current Adams step by a ratio $\rho_{AB}$.
- **BDF to Adams:** when Adams's accuracy-limited step, bounded by its stability limit from $\|J\|$ (available on
  BDF), exceeds the BDF step by a ratio $\rho_{BA}$.
- **Hysteresis:** a switch requires at least $N_{hyst}$ accepted steps since the last switch.
- **Recovery:** after any failure-driven reduction of $h$, no switch test runs until $N_{hyst}$ accepted steps have
  passed, so a transient doesn't trigger a switch.
- **History transfer:** the Nordsieck array is the interpolating polynomial, so it is independent of the method and
  is kept: $y$, the scaled derivatives and $h$.
  - The order is clamped to the new method's maximum (BDF 5: rows above 5 are dropped).
  - $l$ and the error constants are reset, and the order-increase counter restarts.
  - Entering BDF refreshes $J$ and factors $M$. Entering Adams drops the factorization.
  - `tsw` is the time of the first step taken with the new method.
- $\rho_{AB}$, $\rho_{BA}$ and $N_{hyst}$ are tuned against SciPy's `mused`/`tsw` and the section 3.3 fixtures (F1,
  F4, F5 dense, F11-F13), under section 2's rule.

### 4.8 Errors and time controls

As in sections 3.5 and 3.6. The step's sign comes from the direction. Every `tcrit` value ahead, and `t[-1]`, clip
the step.

### 4.9 Output

This answers numeric N2: 100,001 output points dominate a per-point Python loop.
- After each accepted step, the solver finds the range of output indices in $(t_n - h_n, t_n]$ by `bisect` on the
  Python list of times.
- **A batch of more than about 8 points** (the cutoff to be tuned with `bench/odeint/out_bench.py`) is evaluated
  **together, vectorized**. Per component, it computes $s$ = (`T[i0:i1]` $- t_n)/h_n$ as one array and runs a 1-D
  Horner over $j$, writing into a row slice of a preallocated $(n, m)$ float64 array.
- **Smaller batches** use scalar Horner into a buffer that is scattered into the array once at the end.
- The result is the C-contiguous transpose. With `full_output`, the info arrays are filled per batch by slice
  assignment, not per point.

Measured on the course system's step layout (326 short Adams steps of about 2 points each, then 12 BDF steps of about
8,300; degree 5; $n = 3$; wall):

| design | Sagebrush (master-now) | CPython |
|---|---|---|
| per point in Python, rows into a list, then `np.array` | 6.6 s (66 µs per point) | 0.46 s |
| per step, 2-D broadcast Horner | 0.115-0.132 s | 0.016 s |
| **per step, 1-D Horner per component, short batches buffered (chosen)** | **0.080-0.087 s (0.8-0.9 µs per point)** | 0.006 s |
| of which `bisect` bookkeeping | 0.013 s | <0.001 s |

**Budget: 2 µs per output point** (Sagebrush wall time on the development host), tested in 8.4.

### 4.10 Bridge

`_wrap_fun`'s ndarray-in, list-out conversion stays. For one-dimensional problems, the scalar fast path (#4191 B)
makes the RHS's arithmetic cheap.

## 5. Fallback, if stage 2 slips

The fallback is **stage 1 alone: BDF orders 1-5 with Newton iteration (4.5, 4.6), without Adams or switching**,
behind the same interface. It is not an Adams-only path.

**Black-box evidence** (calls; F-grids; `ode`/`vode` with `rtol = atol = 1.49012e-8`, `nsteps` unbounded,
`integrate` called at every output time; `solve_ivp(method="BDF")` with `t_eval` = the grid; `bench/odeint/o_fallback*.py`):

| fixture | LSODA `nfe` | VODE BDF + Newton | `solve_ivp` BDF | VODE Adams (functional) |
|---|---|---|---|---|
| F1 course $r=28$ | 692 | 1,195 (1.73×); 1,300 to the end time only | 1,210 (1.75×) | 34,279 |
| F2 course $r=10$ | 514 | 1,169 (2.27×) | 929 (1.81×) | 72,901 |
| F3 course $r=23$ / 24 / 25 | 651 / 638 / 651 | 2,376 / 938 / 1,328 (3.65× / 1.47× / 2.04×) | 1,169 / 1,195 / 1,166 (1.80× / 1.87× / 1.79×) | |
| F4 Robertson | 1,072 | **11,917 (11.1×)**; 10,193 to the end time only | **1,310 (1.22×)** | |
| F5 VdP $\mu=1000$ | 4,320 | **30,105,273 (6,969×)**; 30,122,117 to the end time only; finishes | **8,348 (1.93×)** | |
| F6 VdP $\mu=1$ | 1,241 | 1,138 (0.92×) | 2,804 (2.26×) | |
| F7 chaotic Lorenz, $t \le 15$ | 3,573 | 3,485 (0.98×) | 7,868 (2.20×) | |

Codex measured 1,947 VODE BDF calls on F1's grid. That was not reproduced: 1,195 with `with_jacobian=True` and
34,514 without it.

**The basis for the stiff projection.**
1. VODE is a black box whose step, order and Jacobian controller we can't inspect. Our BDF is our own design, with
   variable order and step, so VODE's counts are evidence about VODE, not about BDF-only integration. Its 11× on F4
   and 7,000× on F5 sit beside a second black-box BDF-only, variable-order solver (`solve_ivp`'s BDF) at 1.22× and
   1.93× on the same fixtures.
2. LSODA's own split of work: once on BDF, LSODA *is* a BDF-only integrator.
   - On F4, its BDF stretch ($t \ge 0.0055$) costs 1,007 of its 1,072 calls; the Adams start costs 65.
   - On F5 it is on BDF at every output (7 internal transitions spanning about 0.09 time units in total).
   - On F1 the BDF stretch, $t \in [6.85, 1000]$, costs 33 calls; the Adams start costs 659.
   So a BDF with LSODA-quality step, order and Jacobian control should land near LSODA's counts on the stiff
   fixtures. Its extra work is BDF on the short non-stiff starts.
3. **The claim, stated so that it can be falsified: the fallback beats VODE's BDF on F4 and F5.** Its ceilings below
   (2,680 and 10,800 calls) are 4.4× and 2,800× under VODE's counts. The fixtures fail if it doesn't.

**Release criteria for the fallback alone.** Stage 1 ships alone only if it meets all three. Otherwise it doesn't
ship, and Sagebrush keeps today's solver until stage 2 is ready.
1. **Accuracy:** every value ceiling, window, statistic and analytic check of 3.1, unchanged (the full tier for F8).
2. **Work:** RHS calls ≤ **2.5×** SciPy's `nfe` on every fixture F1-F15. That covers the best black-box BDF-only
   count on each (≤ 2.26×) with a margin. `nje` ≤ 3× plus 2. Section 3.2's 2× applies to the full solver.
3. **Method reporting:** `mused` 2 at every output, `tsw` = $t_0$ (what SciPy reports when there was no switch),
   `nqu` ≤ 5, and the docstring says "BDF only (stage 1 of #4276): `mused` is 2 throughout". The section 3.3
   requirements that need Adams (F6 and F7 staying on Adams, F12 ending on Adams) are waived and listed as known
   differences. All other sections apply unchanged.

The work order is the same: (1) BDF with Newton (about 60% of the code); (2) Adams and switching on top.

## 6. Numbers and projection

### 6.1 SciPy (black box, pinned)

SciPy 1.18.1, NumPy 2.5.5, CPython 3.14.4, with the section 3.0 fixtures. Counted calls equal `nfe` on every row.
`nfe` includes the $n \cdot$ `nje` Jacobian calls.

| fixture | `nfe` | `nst` | `nje` | max `nqu` | method used |
|---|---|---|---|---|---|
| F1 **course system** $r=28$ | 692 | 338 | 6 | 7 | Adams, then BDF from $t = 6.849$ |
| F2 course system $r=10$ | 514 | 252 | 5 | 7 | Adams, then BDF from $t = 8.981$ |
| F3 course system $r = 23$ / 24 / 25 | 651 / 638 / 651 | 319 / 312 / 319 | 6 / 6 / 6 | | Adams, then BDF ($r=25$: from 7.212) |
| F4 Robertson | 1,072 | 567 | 85 | 5 | Adams, then BDF from $t = 0.00552$ |
| F5 Van der Pol $\mu=1000$ | 4,320 | 2,334 | 225 | 5 | BDF at every output (7 internal transitions, 3.3) |
| F6 Van der Pol $\mu=1$ | 1,241 | 581 | 0 | 6 | Adams |
| F7 chaotic Lorenz, $t \le 15$ | 3,573 | 1,747 | 0 | 8 | Adams |
| F8 chaotic Lorenz, $[0, 1000]$ | **284,355** | 137,272 | 0 | 8 | Adams (full tier only) |
| F9 / F10 decay / padded | 143 / 143 | 69 / 69 | 0 | 7 | Adams |
| F11 / F12 / F13 | 1,248 / 628 / 503 | 601 / 310 / 242 | 37 / 57 / 26 | | 3.3 |
| F14 / F15 | 565 / 325 | 293 / 160 | 37 / 0 | | BDF / Adams |

Revision 1 labelled F1's row "Lorenz $s=10$, $r=28$". It is the course system, not chaotic Lorenz.

### 6.2 Sagebrush today, and the clocks

Host: a shared 16-vCPU AMD EPYC 7B13 (load average 10-23 during the runs). Sagebrush is the CLI built from master
5147cb7a (Dec 4), 130 commits behind master c00bbff8. Its `odeint` differs from master's only by #3808 (a scalar
derivative).

**Clocks.** In Sagebrush, `time.process_time()` is node's `process.cpuUsage()`. It counts **every thread** of the
process, including the JIT compiler and GC helper threads, so it can exceed wall time. On short solves it is about
2× the wall time. Wall time below is `time.perf_counter()`.

| fixture | calls | steps | wall per solve | per call, wall | per call, process CPU | result |
|---|---|---|---|---|---|---|
| F1 | 30,764 | 4,420 | 1.53-2.03 s | 50-66 µs | 68-91 µs | correct (error 3.4e-7), 44× the calls |
| F2 | 25,592 | 3,671 | 1.36 s | 53 µs | 75-82 µs | correct |
| F3 ($r$ = 10, 23, 24, 25) | 25,592-30,086 | | 1.36-1.55 s each, **5.8 s for the loop** | 48-53 µs | | CPython: **0.077 s** for the loop |
| F4 | | | | | | fails: excess work after 31,940 calls |
| F5 | | | | | | fails: excess work after 3,362 calls |
| F6 | 2,078 | 310 | 0.09 s | 43 µs | 96-132 µs | correct |
| F7 | 7,196 | 1,179 | 0.45 s | | | error 5.7e-3 to $t = 15$ (SciPy's 1.1e-2) |
| F9 / F10 | 278 / 188 | 46 / 31 | | | | the RMS norm's mismatch (3.2) |

**132 µs against 67-74 µs** (numeric review): both numbers were process CPU, on different solves.
- #4276's 132 µs is chaotic-Lorenz-shaped code on $[0, 200]$ with 20,001 points (master 9e9b0afb + #4210). It is a
  short solve (0.8 s), in which helper threads count for about half. Re-measured today: 119-142 µs process CPU,
  but **60-76 µs wall**, and the same under `--cpu-prof`.
- Revision 1's 67-74 µs were longer solves, with a smaller helper-thread share.
- From now on, all per-call figures are wall time unless marked, and every timing claim is paired (6.3).

### 6.3 Projection, with the output cost

Per solve of F1 on this host, wall time. These are estimates until the PR measures them.

| component | today | after this change (full solver) | basis |
|---|---|---|---|
| RHS calls | 30,764 | 692-1,384 (≤ 2× SciPy); the fallback ≤ 1,730 | 3.2, 5 |
| RHS + bridge, per call | about 25 µs (51% of 50 µs) | about 25 µs (about 10 µs after #4191 B) | 6.2 |
| solver Python per step | about 125 µs (36% of 50 µs × 7 calls per step) | 100-200 µs (similar list arithmetic; Newton on BDF steps) | estimate |
| steps | 4,420 | 338-676 | 3.2 |
| output, 100,001 points | per point, inside the solve | 0.08-0.13 s (4.9) | measured design |
| **per solve** | **1.36-2.03 s** | **about 0.13-0.31 s** | sum |
| the F3 loop (4 solves) | 5.8 s | about 0.5-1.2 s | |

- **What this does and doesn't reach.** On this host the repro loop's odeint goes from 76× CPython (5.8 s against
  0.077 s) to an estimated 7-16×. Output and per-step Python remain the largest terms.
  - #4276's "within about 5×" for the repro is **not** reached by this change alone. It also needs #4191 B (the
    RHS's arithmetic) and section 10, or moving the step loop and the output into the runtime.
  - Revision 1's "about 0.05-0.1 s per solve" left out the output cost.
- **The course cell.** The spot-VM cell (114 s against CPython's 2.0 s) contains about 1.9 s of non-odeint work in
  CPython, because the four solves take 0.077 s there. Any cell-level wall-time claim is therefore **contingent on
  paired end-to-end measurements**: the PR runs the F3 loop and F16 on master and on the PR alternately, on the same
  host, 5 runs each, and reports the medians. After merging, the spot-VM table in #4276/#4202 is re-measured with
  the same pairing. No speedup is claimed before then.

### 6.4 The delay-equation driver and short solves

| | SciPy (black box) | Sagebrush master-now |
|---|---|---|
| F16, step 1.0 (300 solves): calls per solve, mean / median / range | 37.5 / 37 / 17-61 | 20.0 / 20 / 20-26 |
| F16, step 0.1 (3,000 solves): calls per solve | 16.2 / 17 / 7-27 | 14.0 / 14 / 14 |
| F17 (2,000 short solves): calls per solve; wall per solve | 23; 27 µs | 14; 210 µs |

LSODA's restart at order 1 with a small first step makes it use **more** calls per short solve than today's
Dormand-Prince (1.2-1.9×). This change does not speed up the delay-equation lab through call counts. There, the gains
must come from per-call and per-solve costs (#4191 B, section 10). Requirements:
- per-solve calls ≤ 2× SciPy's (3.2);
- a per-solve setup budget (validation, tolerance vectors, info arrays, the first step) of **≤ 100 µs wall** on
  F17;
- F16's wall time ≤ **1.25×** master's (paired, 6.3). That is, no regression on the lab this change can't speed up.

### 6.5 Path to 2× (#4220) for the two odeint labs

Requested by the coordinator. All ratios are **estimates** and are cumulative. They are built from 6.2-6.4's
per-component costs on the development host (wall time) and are confirmed only by paired runs (6.3).

**The Lorenz lab** (the F3 loop: 4 solves of 100,001 points; CPython 0.077 s on this host)

| step | per solve, est. | F3 loop vs CPython | date |
|---|---|---|---|
| today | 1.36-2.03 s | 76× | |
| 1. Adams/BDF (this spec) | 0.13-0.31 s | 7-16× | PR Dec 9 |
| 2. + #4191 B (`np.float64` arithmetic in the RHS: about 25 → 10 µs per call) | 0.12-0.29 s | 6-15× | Dec 6-7 |
| 3. + output in the runtime (4.9's batches written by TypeScript: 0.08-0.13 s → about 2 ms) | 0.04-0.18 s | 2-9× | Dec 13 |
| 4. + the step loop in the runtime, with the RHS still a Python call (section 10 stage 2 without tracing: per step 1-3 µs; per call the bridge and the RHS, 10-25 µs) | 0.01-0.04 s | **0.5-2×** | Dec 18 |
| 5. + traced RHS (section 10 stage 1) | about 0.005 s | below 1× | after Dec 20 |

**Step 4 is the one that crosses 2×**, and only at the favourable end of its range. It is the TypeScript port of the
Python core (about 900 lines with a differential test against the Python core, 10.4), so it is code that hasn't
been written against a core that doesn't exist yet. With the PR on Dec 9 and Codex writing, Dec 18 is possible but
**at risk**. Steps 3 and 4 are runtime changes and need size and Core API review.

**The delay-equation lab** (F16-shaped: about 3,000 short solves, an RHS that calls `np.interp` on a growing history;
25-60× per cell today). Call counts don't improve (6.4), so steps 1 and 3 give it nothing. Step 2 and per-solve
setup (6.4's 100 µs budget) help per call, and step 4 helps per solve. The estimate is **10-25× by Dec 20; 2× is not
reachable by Dec 20 on this path**. It also needs a cheap scalar `np.interp` (numpy side, mine) and a cheaper bridge
per short solve. A profile of one delay cell on Dec 7 will replace this estimate with measured shares.

**The notebook cells.** #4276's spot-VM cell is 114 s in Sagebrush, but the same four solves take 5.8 s on the
development host. So most of that cell is not odeint, or the VM's build or host differs. Until that cell is profiled
(Dec 6, with the paired runs of 6.3), **no notebook-level ratio can be promised from the odeint work alone.**

## 7. Size and wasm impact

- **No wasm change and no engine change.** Python only, in `lib/scipy/integrate.py` (the scipy library group,
  `engine/lib/mod-scipy.src`).
- About 700-900 lines of Python replace the roughly 180-line odeint body. The Runge-Kutta helpers stay for
  `solve_ivp`.
- **6-9 KB gzip is an estimate, not a budget.** The PR measures the actual delta with the existing checks:
  - `scripts/size-measure.mjs --record` against the merge base, the growth gate in ci.yml's `size-gate` job. Its
    rows are `engine/lib/mod-scipy.src`, `cli/lib.gen.js` and `cli/pyjs.cjs`. A reviewed `.growth/<date>-odeint-lsoda.json`
    marker carries the measured bytes (the CLI rows measured + 64), in the format of
    `.growth/2026-11-14-scipy-interpolate.json`.
  - `scripts/offline-size-gate.mjs --check` for the offline catalog.
  - `scripts/size-budget.mjs --check` (report only).
- The reference data and probe scripts (8.2) live in `scipy-tests/` and `bench/odeint/`, which are not shipped.
- No new third-party code, so no notice change: clean room, with the papers cited.

## 8. Tests

### 8.1 Harnesses

- **The oracle harness is `scipy-tests/run.py`**, run by ci.yml's `modes` job (matrix group `numeric`). That job
  installs `scipy==1.18.1 numpy==2.5.1` and runs `python3 scipy-tests/run.py -v`, and `scripts/ci-paths.mjs` triggers
  it for any `lib/` change. Each `scipy-tests/test_*.py` runs under CPython with the real SciPy and under Sagebrush:
  - stdout must match line for line;
  - `CHECK` lines (`scipy-tests/_check.py`) are compared within $|y - x| \le atol + rtol\,|x|$;
  - each program has a 300 s timeout.
- **New `scipy-tests/test_odeint_lsoda.py`** (F1-F7 and F9-F15, plus the time-control and failure probes):
  - **values:** for each fixture, a line `"F1 within ceiling", err <= 2e-5`, where `err` is computed against the
    committed reference (8.2). Both engines must print `True`.
  - **work:** `check("F1 nfe", [nfe], rtol=1.0)` against the **live** SciPy count, which means Sagebrush's count is
    ≤ 2× SciPy's (`rtol=1.5` for the fallback's 2.5×). The same for `nst`, and `rtol=2.0, atol=2` for `nje`. Live
    counts absorb NumPy 2.5.1 against 2.5.5 differences.
  - **F9 against F10:** the line `nfe9 == nfe10` must print `True`.
  - **failures and time controls:** `message`, the warning category and text, and the defined rows and snapshot
    slots, printed exactly. Undefined slots are not printed.
  - **switching:** printed summaries of `mused`/`tsw` at outputs (booleans for the 3.3 windows).
- **New `scipy-tests/test_odeint_long.py`, full tier:** F8 (calls and attractor statistics), F5 on a 300,001-point
  grid, and the F3 loop's counts.
  - `run.py` skips `test_*_long.py` unless `SAGEBRUSH_FULL_TIER=1`.
  - ci.yml's `modes` job sets that variable on the full tier (master pushes, the nightly schedule, the `full-ci`
    label), from the `changes` job's tier output.
  - This is a small harness change in the same PR.
- **`test/scipy-integrate.test.ts`** (node, Sagebrush only):
  - the rewritten "failures" test: warnings and partial results, and the NaN/0 fill of undefined slots (3.6);
  - the private hook's internals: transition counts in both directions (3.3), the rollback checksum and the
    order-increase test (4.4), the factor path at $n = 8, 9, 20, 50$ (4.6), and the refusals by name.

### 8.2 References

`scripts/gen-odeint-refs.py`, oracle only, in the manner of `scripts/gen-nd-lapack-fixtures.py`, writes
`scipy-tests/data/odeint-refs.json`.
- Contents: the `1e-13` references on each fixture's grid, every 100th point for the 100,001-point grids.
- A header records the SciPy, NumPy and Python versions and each fixture's agreement with Radau $10^{-13}$ and with
  odeint $10^{-12}$ (3.1).
- The generator refuses to write a reference whose agreement exceeds 1% of the fixture's ceiling.

### 8.3 Coverage

The suite covers:
- the fixtures F1-F17;
- `tfirst=True`; `tcrit` in every layout of 3.5; `hmax`; `hmin` having no effect; `mxstep` exceeded and
  `mxstep=1`;
- descending `t` with signed `h0`; repeated times, including a repeated first time; a single time;
- `full_output` fields and the snapshot rules; refusals by name;
- `rtol`/`atol` as vectors;
- complex `y0` refused (as now); non-monotone `t` refused (as now, the only refusal of `t`).

### 8.4 Timing

`test/odeint-timing.test.ts`, on the full tier only, wall time, median of 3. It checks:
1. **per output point:** (wall(F1 with 100,001 points) − wall(F1 with `t = [0, 1000]`)) / 100,000 ≤ 2 µs on the
   development host. The CI bound is 4 µs, which allows 2× for shared runners.
2. **per short solve:** F17's setup ≤ 100 µs (CI bound 200 µs).
3. **one F1 solve** ≤ 0.6 s (CI bound 1.2 s).

These are regression guards. Wall-time claims come only from the paired runs of 6.3.

## 9. Plan and ETA

1. This spec, revision 2: re-review by the numeric reviewer and by Codex (Dec 6).
2. Codex writes stage 1 (BDF with Newton, section 5), then stage 2 (Adams and switching), from this spec only.
   Claude (a fresh reviewer) reviews each, including the provenance table and the tuned-constant records (section 2).
3. PR with stages 1 and 2 by **Dec 9**. If stage 2 slips, stage 1 ships alone only if it meets section 5's release
   criteria.

## 10. Follow-on (design only, not in this PR): a traced-callback fast path

Added at the coordinator's request, with William's "mini compiler" suggestion. This section changes neither the
Adams/BDF PR's scope nor its Dec 9 date.

**Idea.** Course right-hand sides are small, self-contained arithmetic on `y` and `t`. Call `f` once with tracer
objects for `y`, `t` and the scalar `args`, record what it does as an expression DAG, compile the DAG, and let the
solver evaluate the RHS without the interpreter.

**Dispatch by operand type, not by operation name.** The same operation behaves differently by type. Verified on
both CPython/NumPy and Sagebrush:
- `x / 0.0` raises `ZeroDivisionError` for a Python float, but gives `inf` for `np.float64`;
- `(-8.0) ** (1/3)` is complex for a Python float, but `nan` for `np.float64`;
- `10.0 ** 400` and `math.exp(1000.0)` raise `OverflowError`, while `np.float64` gives `inf`;
- integer `**` is exact.

Every DAG node therefore records its operands' types and the result type, by Python's and NumPy's promotion rules:
`t` is a Python float; `y[i]` are `np.float64`; `args` and closed-over values are whatever they are. The evaluator
dispatches each node on those recorded types.

**What the tracer records:**
- `+ - * / **`, unary minus, and `abs`, typed as above;
- the NumPy elementwise functions on scalars (`np.exp`, `log`, `sin`, `cos`, `tan`, `sqrt`, `tanh`, `arctan`,
  `power`), and **`math.exp`, `math.sin`, …** with Python-float semantics (an overflow or a domain error raises);
- `float(tracer)` as a type-conversion node (later operations dispatch as Python floats);
- `y[i]` with constant `i`, unpacking `x, y, z = Y`, scalar `args`, and constants;
- **whole-array right-hand sides** on the 1-D state: elementwise `-k * y`, `y * y`, `np.exp(y)`, expanded into $n$
  scalar nodes; `A @ y` with a constant 2-D `A`, expanded into dot products (a bail-out above $n = 20$); and
  `np.array([...])` of nodes;
- the return value as a list, a tuple or a 1-D array of DAG nodes.

**Bail-outs.** Any of these makes `f` fall back silently to the normal Python call, for the whole solve:
- `bool()`, `int()`, `round()` or a comparison on a tracer (a data-dependent branch);
- an attribute or call not on the allowlist, including user functions called inside `f` unless they too trace;
- a side effect (the guard below);
- a dtype other than float64, a non-scalar `args` element, or a shape mismatch;
- an exception during the trace;
- at trace time, `np.geterr()` not at its default, or a warnings filter turning `RuntimeWarning` into an error.

**The side-effect guard: mechanism.** The trace runs with an interpreter-level flag set in the runtime's evaluator.
While it is set, the evaluator marks the trace impure on any of these:
- a store or delete of a global, a closure cell, an attribute or a subscript on a non-tracer object;
- a call of a builtin on the runtime's mutating-operation table (`list.append`, `dict.__setitem__`, `set.add`,
  in-place ndarray operations, `print`, `open`, file writes, `random`, and so on).
Reads are recorded too (below). The flag costs one check on those paths while set, and nothing otherwise. This is a
runtime change, covered by section 10's size and Core API review.

**Constants against `args`.** Scalar `args` are DAG **inputs**, not constants. So the course's
`for r in [10, 23, 24, 25]: odeint(lorenz, …, args=(10.0, r, 8/3))` reuses one compiled DAG with new inputs.
- Globals and closure values read during the trace are compiled in as constants. Each read is recorded with the
  object's identity and value.
- The compiled trace is cached per code object and is **re-validated at the start of each `odeint` call** by
  re-reading those values. Any change retraces, once per call.
- Within one solve, only `f` runs, and the guard has shown it has no side effects, so the constants can't change
  mid-solve.

**Validation and floating-point state.**
- For the first 3 RHS calls, both the traced and the real `f` run, and their results must be identical bit for bit.
  On any mismatch, the solver falls back.
- **Warning and errstate parity.** The traced evaluator checks each result for non-finite values. On the first
  non-finite result in a traced evaluation, the solver re-runs **that call** untraced, so any `RuntimeWarning`,
  `FloatingPointError` or Python exception comes from the real code, and it continues untraced for the rest of the
  solve. This catches an overflow first reached at step 5,000, which 3 validation calls can't.
- Note (measured): Sagebrush's `np.float64` scalar operations today emit no `RuntimeWarning`, and
  `np.errstate(all="raise")` doesn't affect them (NumPy warns and raises). Parity here means parity with
  Sagebrush's untraced path, which is identical by construction (below). NumPy parity of scalar warnings is a
  separate issue.

**Compilation.** The pages' Content-Security-Policy has no `unsafe-eval` (and wasm compilation would need
`wasm-unsafe-eval`). So the default target is a **register bytecode run by a tight interpreter loop in the runtime
(TypeScript)**: no `new Function`, no codegen. About 20-50 ns per operation, so a 10-operation Lorenz RHS evaluates
in well under 1 µs. A wasm backend can come later if the policy allows it.

**Exactness.** Bit-identical to the untraced path:
- the same operation order;
- IEEE float64 for `+ - * /`;
- `**`, the NumPy functions and the `math` functions dispatched to **the same implementations** the interpreter uses
  for those types (one shared function table), so there is no second libm.

Tests: the oracle corpus, plus a randomized differential test (generated typed RHS DAGs, including Python-float and
`np.float64` operands, random states; traced and untraced results and raised exceptions must be equal bit for bit).

**Jacobian.** Forward-mode differentiation over the DAG gives the exact $J$ for BDF's Newton matrix.
- That saves $n$ RHS calls per Jacobian, a small share: SciPy's runs show 5-225 Jacobians per solve.
- It improves Newton convergence.
- Results then differ from finite-difference Jacobians in the last bits. That's within section 3's ceilings, but
  call counts may differ from SciPy's, so it's opt-in until measured.

**Expected speedup, separate from the Adams/BDF change** (wall per call on F1-like solves, 6.2): about 50-66 µs,
of which about 37% is the RHS's Python arithmetic, about 14% the bridge, and about 36% the solver's Python.
(Section 6.2 reconciles this with the 132 µs per call quoted earlier, which was process CPU on a short solve.)
1. **The traced RHS called from the Python solver:** the arithmetic and the bridge, about 25 µs per call, drop to
   under 1 µs. The solver's Python and the output remain, so this is about **1.5-2× per call**.
2. **The solver core in the runtime, over traced DAGs** (the Nordsieck update, error test, Newton step and LU):
   about 1-3 µs per step.
   - That is faster than CPython's step loop, which calls a Python RHS from Fortran at about 3.7 µs per call.
   - **It is not faster for the whole solve unless the output moves too.** Section 4.9's vectorized output costs
     0.08-0.13 s per 100,001 points in Sagebrush, against CPython's 0.019 s for a whole F1 solve. Stage 2 must
     therefore also evaluate the output batches in the runtime, directly into the result buffer, at an estimated
     10-20 ns per point.
   - Stage 2 is a TypeScript port of the stage-1 Python core. **A differential test** runs both cores, with the same
     traced RHS, on every fixture of section 3.0. They must produce identical step logs: each step's $t$, $h$, $q$,
     method, accept or reject, and $y$ bit for bit. This requires both cores to use the same floating-point
     operation order, so the port mirrors the Python's expressions. The Python core stays as the reference and the
     fallback.

**Which course labs it reaches.**
- **Course A:** about 15 notebooks (Labs 1-4, 6, 7, 9, 10 and their variants). They call odeint with small
  arithmetic right-hand sides: the tracer's best case.
- **Course B:** Labs 1 and 4 and the example code.
- **Course B's delay-equation helper (`ddeint.py`) does not benefit from tracing.** Its RHS queries an interpolated
  history that it updates on every step: a side effect, so a bail-out. It gets neither fewer calls (section 6.4) nor
  a traced RHS. Its gains have to come from per-call and per-solve cost.
- `solve_ivp`, `quad`, `minimize`, `root` and `curve_fit` take the same tracer for free, but no course notebook
  uses them today (checked by grep across courses A, B and C).

**Size.**
- The tracer (Python, in `lib/scipy`): about 300 lines.
- The bytecode compiler, evaluator and side-effect guard (TypeScript, in the runtime): about 500-700 lines, about
  5-7 KB gzip in the core bundle. That is a Core API and runtime change, so it needs a size review and the Core API
  process.
- Stage 2's solver core and output in TypeScript: about 900 more lines.
- No wasm change.

**Order.** After the Adams/BDF PR lands and is measured on the spot VM with paired runs. Stage 1 first (a small,
contained change), then stage 2 only if the course table still shows odeint above #4220's target.
