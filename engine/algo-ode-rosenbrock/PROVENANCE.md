# Provenance

| Part | Place | Origin |
|---|---|---|
| Common form of the methods, transformation from the k form | src/step.rs `attempt`, tools/tables.py | Lang and Verwer (2001), eq. (5.2); Steinebach (2023), eq. (1.2); derived in SPEC.md, "The common form" |
| `Ode23s`: coefficients, estimate, interpolant | tools/tables.py | Shampine and Reichelt (1997), section 3.1; mass matrix as in their section 4. Rewritten with K_i: own derivation, SPEC.md |
| `Ros3p`: coefficients, published estimate | tools/tables.py | Lang and Verwer (2001), section 5, the closed forms in the text; compared with their Table 5.1 in check/ |
| Fourth stage of `Ros3p`, second estimate, interpolant | tools/tables.py | Own, from the order conditions, SPEC.md, "Two additions" |
| `Rodas5p`: gamma, a, C, c, d, H and the form of the interpolant | tools/tables.py, src/tables.rs | adapted from rosenbrock_tableaus.jl (constants RODAS5PA, RODAS5PC, RODAS5Pc, RODAS5Pd, RODAS5PH) and rosenbrock_interpolants.jl, OrdinaryDiffEq.jl, branch master of Dec 24 2026, MIT licence, LICENSE-ORDINARYDIFFEQ.txt. Steinebach (2023), section 3, names this package as the place of his coefficients |
| Test of the interpolant at two points of the step | src/step.rs `attempt` | Own, SPEC.md, "Two additions" |
| Error test | src/step.rs `weigh` | the queue's entry |
| Step control, handling of the end of the interval | src/lib.rs `solve` | Own choice of constants; the rule h err^(-1/q) with a safety factor and limits is the usual one (Hairer and Wanner II, section IV.8, not opened) |
| First step | src/step.rs `first_step` | Own, SPEC.md, "The first step" |
| Growth check: the bound from R(z), the look at the end of the step, idle components, sign of det W | src/step.rs `growth_cap`, `proves`, `rate`, `measure`, `passes_growth`, `look_ahead`, `grows` | Own, SPEC.md, "Growth" |
| Eigenvalues: double-shift QR iteration | src/eig.rs `qr` | adapted from dlahqr.f, LAPACK 3.12.0 (modified BSD, LICENSE-LAPACK.txt), by way of its Rust version `lahqr` in the pack la.eig-dense, src/hqr.rs; the Fortran file itself was not opened. Changed: eigenvalues only, 2 by 2 blocks solved by `two` (own), reflections by `reflector` |
| Slow modes: projection on their space, uncertainty, measurement along them, correction of f_y | src/eig.rs `Slow`, `near_zero`; src/step.rs `measure` | Own derivation, SPEC.md, "Growth", from textbook parts (inverse iteration on a space, Gram and Schmidt), recalled. That pairs and doubtful modes must not be dropped: suggested by the review of round 2 |
| Changed basis of the slow space (one component at a time) | src/eig.rs `Slow::rebase` | Own; elimination with complete pivoting, recalled |
| Extrapolated central differences along the slow modes, their error from two neighbours and rounding | src/step.rs `measure` | L. F. Richardson's extrapolation in the square of the increment, textbook, recalled; the choice of the best value is own, SPEC.md, "Growth". That extrapolation would give a truer uncertainty: suggested by the review of round 3 |
| What growth is certain: each eigenvalue against its own first-order change, abs(y)^T E abs(x) / abs(y^T x) | src/eig.rs `Slow::judge`, `vector` | textbook perturbation theory of simple eigenvalues and inverse iteration, recalled, own code; the rule is own |
| `Stats::unsure` | src/step.rs `attempt`, `accept` | Own |
| `Solution::mass_doubt` | src/lib.rs `plan` | Own; asked for by the reviews of round 4, the smallest case in tests/growth.rs is from there |
| Proofs that no mode grows | src/eig.rs `below`, `below_with_mass` | Perron and Frobenius's theorem and the pivots of M-matrices; Rayleigh quotient and Cholesky's elimination; recalled, derivation in SPEC.md, own code |
| Gershgorin's circles, balancing by powers of 2, reflections to Hessenberg form, inverse iteration, Arnoldi's method | src/eig.rs `bound`, `balance`, `reflector`, `hessenberg`, `arnoldi` | textbook methods, recalled, own code; no source opened for them. |
| Blocks of indices, block order of W | src/lu.rs `closure`, `factor` | Warshall's closure, recalled; the order and its use are own, SPEC.md, "Linear algebra" |
| Difference Jacobian: increments kept per column, longer when the change drowns in rounding, threshold eps^0.875 | src/diff.rs `jacobian` | adapted from `num_jac` in scipy/integrate/_ivp/common.py, SciPy 1.18.1 (BSD, LICENSE-SCIPY.txt), written from knowledge of its method, the file opened afterwards for this line; the factor 100, the cap, central differences, the other side and shorter increments, and the rule for shrinking are own |
| Difference in t | src/diff.rs `time` | Own, SPEC.md, "Differences"; parabola through three points derived there from Taylor's formula |
| Test of the Jacobian | src/step.rs `contradiction` | Own, SPEC.md |
| LU, scaling | src/lu.rs | Own derivation, SPEC.md, "Linear algebra" |
| Output, dense output | src/output.rs | Own; Horner's rule |
| Order conditions | check/src/lib.rs `trees` | Steinebach (2023), Table 2, numbers 1 to 17 |
| k form from the common form, fixed point, complete pivoting, `amplification` | check/src/ | Own, from the definitions; shares nothing with src/ |
| `ode23s_step` | check/src/lib.rs | Shampine and Reichelt (1997), section 3.1, as printed |
| Random numbers | tests/common/mod.rs, examples/hunt.rs: splitmix64 (S. Vigna, public domain); src/step.rs: xorshift with shifts 13, 7, 17 (G. Marsaglia, J. Stat. Software 8 (2003) no. 14) | recalled, the numbers later compared with Vigna's splitmix64.c and Marsaglia's paper; only signs and test data depend on them |
| Fixed numbers of the tests | tools/fixed.py, tests/common/numbers.rs | Own calculation in mpmath with 40 digits from the formulas as printed: Shampine and Reichelt, section 3.1; Lang and Verwer, section 5; for `Rodas5p` the numbers and the interpolant of the row above; the step control from the text of SPEC.md |
| Test problems | examples/bench.rs, tests/ | Robertson's reactions (H. H. Robertson, "The solution of a set of reaction rate equations", in Numerical Analysis: An Introduction, 1966, and E. Hairer, G. Wanner, Solving ODEs II), van der Pol, HIRES, Brusselator with diffusion (Hairer and Wanner II, sections IV.1 and IV.10), Prothero and Robinson's: recalled, not opened; both sides of each comparison use the same right-hand side |

Opened:
- L. F. Shampine, M. W. Reichelt, The MATLAB ODE Suite, SIAM J. Sci. Comput. 18 (1997) 1-22 (authors' version).
- J. Lang, J. G. Verwer, ROS3P - an accurate third-order Rosenbrock solver designed for parabolic problems, BIT 41 (2001) 731-738.
- G. Steinebach, Construction of Rosenbrock-Wanner method Rodas5P ..., BIT Numer. Math. 63 (2023) 27, CC BY 4.0.
- OrdinaryDiffEq.jl: rosenbrock_tableaus.jl; lines of rosenbrock_interpolants.jl with the formula of the interpolant; a few lines of rosenbrock_perform_step.jl shown by a search (handling of a failed linear solve), of which nothing was used.
- The pack la.eig-dense (this project): src/hqr.rs, its PROVENANCE.md and LICENSE-LAPACK.txt.
- SciPy 1.18.1, scipy/integrate/_ivp/common.py, `num_jac` and `_dense_num_jac`, after our function was finished.

- MATLAB's public documentation (R2026b), the pages of `ode23s` and `odeset`, for MERGE.md and the table of calls in SPEC.md; no code, nothing copied.

Not opened, named in the queue's entry: Hairer and Wanner II.

Style of the interface (`Error::Stopped` with the solution, `Tol`) follows the pack nu.implicit-dae-bdf; no code was taken from it.

Black boxes: SciPy 1.18.1 `solve_ivp` (Radau, BDF, LSODA), results only. No other system was asked. mpmath 50 digits for the tables.
