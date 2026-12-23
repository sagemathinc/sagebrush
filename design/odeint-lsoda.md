# odeint: a Python port of LSODA (spec)

Status: spec for review, **revision 5: port LSODA** (Dec 6, 2026). Issue #4276; speed tracking #4220. Owner: the
numeric lead. Per the coordinator's ruling, no code is written until this spec has been reviewed by one fresh Claude
reviewer and by Codex. A prototype of the port exists for measurement only (section 4.9).

## Revision 5

Revision 5 answers Codex's HOLD at 2b1fa852. The numeric review cleared revision 4. Every new number below was
measured on Dec 6 with the prototype port and SciPy 1.18.1 on the reference host.

| item | what changed | where |
|---|---|---|
| Codex 1: G1/G2 consistency | **G1:** the reference generator re-runs **every** committed fixture in full, every slot and every counter, before it writes anything. It also records the OpenBLAS core name, which is Haswell here, and refuses any other. F18 $r = 25$ alone can't tell the kernels apart: both give 366,112. **G2:** one comparison mode for both engines. Its tolerant fixtures print only **terminal** `nfe`/`nst` (5%) and `nje` (25% + 2) as `CHECK` lines; per-slot counts are G1's job. | 3.2, 8.1, 8.2 |
| Codex 2: CI wiring | **The short program:** `scipy-tests/test_odeint_lsoda.py` joins `scipy-tests/expected-pass.json`, the list ratcheted by `test/conformance-numeric.test.ts`, so a failing G2 fails `node-tests`. **The long program:** it gets its own corpus and expected-pass list, run by a node test that the full tier requires through `SAGEBRUSH_FULL_TIER`, from `needs.changes.outputs.full`. | 8.1 |
| Codex 3: the LU recipe | **The pin:** left-looking accumulated factorization. Triangular solves by successive subtraction: ascending for the unit-lower solve, descending for the upper, then the diagonal division. **Measured:** F18 $r = 25$ gives 366,112 / 178,026 / 156, and every fixture stays exact. Against SciPy's own OpenBLAS `dgetrf`/`dgetrs`, it is bit-exact on 1,000 random matrices with $n \le 5$, but **not** for $n \ge 6$. **Scope:** bitwise equality is claimed for Newton matrices up to $n = 5$, with a new coupled $n = 12$ fixture (F19) in G2's tolerant mode. | 2, 3.2, 4.2, 4.7, 8.1, 11 |
| Codex 4: the wrapper's return paths | **Rows:** an `istate = −3` return (`lsoda_mark_error`) leaves `y` and the snapshot untouched, so the failing row repeats the previous output and `tcur` stays. Exit-block returns give `y` at `tn`. **Workspace:** the wrapper's allocation (`compute_lrw_liw`) is kept apart from the core's requirement (`lenrw`/`leniw`): `mxords = 0` gives −7, and `mxordn = 0` with $n = 1$ gives −3. All are reproduced by the prototype. **`tcrit=[t[-1]]`** bounds the steps only for increasing `t`. | 3.4-3.6, 4.2, 4.4 |
| Codex: notices and checksums | **Checksums:** full SHA-256 values, the v1.18.1 tag object and its commit told apart, and `lsoda.c`'s hash corrected. **Notices:** the ODEPACK entry goes into the generated notices (`scripts/third-party-notices.mjs`). | 2, 7 |

## Revision 4

The coordinator's ruling of Dec 5, under William's license rule, **lifts the strict clean room for LSODA**.
ODEPACK's LSODA (public domain) and SciPy's BSD-3 odeint code and documentation may be read and ported, with credit.
GPL, LGPL and proprietary sources stay forbidden. Revision 4 turns the spec from a clean-room reimplementation into
**a faithful port of SciPy 1.18.1's LSODA**.

| item | what changed | where |
|---|---|---|
| licenses, from the files themselves | The netlib ODEPACK files carry **no** license text; LLNL's ODEPACK page says "public domain". SciPy 1.18.1's LSODA is a C rewrite (`scipy/integrate/src/lsoda.c`) under SciPy's top-level BSD-3 license; it isn't listed in `LICENSES_bundled.txt`. Versions, URLs, hashes and a NOTICE.md draft are given. | 2, 7 |
| the design is a port | A routine map from `lsoda.c` and the odeint wrapper to Python functions, what is kept from SciPy's wrapper, the data layout, credit lines, and what remains black-box (the LU's rounding order) | 4 |
| SciPy's counts become a test | Expected and measured: a prototype port reproduces SciPy's `nfe`/`nst`/`nje` **exactly**, and its rows **bit for bit**, on all 20 fixtures run (F1, F2, F4-F10, F18's four solves, F11/F13/F14 and four time-control and failure cases). That holds under CPython and under Sagebrush. Revision 3's 2× bound is superseded by equality. | 3.2, 3.3, 8 |
| tuned constants and black-box provenance | Dropped: every constant now comes from the source. A short provenance table says so. | 2 |
| behaviour that now simply matches SciPy | The overshoot past `t[-1]`, SciPy's `tcrit` rule (explained by its wrapper's code), `hmin` (no effect in SciPy 1.18.1, explained), `ixpr`/`mxhnil` accepted, `lenrw`/`leniw` returned, `Dfun` accepted, and all ten messages | 3.4-3.6 |
| the fallback | Dropped: a port is all-or-nothing, and the prototype is already exact | 5 |
| projections, plan, runtime core | Measured port costs; F18 at exactly 521,029 calls; Dec 9 holds; the changes `odeint-runtime-core.md` needs | 6.3, 6.5, 9, 10, 11 |

Sections 3.0-3.1 (fixtures and value ceilings), 6.1-6.2 and 6.4 (SciPy and Sagebrush numbers) and most of 10 are
unchanged from revision 3. The revision 3 and 2 tables below describe the clean-room design that revision 4
replaces.
## Revision 3

Revision 3 answers Codex's HOLD at c6229dae and the coordinator's re-baseline of the Lorenz-type lab.

| item | what changed | where |
|---|---|---|
| Codex 1: the fallback's own checks | The fallback has its own switching rules (none: BDF throughout; F6, F7 and F11-F13 are checked for values and work only), its own step bound, and its own zero-padding rule (equal steps and Jacobians, with the $n$ calls per Jacobian accounted separately). The full solver's F9/F10 rule is restated the same way. | 3.2, 3.3, 5 |
| Codex 2: pin every fixture input | F16's model in full (verified: medians 37 and 17). F3 and F18 have value ceilings. Value checks are defined on a stored point set that is verified to capture SciPy's whole-grid maximum error. The probe scripts are committed under `bench/odeint/`. | 3.0, 3.1, 8.2 |
| Codex 3: cross-solver comparisons | Messages, warnings and defined-slot behaviour are compared directly. Rows are checked against the reference at each solver's **own** `tcur`. Section 3.5's `tcrit` claim is corrected: SciPy does clip at a `tcrit` between outputs. | 3.5, 3.6, 8.1 |
| Codex 4: the order-increase test | It is now two local tests from a known exact history, not a global $10^{-12}$ check. | 4.4 |
| Codex count checks and backlog | Both hosts' F4 and VODE counts are recorded, and the gates use live counts. Work counters must be positive and are cross-checked. The all-NaN norm is defined. | 3.0, 5, 6.1, 4.3, 8.1 |
| coordinator: F18, the re-baseline | The course's Lorenz-type cell runs at tight tolerances (fixture F18: CPython 1.10-1.15 s and 521,029 calls; Sagebrush 43-54 s and 1,313,732 calls). It is call-bound, so steps 1-4 give about 5-24×, and only step 5 (tracing, on top of step 4's runtime step loop) crosses 2×. Step 5 is due **Dec 20, required**. Step 1 alone must not slow F18 down (a new release criterion). Section 10 is now required work, not a follow-on. | 3.0, 6.1, 6.2, 6.5, 9, 10 |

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

## 2. Sources, licenses and credit (revision 4)

**The ruling.** ODEPACK's LSODA (public domain) and SciPy's BSD-3 odeint code and documentation may be read and
ported, with credit (coordinator, Dec 5, under William's license rule). Still forbidden in research, implementation and
review: GPL, LGPL and proprietary sources (Sage, Octave, GSL, R and its packages such as deSolve, which bundles
ODEPACK under the GPL, and the like), and any port or translation under those licenses.

**The licenses, as found in the files** (fetched Dec 5, 2026, kept as data under
a separate downloads directory):

| source | what it says | version, URL, sha256 |
|---|---|---|
| netlib ODEPACK, `opkdmain.f`, `opkda1.f`, `opkda2.f` | **No license, copyright or public-domain statement anywhere in the files.** The headers name the author ("Hindmarsh, Alan C., (LLNL)") and the revision history. | DLSODA is "the 12 November 2003 version"; https://netlib.org/odepack/ |
| netlib ODEPACK, `opkd-sum` (the package summary) | No license either. It says: "Work performed under the auspices of the U.S. Department of Energy by the Lawrence Livermore National Laboratory under contract No. W-7405-Eng-48". | dated 20 June 2001 |
| LLNL's ODEPACK page | "All are in the public domain and are freely available." No copyright, no release number. | https://computing.llnl.gov/projects/odepack |
| SciPy 1.18.1, `scipy/integrate/src/lsoda.c` and `lsoda.h` | **No license header.** It is a C rewrite of ODEPACK's LSODA, not f2c output: the common blocks become a struct, stoda's gotos become a state machine, LAPACK's `dgetrf`/`dgetrs` replace LINPACK's `dgefa`/`dgesl`, and the `xerrwd` printing is dropped. | tag `v1.18.1` (below) |
| SciPy 1.18.1, `scipy/integrate/_odepackmodule.c`, `_odepack_py.py` | No per-file license. | tag `v1.18.1` |
| SciPy 1.18.1, `LICENSES_bundled.txt` | Lists bundled third-party code. **ODEPACK and LSODA are not listed**, so `lsoda.c` falls under SciPy's own license. | tag `v1.18.1` |
| SciPy 1.18.1, `LICENSE.txt` | BSD 3-Clause: "Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers. All rights reserved." | tag `v1.18.1` |
| the installed oracle wheel | It ships no LSODA source, only the compiled `_odepack` module. Its `dist-info/LICENSE.txt` covers the bundled binaries (OpenBLAS, LAPACK, the GCC runtime, libquadmath). | `scipy-1.18.1.dist-info` |

**Versions and checksums** (SHA-256 of the files as fetched; revision 4's abbreviated `lsoda.c` hash was wrong, and
it called the tag object a commit):
- SciPy: the annotated tag `v1.18.1` is the tag object `c2df8ace0d9859f090e79058b2bd2ffc584f19e6`, which points to the
  commit **`e4e854eaa8f18d807cd3496028e257e36caa93cc`**. The files were fetched at that tag:

| file | SHA-256 |
|---|---|
| `scipy/integrate/src/lsoda.c` | `2f05643511057c06ceed0d8a1d7181857f93a759a60139d7506a4b6123654ac7` |
| `scipy/integrate/src/lsoda.h` | `751d5aa397f303b491d78f689dbf5b779f32b2d158b58c2b861d58143702e1f9` |
| `scipy/integrate/_odepackmodule.c` | `45cc273dd3adf3d2a42dfeb70c6ae7d0c2e9e33c84ff6bb295c43a529dc2d8cb` |
| `scipy/integrate/_odepack_py.py` | `f4a316babd2fadd56b06c98f4119a4882d54e87b14bc47596a41afc548d0a0e1` |
| `LICENSE.txt` | `221e59f5e910fd7f94e44f0dac77436a11338c285c6346232e4a850a50da0e94` |
| `LICENSES_bundled.txt` | `45b1a2cf4eb57277812fcbca2b6af7d84e98c942a5e4dcc360610f49de16c63f` |
| netlib `odepack/opkdmain.f` | `da31255ff43e3a13c2c0ccaed51c3cd260b8ac9d9082f34b8587c9007d9a2376` |
| netlib `odepack/opkda1.f` | `861c7bc2c74172b9e26127fd1100e5900e87f47f876d97cdef1b87e580510e6b` |
| netlib `odepack/opkda2.f` | `2dd229cb112b463d6c3151a259aae28bf480c75eda6861507ab678ea0d204046` |
| netlib `odepack/opkd-sum` | `638e2b1f5a7338ecd16b13681cfad8f268ad4f0043c531b4ac09fcb669b88692` |

**What is ported from where.** The port follows **SciPy's `lsoda.c`**, not the Fortran. SciPy's results come from the
C code, and the C differs from the Fortran in ways that change the floating-point results: LAPACK `dgetrf`/`dgetrs`,
and `hmin` never reaching the common block (3.5). So the port is a derivative of SciPy's BSD-3 code, which is itself
derived from public-domain ODEPACK.
- The Fortran `DLSODA`/`DSTODA`/`DPRJA` text is read for meaning, comments and cross-checks only.
- The odeint wrapper (`_odepackmodule.c`, `_odepack_py.py`) is ported for the driver loop, the infodict and the
  messages.
- **Not ported: OpenBLAS's LU.** SciPy calls OpenBLAS's `dgetrf`/`dgetrs`. The port's LU is written from LAPACK's
  documented algorithm, in the operation order pinned below. That order was **chosen by black-box experiment**, and no
  OpenBLAS source was read.

**The LU recipe, pinned (revision 5).** $A$ is $n \times n$, column-major, and `piv` holds 0-based row interchanges.
- **Factorization, left-looking.** For $j = 0 \ldots n-1$:
  1. For every row $i$, with $m = \min(i, j)$, form $acc = ((0 + l_{i0} u_{0j}) + l_{i1} u_{1j}) + \cdots$ over
     $k = 0 \ldots m-1$, left to right, then set $a_{ij} \leftarrow a_{ij} - acc$. That is one subtraction of the
     accumulated sum.
  2. Choose the pivot: the first index of the largest $|a_{ij}|$, $i \ge j$. Swap whole rows, and record `piv[j]`.
  3. Scale the column below the pivot by $r = 1/a_{jj}$: $l_{ij} = a_{ij} \cdot r$.
  A zero pivot sets `info` and skips the scaling.
- **Solve:**
  1. Apply the interchanges in order.
  2. **Unit-lower solve:** for $i = 0 \ldots n-1$, $b_i \leftarrow (((b_i - l_{i0} b_0) - l_{i1} b_1) - \cdots)$, by
     successive subtraction in **ascending** $k$.
  3. **Upper solve:** for $i = n-1$ down to 0, $b_i \leftarrow (((b_i - u_{i,n-1} b_{n-1}) - u_{i,n-2} b_{n-2}) - \cdots)$,
     by successive subtraction in **descending** $k$ down to $i+1$, **then** $b_i \leftarrow b_i / u_{ii}$.
  There are no zero-skips, no accumulated dot products in the solves, and no FMA.
- **Evidence:**
  - On the fixtures, Codex captured SciPy's own `dgetrf`/`dgetrs` calls. An independent left-looking factorization
    matched all 665 `dgetrf` results and pivots, and this solve order matched all 6,396 `dgetrs` solves.
  - An accumulated-dot solve, which revision 4's prose implied, differed in 1,027 components. Used on F18 $r = 25$ it
    gave 361,913 calls against SciPy's 366,112.
  - The prototype, with exactly this recipe, reproduces F18 $r = 25$ (**366,112 / 178,026 / 156**) and every other
    fixture bit for bit (4.9).
- **Its scope, measured against `scipy.linalg.lapack.dgetrf`/`dgetrs`**, which are the same OpenBLAS:
  - bit-exact, factors, pivots and solutions, on all 1,000 random matrices with $n = 1 \ldots 5$ (200 each);
  - **not** exact from $n = 6$: 35 of 200 differ at $n = 6$, and nearly all from $n = 9$. OpenBLAS's Haswell kernels
    evidently change their accumulation pattern for longer columns.
  - None of 12 blocked-accumulation variants tried reproduces $n \ge 6$.
- So bitwise equality with SciPy is claimed only where every Newton matrix has $n \le 5$. That includes every fixture
  F1-F18 (all $n \le 3$) and the course labs.
- For $n \ge 6$ with BDF steps, the port is LSODA with a differently rounded LU. A coupled $n = 12$ stiff fixture (F19,
  3.0) gives 1,739 / 746 / 37 against SciPy's 1,672 / 730 / 32, with rows within tolerance. It falls under G2's
  tolerant mode (3.2).

**Credit lines.** Each ported function starts with a header line:
- functions from `lsoda.c`: `# Ported from ODEPACK LSODA (public domain) / SciPy 1.18.1 (BSD-3): scipy/integrate/src/lsoda.c, <C function>.`
- functions from the wrapper: `# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepackmodule.c, <function>` (or `_odepack_py.py`).
- the LU: `# LU with partial pivoting after LAPACK's dgetrf/dgetrs (documented algorithm), in the operation order pinned by design/odeint-lsoda.md section 2: matched to SciPy 1.18.1's OpenBLAS (Haswell kernel) by experiment, bit-exact for n <= 5.`

The module docstring of `lib/scipy/_lsoda.py` (4.1) names both sources and points to NOTICE.md.

**NOTICE.md draft.** Add this paragraph to the existing "SciPy (BSD 3-Clause)" section, whose license text NOTICE.md
already reproduces:

> `lib/scipy/_lsoda.py` is a Python port of SciPy 1.18.1's LSODA (`scipy/integrate/src/lsoda.c`, SciPy's C rewrite of
> ODEPACK's DLSODA, with `cfode`, `stoda`, `prja`, `solsy`, `intdy`, `ewset`, `vmnorm` and `fnorm`). Its `odeint`
> driver, infodict and messages follow SciPy's `scipy/integrate/_odepackmodule.c` and `_odepack_py.py`, so that
> step sequences, counts and results are SciPy's.

Add a new entry after it:

> ### ODEPACK (public domain)
>
> The LSODA solver that `lib/scipy/_lsoda.py` ports through SciPy is A. C. Hindmarsh's and L. R. Petzold's DLSODA from
> ODEPACK (Lawrence Livermore National Laboratory; the 12 November 2003 version at https://netlib.org/odepack/). Work
> performed under the auspices of the U.S. Department of Energy by the Lawrence Livermore National Laboratory under
> contract No. W-7405-Eng-48. LLNL states that ODEPACK's solvers "are in the public domain and are freely available"
> (https://computing.llnl.gov/projects/odepack).

**Generated notices.** The ODEPACK entry must reach the generated per-package notices, not only NOTICE.md:
- `scripts/third-party-notices.mjs` builds them from NOTICE.md sections through its `PARTS` table. It gains
  `odepack: () => section("ODEPACK")`.
- `"odepack"` is added to the `parts` of every package whose parts include `"scipy"`. Today that is the npm package
  `sagebrush`, its executables and the notebook page.
- The PR runs `node scripts/third-party-notices.mjs` and commits the regenerated `THIRD-PARTY-NOTICES.txt` files, so
  that the existing `--check` step stays green.

**Provenance.** The tuned-constant and black-box provenance machinery of revisions 2-3 is dropped.

| item | provenance |
|---|---|
| method coefficients (`elco`, `tesco`, `cm1`, `cm2`) | computed by the ported `cfode`, as SciPy computes them |
| every constant (`sm1`, `ccmax` 0.3, `maxcor` 3, `msbp` 20, `mxncf` 10, `ratio` 5, `icount` 20, the `rmax` values, the 1.2/1.3/1.4 safety factors, the excess-accuracy test) | `lsoda.c`, verbatim |
| the driver, infodict, messages and warnings | `_odepackmodule.c`, `_odepack_py.py` |
| the LU's operation order | black-box experiment, pinned above (Codex's captured `dgetrf`/`dgetrs` calls; `scipy.linalg.lapack` on random matrices) |
| fixtures and references | section 3.0; `scripts/gen-odeint-refs.py` (8.2) |

The method references of revisions 1-3 (the LSODE report, Petzold 1983, Hairer-Wanner) stay useful for reviewers
reading the port, but nothing is derived from them any more.
## 3. Target: what "matches SciPy" means here

Revision 4 ports SciPy's own LSODA, so the target is **SciPy's step sequence: the same `nfe`, `nst`, `nje`,
`mused`, `tsw` and `hu` at every output, and rows identical bit for bit**.
- The only allowed sources of difference are the LU's rounding on hosts whose OpenBLAS kernel differs from the
  reference host's, and a different libm `pow` (8.1 says how each is detected and bounded).
- A prototype already meets the target on every fixture tried (4.9).
- The value ceilings of 3.1 stay as an independent check, which also covers the hosts where exact equality can't
  hold.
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
| F16 | delay-equation driver (6.4), `bench/odeint/dde.py`: Mackey-Glass $y'(t) = \beta\, y_d/(1 + y_d^{p}) - \gamma\, y(t)$, $y_d = y(t - \tau)$, with $\beta = 0.2$, $\gamma = 0.1$, $p = 10$, $\tau = 17$. The prehistory is constant 1.2: the history starts as the two points `hist_t = [-18.0, 0.0]`, `hist_y = [1.2, 1.2]`. The RHS is `yd = float(np.interp(t - 17.0, hist_t, hist_y)); return [0.2 * yd / (1.0 + yd ** 10.0) - 0.1 * Y[0]]`. One `odeint(rhs, y, [a, b], full_output=True)` is run per step of 1.0 (300 solves) or 0.1 (3,000 solves) over $[0, 300]$, from the grid `np.arange(0.0, 300 + dt / 2, dt)`. After each solve, `(b, y(b))` is appended to the history. | `[1.2]` | | |
| F17 | short solve: `odeint(lambda Y, t: [-Y[0]], [1.0], [0.0, 0.1])`, 2,000 times | | | |
| F18 | **the Lorenz-type lab's tight-tolerance loop**: standard Lorenz with the state in the order $(z, x, y)$: `z, x, y = Y; return [x * y - b * z, s * (y - x), r * x - y - z * x]`, with `s = 10.0` and `b = 8 / 3` as globals, `rtol=1e-9`, `atol=1e-11`, `mxstep=5000`, `for r in (10, 23, 24, 25)` | `[0.01, 0.1, -6.0]` | as F1 | `(r,)` |
| F19 | **coupled stiff, $n = 12$** (revision 5): `Q, _ = np.linalg.qr(np.random.default_rng(3).standard_normal((12, 12)))`; `A = (-(Q * np.array([10.0 ** (k / 2.0) for k in range(12)])) @ Q.T).tolist()`; the RHS is `c = math.cos(t); return [sum over k, left to right, of A[i][k] * (Y[k] - c) for i in range(12)]`, written as explicit loops, `mxstep=100000` | `[0.0] * 12` | `np.linspace(0, 10, 11)` | `()` |

F11-F13 have the exact solution $\cos t$, and F9 and F15 have exact solutions too. The time-control and failure
fixtures are listed with their pinned outputs in sections 3.5 and 3.6.

**The probe scripts are committed in this PR under `bench/odeint/`.** They are oracle-only unless marked. `fx.py`'s
header indexes them by section. Each table names its script.

**Sensitivity, and the reviews' Robertson counts.**
- On F4's grid, returning an `np.array` or splitting the RHS into temporaries gives the same counts. `b ** 2` does
  not.
- On `np.linspace(0, 1e5, 201)`, the `b ** 2` literal gives 1,013 / 554 / 75, which is the numeric review's row. The
  `b * b` literal on the same grid gives 1,087 / 557 / 85.
- `[0] + np.logspace(-6, 5, 200)`, an ndarray addition (200 points from $10^{-6}$), gives 1,048 / 549 / 87.
- **The literal F4 differs by host.** It gives 1,072 / 567 / 85 on this host, an AMD EPYC 7B13 without AVX512.
  Forcing OpenBLAS's Prescott, Sandybridge, Haswell or Zen kernels and setting CI's `NPY_DISABLE_CPU_FEATURES` don't
  change that. Codex's host gives **1,036 / 544 / 81** with SciPy 1.18.1 on both NumPy 2.5.1 and 2.5.5.
- The cause is not established. A kernel this CPU can't run (OpenBLAS's SkylakeX) is the remaining candidate. Both
  results are recorded.
- This is why every work bound is checked against **live** SciPy counts on the CI host (8.1), never against these
  tables.

On F5, 1,001 and 3,001 points give the same 4,320 calls. With 301 points, SciPy stops with "excess work", because
$mxstep = 500$ applies per output interval.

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
| F3 $r = 23$ | 1.3e-11 | 6.1e-11 | 4.71e-7 ($t=2.16$) | **5e-6** |
| F3 $r = 24$ | 9.7e-12 | 5.2e-11 | 4.88e-7 ($t=1.18$) | **5e-6** |
| F3 $r = 25$ | 1.1e-11 | 4.2e-11 | 6.04e-7 ($t=0.34$) | **7e-6** |
| F18 $r = 10$ | 2.2e-11 | 9.8e-11 | 1.33e-7 ($t=8.1$) | **2e-6** |
| F18 $r = 23$ | 5.6e-10 | 5.9e-9 | 1.79e-6 ($t=305$) | **2e-5** |
| F18 $r = 24$ | 1.5e-9 | 1.4e-8 | 8.57e-6 ($t=58$) | **9e-5** |
| F18 $r = 25$, window $t \le 20$ (chaotic: SciPy's error passes $10^{-4}$ at $t = 28.3$) | 3.8e-9 | 1.3e-8 | 9.54e-6 ($t=19.4$) | **1e-4** |

F3 with $r = 10$ is F2. F18's references use `rtol = 1e-13`, `atol = 1e-15` (`atol = 1e-15` in the $10^{-12}$ check
as well), and its "default-tolerance" column is SciPy at F18's own `rtol=1e-9`, `atol=1e-11`. Script:
`bench/odeint/r3_refs.py`.

Each ceiling is about 10× SciPy's own error at the fixture's tolerances, rounded up, and at least 100× the
reference's own uncertainty. Revision 1's single rule with $K = 100$ allowed an error of 1.09 at $t = 14.08$ on F7,
where SciPy's own error is $1.09\times10^{-2}$. That rule is replaced.

**Where the check is made: the stored points.** The test passes when $\max |y_{sb} - y_{ref}| \le$ ceiling,
componentwise, over the fixture's **stored points**, inside its window where one is given.
- **Grids of at most 3,001 points:** every output is stored.
- **The 100,001-point grids (F1, F2, F3, F18):** every output with $t \le 10$, plus every 100th output (1,991 points).
  The early transient is where the errors peak.
- **Measured coverage:** on SciPy's own default-tolerance run, the maximum over the stored points is 100% of the
  whole-grid maximum on F1, F2, F3 and F18 $r = 10$, and 96-99% on F18 $r = 23$, 24 and 25. F1's maximum, at
  $t = 0.35$, is a stored point.
- **The generator re-checks coverage** (8.2). It refuses to write a fixture whose stored-point maximum is below 90%
  of SciPy's whole-grid maximum; such a fixture stores more points instead.
- The whole grid is still used, and compared with SciPy as rows, for the time-control and failure checks (3.5,
  3.6).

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

### 3.2 Work: SciPy's counts (revision 5)

Revision 3's bounds (≤ 2× SciPy's `nfe` and `nst`, the fallback's 2.5×, `nje` ≤ 3× + 2) are superseded by two gates.
Each has one fixed comparison mode per fixture, the same on every host and in both engines' runs.

- **G1: exact, against a committed reference, host-independent.**
  - **What is compared:** on F1-F18 (every Newton matrix $n \le 5$), Sagebrush's `nfe`, `nst`, `nje`, `nqu`,
    `mused`, `tsw`, `hu` and `tcur` at **every defined output slot**, the SHA-256 of the rows' float64 bits, and
    `message`. They must equal the committed reference (8.2).
  - **The reference** is SciPy 1.18.1 with OpenBLAS 0.3.31's **Haswell** kernel: `scipy_openblas_get_corename()`
    returns `Haswell` on the reference host, an AMD EPYC 7B13. Revision 4's "Zen" was wrong.
  - Sagebrush's arithmetic doesn't depend on the host, so G1 is deterministic in CI and needs no SciPy at test time.
  - **Measured:** the prototype meets G1 on every fixture tried, under CPython and under Sagebrush (4.9).
  - **Which host may (re)generate the reference** is decided by full validation, not by one fixture (8.2).
    - F18 $r = 25$ can't tell the kernels apart: SciPy gives 366,112 / 178,026 / 156 with both the Haswell and the
      SkylakeX kernels.
    - F4 can: 1,072 / 567 / 85 on Haswell against 1,036 / 544 / 81 on SkylakeX (Codex, on NumPy 2.5.1 and 2.5.5).
- **G2: against live SciPy on the CI host, in `scipy-tests`** (8.1). Every fixture belongs to exactly one mode, fixed
  in the test program. **Both engines print the same kind of line for it**, so the runner compares like with like:
  - **Exact mode:** every fixture that never factors a matrix with $n \ge 2$ (Adams-only runs, or $n = 1$). That is
    F6-F17 and F18 $r = 23$. The program prints the terminal and per-slot counts, and the rows as `float.hex`, as
    exact lines. LU rounding can't touch these, so every host agrees.
  - **Tolerant mode:** F1-F5, F18 $r = 10, 24, 25$ and F19.
    - The program prints only the **terminal** counters (the last defined slot's cumulative values) as `CHECK` lines:
      `nfe` and `nst` with `rtol = 0.05`, and `nje` with `rtol = 0.25`, `atol = 2`.
    - It also prints the value-ceiling booleans of 3.1, and `message`.
    - It prints **no** per-slot counts, no rows, and no "exact" flag. Exactness on these fixtures is G1's job.
  - **Why terminal, and these tolerances** (measured):
    - F4 SkylakeX against Haswell differs by 3.4% (`nfe`), 4.1% (`nst`) and 4.7% (`nje`, 85 against 81).
    - F19 the port against SciPy differs by 4.0%, 2.2% and 15.6% (`nje`, 37 against 32).
    - Per slot, the paths diverge more: F4 is at 831 against 781 calls at $t \approx 4150.4$ (6.4%). A per-slot 5%
      would fail a correct port on a SkylakeX CI host.
  - **Accepted margin:** the `nfe` tolerance is 5% against a measured 4.0-4.1%. If a CI host ever exceeds it on a
    correct port, the response is a reviewed widening with the evidence, never a per-slot rule.
- **Zero padding** follows from the port: F9 and F10 take identical counts (143 / 69 / 0), as SciPy's do.
- **The counters are validated** as in revision 3: positive on nontrivial solves, and `nfe` equal to the counting
  RHS's calls.

### 3.3 Switching

The port contains LSODA's switching logic verbatim (`stoda`, the block after label 460). So `mused` and `tsw` at every
output equal SciPy's under G1/G2, and so does every internal transition (the hook of revision 3 is kept for the
tests). The facts below are SciPy's, and are now simply what the port reproduces. Each was confirmed by the prototype:

| fixture | SciPy, and so the port |
|---|---|
| F1, F2, F3 (the course system) | Adams, then BDF from $t_{sw}$ = 6.849 (F1), 8.981 (F2), 7.212 (F3 $r = 25$) |
| F7, F8 (chaotic Lorenz) | Adams throughout |
| F4 | Adams, then BDF from 0.00552 |
| F5 | BDF at every output; 7 internal transitions on a 300,001-point grid |
| F11 / F12 / F13 | one A→B at 2.754 / B→A at 5.22 / 6 transitions between 2.367 and 4.123 |
| F18 | $r = 10$ A→B; $r = 23$ Adams; $r = 24$ A→B→A; $r = 25$ five changes at the outputs, 156 Jacobians |

### 3.4 `full_output` fields

All of SciPy's keys are returned, with SciPy's values: `hu`, `tcur`, `tolsf`, `tsw`, `nst`, `nfe`, `nje`, `nqu`,
`imxer`, `lenrw`, `leniw`, `mused` and `message`.
- **`imxer`** is SciPy's: the **1-based** index (LSODA's `iwork[15] = i + 1`) of the largest weighted local error on a
  repeated-error-test or repeated-convergence-failure return (`istate` −4 or −5); −1 otherwise. A single-time `t`
  gives 0, as SciPy's (the wrapper's initial value).
  - Revision 3's "0-based" is withdrawn.
- **`lenrw`, `leniw`:** SciPy's formulas, ported from `lsoda`'s block A. `lenrw` is
  $\max(20 + (mxordn + 1)\,n,\; 20 + (mxords + 1)\,n + n^2 + 2) + 3n$ for the full Jacobian, and `leniw` is
  $20 + n$. That is 36/21 for $n = 1$ and 52/22 for $n = 2$, as observed.
  - They are no longer refused: they are well-defined numbers SciPy reports.
- **Workspace: the wrapper's allocation and the core's requirement are two different things** (revision 5). SciPy
  keeps them apart, and so does the port (4.4):
  - The wrapper's `compute_lrw_liw` **allocates** `lrw` $= \max(20 + n(mxordn+1) + 3n,\; 20 + n(mxords+1) + 3n + n^2 + 2)$
    and `liw` $= 20 + n$, from the `mxordn`/`mxords` **as passed**.
  - `lsoda`'s block A computes what it **requires** (`lenrw`, `leniw`) from the clamped orders, where 0 means the
    defaults 12 and 5.
  - The infodict's `lenrw`/`leniw` are the core's **required** values, set before block A's checks, so even an
    "Illegal input" return reports them.
  - If `lrw` is below the current method's need (`lenrwc`), the result is −3 at the start.
  - If `lrw` is below the full need (`lenrw`), `insufr = 2`: the solve runs on Adams and stops with −7, "Internal
    workspace insufficient to finish", at the first switch to BDF.
  - **Measured, the prototype equal to SciPy:**
    - a 12-component stiff probe with `mxords=0` stops with −7 at `tcur` 1.671721e-4 after 265 calls, with
      `lenrw` 274 and `leniw` 32;
    - with `mxordn=0` it runs on, to the same result as the defaults;
    - decay with $n = 1$ and `mxordn=0` gives −3 at the start, with `lenrw` 36, `leniw` 21, the row equal to `y0`,
      and a zero snapshot.
  - Negative `mxordn`/`mxords` raise SciPy's `odepack.error` ("Incorrect value for mxordn." / "… mxords.").
  - Today's Sagebrush refuses non-default `mxordn`/`mxords`; that refusal goes.
- **`tolsf`** behaves like SciPy's `rwork[13]`: 0 until an excess-accuracy return sets it, and it stays set for the
  later slots.
- **Snapshots** are taken only in `lsoda`'s exit block, as in SciPy. A return that skips it, an "Illegal input" return
  such as excess accuracy at `nst = 0`, leaves the previous values. At the first output those are the zeros of the
  fresh state, except `tolsf`, which matches the probes (3.6).
- **Now accepted:**
  - `Dfun` with `col_deriv` (LSODA's `jt = 1`: `prja`'s `miter = 1` path);
  - `mxordn`, `mxords`;
  - `ixpr` and `mxhnil`, which have **no effect**, as in SciPy 1.18.1: its `lsoda.c` stores them but prints nothing,
    because the `xerrwd` printing was dropped. `printmessg` warns with the message, as SciPy's wrapper does.
- **Still refused, by name:** `ml` and `mu` (banded Jacobians, `jt` 4/5). They need ports of `dgbtrf`/`dgbtrs` and
  `bnorm`, a follow-up of about 150 lines, with no course use.
- **The one deliberate output difference: undefined slots.** SciPy's output and info arrays are uninitialized
  (`PyArray_SimpleNew`). After a failure, and for a repeated first time, SciPy returns whatever memory held.
  Sagebrush fills those slots deterministically: rows and float fields with NaN, integer fields with 0 (as revision 3).

### 3.5 Time controls

Now SciPy's behaviour by construction, including what revisions 1-3 had treated as deliberate differences:
- **Overshoot past `t[-1]`: match SciPy.** Revisions 1-3 clipped the last step at `t[-1]`. That changes the last
  step's counts, `tcur` and `hu`, and would break G1 on every fixture.
  - A port gets SciPy's numbers only by doing what SciPy does: `itask = 1`, stepping past the output and
    interpolating.
  - For **increasing** `t`, a user who needs `func` never evaluated beyond `t[-1]` passes `tcrit=[t[-1]]`, exactly as
    with SciPy.
  - **For decreasing `t` there is no such bound in SciPy, and so none in the port** (revision 5). The wrapper's test
    `tout > tcrit[ci]` is the same in both directions. With `t = [2, 1, 0]` and `tcrit = [0]` it is true at the first
    output, so the index advances past the only value, `itask` becomes 1, and the steps pass `t[-1]`: SciPy's `tcur`
    is −0.0764, and the port's is identical.
  - The docstring states both cases.
- **`tcrit`: match SciPy's wrapper rule**, now read from `_odepackmodule.c`, which explains every black-box probe of
  revision 3:
  - `itask = 4` while `tcrit` values remain.
  - Before each output, if `tout > tcrit[ci]`, the index `ci` advances **once**.
  - When `ci` passes the end, `itask = 1` for the rest of the solve.
  - `lsoda` then refuses (`istate` −3, "Illegal input …") a `tcrit` behind `tout`. That is SciPy's "Illegal input"
    layouts, such as `t = [0, 2]` with `tcrit = [1.0, 1.5]`. The comparison `>` doesn't depend on direction, which
    decides SciPy's behaviour for descending `t`.
  - The port reproduces all of this.
  - **One guarded difference:** when `ci` reaches the end, SciPy reads `tcrit[numcrit]`, one past the array, into
    `rwork[0]`. The value is never used, because `itask` becomes 1. The port stores NaN there instead.
  - **A first step of 0 along an infinite derivative is illegal input whatever `tcrit` is** (#8591). With `itask = 4`
    and one output left, SciPy takes that step for the end: a successful integration without a warning, whose finite
    components still have their starting values. The port gives the message and warning that SciPy gives in every other
    case, with SciPy's counters.
  - Revision 3's "honour every `tcrit`" is withdrawn: it would change counts wherever SciPy doesn't clip.
- **`hmin`: no effect, matching SciPy 1.18.1.** In `lsoda.c`, `hmin = rwork[6]` sets a local variable that never
  reaches the common block's `S->hmin`, which stays 0. The Fortran DLSODA honours `hmin`. That explains revision 3's
  black-box finding.
  - The port matches SciPy: `hmin` is validated (≥ 0) and otherwise ignored, and the docstring says it is ignored as
    in SciPy 1.18.1.
  - If SciPy fixes this, the port follows in the same change as the version bump of the reference.
- **Unchanged from revision 3, and all reproduced by the port:**
  - signed `h0`, with the wrong sign giving "Illegal input";
  - descending `t`;
  - repeated times (SciPy's `t0count` copies `y0` into every leading repeat);
  - a single time ("Nothing was done …" comes from `istate = 1` staying 1);
  - non-monotone `t` refused with SciPy's `ValueError`;
  - `hmax`;
  - `mxstep` counted per output interval (`nslast = nst` at each call).

### 3.6 Errors and failure outputs

SciPy's `_msgs` table, ported verbatim. The `message` is `_msgs[istate]`. On `istate < 0`, an `ODEintWarning` reads
"<message> Run with full_output = 1 to get quantitative information.":

| `istate` | message |
|---|---|
| 2 | "Integration successful." |
| 1 | "Nothing was done; the integration time was 0." |
| −1 | "Excess work done on this call (perhaps wrong Dfun type)." |
| −2 | "Excess accuracy requested (tolerances too small)." |
| −3 | "Illegal input detected (internal error)." |
| −4 | "Repeated error test failures (internal error)." |
| −5 | "Repeated convergence failures (perhaps bad Jacobian or tolerances)." |
| −6 | "Error weight became zero during problem." |
| −7 | "Internal workspace insufficient to finish (internal error)." |
| −8 | "Run terminated (internal error)." |

- **Partial results: two distinct return paths** (revision 5). The wrapper copies `y` into the failing output's row
  and the core's optional outputs into its info slot, whatever the path. What `y` and those outputs hold depends on
  how `lsoda` returned:
  - **Through the exit block** (`istate` −1, −2, −4, −5, −6, −7): `y` is the history's `yh[:, 0]` at `tn`, the last
    accepted step, and the snapshot is current. The row is **`y` at its own `tcur`**.
  - **Through `lsoda_mark_error`** (`istate` −3, and −8 after five repeats): the call returns before touching `y` or
    the optional outputs. The row therefore **repeats the previous output's row**, or `y0` at the first output. The
    info slot **repeats the previous slot**, or the zeros of a fresh state at the first output, except `tolsf` when
    excess accuracy set it.
    - Measured, the prototype equal to SciPy: decay with `t = [0, 1, 2]` and `tcrit = [1.5, 1.7]` warns "Illegal
      input …". Row 2 is 0.3678794732, the row at $t = 1$, not $e^{-2}$ and not $y(tcur) = 0.3312818449$. `tcur`
      stays 1.1047857707 and `nfe` stays 53.
  - Later rows and info slots are the deterministic fill (3.4).
- Revision 3's pinned probes all stand: `mxstep=1`, blow-up, NaN and `inf` RHS, excess accuracy at the start and
  mid-run, zero weights, wrong-sign `h0`, the all-NaN RHS.
- They are now reproduced by construction. The NaN rule comes from C's `fmax` ignoring NaN in `vmnorm`, and the port
  defines `fmax` with C's NaN rule. The excess-accuracy test ($u \cdot \|y\| > 0.01$, reported as `tolsf` = 200× that)
  is `lsoda`'s block E.
- Revision 3's Sagebrush-only texts for −4 and −5 are withdrawn. SciPy's texts are now known, and are the ones above.
- **The RHS:**
  - an exception from `func` propagates unchanged;
  - a result of the wrong size raises `RuntimeError` with SciPy's text, "The size of the array returned by func (2)
    does not match the size of y0 (1).".
- **The tests** compare messages, warnings, the failing index and the defined slots directly, and rows bit for bit
  where G1 holds. In G2's tolerant mode they check the failing row **by its return path**:
  - for exit-block returns, against the reference solution at that engine's own `tcur`;
  - for `lsoda_mark_error` returns, as **exactly equal to that engine's previous row**, with `tcur` and the counts
    equal to the previous slot's.
  A `tcur`-based check would reject SciPy's correct −3 return, which is what Codex found.
## 4. Design: a faithful Python port of LSODA (revision 4)

### 4.1 Placement

- **`lib/scipy/_lsoda.py` (new):** the port of `lsoda.c` and the odeint driver loop. A separate module keeps the
  ported code and its credit lines together (section 2).
- **`lib/scipy/integrate.py`:** `odeint` keeps Sagebrush's argument handling and calls `_lsoda.odeint_drive`. The
  Dormand-Prince odeint body (about 180 lines) is deleted. The Runge-Kutta helpers stay for `solve_ivp`.

Python, not the Rust engine, for the reasons of revisions 1-3: the RHS is a Python call, and $n$ is small. The
runtime port of the step loop is `odeint-runtime-core.md` (step 4), which now mirrors this port (section 11).

### 4.2 Routine map

| `lsoda.c` / Fortran | Python (`_lsoda.py`) | ported? |
|---|---|---|
| `lsoda` (DLSODA): blocks A-G, `itask` 1 and 4, `istate` 1 and 2, the initial step, the excess-accuracy and `mxstep` checks, the method-switch bookkeeping and the exit block | `_lsoda(st, f, y, t, tout, itask, istate, opt, tcrit, ws)` | yes. `itask` 2, 3 and 5 and `istate` 3 aren't used by odeint, and are omitted with a comment. |
| `lsoda_mark_error` (the `illin` counting) | `_mark_error` | yes |
| `stoda` (DSTODA), with SciPy's helpers `stoda_first_call_init`, `stoda_reset`, `stoda_adjust_step_size`, `stoda_corrector_loop`, `stoda_handle_corrector_failure`, `stoda_get_predicted_values` | `_stoda`, `_stoda_init`, `_stoda_reset`, `_stoda_rescale`, `_stoda_corrector`, `_stoda_corrector_failure`, `_stoda_predict` | yes, statement by statement, with the C's label comments (`# 450`, `# 478` …) kept as anchors |
| the switching logic (in `stoda`, after label 460: Adams→BDF and BDF→Adams tests, `ratio`, `icount`, `pdest`/`pdlast`/`pdnorm`) | inside `_stoda` | yes, verbatim |
| `cfode` (DCFODE) | `_cfode` | yes. It runs once at import for both methods, and the tables are module constants (identical values; it saves about 0.1 ms per solve). |
| `prja` (DPRJA) | `_prja` | yes for `miter` 1 (`Dfun`) and 2 (finite differences). `miter` 4/5 (banded) are not ported. |
| `solsy` (DSOLSY) | `_solsy` | yes for `miter` 1/2. `miter` 3 isn't used by LSODA. |
| LAPACK `dgetrf`/`dgetrs` (OpenBLAS in SciPy) | `_getrf`, `_getrs` | written, not ported, in **section 2's pinned recipe**. `_getrf` is left-looking, with each dot product accumulated left to right and subtracted once, and the pivot column scaled by the reciprocal. `_getrs` applies the interchanges, then the lower solve by successive subtraction in ascending $k$, then the upper by successive subtraction in descending $k$, then the division by $u_{ii}$. It is bit-exact against SciPy's OpenBLAS for $n \le 5$. |
| `dgbtrf`/`dgbtrs`, `bnorm` | — | no: `ml`/`mu` stay refused (3.4) |
| `intdy` (DINTDY) | `_intdy` for $k = 0$, plus `_intdy_batch` (4.5) | yes. odeint only needs $k = 0$. |
| `ewset` (DEWSET), itol 1-4 | `_ewset` | yes |
| `vmnorm` (DVMNRM) | `_vmnorm` | yes, with `_fmax`/`_fmin` that follow C's NaN rule (a NaN argument is ignored) |
| `fnorm` (DFNORM) | `_fnorm` | yes |
| `xerrwd` and the Fortran message printing | — | no: SciPy 1.18.1's C prints nothing. Messages come from the wrapper's `_msgs`. |
| `odepack_odeint` (`_odepackmodule.c`): the output loop, `t0count`, the `tcrit` index rule, `iopt`/`jt` selection, the infodict slots, `imxer` | `odeint_drive` | yes. Each output's row and slot are copied whatever path `lsoda` returned by: exit block, or `lsoda_mark_error` (3.6). |
| `compute_lrw_liw` (`_odepackmodule.c`) and `lsoda`'s block A workspace checks (`lenrwc`, `insufr`/`insufi`, the −7 at a method switch) | `_lrw_liw`, inside `_lsoda` | yes (revision 5): the allocation and the requirement kept apart (3.4) |
| `ode_function_thunk`, `ode_jacobian_thunk` | `_rhs_thunk`, `_jac_thunk` | yes: the call order (`tfirst`), the float64 conversion, the size check and its `RuntimeError` text, and `col_deriv`'s transpose |
| `odeint` (`_odepack_py.py`): the monotonicity check, `ml`/`mu` defaults, the warning, `printmessg`, `message` | `odeint` in `integrate.py` | yes, merged with Sagebrush's argument handling |

### 4.3 What is kept from SciPy's wrapper

- **Argument handling.** SciPy's: `y0` must be 1-D, `t` must be 1-D and monotone (repeats allowed).
  - The scalar RHS of #3808 is kept: a one-value state may return a scalar, as SciPy accepts it.
  - Complex `y0` is refused as now.
  - The `jt` choice: `Dfun` None and no `ml`/`mu` gives `jt = 2`; with `Dfun`, `jt = 1`.
  - `iopt = 1` whenever any optional input is nonzero, which with the default `mxordn = 12` is always.
- **The infodict:** the slots and their types (float64 for `hu`/`tcur`/`tolsf`/`tsw`; int32 for the counts and
  `mused`), the scalars `imxer`/`lenrw`/`leniw`, and `message`.
- **The messages and warnings:** `_msgs`, `ODEintWarning`, the "Run with full_output = 1 …" suffix, `printmessg`.

### 4.4 Data layout

- **The common block becomes one object.** `lsoda_common_struct_t`'s fields become attributes of one state object
  with the **same names** (`conit`, `crate`, `el`, `elco`, `tesco`, `h`, `hmin`, `hmxi`, `hu`, `rc`, `tn`, `tsw`,
  `pdest`, `pdlast`, `ratio`, `cm1`, `cm2`, `pdnorm`, `nst`, `nfe`, `nje`, `nqu`, `nq`, `l`, `meth`, `miter`,
  `mused`, `icount`, `irflag`, …). That lets a reviewer diff the port against `lsoda.c` by eye.
- **`rwork` and `iwork` become separate Python lists of floats:**
  - `yh`: $13n$ floats, column-major as in `rwork[lyh:]`: `yh[i + j*n]`;
  - `ewt`: $n$ floats, holding the **reciprocal** weights, as LSODA inverts them after `ewset`;
  - `savf`, `acor`: $n$ floats each;
  - `wm`: $n^2 + 2$ floats (`wm[0] = sqrt(uround)`, the matrix column-major from `wm[2]`);
  - `ipiv`: $n$ ints.
- **The Fortran overlap is not reproduced.** In the Fortran and C, `wm` occupies the same memory as `yh`'s columns 6
  and up. That overlap is benign: after a BDF→Adams switch, column `lmax-1` is written (at `ialth == 1`) before it is
  read (at `ialth == 0`), and on BDF no column above 5 is read. The separate lists give the same results, as the
  prototype's exactness confirms.
- **The optional outputs** (`rwork[10..14]`, `iwork[10..19]`) become state fields that are copied into the infodict
  slot only where `lsoda`'s exit block runs, as in SciPy (3.4). They start as zeros, like SciPy's calloc'd work
  arrays, so a −3 return at the first output reports zeros. The exception is `lenrw`/`leniw` (`iwork[16..17]`),
  which block A sets before its checks.
- **The workspace lengths** (revision 5). The Python lists are always sized for the core's needs (13 columns of `yh`,
  and $n^2 + 2$ for `wm`), so nothing can overflow. But the port keeps two separate records: `lrw`/`liw`, the
  wrapper's **allocated** lengths, and `lenrw`/`leniw`, the core's **required** ones. Block A's decisions (−3 at the
  start, `insufr = 2` leading to −7 at the first switch to BDF) are made from those numbers exactly as SciPy makes
  them. Allocating exactly and letting a bounds error occur would be neither SciPy's behaviour nor deterministic.
- **Scalars:**
  - `uround` is `2.220446049250313e-16` (C's `DBL_EPSILON`).
  - `pow` is `math.pow`, `sqrt` is `math.sqrt`, and `copysign` is `math.copysign`.
  - `nextafter` (only in the `nhnil` count, which has no visible effect) is `math.nextafter`.
  - Integer/float mixing follows the C. For example, `1.0 / S->nq` is a float division, and `(nq + 2) / elco[...]`
    is a float division.

### 4.5 Output: batched, bit-identical

SciPy's driver calls `lsoda` once per output time. At an output already passed, `itask = 1` just interpolates with
`intdy`, so 100,001 outputs mean 100,001 Python calls. The prototype measured about 0.75 s per F1 solve in Sagebrush,
almost all of it this.

The port keeps the driver's **per-output state transitions** exactly:
- `nslast = nst` at each call;
- the `tcrit` index advance and the switch to `itask = 1`;
- the snapshot into the infodict slot.

It evaluates all outputs passed by one step **together**. `_intdy_batch` computes, as NumPy arrays over the batch,
`s = (T[i0:i1] - tn) / h`, then `d = yh[l-1]` and `d = yh[j] + s * d` for $j = nq-1, \dots, 0$.
- That is **the same operation order** as `intdy` with $k = 0$: `c = 1.0` makes `c * yh` exact, and NumPy's elementwise
  `+` and `*` are IEEE and unfused. So the rows are bit-identical, which G1 checks.
- The interval check of `intdy` (`tp = tn - hu - 100 * uround * (tn + hu)`) is applied to the batch's ends.
- Batching applies on the `itask = 1` path. While `tcrit` is active (`itask = 4`), the driver keeps one `_lsoda` call
  per output, because `h` can change between outputs.
- Revision 3's measured cost of the batched design stands: 0.08-0.09 s per 100,001 points in Sagebrush (revision 3,
  4.9), against about 0.75 s unbatched.

### 4.6 The bridge

`_rhs_thunk` passes `y` as a fresh float64 ndarray, `t` as a Python float, then `*args`, converts the result with
`np.asarray(..., dtype=float64)` and checks its size.
- **A deliberate difference:** SciPy passes a view of its internal buffer, so an RHS that mutates `y` corrupts
  SciPy's state. The port copies. Counts are identical for any RHS that doesn't mutate `y`.
- The scalar fast path (#4191 B) makes the RHS's arithmetic cheaper, as before.

### 4.7 What remains black-box, and the deliberate differences

- **Black-box only:**
  1. the LU's operation order, matched to OpenBLAS's Haswell kernel by experiment and pinned (section 2).
     - It is bit-exact for $n \le 5$: on every fixture, on Codex's 665/6,396 captured calls, and on 1,000 random
       matrices.
     - It is **not** bit-exact for $n \ge 6$ (F19).
     - Hosts with other OpenBLAS kernels (SkylakeX) differ from the reference even at $n = 3$ (F4).
     - Both effects are confined to G2's tolerant mode (3.2). G1 is unaffected, because it compares against the
       committed Haswell reference.
  2. Sagebrush's `math.pow`, which is the JS engine's, against glibc's. No difference showed up on any fixture: G1's
     row hashes match. A difference would show up as a G1 failure, and would be pinned there.
- **Deliberate differences:**
  - the undefined-slot fill (3.4);
  - `ml`/`mu` refused;
  - NaN in place of SciPy's out-of-bounds `tcrit` read (3.5);
  - copying `y` for the RHS (4.6).
  Everything else is SciPy's behaviour, including its quirks (`hmin`, the `tcrit` layouts).

### 4.8 Credit lines

Every function in `_lsoda.py` carries the header line of section 2, naming the C function it ports.

### 4.9 The prototype (measurement only)

**Revision 5 re-check.** The prototype's `_getrs` was rewritten to the exact pinned recipe of section 2: plain
successive subtraction, no zero-skips. The whole set below was then rerun against SciPy. **Every count and every row
is unchanged and still exact**, including F18 $r = 25$ at **366,112 / 178,026 / 156** and the four F18 solves'
521,029 calls.

The prototype also gained the wrapper's workspace logic and the zero-initialized snapshot. It then matches SciPy on
the four new return-path probes of 3.4-3.6:
- `mxords=0` → −7;
- `mxordn=0`, with $n = 12$ and with $n = 1$;
- the `tcrit = [1.5, 1.7]` failure that repeats the previous row;
- descending `t` with `tcrit = [t[-1]]`.
On F19 ($n = 12$, coupled) it gives 1,739 / 746 / 37 against SciPy's 1,672 / 730 / 32, as scoped in section 2.

the prototype `lsoda_proto.py` (development host) (about 900 lines) ports `lsoda.c` (`itask` 1/4, `jt` 2)
and the odeint driver without output batching. Measured against SciPy 1.18.1 on the reference host (`compare.py`,
`engine_check.py`):

| fixture | SciPy `nfe` / `nst` / `nje` | prototype under CPython | prototype under Sagebrush (master-now) |
|---|---|---|---|
| F9, F10 | 143 / 69 / 0 each | identical counts, rows bit-identical | identical counts, identical row hash |
| F6 | 1,241 / 581 / 0 | identical, bit-identical | identical |
| F1 | 692 / 338 / 6 | identical, bit-identical | identical |
| F2 | 514 / 252 / 5 | identical, bit-identical | identical |
| F7 | 3,573 / 1,747 / 0 | identical, bit-identical | identical |
| F8 | 284,355 / 137,272 / 0 | identical, bit-identical | identical |
| F4 | 1,072 / 567 / 85 | identical, bit-identical | identical |
| F5 | 4,320 / 2,334 / 225 | identical, bit-identical | identical |
| F18 $r$ = 10 / 23 / 24 / 25 | 2,518 / 1,250 / 6; 62,947 / 31,440 / 0; 89,452 / 44,668 / 2; 366,112 / 178,026 / 156 | identical, bit-identical (total **521,029** calls) | identical, identical hashes |
| F11, F13, F14 | 1,248 / 601 / 37; 503 / 242 / 26; 565 / 293 / 37 | identical, bit-identical | (not run) |
| `tcrit` [0, 1.2, 1.6]; signed `h0`; NaN RHS; `mxstep=1` | 6 / 5 / 0; 4 / 3 / 0; 42 / 22 / 1; first slot 3 / 1 / 0 | identical, bit-identical (defined slots) | (not run) |

The LU rounding is what makes this exact.
- With a textbook right-looking LU, everything above is exact **except F18 $r = 25$**. There, chaos amplifies a
  last-bit difference at step 7,780 ($t = 77.8$) into 360,110 calls.
- The left-looking accumulated order fixes it.
- No other tolerance was needed for $n \le 5$: G1 "exact" is achievable, not aspirational.
- Revision 5 adds the solve order to the pin. An accumulated-dot **solve** with the same factorization gives 361,913
  calls on F18 $r = 25$ (Codex). It is the combination of factorization order and solve order that is exact.
## 5. Fallback: none (revision 4)

Revisions 2-3 staged the work: BDF with Newton first, Adams and switching on top, so that the first stage could ship
alone. A port doesn't split that way.
- LSODA's switching, step control and Jacobian reuse are interleaved in `stoda`, and G1 holds only for the whole.
- The risk the fallback covered was an unknown heuristic missing its targets. It is gone: the prototype already
  reproduces SciPy exactly (4.9).

**If the Dec 9 PR isn't ready, nothing ships, and Sagebrush keeps today's Dormand-Prince odeint.** There is no partial
solver. Revision 3's fallback criteria, its VODE comparison and its 2.5× bounds are withdrawn. Its black-box tables
remain in revisions 2-3's history as context.
## 6. Numbers and projection

### 6.1 SciPy (black box, pinned)

SciPy 1.18.1, NumPy 2.5.5, CPython 3.14.4, with the section 3.0 fixtures. Counted calls equal `nfe` on every row.
`nfe` includes the $n \cdot$ `nje` Jacobian calls.

| fixture | `nfe` | `nst` | `nje` | max `nqu` | method used |
|---|---|---|---|---|---|
| F1 **course system** $r=28$ | 692 | 338 | 6 | 7 | Adams, then BDF from $t = 6.849$ |
| F2 course system $r=10$ | 514 | 252 | 5 | 7 | Adams, then BDF from $t = 8.981$ |
| F3 course system $r = 23$ / 24 / 25 | 651 / 638 / 651 | 319 / 312 / 319 | 6 / 6 / 6 | | Adams, then BDF ($r=25$: from 7.212) |
| F4 Robertson | 1,072 (Codex's host: 1,036) | 567 (544) | 85 (81) | 5 | Adams, then BDF from $t = 0.00552$ |
| F5 Van der Pol $\mu=1000$ | 4,320 | 2,334 | 225 | 5 | BDF at every output (7 internal transitions, 3.3) |
| F6 Van der Pol $\mu=1$ | 1,241 | 581 | 0 | 6 | Adams |
| F7 chaotic Lorenz, $t \le 15$ | 3,573 | 1,747 | 0 | 8 | Adams |
| F8 chaotic Lorenz, $[0, 1000]$ | **284,355** | 137,272 | 0 | 8 | Adams (full tier only) |
| F9 / F10 decay / padded | 143 / 143 | 69 / 69 | 0 | 7 | Adams |
| F11 / F12 / F13 | 1,248 / 628 / 503 | 601 / 310 / 242 | 37 / 57 / 26 | | 3.3 |
| F14 / F15 | 565 / 325 | 293 / 160 | 37 / 0 | | BDF / Adams |
| F18 $r$ = 10 / 23 / 24 / 25 | 2,518 / 62,947 / 89,452 / 366,112 (**521,029**) | 1,250 / 31,440 / 44,668 / 178,026 (255,384) | 6 / 0 / 2 / 156 | | 3.3 |

F18's loop takes **1.14-1.15 s** wall in CPython here (`bench/odeint/f18.py`, 3 runs), and 1.10 s on the
coordinator's host (median of 3). It is mostly Adams. LSODA takes about 2 calls per step there: on a non-stiff problem
at tight tolerance it is call-bound, not stability-bound.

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
| F18 (4 solves) | 1,313,732 (2.5× SciPy) | 214,811 (0.84× SciPy) | **49.7 s for the loop** (coordinator: 43-54 s, median of 3) | 37.8 µs | | correct |

**F18 is the opposite of F1.**
- Dormand-Prince takes **fewer** steps than LSODA there: 214,811 against 255,384. It makes 2.5× the calls only
  because it takes 6-7 calls per step to LSODA's 2.
- Today's cost is about 231 µs per step (37.8 µs × 6.1 calls). That covers both the RHS calls and the per-stage
  Python.
- So the Adams/BDF solver does not gain on F18 from counts. Its gain or loss there depends on its per-step Python
  cost (6.5).

**132 µs against 67-74 µs** (numeric review): both numbers were process CPU, on different solves.
- #4276's 132 µs is chaotic-Lorenz-shaped code on $[0, 200]$ with 20,001 points (master 9e9b0afb + #4210). It is a
  short solve (0.8 s), in which helper threads count for about half. Re-measured today: 119-142 µs process CPU,
  but **60-76 µs wall**, and the same under `--cpu-prof`.
- Revision 1's 67-74 µs were longer solves, with a smaller helper-thread share.
- From now on, all per-call figures are wall time unless marked, and every timing claim is paired (6.3).

### 6.3 Projection, with the output cost (revision 4: measured on the prototype)

Wall time on this host, Sagebrush master-now. The prototype is unoptimized: no output batching, `cfode` recomputed
per solve, NumPy conversions in its RHS thunk. Its numbers are therefore upper bounds for the port's.

| | today (Dormand-Prince) | prototype port, measured | the port with batched output (4.5), est. |
|---|---|---|---|
| F1: calls / steps | 30,764 / 4,420 | **692 / 338** (SciPy's) | 692 / 338 |
| F1: wall per solve | 1.53-2.03 s | 0.86 s, of which about 0.75 s is per-output `intdy` calls | **0.12-0.18 s**: 0.03-0.05 s of steps and calls, plus 4.5's 0.08-0.09 s of output |
| F1 and F2-like: solver Python per step | about 125 µs | **about 55-80 µs**: per-step totals of 107-129 µs on F5, F7 and F18, minus the RHS calls (2 per step, about 25 µs each) | the same |
| the F3 loop (4 solves) | 5.8 s | about 3.4 s | **about 0.5-0.7 s** (6-9× CPython's 0.077 s) |

- **Revision 3's estimate of 100-200 µs** of solver Python per step was high. The ported `stoda` costs about
  55-80 µs per step in Sagebrush, and about 15-20 µs in CPython (the same code: F18 $r = 25$ takes 32.8 µs per step,
  RHS included).
- **What this does and doesn't reach** is unchanged from revision 3:
  - The repro loop's odeint goes from 76× CPython to an estimated 6-9×.
  - #4276's "within about 5×" needs #4191 B and the runtime steps of 6.5.
- **The course cell:** any cell-level claim stays **contingent on paired end-to-end measurements**: master against
  the PR, alternately, 5 runs each, medians. That includes the F3 loop, F16 and F18. No speedup is claimed before
  then.
### 6.4 The delay-equation driver and short solves

| | SciPy (black box) | Sagebrush master-now |
|---|---|---|
| F16, step 1.0 (300 solves): calls per solve, mean / median / range | 37.5 / 37 / 17-61 | 20.0 / 20 / 20-26 |
| F16, step 0.1 (3,000 solves): calls per solve | 16.2 / 17 / 7-27 | 14.0 / 14 / 14 |
| F17 (2,000 short solves): calls per solve; wall per solve | 23; 27 µs | 14; 210 µs |

LSODA's restart at order 1 with a small first step makes it use **more** calls per short solve than today's
Dormand-Prince (1.2-1.9×). With a port these are exactly SciPy's: medians 37 and 17, and 23 on F17. This change does
not speed up the delay-equation lab through call counts. There, the gains must come from per-call and per-solve
costs (#4191 B, section 10).

**Measured on the prototype:** F17 costs **609 µs per short solve** in Sagebrush, against master's 210 µs (and 224 µs
for the same prototype under CPython). The prototype rebuilds `cfode`'s tables, a NumPy output array, the infodict
lists and its work lists on every call. So the setup budget is a real requirement, not a formality.

Requirements:
- per-solve calls equal to SciPy's (G1);
- a per-solve setup budget (validation, tolerance vectors, info arrays, the first step) of **≤ 100 µs wall** on F17.
  The means: `cfode` tables at import, plain lists for short `t`, no infodict work unless `full_output`, and one
  reusable thunk.
- F16's wall time ≤ **1.25×** master's (paired, 6.3). That is, no regression on the lab this change can't speed up.
  The prototype as it stands would fail this, at about 2.9× per short solve.
### 6.5 Path to 2× (#4220) for the two odeint labs (revision 4)

Requested by the coordinator. All ratios are cumulative estimates, except where marked as measured, and are
confirmed only by paired runs (6.3). Revision 4 changes three inputs:
- the port's solver Python per step is **measured** at about 55-80 µs in Sagebrush (revision 3 assumed 100-200 µs);
- step 1 on F18 is **measured** on the prototype;
- F18's calls are now **exactly SciPy's 521,029** (G1), not "≤ 2×", which settles step 5's arithmetic.

**The Lorenz-type lab** is F18: the course's cell, at `rtol=1e-9`, `atol=1e-11`, `mxstep=5000`, 4 solves of 100,001
points.
- CPython: 1.10 s (coordinator, median of 3) or 1.14-1.15 s (here), with 521,029 calls.
- Sagebrush: 43-54 s (coordinator) or 49.7 s (here), with 1,313,732 calls.
F3, #4276's generic repro at default tolerances, is the second column.

| step | F3: per solve | F3 loop vs CPython (0.077 s) | **F18 loop** | **F18 vs CPython (1.10 s)** | date |
|---|---|---|---|---|---|
| today | 1.36-2.03 s | 76× | 43-54 s | 39-49× | |
| 1. the LSODA port (this spec), with batched output | 0.12-0.18 s (prototype without batching: 0.84-0.86 s measured) | 6-9× | **26-29 s** (prototype without batching: **29.3 s measured**, 521,029 calls) | **24-26×**: 1.7-1.9× faster than today, so no regression | PR Dec 9 |
| 2. + #4191 B (RHS arithmetic, about 25 → 10 µs per call) | 0.11-0.17 s | 6-9× | 18-21 s (−521k × 15 µs) | 16-19× | Dec 6-7 |
| 3. + output in the runtime (batches written by TypeScript: 0.08-0.09 s → about 2 ms per 100,001 points) | 0.03-0.08 s | 1.6-4× | 18-21 s (output is under 2% of F18) | 16-19× | Dec 13 |
| 4. + the step loop in the runtime (the TypeScript mirror of this port; RHS still a Python call: per step 1-3 µs, per call 10-25 µs) | 9-20 ms | **0.5-1×** | **5.5-13.8 s** (521,029 calls × 10-25 µs, plus 255,384 steps × 1-3 µs) | **5-13×** | Dec 18 |
| 5. + traced RHS (section 10 stage 1; per call ≤ 2-4 µs all-in) | about 5 ms | below 1× | **1.0-2.1 s** (521,029 × 2-4 µs) | **0.95-1.9×** | **Dec 20, required** |

**For F18, step 5 crosses 2× over its whole range.** In revision 3 it did so only at the favourable end, because
calls could be up to 2× SciPy's.
- With the port's calls equal to SciPy's, 2× needs only ≤ about 4.2 µs per call all-in (2.2 s ÷ 521,029).
- Revision 3's separate target of "calls ≤ 1.1× SciPy's" is met by construction.
- Steps 1-4 leave F18 at about 5-13× (revision 3: 5-24×), because each of its 521,029 calls still enters the
  interpreter.
- The table is cumulative: step 5's per-call figure assumes step 4's step loop in the runtime. **F18's 2× by Dec 20
  needs steps 4 and 5 both.**
  - Step 4 is now lower-risk than in revision 3. It mirrors a port whose every statement has a C original (section
    11), rather than a new design.
  - It is still about 900 lines with a differential test, so Dec 18 remains **at risk**.
- Steps 3, 4 and 5 are runtime changes and need size and Core API review.

**F18's no-regression criterion stays**: F18's wall time ≤ master's (paired). On the prototype it is met at 29.3 s
against 49.7 s, and its per-step solver Python (about 55-80 µs) is within revision 3's 140 µs budget.

For F3, step 4 is the one that crosses 2×, now across its whole range (0.5-1×).

**The delay-equation lab** (F16-shaped). Calls are exactly SciPy's (17 and 37 per solve), and **more** than today's
(14 and 20), so steps 1 and 3 give it nothing.
- The port must first not regress it: 6.4's setup budget, since the unoptimized prototype costs 2.9× master per
  short solve.
- Step 2 helps per call, and step 4 per solve.
- The estimate stays **10-25× by Dec 20; 2× is not reachable by Dec 20 on this path**. It needs a cheap scalar
  `np.interp` and a cheaper per-solve bridge as well.
- A profile of one delay cell on Dec 7 replaces the estimate.

**The notebook cells.** Unchanged: no notebook-level ratio is promised until the spot-VM cell is profiled with paired
runs.

## 7. Size, wasm impact and notices (revision 4)

- **No wasm change and no engine change.** Python only: `lib/scipy/_lsoda.py` (new) and `lib/scipy/integrate.py`,
  both in the scipy library group (`engine/lib/mod-scipy.src`).
- **Size:**
  - About 1,000-1,100 lines of Python: the prototype's 900, plus batching, `Dfun`, `lenrw`/`leniw` and the setup
    work.
  - They replace the roughly 180-line odeint body. The Runge-Kutta helpers stay for `solve_ivp`.
  - **8-12 KB gzip is an estimate, not a budget.** The PR measures the delta with the existing checks:
    - `scripts/size-measure.mjs --record` against the merge base (the growth gate in ci.yml's `size-gate` job), with a
      reviewed `.growth/<date>-odeint-lsoda.json` marker, in the format of
      `.growth/2026-11-14-scipy-interpolate.json`;
    - `scripts/offline-size-gate.mjs --check`;
    - `scripts/size-budget.mjs --check` (report only).
- **Notices:** this **is** third-party-derived code now, so NOTICE.md changes in the same PR. It gets the paragraph
  under "SciPy (BSD 3-Clause)" and the new "ODEPACK (public domain)" entry drafted in section 2. The SciPy BSD-3
  license text is already reproduced there.
- The reference data, the probe scripts and the prototype stay out of the shipped bundle: `scipy-tests/` and
  `bench/odeint/`. The prototype is not committed; the PR's `_lsoda.py` replaces it.
## 8. Tests (revision 4)

### 8.1 Harnesses

- **The oracle harness is `scipy-tests/run.py`**, run by ci.yml's `modes` job (matrix group `numeric`). That job
  installs `scipy==1.18.1 numpy==2.5.1` and runs `python3 scipy-tests/run.py -v`, and `scripts/ci-paths.mjs` triggers
  it for any `lib/` change. Each `scipy-tests/test_*.py` runs under CPython with the real SciPy and under Sagebrush:
  - stdout must match line for line;
  - `CHECK` lines (`scipy-tests/_check.py`) are compared within $|y - x| \le atol + rtol\,|x|$;
  - each program has a 300 s timeout.
- **G1 (3.2), host-independent: new `test/odeint-port.test.ts`** (node, Sagebrush only). It runs every fixture and
  checks the committed reference (8.2) exactly:
  - `nfe`/`nst`/`nje`/`nqu`/`mused` at every defined slot;
  - `tsw`/`hu`/`tcur` bit for bit;
  - the SHA-256 of the rows' float64 bits;
  - `message`, and the warning's category and text.
  It doesn't need SciPy at test time, so it runs in `node-tests` on every pull request that runs node tests. F8 and
  F18 are inside it, behind the full-tier switch below.
- **G2 (3.2): new `scipy-tests/test_odeint_lsoda.py`**, against live SciPy. It has one fixed mode per fixture, the
  same lines in both engines' runs (revision 5):
  - **Exact-mode fixtures** (F6-F17, F18 $r = 23$): terminal and per-slot counts, and the rows as `float.hex`, all as
    exact lines.
  - **Tolerant-mode fixtures** (F1-F5, F19): only terminal `CHECK` lines (`nfe` and `nst` with `rtol = 0.05`; `nje`
    with `rtol = 0.25`, `atol = 2`), the value-ceiling booleans, and `message`. No rows, no per-slot counts, and no
    flag that differs by engine or host.
  - **The counters:** `nfe > 0 and nst > 0` and `nfe == calls` on every nontrivial solve. A `CHECK` alone would accept
    `nfe = 0`.
  - **Failures and time controls:** `message`, the warning text, the failing index and which slots are defined, all
    printed exactly. Each engine then prints booleans for its own failing row, by return path (3.6):
    - an exit-block return matches the reference at its own `tcur`;
    - a `lsoda_mark_error` return equals its previous row and slot.
  - **The LU on its own,** always in tolerant mode: `_getrf`/`_getrs` against `scipy.linalg.lapack.dgetrf`/`dgetrs`
    on 500 seeded random matrices with $n = 1 \ldots 5$.
    - Under CPython the program prints LAPACK's factors, pivots and solutions. Under Sagebrush it prints the port's.
    - The pivots are exact lines. Factors and solutions are `CHECK` lines with `rtol = 1e-12`, the same on every
      host. The exact form is the G1 node test below.
- **The CI wiring of the short program** (revision 5; Codex found that an unpinned program can fail without failing
  CI):
  - `test_odeint_lsoda.py` is **added to `scipy-tests/expected-pass.json`** in the same PR.
  - That list is the ratchet that `test/conformance-numeric.test.ts` ("scipy corpus expected-pass ratchet") enforces,
    through `scripts/numeric-corpus.mjs scipy`, in `node-tests`, with the pinned oracle: CPython 3.14.10, SciPy
    1.18.1, NumPy 2.5.1.
  - A pinned program that fails is reported as "Pass -> fail" and fails the test, and so the job. Today's
    `test_odeint.py` stays pinned too.
- **The long program, required on the full tier** (revision 5):
  - **The corpus:** `scipy-tests/long/test_odeint_long.py` (F8, F5 on a 300,001-point grid, the F3 loop, F18), under
    G2's modes. It has its own `scipy-tests/long/expected-pass.json` listing it.
    - It lives in a subdirectory, so the short corpus's runner (`run.py` lists only `scipy-tests/test_*.py`) never
      picks it up.
    - `scripts/numeric-corpus.mjs` gains the corpus name `scipy-long`: the directory `scipy-tests/long`, run by
      `scipy-tests/run.py --dir long`, with the same version pins. `run.py` gains the `--dir` option.
  - **The test:** a new node test, `test/conformance-scipy-long.test.ts` ("scipy long corpus expected-pass ratchet"),
    runs `numeric-corpus.mjs scipy-long`.
    - It is **skipped unless `SAGEBRUSH_FULL_TIER === "true"`**. ci.yml's `node-tests` job sets
      `SAGEBRUSH_FULL_TIER: ${{ needs.changes.outputs.full }}` in its test step's `env`.
    - So on the full tier (master pushes, merge groups, schedules, dispatches, and pull requests with the `full-ci`
      label or a full-tier path) it runs, and a failing or missing pinned program fails `node-tests`.
  - **Guards, so that the requirement can't silently lapse:**
    - The test **fails rather than skips** if `CI === "true"` and `SAGEBRUSH_FULL_TIER` is unset. That catches a
      workflow edit that drops the variable.
    - `test/ci-paths.test.ts` gains a case asserting that the `node-tests` step passes `SAGEBRUSH_FULL_TIER` from
      `needs.changes.outputs.full`.
  - With the port, F18 takes about 27 s in Sagebrush, inside `run.py`'s 300 s timeout and the node test's 300 s.
  - **Not used:** the long tier's `SAGEBRUSH_SLOW_TESTS`, which is set only on the nightly schedule and long
    dispatches, so it would not make the full tier run the test.
- **`test/scipy-integrate.test.ts`** (node, Sagebrush only):
  - the rewritten "failures" test: warnings and partial results, and the NaN/0 fill of undefined slots (3.4);
  - `Dfun` with `col_deriv` 0/1;
  - `ml`/`mu` refused by name;
  - `lenrw`/`leniw`;
  - `hmin`, `ixpr` and `mxhnil` accepted with no effect;
  - the counter cross-checks.
- **Dropped from revision 3:** the order-increase tests from a known history (4.4 in revision 3), the rollback
  checksum, the factor-path cutoff tests at $n = 8, 9$, the switching windows, and the fallback's checks.
  - They tested a new design. The port is checked against SciPy's own step sequence instead, which subsumes them.
  - One extra node test pins the LU on its own, G1-style.
    - It runs `_getrf`/`_getrs` on 200 seeded random matrices for each $n = 1 \ldots 5$, against committed factors,
      pivots and solutions. Those were generated with `scipy.linalg.lapack.dgetrf`/`dgetrs` on the Haswell reference
      by the same generator (8.2).
    - So a change to either the factorization or the solve order fails in one place, not on a chaotic fixture.
    - It does **not** cover $n \ge 6$, where the port is not bitwise OpenBLAS's (section 2).

### 8.2 References

`scripts/gen-odeint-refs.py`, oracle only, in the manner of `scripts/gen-nd-lapack-fixtures.py`, writes two files:
- **`scipy-tests/data/odeint-refs.json`** (the value ceilings): unchanged from revision 3. It holds each fixture's
  stored points at `1e-13`, with the Radau/refinement agreement and the coverage ratio.
- **`test/data/odeint-counts.json`** (G1, new): for every fixture, SciPy 1.18.1's per-slot `nfe`/`nst`/`nje`/`nqu`/
  `mused` (run-length encoded), `tsw`/`hu`/`tcur` as `float.hex` (run-length encoded), the rows' SHA-256 and
  `message`.
  - Its header records the host (CPU model, OpenBLAS version and kernel), and the SciPy, NumPy and Python versions.
  - **Validation before any (re)generation** (revision 5). The generator writes nothing unless both checks pass:
    1. `scipy_openblas_get_corename()`, read through `ctypes` from the SciPy wheel's bundled OpenBLAS, returns the
       recorded core name, `Haswell`.
    2. A **full re-run of every committed fixture** reproduces the committed record exactly: every slot's
       `nfe`/`nst`/`nje`/`nqu`/`mused`, the `tsw`/`hu`/`tcur` bits, the row hash and `message`.
    - Only then may it add new fixtures or rewrite the file.
    - Revision 4's single-fixture check (F18 $r = 25$) is withdrawn: a SkylakeX host passes it and would then write
      F4 as 1,036.
    - The same full validation also produces the LU test's data (above).
  - Undefined slots are recorded as absent.

### 8.3 Coverage

The suite covers:
- the fixtures F1-F19, and the all-NaN probe;
- the workspace paths: `mxords=0` (−7), `mxordn=0` with $n = 12$ and with $n = 1$ (−3), negative orders refused;
- both failure return paths: the `tcrit = [1.5, 1.7]` "Illegal input" that repeats the previous row, and the
  exit-block failures;
- descending `t` with `tcrit = [t[-1]]`, which does not bound the steps;
- `tfirst=True`; `tcrit` in every layout of 3.5, including SciPy's "Illegal input" layouts and descending `t`;
- `hmax`; `hmin` having no effect; `mxstep` exceeded and `mxstep=1`;
- descending `t` with signed `h0`; repeated times, including a repeated first time; a single time;
- `full_output` fields, `lenrw`/`leniw` and `imxer`;
- `Dfun` and `col_deriv`; `ml`/`mu` refused;
- `rtol`/`atol` as scalars and vectors (`itol` 1-4);
- complex `y0` refused (as now); non-monotone `t` refused.

### 8.4 Timing

As revision 3, on the full tier: per output point ≤ 2 µs (CI 4 µs); F17's setup ≤ 100 µs (CI 200 µs); one F1 solve
≤ 0.6 s (CI 1.2 s). It adds **F18 ≤ 35 s** (CI 60 s) against master's 49.7 s as the no-regression guard of 6.5.
Wall-time claims come only from paired runs.

## 9. Plan and ETA (revision 4)

1. This spec, revision 5: re-review by Codex (Dec 6). The numeric review cleared revision 4. The reviewers may read
   `lsoda.c` and the wrapper to check the port statement by statement.
2. Codex writes `_lsoda.py` from `lsoda.c` and the wrapper, starting from the prototype's structure:
   - the routine map of 4.2, with credit lines;
   - batched output (4.5) and the setup budget (6.4);
   - `Dfun` and `lenrw`/`leniw`;
   - the G1 reference generator and both test files;
   - NOTICE.md.
   Claude (a fresh reviewer) reviews it against `lsoda.c`.
3. **The PR by Dec 9 holds.** The algorithmic risk is retired: the prototype already reproduces SciPy exactly on
   every fixture tried, under both engines. What remains is engineering:
   - batching, which must stay bit-identical and is checked by G1;
   - the setup cost on short solves (6.4: from the prototype's 609 µs to ≤ 100 µs);
   - `Dfun`, and the tests.
   There is no fallback (section 5). If Dec 9 slips, today's solver stays until the port is ready.
4. Section 10 stage 1 (the tracer) is **required by Dec 20** for F18 (6.5), in parallel. F18's 2× also needs the
   runtime step loop (`odeint-runtime-core.md`, step 4, Dec 18, at risk). That loop now mirrors this port (section 11).
## 10. A traced-callback fast path (design only; its own PR, required by Dec 20)

Added at the coordinator's request, with William's "mini compiler" suggestion. It is not part of the Adams/BDF PR,
and it doesn't change that PR's scope or its Dec 9 date. Since revision 3 it is no longer an optional follow-on.
Section 6.5 shows that the tight-tolerance Lorenz-type lab (F18) crosses 2× only with stage 1 of this section, so
stage 1 is **required by Dec 20**.

**Revision 4 note.** The "Python core" below is now the LSODA port of section 4. Its calls on F18 are exactly
SciPy's 521,029, and its solver Python is measured at about 55-80 µs per step (6.3). The TypeScript port of
stage 2 mirrors `_lsoda.py` (section 11). With the port, stage 1 of this section (on top of 6.5's step 4)
crosses 2× on F18 over its whole per-call range (6.5).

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
   - **It is not faster for the whole solve unless the output moves too.** Section 4.5's batched output (revision 3's 4.9 design) costs
     0.08-0.13 s per 100,001 points in Sagebrush, against CPython's 0.019 s for a whole F1 solve. Stage 2 must
     therefore also evaluate the output batches in the runtime, directly into the result buffer, at an estimated
     10-20 ns per point.
   - Stage 2 is a TypeScript port of the Python LSODA port (`_lsoda.py`, section 11). **A differential test** runs both cores, with the same
     traced RHS, on every fixture of section 3.0. They must produce identical step logs: each step's $t$, $h$, $q$,
     method, accept or reject, and $y$ bit for bit. This requires both cores to use the same floating-point
     operation order, so the port mirrors the Python's expressions. The Python core stays as the reference and the
     fallback.

**Which course labs it reaches.**
- **Course A:** about 15 notebooks (Labs 1-4, 6, 7, 9, 10 and their variants). They call odeint with small
  arithmetic right-hand sides: the tracer's best case.
- **Course B:** Labs 1 and 4 and the example code.
- **Course B's delay-equation helper does not benefit from tracing.** Its RHS queries an interpolated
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

**Order (revision 3).**
- **Stage 1** (the tracer, the runtime evaluator and the side-effect guard) is **required by Dec 20**. It can start
  before the Adams/BDF PR lands, because it only changes how the RHS is called.
- **Stage 2** (the step loop and output in the runtime; 6.5 steps 3-4) follows the Adams/BDF PR, and is also needed
  by Dec 20 for F18.
- F18's 2× needs **both**: per call ≤ 2-4 µs all-in, which assumes the step loop in the runtime, and F18 calls close
  to SciPy's (6.5). Alone, stage 1 leaves the solver's per-step Python as the dominant cost.
- Both are confirmed only by paired runs.


## 11. What `odeint-runtime-core.md` needs to change (revision 4; not edited here)

`design/odeint-runtime-core.md` (revision 1, steps 3-4) was written against revision 3's clean-room "Python core". The
port changes these assumptions. Its author should revise it:

1. **What the TypeScript mirrors.**
   - The "Python core" is now `lib/scipy/_lsoda.py`, a port of `lsoda.c`. The TypeScript step loop (its §1 step 4)
     mirrors **`_lsoda`/`_stoda` statement by statement**, with the C's label anchors (`# 450`, `# 478` …) in place of
     its §3.1 `[L12]` anchors.
   - The differential test (its §3.2) compares the TS core against the Python port **and** against G1's committed
     SciPy reference. Both must be exact.
   - Its credit lines need the same header as section 2 here, because the TS is then also derived from SciPy's BSD-3
     code and from ODEPACK.
2. **`tables` and `consts`** (its §2.4). `tables` are `_cfode`'s `elco`/`tesco`/`cm1`/`cm2`, computed once in Python
   and passed in. `consts` are `lsoda.c`'s fixed constants (`sm1`, `ccmax`, `maxcor`, `msbp`, `mxncf`, `ratio`, the
   `icount` reset, the `rmax` values, the 1.2/1.3/1.4 factors). The "tuned constants $N_J$, $c_\gamma$, $\rho_{AB}$,
   $\rho_{BA}$, $N_{hyst}$" no longer exist.
3. **The data layout** (its §2.3).
   - `z = Float64Array(13 * n)` indexed `z[j*n + i]` is already `lsoda.c`'s `yh[i + j*nyh]`; keep it.
   - Add `ewt` holding **reciprocal** weights.
   - Add the scalar state of `lsoda_common_struct_t` under the same names. A `Float64Array(240)`/`Int32Array(48)`
     pair, as SciPy's own `pack_lsoda_state` uses, is the natural form.
4. **The LU** (its §2.3 "`Minv` … for $n \ge 9$").
   - Revision 3's inverse path for $n \ge 9$ is gone. There is one LU for every $n$, `_getrf`/`_getrs` in **section
     2's pinned recipe**: the left-looking accumulated factorization, then the solves by successive subtraction
     (ascending for L, descending for U, then the division). Any other order breaks G1 on BDF-heavy fixtures.
     An accumulated-dot solve gives F18 $r = 25$ 361,913 calls.
   - The TS LU must use exactly this order, with no FMA. JS has no `fma`, which is convenient. Per the coordinator,
     the runtime-core spec's revision 2 adopts the same order.
   - Like the Python port, it is bitwise SciPy's only for $n \le 5$.
5. **The per-step cost baseline** (its §5.1 and §5.2's $S_{py}$ = 20-60 µs, an estimate). It is now **measured**: the
   port's `stoda` costs about 55-80 µs per step in Sagebrush, and about 15-20 µs in CPython. Its step-1 rows become
   the measured ones of section 6.5 here:
   - F18 at 26-29 s, with 29.3 s measured unbatched;
   - F3 at 0.12-0.18 s per solve.
6. **Counts.** F18's calls are exactly 521,029 and F3's exactly SciPy's, not "≤ 2×".
   - Its §5.2 arithmetic for step 4 tightens: F18 at 5-13× instead of 5-24×.
   - For step 5: F18 at 0.95-1.9× instead of 1-4×.
7. **Output** (its §1 step 3).
   - The batches come from the port's driver (4.5 here): the same per-output state transitions, with `_intdy_batch`'s
     operation order (`d = yh[l-1]; d = yh[j] + s*d`), and no Horner in any other order.
   - The `info` rows are snapshotted at `lsoda`'s exit block only (3.4 here).
8. **Time controls and termination** (its §2.4 `tcrit` and status). It must use the wrapper's `tcrit` rule (3.5 here):
   the index advances once per output, `itask` 4 then 1, and SciPy's "Illegal input" layouts. It must also use the
   overshoot past `t[-1]`, `hmin` ignored, and the ten `_msgs` statuses. Revision 3's "never past `t[-1]`" and
   "honour every `tcrit`" are withdrawn.
9. **Routing** (its §3.3). `Dfun` is now supported by the Python port. Either the TS core supports `jt = 1` too, or
   routing keeps `Dfun` calls on the Python port: per-feature routing, as its §3.3 already allows. `ml`/`mu` stay
   refused in both.
10. **The RHS copy** (its §2.5) already matches the port: both copy `y`, a deliberate difference from SciPy's view
    (4.6 here).


## Implementation requirements (spec frozen Dec 6)

The spec is frozen at this revision by the coordinator's ruling. Numeric review CLEARed it. Codex's last spec review (at `3597060763aa7ce3861b7b471d363e3a5ee6a0a7`) left the items below open. Each is a requirement the implementing author must meet, with a test, and the code review checks it. Where an item conflicts with the text above, the item wins.

1. **F19 fails G2 with the pinned LU.** With identical F19 matrix bytes, SciPy 1.18.1 on SkylakeX reports `1934/771/47` for `nfe/nst/nje`. Substituting the specified Sagebrush LU gives `1739/746/37`. The actual comparator rejects the 10.1% RHS-count difference. Regenerating the matrix independently also changes its bits across kernels. Pin the matrix, validate the count bands on both kernels, and specify F19’s value ceiling.
2. **The pinned LU can turn a valid three-state Newton solve into NaNs.** Set `s = 2⁻¹⁰⁷⁴`, `P = [[1,s,0],[1,0,1],[0,0,2]]`, and `b = [1,2,2]`. Haswell LAPACK returns `[1,-0.0,1]`. The literal Sagebrush recipe overflows the pivot reciprocal and returns `[NaN,NaN,NaN]`. Pin the subnormal-pivot behavior and add this case to the LU gate.
3. **Early wrapper errors can leave both workspace lengths zero.** For scalar decay from `1` on `[0,1]` with `ixpr=2` or `mxhnil=-1`, SciPy warns “Illegal input,” repeats `[1]`, and reports `lenrw/leniw = 0/0` with zero RHS calls. The Sagebrush design says these options have no effect and places the `36/21` workspace assignment before the checks. Pin which validations precede the assignment. Also scope G2’s `nfe == calls` assertion to current snapshots. With `rtol=atol=1e-20`, SciPy makes one initial callback and returns a stale `nfe=0`.
4. **The specified full-tier invocation misses the long corpus.** With a stand-in long program, selecting its actual corpus directory gives `1/1` agreement. The specified `--dir long` from the numeric harness’s working directory raises `FileNotFoundError`. Pass the resolved corpus directory or specify the working directory explicitly.

### Master-parity requirements (coordinator ruling, Dec 6)

Codex's final-round HOLD at `7e68c79d` names four places where this frozen design would regress Sagebrush master. A spec must not mandate a regression against master, so each item below keeps master's behaviour and is pinned as its own test. Where SciPy differs from master on these cases, master wins: correctness takes priority over cloning (the project owner, Dec 5). These cases are excluded from G1's exact-count parity with SciPy; their gate is master's behaviour. Like items 1–4, each item overrides any conflicting text above. Item 6 of `delay-lab-speed.md`'s list carries the fourth case (VODE).

5. **A descending solve with `tcrit` never evaluates the RHS beyond `tcrit`.** With an RHS that returns `[1.0]` on `[0, 1.6]` and raises `ValueError` anywhere else, `odeint(f, [1.6], [1.6, 1.2, 0.0], tcrit=[0.0])` must not raise. Master returns approximately `[[1.6], [1.2], [0.0]]`. SciPy 1.18.1 evaluates the RHS near `-0.0637` and raises; do not copy that overshoot. Test: every RHS call's `t` lies in `[0, 1.6]` (record them), and the rows meet the value ceiling of §3.1 against the exact solution $y(t) = t$. Add the mirrored ascending case (`t = [0, 0.4, 1.6]`, `tcrit = [1.6]`, RHS raising above `1.6`).
6. **A scalar `y0` is accepted and normalized to shape `(1,)`.** Master and SciPy both accept it. `odeint(lambda y, t: -y, 1.0, [0, 0.1])` returns shape `(2, 1)`. Test: for a Python float, an `np.float64` and a 0-d array as `y0`, the result is bit-identical to the same call with `y0=[1.0]`, which is itself under G1. The RHS receives a shape-`(1,)` array, as with `[1.0]`.
7. **The dense (stiff) workspace is not reserved before it is needed.** With 23,161 zero initial values, a zero RHS, `t = [0, 0.1]` and `h0 = 0.1`, master and the analytic solution both give two zero rows. The frozen design reserves about 4.29 GB of scratch before method selection and raises `MemoryError` at the 4 GiB limit. The nonstiff (Adams) phase allocates and admits only the nonstiff workspace; the dense Jacobian and LU workspace is allocated, and admitted against the fixed limit, at the first switch to BDF. A `MemoryError` can then occur only at that switch, which is deterministic from the input (the Nov 25 rule). The reported `lenrw`/`leniw` stay SciPy's arithmetic, independent of when storage is allocated. Test: the case above returns two zero rows with no `MemoryError`; a stiff case whose dense workspace exceeds the limit raises `MemoryError` at the switch.
8. **The runtime step loop keeps items 5–7.** `odeint-runtime-core.md` mirrors this port (section 11), so its tests repeat items 5–7 against the runtime core.

9. **Degenerate initial steps preserve finite master results.** If the initial step from LSODA's `h0` formula (`lsoda.c` around lines 1850–1870) is not finite and positive (NaN, zero or infinity before the `tdist` cap), use `h0 = min(tdist, hmax)`, with the integration direction's sign, instead of continuing with it. The existing `hmax=0` convention means no upper bound. This changes only inputs where SciPy 1.18.1 returns -3 or NaN rows; those inputs are excluded from G1 count parity, and every G1 fixture stays bit-identical. Test the two tiny decay spans `[0, 1e-160]` and `[0, 1e-170, 2e-170]`: finite rows equal to the rounded analytic solution `exp(-t) = 1.0`, an "Integration successful." message, and no exception. Preserve the huge-span zero-RHS result and prove sensitivity by reverting this initial-step guard.

10. **Every supplied critical time between the current time and the next output is honored.** The port never steps across any such critical time, in either direction. It stops at each one, as LSODA's `itask` 4/5 bound does, and continues from it. Inputs where SciPy steps across a critical time are excluded from G1 count parity; every other G1 fixture stays bit-identical. Test the pulse `f = [1 if .49 <= t <= .51 else 0]`, `y0=[0]`, `t=[0,1]`, `h0=1`, `tcrit=[.5,1]`, and the reverse with `t=[1,0]`, `h0=-1`, `tcrit=[.5,0]`: terminal values approximately positive/negative `0.02` within the section 3.1 ceiling, an RHS call at `0.5`, and a revert control.
