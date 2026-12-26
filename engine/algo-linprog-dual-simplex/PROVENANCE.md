# Sources
Two authors: the first wrote the code (Dec 22), the second (Dec 23) replaced `exact.rs` and the random generator, repaired what the hostile tests found, and checked every row below against the code and the text of the source. Sources marked (2) were opened only by the second author, after the code: they document the method, the code was not written from them.

- **[K]** A. Koberstein, The Dual Simplex Method, Techniques for a fast and stable implementation, dissertation, Universitaet Paderborn 2005, https://digital.ub.uni-paderborn.de/hsmig/download/pdf/3885. Read in parts: 3.1.4, 3.3, 4.1.2, 4.2.1, 4.4, 5.2, 5.3.1, 5.4.1, 6.2, 6.3, 7.1, 8.2.2, 8.2.3.
- **[HH]** Q. Huangfu, J. A. J. Hall, Parallelizing the dual revised simplex method, arXiv 1503.01889. First author: searched for phases and perturbation. Nothing in the code depends on it.
- **[H]** (2) Q. Huangfu, High performance simplex solver, PhD thesis, 2013: 2.2.5, 2.2.6, 3.2.2 to 3.2.4, 3.3.2.
- **[RW]** (2) B. C. van Rees, D. Wang, An algorithm for polynomial linear programs, arXiv 2612.17534v1, Appendix D (Devex weights, after P. M. J. Harris 1973, which was not opened).
- **[B]** (2) E. Badr, M. Abdul Salam, S. Almotairi, H. Ahmed, From Linear Programming Approach to Metaheuristic Approach: Scaling Techniques, Complexity 2021, article 9384318: 3.3 to 3.5.
- **[M]** (2) G. Marsaglia, Xorshift RNGs, J. Statistical Software 8 (2003), issue 14, Section 3.
- **[HiGHS]** (2) HiGHS 1.16.1, MIT licence, `LICENSE-HiGHS.txt`; source archive of highspy 1.16.1 on PyPI. Opened after round 1 of the reviews, to compare: `HEkkDualRow.cpp` (`choosePossible`, `chooseFinalLargeAlpha`, `updateFlip`; after round 2 also `chooseFinal`, `chooseFinalWorkGroupHeap`), `HEkk::initialiseCost` (cost perturbation; nothing taken from it) and the constant `kAcceptDseWeightThreshold`.
- **[S]**, **[ORO]**: sources of `exact.rs`, below.

The entry also names Forrest and Goldfarb 1992 and Maros 2003: not opened. "Dual algorithm I" is used as [K] 3.3 and 8.2.2 give it. Both authors are language models (Claude) whose training data may include published programs. The record of neither author's session shows source code of an LP solver opened before round 1 of the reviews. All the same, the review found four choices, first called our own, that HiGHS has with the same or nearly the same constants; they are attributed to it below, and its licence is included. No text of HiGHS was copied. Otherwise HiGHS was run as a black box.

# Loop by loop
"Own" means no source: a choice or a derivation made here.

| Routine | Follows |
|---|---|
| simplex.rs `ratio_test`, `groups` | candidates: [K] (3.12) to (3.15). Bound flipping with Harris bounds: [K] 6.2.2.4, algorithm 18, (6.20) to (6.24): phase 2 doubles the step (own: it starts at the Harris bound, not at ten times it), phase 3 forms the groups. As [HiGHS] `chooseFinalLargeAlpha`: from the last group backwards the first whose largest pivot is at least 0.1 min(1, largest pick) (there min(0.1 largest, 1)); the largest pivot of a group; ties by a random permutation. As [HiGHS] `Ta` in `choosePossible`: a pivot tolerance of 1e-9 that grows with the updates (here 1e-7 from 20 on; there 3e-8 from 10 and 1e-6 from 20). At most 8 doublings (own), then a sort of the candidates by their ratio s / a, in which the groups are runs. The sort is not our own idea: [HiGHS] has it in the same file, `chooseFinalWorkGroupHeap` (a heap sort, switched off in 1.16.1), whose name was seen before our sort was written and whose text was read afterwards; [K] 8.2.3 names a heap for it too. Own: the group's Harris bound as the minimum over a suffix (there it comes from one entry), and a library sort |
| simplex.rs `dual`, step | zero step by a cost shift: [K] 6.2.2.3 with step 0; its further shifts (6.16) are replaced by `correct_one`. Comparison of the two pivot values: [K] 6.2.3.2, (6.27) to (6.29), with threshold 1e-7 relative instead of 1e-9 (1 + abs). Own: `skip_row`, `PATIENCE`, the iteration cap `LONG`, counting ends that a new factorisation takes back |
| simplex.rs `dual`, weights | [K] (3.47a), (3.49), (3.50), dividing by the pivot first as (8.1) advises; floor 1e-4 and the fresh weight of the leaving row: [K] 8.2.2.1. Choosing again when the old weight was below r times the true one: [H] 3.2.2, which has r = 0.5; 0.25 as [HiGHS] `kAcceptDseWeightThreshold` |
| simplex.rs `exact_weights` | definition [K] (3.45); BTRAN only for rows that are not unit vectors: [K] 8.2.2.1. Own: weights 1 when more than 500 structurals are basic |
| simplex.rs `choose_row` | [K] (3.53); squared infeasibilities kept: [K] 8.2.2.2. Short list with a cutoff: the method of [H] 3.2.2 (after Hall and McKinnon). Own: its length, 50 + 2 sqrt(m), and the treatment of equal rows. Ties by a random permutation (made by the shuffle of Fisher and Yates, a textbook step), where the entry asks for the smallest index: own, measured on the chains of RESULTS.md; `ratio_test` breaks its ties by the same permutation, as [HiGHS] does |
| simplex.rs `perturb` | [K] 6.3.1, steps 1 to 4, (6.36) to (6.40), weights (6.38), but 1 for columns of 1 and 2 entries where (6.38) has 0.01 and 0.1 (own, measured: RESULTS.md); after a stall of three refactorisation periods as there. Different: used at every cold start, on all columns also after a stall; a boxed column moves to the side of its reduced cost ([H] (3.14) takes the sign of the cost) |
| simplex.rs `correct_dual`, `correct_one` | flips of boxed variables: [K] 4.1.2; cost shift of the others: [K] 4.4, (4.36) |
| simplex.rs `price_row` | by rows or by columns depending on density: [H] 3.2.3. Own: the switch at 30 percent |
| simplex.rs `primal`, `primal_loop` | primal simplex to remove what perturbation leaves: [K] 6.3.1, last paragraph. Its ratio test is Harris's two passes, [K] 6.2.2.2, (6.14), (6.15), carried over to the primal side. Devex weights: [RW] (67), (71), (72), except that the bound 1 in (71) needs no code, as weights start at 1 and never fall. Own: half the tolerance in the first pass; random widening of bounds at degenerate vertices (bound perturbation as an idea: [H] 3.3.2) |
| simplex.rs `next_random` | `xor64` of [M] with its shifts (13, 7, 17). The state starts as its seed XOR the option `seed` (own; never 0) |
| simplex.rs `refactor` | own: logicals in place of dependent columns; the last factored basis when cancelled |
| lu.rs `factor`, `nucleus` | singletons first: [H] 2.2.5. Markowitz merit, search by ascending counts in linked lists, best of the first 4: [H] 2.2.6 (after Suhl and Suhl 1990, not opened; [K] 5.2 only refers to them). Threshold pivoting relative to the largest entry of the row, tau = 0.1: the mirror image of [H] (2.22), which takes the column |
| lu.rs `dense` | Gaussian elimination with partial pivoting, standard. Own: the switch at a quarter full, order at most 3000 |
| lu.rs `eliminate` | [K] 5.4.1, algorithms 15 and 16 (depth-first search of Gilbert and Peierls). Own: when to search and when to give the search up |
| lu.rs `update`, `btran_unit` | Forrest-Tomlin update: [K] 5.3.1, row eta (5.34), new diagonal (5.35), test (5.43) with 1e-6 as in (6.31). Own: taking the row eta from the BTRAN of the pivot row; the test against the largest spike entry |
| lu.rs `bloated` | own. Updates between two factorisations: [K] (6.26) |
| solve.rs `phase_one` | [K] 4.2.1, (4.7), algorithm 8; boxed variables fixed at 0 and free ones in +-1000: [H] table 3.4 ((4.8) of [K] has 10^4). Own: reading a ray off it, and the second problem with c = 0 |
| solve.rs `scaling` | four rounds of geometric scaling, [B] (19) and (20), then the largest entry of each column to about 1: the scheme that [B] 3.5 calls IBM MPSX. Own: rounding to powers of two, no scaling when all entries are in [0.2, 5] |
| solve.rs `refine`, `extract`, `attempt`, `polish`, `with_ray`, `solve` | own; the second search for a feasible point was proposed by the hostile review of round 2 |
| proof.rs | own: the certificates of SPEC.md. `denominator` uses continued fractions (standard) |
| mat.rs | own; drop tolerance 1e-14: [K] table 6.1 |
| tests: `Rng` | `xor64` of [M]. The test problems of Beale and Klee and Minty are as in the entry or stated in the test |
| tests/enumerate.rs `rational` | fraction-free elimination, standard |
| check/fixed.py | own: the active set from SciPy's `linprog` (HiGHS), then Gauss-Jordan elimination in rationals (standard) and a test of the optimality conditions |
| check/offsets.py `exact` | two-phase simplex method in rationals with Bland's rule, standard |
| check/src/lib.rs | own: a fixed-point accumulator over the whole range of products; the basis test is sparse, then dense elimination modulo 2^61 - 1. `xor64` of [M] in its tests |

# exact.rs
The first version was written from memory. It was discarded whole. The present file was written by another worker, who had not seen it, from the papers; it is byte for byte that worker's file (`src/lib.rs` allows its unused method `parts`). `u = 2^-53`, `eta = 2^-1074`.

- **[S]** J. R. Shewchuk, "Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates", Discrete Comput. Geom. 18, 1997; https://people.eecs.berkeley.edu/~jrs/papers/robustr.pdf, read by that worker in part (2.1, 2.4, 2.7, theorem numbers of 2.5).
- **[ORO]** T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26(6), 2005, 1955-1988; https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf.

The steps `two_sum`, `split` and `two_prod` are those of that worker's `dw.rs`: algorithms 3.1, 3.2 and 3.3 of [ORO]; in [S] they are Theorems 7, 17 and 18.

| Function | Paper | Algorithm | Section | Property |
|---|---|---|---|---|
| `Sum::add` | [S] | GROW-EXPANSION, Theorem 10, Figure 6 | 2.4 | exact; keeps the parts nonadjacent |
| `Sum::add_product` | [S] | TWO-PRODUCT, then GROW-EXPANSION twice, interleaved in one loop | 2.5, 2.4 | exact if `ab` is a multiple of `eta` (enough: `ab = 0` or `abs(ab) >= 2^-968`), else within `eta/2` |
| scaling in `add_product` for operands above `2^996`, products above `2^1023` or below `2^-968` | derived there | - | - | argued in the comments of `add_product_scaled` |
| `Sum::value` | [S]; bound derived there | sum from the smallest part up, the remark after Theorem 23 | 2.7 | relative error below `(5/3)u + u^2`, exact sign, 0 only for 0 |
| zero elimination | [S] | end of the section | 2.4 | - |
| overflow, infinities, NaN, `clear`, `parts` | none | - | - | stated in the module text |

# Test data and black boxes
Netlib LP problems, https://www.netlib.org/lp/data/ and https://www.netlib.org/lp/infeas/, expanded with Netlib's `emps.c`, which is downloaded and run, not copied into the pack; optimal values from the two tables of its readme. HiGHS 1.16.1 (highspy) was asked for status, objective, iterations and time. SciPy 1.18.1 `scipy.optimize.linprog` (it contains HiGHS 1.12.0) was asked for the active set of the problems of `check/fixed.py`. The first example of its documentation page (BSD licence) is in `tests/fixed.rs` with the numbers printed there.
