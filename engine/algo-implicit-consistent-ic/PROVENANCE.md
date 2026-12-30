# Provenance
No code was adapted from any file, and no library source was open while this was written. There are no tables of constants.

| Loop | Place | Origin |
|---|---|---|
| Householder QR with column pivoting, apply Q, Q^T | src/qr.rs `Qr::new`, `reflect`, `q`, `qt` | Textbook method (treated in Golub and Van Loan, Matrix Computations, chapter 5), first written from memory, without the book; derived again in SPEC.md, "Linear algebra" |
| Squared norms of the remaining columns, summed again below 2^-20 | src/qr.rs `Qr::new` | Own derivation, SPEC.md, "Remaining norms". See the note below |
| Least-norm solution, full and deficient rank | src/qr.rs `min_norm` | Own derivation, SPEC.md, "Solution" (the result is known as a complete orthogonal decomposition) |
| Scaled norm, sum of products in eight parts | src/qr.rs `norm2`, `dot` | Own: divide by the largest entry; eight partial sums |
| Damped Gauss-Newton of least weighted norm, step halving | src/core.rs `solve` | The queue entry's description (weights, factor 1 - s/10^4); the form for deficient rank, the polishing and the stopping rules are own, SPEC.md, "Method" |
| Central differences, one-sided at a boundary | src/core.rs `jacobian` | Own; step 2^-17, near the cube root of the rounding unit, balances the truncation error h^2 and the rounding error u/h |
| Scale of the residual test | src/core.rs `state` | The entry, changed as SPEC.md says; meaning after Oettli and Prager 1964 |
| Index test | src/index.rs `local_index`, `scaled` | Own derivation from Kronecker's normal form, SPEC.md, "The index test". The first version used the matrix of Lamour, Maerz, Tischendorf 2013 with rows of the two matrices scaled apart, which was wrong (reviews of Dec 23) |
| Blocks of F_y', kernels block by block | src/index.rs `blocks`, `scaled`, `coupling` | Own: a depth-first search from rows to columns and back (textbook), and the reason for it derived in SPEC.md, "Blocks". The fault it cures (circuits in pF called `Higher`) was found by an outside reviewer, whose own repair (rows of zeros scaled up) was in the version before and is gone |
| First scaling, sweeps | src/index.rs `sweep` | Own: divide by the largest entry of rows and columns in turn (common practice) |
| Second, fitted scaling; it is part of the index test, which is made with both | src/index.rs `balance`, `log`, `power` | The idea, least squares for the logarithms of the entries, is known (A. R. Curtis, J. K. Reid, On the automatic scaling of matrices for Gaussian elimination, J. Inst. Math. Appl. 10 (1972) 118-124; recalled, not opened; they solve it by conjugate gradients). The iteration here, means of rows and columns in turn, is derived from the least squares condition in SPEC.md, "Scaling"; removing entries of rounding size before it, and the rule that `Higher` in either scaling wins, are own |
| S formed twice with an exact Jacobian | src/index.rs `scaled`, `coupling` | Own, SPEC.md, "Rounding in T and U" |
| Steps for F_y' that F feels | src/index.rs `feel`, `first_steps` | Proposed by an outside reviewer (Dec 23), who estimated the size of y' from F_y and F_y'; written afresh from the description, his file was not read. The formula, the two rounds, the smaller steps outside the domain and the guard for F curved in y' are derived in SPEC.md, "The step for y'" |
| Second look at small unknowns, plateau rule | src/core.rs `jacobian`, `plateau` | Own, SPEC.md, "Small unknowns" (the idea that rounding error grows like 1/h is common knowledge) |
| Rank modulo 2^61 - 1; exact integer elimination | tests/index.rs `rank`; tools/pencils.py `rank` | Own, plain elimination; Bareiss's fraction-free rule (textbook), recalled. The criterion with [B, 0; C, B] is derived in SPEC.md |
| Level below which entries of the kernels are 0 | src/index.rs `kernel`, src/qr.rs `last_pivot` | Own derivation, SPEC.md, "Rounding in T and U" |
| `semi_explicit` | src/lib.rs | The entry; the form "y_d given" of Brown, Hindmarsh, Petzold 1998 |
| Certificate, fourth-order differences | check/src/lib.rs `verify`, `derivative` | Own; the weights 8, -1 over 12h cancel the h^2 term of the two central differences |
| Normal equations by elimination with partial pivoting | check/src/lib.rs `min_norm_step` | Own, from d = W^2 J^T lambda (Lagrange multipliers) and plain elimination |
| Random numbers | tests/common/mod.rs | xorshift64* (S. Vigna, An experimental exploration of Marsaglia's xorshift generators, scrambled, 2016), recalled, its numbers later compared with the preprint arXiv 1402.6246; examples/problems.rs: a linear congruential generator mod 2^64 (Knuth's multiplier), recalled. Tests only, no claim depends on them |
| Fixed numbers of tests/fixed.rs | tools/fixed.py | Own, from the definitions in SPEC.md with mpmath in 50 digits (normal equations, matrices written by hand); the other numbers there are derived beside them |

Note on the norms. The version of Dec 22 updated two arrays of norms with a test like that of LAPACK's `dlaqp2` (Z. Drmac, Z. Bujanovic, On the
failure of rank-revealing QR factorization software: a case study, LAPACK Working Note 176), recalled from memory and wrongly
called our own choice here. The audit of Dec 23 found it. That code is gone. The rule now used was derived from an error bound for the
squared norm; the general idea, to update norms and compute them again after cancellation, is common to all such codes.

References
- P. N. Brown, A. C. Hindmarsh, L. R. Petzold, Consistent initial condition calculation for differential-algebraic systems, SIAM J. Sci.
  Comput. 19 (1998) 1495-1512. Known through the queue entry only; the paper was not opened.
- W. Oettli, W. Prager, Compatibility of approximate solution of linear equations with given error bounds for coefficients and
  right-hand sides, Numer. Math. 6 (1964) 405-409. Not opened; the statement used is one line: sum_j a_j e_j with
  |e_j| <= b_j takes exactly the values in [-sum |a_j| b_j, sum |a_j| b_j].
- R. Lamour, R. Maerz, C. Tischendorf, Differential-Algebraic Equations: A Projector Based Analysis, Springer 2013. Not opened; no longer used, named for the history above.
- MATLAB documentation pages of `decic` and `ode15i` (R2026b) and the R documentation page of deSolve's `daspk`: arguments, outputs, examples.
- Black box: GNU Octave 8.4 `decic` on tools/problems.py. Its help text was read, its source was not.
