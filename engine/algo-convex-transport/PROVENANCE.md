# Sources

All code was written for this pack from the papers below. No source code of any other program was read or adapted.
arXiv numbers name the version that was read.

| What | Source |
|---|---|
| Primal network simplex, spanning tree with parent, children and depth, block search pivot rule with blocks of about sqrt(arcs) | Z. Kiraly, P. Kovacs, Efficient implementations of minimum-cost flow algorithms, arXiv:1207.6381, the section on the network simplex method (strongly feasible trees, block search) |
| Idea of a perturbation that makes every transportation basis nondegenerate | F. Liu, Perturbation of transportation polytopes, arXiv:1203.0815v2, abstract and section 1. The perturbation used here and its proof (SPEC.md, claims 1 to 3) are our own |
| Capping huge costs (claims 4 and 5), the start basis, integer grids, the fixed-width integers of src/num.rs (schoolbook carry and borrow) | our own; proofs in SPEC.md |
| The series of (1+x) ln(1+x) - x for the Kullback-Leibler terms, products with the powers of 2 kept apart (`product`, `times_power`) | our own; the series is the power series of ln(1+x) integrated once, checked by check/values.py in 50 digits (UN_STIFF) |
| Quantile formulas 2.36, 2.37; Gaussian distance 2.41, 2.42; entropic problem 4.2; logarithmic iteration 4.40, 4.41; dual; barycentres 9.18 to 9.20, Prop. 9.1, Remark 9.6; unbalanced iteration 10.9; sliced distance 10.13 | G. Peyre, M. Cuturi, Computational optimal transport, Foundations and Trends in Machine Learning 11 (2019) 355-607, arXiv:1803.00567 |
| Entropic transport | M. Cuturi, Sinkhorn distances: lightspeed computation of optimal transport, NeurIPS 2013, arXiv:1306.0895 |
| Rounding to a feasible plan (Algorithm 2, Lemma 7) | J. Altschuler, J. Weed, P. Rigollet, Near-linear time approximation algorithms for optimal transport via Sinkhorn iteration, NeurIPS 2017, arXiv:1705.09634 |
| Absorption into the kernel, e-scaling | B. Schmitzer, Stabilized sparse scaling algorithms for entropy regularized transport problems, arXiv:1610.06519, section 3 |
| Sinkhorn divergence (3), symmetric update (25), sign (Theorem 1) | J. Feydy, T. Sejourne, F.-X. Vialard, S. Amari, A. Trouve, G. Peyre, Interpolating between optimal transport and MMD using Sinkhorn divergences, arXiv:1810.08278 |
| Dual of the unbalanced problem, KL proximal step | L. Chizat, G. Peyre, B. Schmitzer, F.-X. Vialard, Scaling algorithms for unbalanced transport problems, arXiv:1607.05816, duality theorem and table of proximal operators |
| Fixed-support barycentre | J.-D. Benamou, G. Carlier, M. Cuturi, L. Nenna, G. Peyre, Iterative Bregman projections for regularized transportation problems, SIAM J. Sci. Comput. 37 (2015) A1111-A1138, arXiv:1412.5154, section on barycentres |
| Free-support barycentre (formula 8) | M. Cuturi, A. Doucet, Fast computation of Wasserstein barycenters, arXiv:1310.4375 |
| Circle: weighted median (15), (16) | J. Rabin, J. Delon, Y. Gousseau, Transportation distances on the circle, arXiv:0906.5499v2 |
| Energy distance: definition and the square root convention | documentation of scipy.stats.energy_distance (SciPy); the proof of the integral formula is in SPEC.md |
| Bures distance as min over U of the Frobenius norm (Theorem 1) | R. Bhatia, T. Jain, Y. Lim, On the Bures-Wasserstein distance between positive definite matrices, arXiv:1712.01504 |
| Gaussian barycentre (Theorem 4.2) | P. C. Alvarez-Esteban, E. del Barrio, J. A. Cuesta-Albertos, C. Matran, A fixed-point approach to barycenters in Wasserstein space, arXiv:1511.05355 |
| The same iteration on a factor F of S, with polar factors (SPEC.md, section 5) | our own reformulation; proof in SPEC.md |
| Bound for the rounding in the stopping test of `sinkhorn_unbalanced` | our own count of roundings, SPEC.md, section 4 |
| Jacobi rotation | C. F. Borges, An improved formula for Jacobi rotations, arXiv:1806.07876 (its standard formula, not the improved one) |
| One-sided Jacobi method for the polar factor | W. Gao, Y. Ma, M. Shao, A mixed precision Jacobi SVD algorithm, arXiv:2209.04626, section 2, Algorithm 1 |
| Partial transport with dummy points (Prop. 1) | L. Chapel, M. Z. Alaya, G. Gasso, Partial optimal transport with applications on positive-unlabeled learning, arXiv:2002.08276; our condition on the dummy cost is proved in SPEC.md |
| Gromov-Wasserstein: cost by matrix products (Prop. 1) | G. Peyre, M. Cuturi, J. Solomon, Gromov-Wasserstein averaging of kernel and distance matrices, ICML 2016, PMLR 48 |
| Conditional gradient with exact line search (Algorithms 1, 2) | T. Vayer, L. Chapel, R. Flamary, R. Tavenard, N. Courty, Optimal transport for structured data with application on graphs, arXiv:1805.09114 |

Named by the entry but not read: Bonneel et al. 2011; Ahuja, Magnanti, Orlin 1993. Nothing here rests on them.

Compensated summation (`Sum` in src/lib.rs): A. Neumaier, Rundungsfehleranalyse einiger Verfahren zur Summation endlicher Summen, ZAMM 54 (1974) 39-51, section 2, method IV,
formula (IV,1) (read in the author's scan, arnold-neumaier.at/scan/01.pdf). The formulas agree with ours, also in which term is the larger one; our addition is that a sum
that overflows is handed out without its correction. No error bound from the paper is used.
The generator splitmix64 in tests/robust.rs: G. L. Steele, D. Lea, C. H. Flood, Fast splittable pseudorandom number generators, OOPSLA 2014, 453-472, figure 16
(read; its function mix64variant13 and GOLDEN_GAMMA: the constants and shifts agree). It, and the multiplier in tests of tests/round3.rs and tests/range.rs, only make test data; no result rests on them. No file was copied.

**Black boxes asked** (called, source not read): SciPy 1.18.1 `linprog` (HiGHS), `linear_sum_assignment`,
`stats.wasserstein_distance`, `wasserstein_distance_nd`, `energy_distance`; mpmath for 50-digit arithmetic. Python POT and R transport,
named by the entry, are not installed here (and R is not used at all), so there is no comparison with them.

For the comparison in MERGE.md only documentation was read: SciPy 1.18.1's docstrings, MathWorks' reference page of `matchpairs`, and the help pages of the CRAN package
`transport` (`transport`, `wasserstein`, `wasserstein1d`). No text was copied.

`tests/reference/mod.rs` is written by check/values.py from the second methods in check/second.py.
