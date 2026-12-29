# Sources

## Papers and books
Opened while writing:
- M. Gu, S. C. Eisenstat, "Efficient algorithms for computing a strong rank-revealing QR factorization", SIAM J. Sci. Comput. 17 (1996) 848-869 (https://math.berkeley.edu/~mgu/MA273/Strong_RRQR.pdf; its text layer has damaged formulas): definition (5) and (6), lemma 3.1, theorem 3.2, algorithm 4, their second example (a test),
  the interchange reduced to the last column (4.2, 4.3), the count of interchanges and operations (4.4). `core.rs` does algorithm 4. The updating formulas in `Work::swap` were derived anew, in another form, and are tested against a fresh computation. SPEC.md's proofs of 1 and 3 are this paper's results, 3 written out along its proof; the bound log_f(k!) and its proof are ours.
- G. Quintana-Orti, X. Sun, C. H. Bischof, "A BLAS-3 version of the QR factorization with column pivoting", SIAM J. Sci. Comput. 19 (1998) 1486-1494 (LAPACK Working Note 114), and Z. Drmac, Z. Bujanovic, "On the failure of rank-revealing QR factorization software - a case study", ACM TOMS 35 (2008), art. 12 (Working Note 176): opened by the author of nu.la-cod-lstsq,
  not again for this pack. `qrcp.rs`'s block algorithm is the first's, its `Norms` (the sum of squares since the last computed norm) follow the second's equation 15.
- T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26 (2005) 1955-1988 (https://www.tuhh.de/ti3/paper/rump/OgRuOi05.pdf), opened on Dec 23: algorithms 3.1 (TwoSum, credited there to Knuth), 3.5 (TwoProductFMA) and 5.3 (Dot2) are check/'s `two_sum`, `two_product` and `Dot2`, step by step. For round 3 opened again, from the copy on disk: algorithms 3.1, 3.2 (Split, credited there to Dekker), 3.3 (TwoProduct, to Veltkamp) and 5.3 are `two_sum`, `split` and `step` in `src/residual.rs`; a reviewer compared the steps and the bound with the paper, Dec 23, and (5.2) and proposition 5.5 were read again on Dec 26.
- H. Cheng, Z. Gimbutas, P.-G. Martinsson, V. Rokhlin, "On the compression of low rank matrices", SIAM J. Sci. Comput. 26 (2005) 1389-1404 (https://users.oden.utexas.edu/~pgm/Pubs/2004_skeletonization.pdf), sections 1 to 3: the ID by rows and by columns, the skeleton (theorem 3 and its proof: `skeleton`), T as the solution of a triangular system (remark 4).
- D. C. Sorensen, M. Embree, "A DEIM induced CUR factorization", SIAM J. Sci. Comput. 38 (2016) A1454-A1482, as arXiv:1407.5516v2, sections 1 and 4: U = C^+ A R^+ (credited there to Stewart), as two orthogonal projections, and the bound by the sum of the two errors, of which SPEC.md's 6 is the version for the Frobenius norm.

**Who had these open.** The papers of Gu and Eisenstat, of Cheng and others and of Sorensen and Embree were open to this pack's first author, in round 1. Its second author (rounds 2 and 3) opened none of the three. The check reviewer of round 1 wrote that Gu and Eisenstat's lemma 3.1, theorem 3.2, algorithm 4 and k log_f n^(1/2) are cited rightly; the hostile reviewer of round 2 could not open that paper, and so did not check
algorithm 4, lemma 3.1, theorem 3.2, the count k log_f n^(1/2) of algorithm 5 and the operation count of 4.4 against it. That reviewer went through SPEC.md's own proofs of 1 to 6, which don't rest on the paper.
On Dec 26 the paper was opened again and the pages looked at as printed: lemma 3.1 and algorithm 4 (p. 853), theorem 3.2 (p. 854), algorithm 5 (p. 855), and in 4.4 (p. 859) the count k log_f n^(1/2) and the operations, where SPEC.md had left out a term k^2. They are as SPEC.md now says.

Cited for credit or for a theorem, **not opened**:
- M. W. Mahoney, P. Drineas, "CUR matrix decompositions for improved data analysis", Proc. Natl. Acad. Sci. USA 106 (2009) 697-702 (the page asked for a browser check).
- G. W. Stewart, "Four algorithms for the efficient computation of truncated pivoted QR approximations to a sparse matrix", Numer. Math. 83 (1999) 313-323.
- P. Businger, G. H. Golub, Numer. Math. 7 (1965) 269-276: column pivoting. W. Kahan, Canad. Math. Bull. 9 (1966) 757-801: the matrix (its form is in Gu and Eisenstat's example 1).
- N. J. Higham, "Accuracy and Stability of Numerical Algorithms", 2nd ed., SIAM 2002, theorem 8.5 and chapter 19: the backward errors SPEC.md expects.
- E. H. Bareiss, Math. Comp. 22 (1968) 565-578 (check/: integer elimination without fractions); M. R. Hestenes, J. SIAM 6 (1958) 51-90 (check/: one-sided Jacobi); P. P. M. de Rijk, SIAM J. Sci. Stat. Comput. 10 (1989) 359-371 (check/: the larger column first in each pair).

## The packs nu.la-cod-lstsq and la.svd-dense (same project and licence)
Copied from nu.la-cod-lstsq at hash **aacd7f3dbf2ddfca**, which was in review then; a defect there is one here.
- `types.rs` (`Mat`, `C64`, `zeros`, `size`; the errors are ours), `scalar.rs` (without `greater`), `house.rs`: unchanged but for the error type's name and, since round 3, the sums along columns (next paragraph). That pack has them from la.svd-dense (hash c059966255fe04f8, with its own changes), whose PROVENANCE.md, since its hash **0f9cac03fd639880**, names LAPACK's files for each function of `house.rs`: the lines below are from there.
- `qrcp.rs`: `partial` is that pack's `geqp3`, without the columns' exponents, the rule for ties and the multiplying up of tiny remainders; new are the rules for stopping and the remainder under 2^-900.
- `check/`: the numbers with exponents, orthogonality and the Jacobi rotations are from that pack's check/. New: every check of this pack's outputs. **Its `singular_values` has a defect**, corrected here: a sweep in which two columns were exchanged could count as the last, and the values were wrong without a word (384 of the 19683 matrices 3 x 3 with entries -1, 0, 1, counted by a reviewer).
- `tests/common/mod.rs`: `Rng`, `mat`, `two`, `kahan`.
- **Sums along columns, round 3.** `dotc`, `dotc_long`, `dot_block`, `squares`, `nrm2`, `halves`, `dot4`, `dot4_long`, `cdot`, `cdot_long`, `half` and the test `long_sums_of_equal_terms` in `scalar.rs` are la.svd-dense's (hash a56747578062d9af), copied from the file `dotc.rs` its author made for the packs that share this code (sha256 09cfa00e2ec35275...), unchanged but for the name of the error type.
  Its author's note on the origin: pairwise summation is common knowledge (T. F. Chan, G. H. Golub, R. J. LeVeque, Amer. Statist. 37 (1983) 242-247; Higham's book, chapter 4; both cited from memory, not opened); the code was written from the derivation of the bound, with no library's code open; the loop over one block is la.svd-dense's older `dotc`. The bound: a term goes through 1 product, at most 63 additions in its lane, 2 to join the lanes and 3 for a remainder (then at most 62 in the lane), so 68 at most,
  and d = ceil(log2(ceil(n / 256))) more for the blocks: an error of (68 + d) u |a|^T |v|, to first order; complex (130 + d). `gram` in `house.rs` was changed by this pack's second author: groups of 32 rows summed apart, 256 of them in turn, more pairwise.
- **Not taken:** anything else, so nothing of its `src/limited.rs` of that hash, the treatment of dependent columns as in R, which its author discarded later because a rule in it came from memory of a GPL routine.

## LAPACK (modified BSD licence, LICENSE-LAPACK.txt)
No file was opened for this pack; by way of the packs above (LICENSE-LAPACK.txt is the file LICENSE of LAPACK 3.12.1):

| our function | |
|---|---|
| `partial` (`src/qrcp.rs`) | the loop over blocks adapted from dgeqp3.f, the step within a block from dlaqps.f, both LAPACK 3.3.1 |
| `larfg` (`src/house.rs`) | adapted from dlarfg.f, LAPACK 3.3.1 |
| `Block::load` (`src/house.rs`) | adapted from dlarft.f, LAPACK 3.3.1: T column by column. Written from memory of it in la.svd-dense and compared with the file later. `gram`, V^H V in groups of rows, is nu.la-cod-lstsq's own |
| `Block::apply` (`src/house.rs`) | adapted from dlarfb.f, LAPACK 3.12.1: W = V^H C, T W, C - V W. From memory and compared, as above |
| `apply_q` (`src/house.rs`) | adapted from dormqr.f, LAPACK 3.12.1: the order of the blocks. From memory and compared, as above; Q^H is nu.la-cod-lstsq's |

## SciPy 1.18.1 (BSD)
The docstrings of `scipy.linalg.interpolative` were read, **not adapted**: the calls' arguments, what they return, "relative error". Everything else about it was observed by running it as a black box (`tools/probe.py`, `tools/probe_rule.py`, `tools/compare.py`). Its source, and that of the ID library by Martinsson, Rokhlin, Shkolnisky and Tygert (modified BSD, by the licence printed in its
manual, http://tygert.com/id_doc.4.pdf, of which only that was looked at), were not opened. In one probe an exception that wasn't caught printed a traceback with one line of `interpolative.py`, a call of a backend function; nothing was taken from it, and the probes catch all exceptions since.

No GPL or LGPL source was opened, and no source of MATLAB or R. (All rounds.)

## Where each loop comes from
**How the code was written.** Round 1 on Dec 23, 2026, with the papers under "Opened while writing" at hand and the copies from nu.la-cod-lstsq as a start; Ogita, Rump and Oishi's paper was opened later that day, for round 2. "From memory" means: with no text open. "Not compared" means that no published text was put beside the lines afterwards; what they rest on is the derivation named.
The loops of `partial` and `house.rs` are in the table under LAPACK. (`bounded`, `substitute` and the test of S and T in `skeleton`, all in check/, were written by a second author of this pack, who also read these tables against the code.)

| loop | origin |
|---|---|
| `Work::swap`, `fresh`, `State::next` (`src/core.rs`) | Gu and Eisenstat, algorithm 4 and lemma 3.1; the formulas for W and R11^-1 are derived in `swap`'s comment. `settle`'s rule for failures and `stale`: ours, SPEC.md, 4 |
| `Work::grow` (`src/core.rs`) | one step of QR with column pivoting (Businger and Golub), with `larfg` |
| `rotation`, `Op::turn`, `turn_back`, `norm_estimate` (`src/core.rs`); `inverse` (`src/tri.rs`) | derived in SPEC.md, "Small loops derived here". Rotations and the power method are common knowledge of the subject; as far as the author knows no code was followed, from a file or from memory. Not compared |
| `solve_upper` (`src/tri.rs`) | the form is that of `solve_upper` in nu.la-cod-lstsq's `tz.rs`, which that pack calls its own (another division and block size here); derived in SPEC.md, the same section |
| `nrm2`, `squares` (and `nrm2_asked`, `zeros_asked`, the same in pieces, ours), `exponent`, `ldexp`, `C64::recip`, the kernels, `gemm` (`src/scalar.rs`) | by way of nu.la-cod-lstsq from la.svd-dense, whose PROVENANCE.md names no source for them. What they do is plain from the definitions: a sum of squares scaled by one power of two; a complex product as the real one [Cr Ci] = [Ar Ai] [Br Bi; -Bi Br]; conj(z) / \|z\|^2 of a scaled z. Whether their authors had some code in mind isn't known to this pack's author |
| `interp`, `interp_rows`, `skeleton`, `cur` (`src/id.rs`, `src/cur.rs`) | the papers above |
| `adjoint`, `take`, `scaled`, `copy`, `Work::norms`, `volume`, `row_norms`, `keep`, `back` (`src/`), `largest` (`src/house.rs`), `residual`, `error_of`, `norms`, `finish`, `sizes` | copying, and norms and maxima by their definitions; ours, `largest` by way of nu.la-cod-lstsq. Not compared with any text |
| `reach`, `row_norms`, `product_error`, `columns`, `again` (`src/residual.rs`) | the bound S by its definition; the two products column by column, with Dot2's step; the bounds and the rule for when to use them are derived in SPEC.md, "The error's own rounding". Ours, not compared |
| `two_sum`, `split`, `step` (`src/residual.rs`) | Ogita, Rump and Oishi, algorithms 3.1, 3.2, 3.3 and 5.3, step by step, compared with the paper's text after writing, and by a reviewer on Dec 23; that the second number of the first product goes into the second one is ours. No library's double-double code was opened. check/ has TwoProduct by a fused multiply-add instead, and judges these errors in integers |
| `dotc`, `dot4`, `cdot`, `halves`, `half` and what they call (`src/scalar.rs`) | la.svd-dense's; above, "Sums along columns" |
| `Fixed`, `whole`, `scaled`, `exact_difference`, `never_below` (check/) | long integers in two's complement and schoolbook products, from the definitions; ours, written without a text or code open. Not compared |
| `product` (`src/core.rs`), `sketch` (`src/id.rs`), the products and norms in `src/front.rs` | matrix products by their definition; the sketch is a random matrix times A, as in SPEC.md, "The random version" |
| `sums`, `mul`, `minus`, `norm`, `orthogonality`, `combine`, `Ext`, `entry` (check/) | inner products with `Dot2`, and numbers with an exponent apart: by the definitions, from nu.la-cod-lstsq's check/ but for the change to `Dot2`. Not compared |
| `bounded`, `substitute`, `best_interchange` (check/) | the definition of rho_ij and Gu and Eisenstat's lemma 3.1; the substitution from SPEC.md, "Small loops derived here". From memory of nothing but these, not compared |
| `basis`, `apart` (check/) | Gram and Schmidt, repeated; derived in SPEC.md, the same section |
| `singular_values` (check/) | Hestenes, with de Rijk's order; the form of the tangent is nu.la-cod-lstsq's: from tan(2 theta) = 2 \|g\| / (x^2 - y^2), the smaller root. The last sweep's rule, the cutoff and the check of the sum are ours. Neither paper was opened, so not compared |
| `integer_rank` (check/) | Bareiss's recurrence, a_ij := (a_rc a_ij - a_ic a_rj) / (the pivot before); from memory, not compared |
| `two_sum`, `two_product`, `Dot2` (check/) | Ogita, Rump and Oishi, algorithms 3.1, 3.5, 5.3. Round 1 had `Dd` here, taken over from nu.la-cod-lstsq's check/, for which this pack's author couldn't say more than that pack does. It was replaced; the new lines were written with the paper open. The author opened no library's double-double code (QD or another) |
| `Rng` (`src/rng.rs`, tests/common) | splitmix64, below. tests/common has nu.la-cod-lstsq's, which comes from la.svd-dense |

Written from memory, without a source open, in this pack or in the ones it copies from: the three functions of `house.rs` marked above; both splitmix64, which were afterwards compared with splitmix64.c; and, a formula and not code, Bareiss's recurrence. No loop was written from memory of Numerical Recipes, GSL or another
source that isn't free, as far as this pack's author knows.

## Numbers
- splitmix64 (`src/rng.rs`): the generator of G. L. Steele, D. Lea, C. H. Flood, "Fast splittable pseudorandom number generators", OOPSLA 2014 (not opened), in the form of Sebastiano Vigna's public-domain splitmix64.c.
- 2^-26, and block sizes 32 and 48: nu.la-cod-lstsq's. 2^900, 2^-900, 2^-34 (the slack: 5.8e-11, so that |T| <= f (1 + 1e-10)), 32 interchanges between fresh computations, 48 for triangles, 10 rows over k (the entry's text), 6 steps of the power method: ours.
