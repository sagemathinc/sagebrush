# Provenance

"Read" means opened for this pack. "Not opened" means that the work is named as the origin of a method, and the formulas in the code were derived in SPEC.md or are checked by a test.

## Sources
- J. Kierzenka, L. F. Shampine, A BVP solver that controls residual and error, JNAIAM 3 (2008) 27-41. Read: section 3.1 (what bvp4c controls), 4, 5.1-5.4.
- L. F. Shampine, P. H. Muir, H. Xu, A user-friendly Fortran BVP solver, JNAIAM 1 (2006) 201-217. Read: section 2 (weight 1 + |f|, error estimate by extrapolation), section 8, equations (5)-(7) (singular term).
- N. Hale, D. R. Moore, A sixth-order extension to the MATLAB package bvp4c, Oxford report NA-08/04 (2008). Read: sections 2-4, equation (3.11).
- Public help pages of MathWorks: bvp4c, bvpset, bvpinit, bvpxtend, deval, "Solving Boundary Value Problems". Read (as summaries of the pages made by a tool).
- SciPy 1.18.1, documentation and source of scipy/integrate/_bvp.py (BSD-3-Clause, LICENSE-SCIPY.txt). Read.
  NOTICE: Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers.
- The manual of R's bvpSolve 1.4.4.2, page bvptwp. Read: the manual only, no source.
- J. Kierzenka, L. F. Shampine, A BVP solver based on residual control and the MATLAB PSE, ACM TOMS 27 (2001) 299-316. NOT obtained (the publisher refused the download). What it defines is quoted from the three papers and the SciPy page above.
- U. M. Ascher, R. M. M. Mattheij, R. D. Russell, Numerical Solution of Boundary Value Problems for ODEs, SIAM 1995. Not opened.
- S. J. Wright, Stable parallel algorithms for two-point boundary value problems, SIAM J. Sci. Stat. Comput. 13 (1992) 742-764. Only the abstract was seen: the idea of a structured orthogonal factorization.
- G. H. Golub, J. H. Welsch, Calculation of Gauss quadrature rules, Math. Comp. 23 (1969) 221-230. Not opened.
- M. R. Hestenes, Inversion of matrices by biorthogonalization, J. SIAM 6 (1958) 51-90. Not opened.
- Never opened: MATLAB's files, the source of bvpSolve, Numerical Recipes, any GPL source.

## Every loop
| Code | Origin |
|---|---|
| system.rs `state` (collocation equations) | Hale and Moore, section 2 (bvp4c as three-point Lobatto IIIA with the cubic); formula in the catalogue entry. SciPy's `collocation_fun` has the same formula |
| system.rs `Singular`, `rhs`, `project`, `jac` (S) | Shampine, Muir and Xu, equations (5)-(7) and the text after them. SciPy does the same |
| system.rs `jac`, `bc_jac` (differences) | adapted from SciPy _bvp.py 1.18.1 `estimate_fun_jac`, `estimate_bc_jac`: one component at a time over all points. Ours: the step size with typical values, the backward second try |
| system.rs `factor`, blocks A, B, E | derived in SPEC.md "Derivations". SciPy _bvp.py 1.18.1 `construct_global_jac`, which builds the same blocks, was read before |
| system.rs `factor`, `Factor::solve` (elimination) | own derivation, SPEC.md; the idea of orthogonal elimination is Wright's |
| solver.rs `newton` | adapted from SciPy _bvp.py 1.18.1 `solve_newton`: affine cost, constants 0.2 and 1/2, 1/16 as shortest step, 4 Jacobians, last trial taken, Jacobian kept after a full step, stopping test with 1.5 F/h and 0.05 tol. Ours: the second careful try, the contraction condition for keeping J, parts 1 (no interval length) and 3 of the stopping test, rounding-level stop, step norm in component sizes (`Sizes`), handling of non-finite trials; SPEC.md "Newton's stopping test" |
| solver.rs `residuals`, `Tol::sum`, `Tol::norm` | adapted from SciPy _bvp.py 1.18.1 `estimate_rms_residuals` (5-point Lobatto), with s and s' at the rounded sample point as there. Ours: the choice of weight and norm, SPEC.md |
| solver.rs `refine`, adding nodes | adapted from SciPy _bvp.py 1.18.1 `modify_mesh` and `solve_bvp`: 1 node, 2 from 100 tol on |
| solver.rs `refine`, removing nodes | own derivation, SPEC.md "Mesh", with the marks that keep added nodes. A first draft had a rule and thresholds recalled from memory of what bvp4c does; it was deleted and nothing of it is used |
| solver.rs `advance`, `solve` (main loop) | adapted from SciPy _bvp.py 1.18.1 `solve_bvp`; one mesh a call: ours |
| solver.rs `estimate_error` | Richardson extrapolation on a halved mesh, as Shampine, Muir and Xu describe for YERROR; factor 16/15 derived in SPEC.md |
| problem.rs `fixed_ends` | own; the meaning of NA is from the manual of bvpSolve |
| guess.rs `hermite`, `piecewise_cubic` | own derivation (cubic Hermite interpolation); order of the coefficients as documented for SciPy's PPoly |
| guess.rs `extend` | the three ways named on the bvpxtend page and in Kierzenka and Shampine 2008, section 5.2 |
| guess.rs `regions`, `resample`, `eval`, `eval_region` | own; the mean at an interface is documented for deval |
| linalg.rs `house`, `reflect`, `qr`, `qt`, `back`, `Dense` | Householder QR, with column pivoting in `Dense`; formulas derived in SPEC.md "Derivations". The storage convention (unit first entry, tau) is the one known from LAPACK; its source was not opened |
| linalg.rs `pinv` | one-sided Jacobi (Hestenes), derived in SPEC.md "Derivations" |
| check/ `gauss` | the method of Golub and Welsch, with bisection on the inertia of T - x I (Sylvester). Tested: exact for x^0 ... x^39. A first draft used Newton's method on P_m, close to a textbook routine; it was deleted |
| check/ `certify` | own; Bernstein form of the cubic. The midpoint value besides the 20 points: proposed in review round 4, formula in SPEC.md "Derivations" |
| tests/ random problems | own; the generator is SplitMix64 (Steele, Lea, Flood 2014; not opened), its constants recalled and later compared with S. Vigna's splitmix64.c (public domain); no result depends on its quality |

## Numbers in the tests
tests/fixed_data/mod.rs is made by tools/fixed.py: own code, from the definitions in SPEC.md, with mpmath and 50 digits. It solves the discrete equations as one dense system with numerical derivatives, and shares no code or block formula with src/. The closed forms in tests/certificate.rs are derived there.

## Constants
16/45, 49/180, sqrt(3/7): 5-point Lobatto rule. tools/reference.py checks its moments of degree 0, 2, 4, 6 with 30 digits (odd ones vanish by symmetry). The Bratu values in the tests come from the same script; the other problems of tests/worked.rs have solutions in closed form.

## Reviews
The problems in tests/review1.rs (pendulum in small units, Bratu 3.52 and 3.6, wrong Jacobians, very different sizes, mesh cycle) and tests/cancel_dense.rs come from the two reports of review round 1, as does the suggestion to drop the factor sqrt(h).
The problem family far from x = 0, the cause and the one-line correction in `residuals` come from review round 3, as does the list of code changes that the tests did not notice (tests/review3.rs, tests/cancel_count.rs, the unit tests `lobatto_weights` and `dense_solves_and_refuses`).

## Black boxes
SciPy 1.18.1 `solve_bvp` (tools/compare.py, and one NaN probe). Octave 8.4 has no bvp4c, and R's bvpSolve is not installed on the VM, so neither was compared (looked up on the VM, Dec 22).

## The binding
lib/_packs/boundary_bvp_collocation.py adapts the argument checks, messages, report and result of `solve_bvp` and `create_spline` of SciPy 1.18.1's scipy/integrate/_bvp.py (BSD-3-Clause, LICENSE-SCIPY.txt). lib/_matlab_bvp.py follows MathWorks' public pages (bvp4c, bvpinit, bvpset, bvpget, bvpxtend, deval, "Solve BVP with Multiple Boundary Conditions"); no MATLAB file was opened.
