# Basis of each step
Rows 1-60 written 2026-12-25 05:34 UTC, before the code. "obs X" = program X in out/observed/*.R, answer in the .txt beside it. HP = help page. H87 = Higham, SIAM Review 29 (1987). HT = Higham/Tisseur, SIMAX 21 (2000). L89 = Li, LAPACK Working Note 89. L169 = Drmac/Veselic, Working Note 169. LUG = LAPACK Users' Guide.

| # | Step | Basis |
|---|---|---|
| 1 | reflector v = s x/r + e1, H = I - vv'/v1, diagonal -s r | derivation in DESIGN; obs A1, A2 (both signs of x1) |
| 2 | LINPACK form: v below the diagonal, v1 in qraux; LAPACK form: v/v1 and tau | LUG 5.4 (v1 = 1); obs A1 against A8 |
| 3 | LINPACK form: no reflector in the last row; qraux of a column without reflector = length of its rest | obs A4, A5, A6 (wide), A3 (zero) |
| 4 | LAPACK form: H = I if all below x1 is zero, sign kept | LUG 5.4 (tau = 0); obs B7 (diag, (5,0)) against (3,4) |
| 5 | dependent if rest < tol x own first length (strict); moved to the end, order kept | HP qr; obs B4 (0.9999 / 1.0001, column large and small), A10, B5, B6 (tol 1 -> 2, tol 2 -> 0) |
| 6 | LAPACK = TRUE: longest rest next, first of equals; rank min(n,p). Lengths that are equal but for rounding: DIFFERENCES.md | HP qr; obs A9, B7 |
| 7 | qr(): text to numbers with warning; NULL, function, NA, Inf: error; dimnames kept, columns permuted; names of a vector become row names | obs B6, I4, H1 |
| 8 | qr.Q, qr.R, qr.X: extents, Dvec, complete, ncol, names | HP qraux; obs H1, H2, H4, H5, H6 |
| 9 | qr.X with pivoting: ncol below ncol(X) is an error, else columns go back | obs I2, H6 (error and value) |
| 10 | qr.coef: solves R b = Q'y on the first rank columns, NA for the others, names | HP qr; derivation; obs H1, H5, I3, H8 |
| 11 | qr.fitted, qr.resid: first k columns of Q; k = 0 or rank 0 gives y back, k below 0 or above the rank error (row 88); not for LAPACK | HP qr; obs H1, H2, H6, H8 |
| 12 | qr.qy, qr.qty: vector with names; LAPACK: one-column matrix | obs H1, H6 |
| 13 | NA/Inf in y: qr.coef NA/NaN, the others an error. Without LAPACK only; LAPACK = TRUE: row 137 | obs H3 |
| 14 | qr.solve: error if rank < min(n,p); NA coefficients become 0; b missing: inverse, square only | obs H7, I3 (rank 1 of 2 x 3; rank 2 of 2 x 3), H5 |
| 15 | svd: A P = QR, Jacobi on R', U = QZ, V = PW | L169 section 5 (algorithms 1, 2); derivation: XZ = W S gives R = Z S W' |
| 16 | rotation that makes two columns orthogonal; stop at relative cosines of rounding size | L169 section 2; derivation: tan 2t = 2 x'y/(y'y - x'x) |
| 17 | start with eigenvectors of the Gram matrix | derivation: orthogonal factors don't change singular values; Jacobi ends the work |
| 18 | descending d; nu, nv capped, 0 leaves the part out; components | HP svd; obs A12, B10, B11 |
| 19 | svd errors: NA, Inf, text, extent 0, LINPACK given | HP svd; obs B10 |
| 20 | (withdrawn, replaced by row 84) | - |
| 21 | completion of U, V: any orthonormal completion | derivation: the basis is free |
| 22 | eigen, symmetric: T = Q'AQ, then eigenpairs of T | LUG 2.4.4 (stages) |
| 23 | joining: D + gg', g = couplings of row 127; its values are the zeros of 1 + sum g_i^2/(d_i - x), the vector to a zero x is parallel to (D - x)^-1 g; couplings that count as 0 and poles that count as equal are taken out first (rows 128, 129) | L89 introduction, eq. 1-3 (with rho = 1), which also says that poles must differ and no weight may be 0; derivation in rows 127-129 |
| 24 | roots by rational interpolation at the two next poles, kept in a bracket; weights again from the roots. Start and stop: row 130 | L89, section on solvers (interpolation with the value and slope on both sides of the root); derivation (Loewner: weights from the characteristic polynomial; they give squares, the sign of each coupling is that of the old one). The last root has one pole beside it only: f is replaced by c + s/(d - x) with its value and slope; a step that leaves the bracket is replaced by its middle |
| 25 | (withdrawn: no shifts and no chain of rotations in the symmetric case any more; replaced by rows 115, 116) | - |
| 26 | sign of vectors, symmetric matrix from size 3 on: row 109 | decided by the project: the largest entry is positive; the page leaves the sign free: see row 109 |
| 27 | order descending; equal values of a diagonal matrix: row 85 | HP eigen (values, sorted in decreasing order) |
| 28 | (at the join: size 1 and 2 are the part `linear`'s) | - |
| 29 | (at the join carried out by `lib/_rill/parts/linear/symmetric.py`, one test for both parts) symmetric missing: rows 1, 2, n - 1, n first (row 131), then the whole: equal up to 100 eps in all.equal's mean relative difference; dimnames play no part (corrected 05:42) | HP eigen, isSymmetric, all.equal; obs G5 (100/101), H13, G4 |
| 30 | general matrix: Hessenberg, double shift, Schur form (scaling: rows 80, 81) | LUG 2.4.5 (stages); derivation (implicit double shift: first column of (H-aI)(H-bI)) |
| 31 | eigenvectors by back substitution, length 1 | LUG 2.4.5 stage 3; HP eigen; derivation |
| 32 | complex vectors: phase by row 110; conjugate pair with positive imaginary part first | obs B3, F0-F3 (800 matrices: always); A14 (the order of the pair) |
| 33 | order by descending modulus | HP eigen; obs B3 |
| 34 | (at the join: size 2 is the part `linear`'s) | - |
| 35 | (at the join: the arguments of eigen() are read by the part `linear`; this part gets finite numbers, `symmetric` and `only.values`) | - |
| 36 | chol: columns of R from the upper triangle; pivot <= 0 is an error naming the order; NA goes through | HP chol; case 10; obs A15, G6 |
| 37 | pivot = TRUE: largest diagonal, first of equals, swapped; stops at value <= tol (first one: <= 0); default n * eps/2 * max diag | HP chol; obs G6, G7, A17 |
| 38 | chol(pivot = TRUE) beyond the rank: the rows of R are 0 | HP chol, NOTE (rows beyond the rank are zeroed; before that a program should use the first rank rows only); decided by the project: they are 0: `chol(matrix(c(4, 7, 7, 2), 2), pivot = TRUE)` ends in 0, R prints -10.25. Code: before this row |
| 39 | pivot as a whole number 0 or 1, else error; attributes, warning | cases 3, 6; obs I1, G6 |
| 40 | backsolve, forwardsolve: k, triangle, transpose, results without names | HP backsolve; obs A18, G8 |
| 41 | no skipping of zero right-hand entries: 0 times NA or Inf counts (corrected 05:42) | obs I8 (both ways of transpose) |
| 42 | norm: O, I, F, M, 2; one letter only | HP norm; obs A19, G9 |
| 43 | norm(), all types: NA if the matrix holds one, else NaN if it holds one | decided by the project: `norm(matrix(c(1, NaN, 3, 2), 2), "2")` is NaN, R prints NA. Type "2" gave NA for NaN until this round |
| 44 | complex matrices in norm | obs A19, G9 |
| 45 | kappa: estimate from R, algorithms 3.1 and 3.2, weights 1 | H87 section 3; obs I6 (150 of 150), I7 |
| 46 | wide matrix: of the transposed | obs I7, H11 |
| 47 | exact: largest over smallest singular value; other norms: norm(z) norm(inverse) | HP kappa; obs H11, I5 |
| 48 | method "direct": 1/rcond; triangular: estimate of that triangle | HP kappa; obs H11, I5 |
| 49 | LINPACK = FALSE: Hager-Higham estimate of R | HP kappa; obs H11 |
| 50 | rcond: 1/(norm(A) est(norm of inverse)), estimate with the alternating vector. The search stops after 5 rounds, when the estimate doesn't grow, and when the signs repeat | HT algorithm 2.1 and eq. 2.1; the three stops: the text after algorithm 2.1 (repeated signs), step (1) of algorithm 2.4 (no growth), "itmax = 5" in the section on experiments; obs I6 (149 of 150). Sign of 0: row 101 |
| 51 | rcond: not square: of R; zero pivot 0; extents 0: Inf; triangular | HP kappa; obs H10, A20, I7 |
| 52 | (at the join: determinant() is the part `linear`'s) | - |
| 53 | (at the join: determinant() is the part `linear`'s) | - |
| 54 | inverse for kappa: singular if rcond < eps | HP solve (tol), HP kappa (Moler example); obs I5 |
| 55 | La.svd: vt instead of v | HP svd; obs A12 |
| 56 | complex input of qr, svd, eigen, chol, rcond, kappa: refused | not written |
| 57 | (replaced by rows 104, 105; refused only for a lower triangle) | - |
| 58 | qr(LAPACK = TRUE) with NA or Inf: refused | obs B7 only |
| 59 | matrix scaled by a power of 2 before svd and eigen | derivation: exact, avoids overflow; obs I10 (1e200, 1e-310) |
| 60 | negligible off-diagonal: below eps times its neighbours' size | derivation: a change of that size is backward stable |
| 61 | sign of singular vectors: row 109 | decided by the project: the largest entry is positive; the page leaves the sign free: see row 109 |
| 62 | text, logical, list and data-frame arguments turned into numbers; which functions refuse text | obs B6, B10, I4, G3, G8, H10 |
| 63 | flags: one value, NA and NULL are errors, "TRUE"/"T" count; pivot of chol() differs (row 39) | obs G3, G8, H2, I1, I10, H11 |
| 64 | NA in the data gives NA, NaN gives NaN, where the result depends on it | obs G9, H3, I8; mixed cases: own rule |
| 65 | kappa: norm "2", "F", "M" or unknown without exact: 1-norm estimate and a warning; NA an error | obs H11 |
| 66 | qr.R of a matrix without columns has one row; without rows an error | obs H4 |

Rows 62-66 written 05:42, before decomp.py.

| # | Step | Basis |
|---|---|---|
| 67 | dependent columns, once at the end, get reflectors of their own, not counted in rank; qraux of a column without reflector: length from its own row or the last row on (05:46) | obs compare seed 1 (6 x 3 and 5 x 4 of lower rank; 2 x 5, 1 x 4), A3, A7 |
| 68 | rcond, kappa of a matrix that isn't square: `triangular` plays no part, R is the triangle; tol of qr must be finite | obs compare seeds 1, 2; H10 |
| 69 | the same as row 38: one rule for every rank, rank 0 included | decided by the project: as row 38, with its example. Code: before this row |
| 70 | one value only: k of qr.fitted, ncol of qr.X, and tol of qr (our own choice: R takes several); `complete` of qr.R no text; any LINPACK given stops; La.svd of a data frame stops; qr.X(ncol = 0) has NULL column names | obs compare seed 4; tol: own |
| 71 | a column of zeros is dependent for every tol > 0, for tol = 0 not | obs J1, A3 (05:49) |
| 72 | chol(pivot = TRUE): an error if the upper triangle holds NA, NaN or an infinite value | decided by the project: `chol(matrix(c(4, 1, NA, 3), 2), pivot = TRUE)` is an error, R goes on without one; HP chol (only the upper triangle is used). Code: before this row |
| 73 | without LAPACK (LAPACK = TRUE: row 137): a right-hand side with NA, NaN, Inf goes through the same formulas by plain IEEE sums, instead of NaN everywhere | obs K1, compare seed 2 (-Inf) (05:49) |
| 74 | class "eigen" prints a heading and the list without its class; digits is passed on. At the join: Rill's own print() does it | CASES 5, 7, 42 |
| 75 | Dvec: no text, no data frame, no larger matrix; a longer plain vector is cut | obs compare seeds 6, 9 (stops) and 1 (cut) |
| 76 | a column below 2^-960 is scaled by 2^200 before the reflector is made: subnormal lengths have few digits | derivation: x/r needs r to full precision; test.py accuracy (scale 1e-300, rank deficient) |
| 77 | (at the join: determinant() is the part `linear`'s) | - |
| 78 | the estimate behind kappa() works on the triangle scaled by a power of two: the condition doesn't depend on scale | derivation; obs L2 (1e300, 1e-300) |
| 79 | svd of one column: v = 1; of one row: u = -1 if the first value is not negative, else 1; if all others are zero, v = 1 there | obs compare seeds 1-10 (130 one-column, 48 one-row), M1 |

Rows 67-73 and 77-78 were written just before their code, rows 74-76 and 79 in the same step as their code, right after the runs they name (05:49 to 05:58); that breaks the order asked for by TASK.md for these four rows.

# Round 2
Rows 80-97 written 2026-12-25 06:45 UTC, before their code. Changed above, as the second reader asked: rows 11, 20, 21, 26, 27, 30. JLL = James, Langou, Lowery, "On matrix balancing and eigenvector computation", arXiv 1401.5766. "obs2 X" = program X in observed2/*.json, answers beside it.

| # | Step | Basis |
|---|---|---|
| 80 | general eigen, scaling: D^-1 A D with powers of 2; the size of a row and a column is its Euclidean length with the diagonal; factor = power of 2 nearest to sqrt(r/c); the most uneven index first; ends when every factor is 1 | JLL section 2 (f = sqrt(r/c) minimises f^2c^2 + r^2/f^2; powers of 2 are exact) (also: diagonal included, 2-norm; the section number was wrong before round 3). Order and end: our own; derivation: a factor other than 1 always lowers the Frobenius norm, for g^2 <= 2r/c and r >= 2c give (r^2 - a^2)/g^2 > c^2 - a^2, so it ends. Exponents stay within 400: what is lost to underflow is then below 2^-270 of the norm |
| 81 | the scaled result counts only if every residual, measured on the matrix without scaling, is within 10 n eps times its longest column; else the work is done again without scaling | JLL section 4 (the backward error can grow by cond(D)); our own bound of DESIGN; without scaling the steps are orthogonal, hence backward stable |
| 82 | double shift that makes no headway (the smaller of the two last subdiagonal entries not halved in 10 steps): one step with a pair of shifts drawn from the disc whose radius is the size of the block's last two rows | derivation: a step with any shifts is an orthogonal similarity, so no accuracy is lost; a matrix that a step maps to itself is a fixed point for that pair of shifts only (example: the cyclic permutation, obs2 test in test.py). Own numbers; the generator has a fixed seed, so results repeat |
| 83 | limits: 300 steps (general; 90 before round 3), 60 sweeps, 200 root steps; then an error. 5 rounds of the estimate of row 50. `level`: 100 rounds, then the work goes on with the factors reached | own: no endless call; the 5: HT, section on experiments |
| 84 | sign of the columns of U, V: row 109; one row or column: row 79 | decided by the project: the largest entry is positive; the page leaves the sign free: see row 109 |
| 85 | diagonal matrix from size 3 on: values descending, of equal ones the later place first, vectors are columns of the unit matrix (size 2: row 28) | decided by the project: `eigen(diag(3))$vectors` has the unit vectors of places 3, 2, 1; the page leaves order and sign free, R's weren't compared again. Code: before this row |
| 86 | sign of vectors of a general matrix, from size 3 on: rows 109, 110 | decided by the project: the largest entry is positive; the page leaves the sign free: see row 109 |
| 87 | negligible, second test: below eps^2 times the largest entry | derivation: such a change is far below the rounding error of the matrix |
| 88 | qr.fitted() with k below 0: an error, for every number below 0 (-0.5 too), before y is looked at | decided by the project: `qr.fitted(q, y, k = -1)` is an error, R gives zeros; HP qr (k is the effective rank). -0.5 passed as 0 until this round |
| 89 | back substitution: the vector is divided by its largest entry when that passes 1e100 | derivation: a vector's length is free; the square of 1e100 is still a number |
| 90 | (withdrawn with row 25: the tearing goes down to size 1) | - |
| 91 | 0 rows or columns: memory is asked for the columns as such, one column counting as rows + 8 numbers | derivation: an empty Python list takes 64 bytes; finding 3 |
| 92 | kappa estimate: y is brought to size 1 by a power of 2 before R x = y | derivation: only the ratio of x to y counts; obs2 P ka (1e155 to 1e307) |
| 93 | is.qr: a list with class "qr"; as.qr: always an error; solve.qr(a, b): qr.solve() for an object of class "qr" only | HP qr; obs2 Q qrs, P is |
| 94 | qr.coef, qr.solve: data frame of several columns as y: its columns as numbers (factor: as text), result without column names; a single column in the QR gives a plain vector without names | obs2 Q df, b3 |
| 95 | (at the join: determinant() is the part `linear`'s) | - |
| 96 | eigen of a complex Hermitian matrix: unitary reflectors to a tridiagonal matrix, phases taken out to make it real, then as for a real one; only the lower triangle and the real diagonal are read | HP eigen (symmetric), LUG 2.4.4 (Hermitian: real tridiagonal T); derivation: x = p r w with p = x1/|x1|, v = x/(p r) + e1, H = I - vv*/v1, Hx = -p r e1; T = D S D* with d(k+1) = d(k) e(k)/|e(k)|. obs2 E |
| 97 | vectors of a Hermitian matrix, from size 3 on: row 110; diagonal matrix: row 85 | decided by the project: as rows 110 and 85, with their examples |

# Round 3
Rows 98-106 written 2026-12-25 07:13 UTC, before their code. Changed above, as the second reader asked: rows 50, 57, 80, 83. "obs3 X" = file X in observed3/.

| # | Step | Basis |
|---|---|---|
| 98 | general eigen, when the iteration makes no headway (row 82): from then on an entry below the diagonal also counts as zero if it is at most g = eps |H|, |H| the Frobenius length of the whole matrix; every further round without headway doubles g, up to 16 eps |H|; as soon as something splits off, the strict test of row 60 alone holds again | HP eigen, Details: a real asymmetric x with repeated real eigenvalues may be computed as a similar matrix with complex conjugate pairs (all one can hope for is a solution to a problem close to x); derivation: H + E with |E| <= g has the eigenvalues of a matrix whose distance from A is g, since all steps are orthogonal; each step itself already costs a few eps |H|, so g is of the size of errors made anyway. It isn't used from the start, because small entries of a graded matrix carry digits (row 60 keeps them). Finding 1; obs3 repeated.py |
| 99 | back substitution, block of 2 rows: solved by elimination with the largest of the four entries as pivot; either pivot, the first or the second, is replaced by the floor when it is below it | derivation: with M nearly singular and a right-hand side in its range (repeated value with a full set of vectors) both numerators and the determinant of Cramer's rule are rounding noise, and their quotient is any number; elimination with the largest pivot solves (M + E) x = r with E of size eps |M|, and the floor changes M by no more than that. Found by obs3 repeated.py: wrong vectors, not seen in rounds 1 and 2 |
| 100 | in calls with vectors the residual is measured for every matrix, scaled or not (only.values gives nothing to measure); if the scaled work misses the bound of row 81 it is done again without scaling and the better of the two counts; if that one is still above 1000 n eps |A|, eigen() stops with an error | derivation: a residual is a proof of the backward error, whatever happened before; own limit. A wrong vector must not leave the function silently |
| 101 | rcond: the estimate is made for the matrix as it is given; a sum of exactly 0 counts as positive | HT page 1187, section 2: sign(A) has the element 1 where a >= 0 and -1 where a < 0 (opened 2026-12-25 07:58); decided by the project: the matrix as it is given, whichever estimate R takes: `rcond(matrix(c(85.7,14.5,91.4,46.7,82.9,30.1,25,89,45.5), 3))` is 0.2949614, R prints 0.2823590. Code: before this row |
| 102 | rcond, norm "I": the same elimination of A, with the solves of A and A' in each other's place | derivation: the largest row sum of B is the largest column sum of B'; the largest row sum of A^-1 against its estimate: test.py, round4, point 3 |
| 103 | rcond, triangle: solved as it stands, no exchange | HP kappa (the triangle is used); derivation as in 101; test.py, round4, point 4 |
| 104 | kappa, norm "I", LINPACK = FALSE: 1/rcond of the triangle with norm "I" | HP kappa (norm, LINPACK) |
| 105 | kappa, norm "I", default estimate: the 1-norm estimate of row 45 for the turned triangle, whose rows are the columns of R. R' is a lower triangle; read from the last row and column to the first it is an upper one, which row 45 takes. For a lower triangle L the turned one is an upper triangle already. Numbers on the other side of the diagonal aren't read | HP kappa (norm "I" for the infinity norm); HT section 1, end: the infinity norm of A is the 1-norm of A'; derivation: with J the exchange matrix |J T J| = |T| in the 1-norm, and (J T J)^-1 = J T^-1 J. decided by the project: the infinity norm, as the page promises, by this estimate: `kappa(matrix(c(0, 2, 4, 2, -9, 5, -4, 4, -8), 3), norm = "I")` is 9.306472, R prints 3.124983 |
| 106 | only.values: the steps act on the block at work only | derivation: after a split the values of a block triangular matrix are those of its diagonal blocks |
| 107 | double shift, first column of (H - aI)(H - bI) with p = h11, block (a b; c d) for the shifts: (p - a)(p - d) - bc + h12 h21, h21 ((p - a) + (h22 - d)), h21 h32 | derivation: p^2 - p(a + d) + ad - bc = (p - a)(p - d) - bc. With values nearly equal the left form loses all digits (terms of size p^2, a result near 0) and the steps lead nowhere; this was the cause of finding 1. obs3 repeated.py with the strict test only: 5 of 13,200 don't end, before about 1 of 5 |

Row 107 was written 07:17, after its line of code had been tried; the limit in row 83 went from 90 to 300 at the same time (Jordan blocks: 3 of 34,500 needed more than 90 steps).
| 108 | kappa of the QR of a wide matrix: the whole of R, min(n, p) rows and all p columns; then as for a wide matrix (row 46). exact: singular values of that R | HP kappa (condition of the R of a QR decomposition; ratio of singular values); derivation: A P = Q R with Q square and orthogonal, so R has the singular values of A. decided by the project: `kappa(qr(matrix(c(1, 2, 3, 4, 5, 7), 2)))` is 30.38489; R wasn't compared |

Row 108 and the change of rows 104, 105 were written 07:21, before their code.

# Round 4
Rows 109-111 and the new text of rows 11, 26, 27, 32, 34, 38, 43, 50, 61, 69, 72, 77, 84, 85, 86, 88, 95, 97-101, 105, 108 written 2026-12-25 07:58 UTC, before the code of this round. Where a row says "Code: before this row", its code was handed over with ANSWERS.md and is older than the row. HT was opened at https://eprints.maths.manchester.ac.uk/321/1/35608.pdf, pages 1185-1190.

| # | Step | Basis |
|---|---|---|
| 109 | sign of real vectors: take the first entry whose size is at least (1 - 1e-8) times the largest size in the vector; it is positive. Used for eigen() of symmetric and general matrices from size 3 on, and for svd() with more than one row and column: there the vector is the column of u, and v changes with it, also when u isn't asked for | HP eigen (vectors are defined up to a scalar of modulus one), HP svd (the sign of a left vector may change together with the right one); decided by the project: nothing but the vector is looked at: the first column of `svd(matrix(c(-6, 2, 5, -5), 2))$u` is 0.8357365, -0.5491306, R prints -0.8357365, 0.5491306. The margin makes entries equal but for rounding count as equal |
| 110 | phase of complex vectors, from size 3 on: the entry chosen as in row 109, by modulus, becomes real and positive | HP eigen (scalar of modulus one); decided by the project: as row 109 |
| 111 | an entry 0 stays 0, not -0, when a sign changes | own: the sign of a zero says nothing |

Row 112 written 2026-12-25 08:03 UTC, before its code; found while the differences were counted, not by the reader.

| # | Step | Basis |
|---|---|---|
| 112 | Jacobi rotation of two columns of very different length: sqrt(1 + q^2) as the length of (1, q), so that q^2 can't overflow; a column shorter than 2^-960 (the matrix is scaled to size 1 before) isn't turned any more: its length stays as the singular value, its vector is a completion (row 21), with the sign that leans to the column | derivation: row 16 with t = 1/(q + sqrt(1 + q^2)); for q above 1e154 q^2 is infinite, t is 0 and the loop never ends. Columns below 2^-960 have entries near the subnormal range, where a rotation can't make them orthogonal to rounding; so its direction holds no reliable digits; any other direction changes the matrix by less than 2^-959 of its norm, far below eps |
| 113 | general eigen: after the balancing of row 80 the matrix is brought to size 1 once more by a power of 2 | derivation: row 59; the balancing may lower the norm by hundreds of orders (example: size 5 with entries from 4e-310 to 1e-100), and then products of two entries underflow and the double shift stands still |
| 114 | rcond: if a solve with A or A' leaves the range of numbers (infinite or NaN), the estimate of the inverse is infinite, the result 0 | derivation: the inverse is then larger than 1e308 divided by the size of the right-hand side; a NaN mustn't be lost in a comparison |

Rows 113, 114 written 08:04 UTC, before their code; found by the test of row 112.

# Round 5
Rows 115-126 written 2026-12-25 08:27 UTC, before the code of this round; the changes in rows 25, 83, 90 and the list of sources (L154 left out: no row used it) at the same time. "obs5 X" = file X.json in observed5/, answers in X.ans.json.

| # | Step | Basis |
|---|---|---|
| 115 | eigenpairs of a tridiagonal T: torn in the middle again and again until every piece has size 1, whose value is its entry and whose vector is (1); the pieces are then joined by rows 23, 24 | L89 introduction, eq. 1-3 (D + rho zz', its values are the zeros of the secular function); derivation: with b the entry at the tear, s its sign, T = diag(T1', T2') + abs(b) ww', w = (0..0, 1, s, 0..0)', where T1' has abs(b) taken from its last and T2' from its first diagonal entry. With Ti' = Zi Di Zi' this is Z (D + abs(b) uu') Z', u = (last row of Z1, s times first row of Z2). It holds for every size from 2 on, so no other method is needed for small pieces |
| 116 | values alone: of each piece only the first and the last row of Z are kept | derivation: u of row 115 needs no other rows. After a join Z = diag(Z1, Z2) U: its first row is (first row of Z1, 0) U, its last row (0, last row of Z2) U. Work n^2, memory a few n |
| 117 | (withdrawn: the limit 8 eps and the test of pairs had no source; replaced by rows 127-129) | - |
| 118 | qr.resid() with rank 0: y comes back as it was given (any length: row 133), NA, NaN, infinite values and type included | obs5 missing (rank 0: 1 NA; 1 NaN; NaN NA), types (integer, logical stay); other side: rank 1 stops |
| 119 | qr.fitted(): NA, NaN or infinite values in y are an error for every rank and every k, 0 included; with finite y rank 0 and k = 0 give y as numbers | obs5 missing (rank 0 and k = 0 stop with NA, NaN, Inf; 1 2 with 1 2), types (integer y gives double) |
| 120 | qr.fitted, qr.resid, qr.qy, qr.qty: the result keeps all attributes of y (time series, class, table, one extent); qr.coef, qr.solve, backsolve don't. With LAPACK = TRUE: row 12 | obs5 attributes (ts, table, Date, own class, array of one extent, matrix with an attribute of its own) |
| 121 | kappa() of a fit of class "lm": kappa() of its component qr | HP kappa (method for class "lm"); obs5 types, edge lm (9.460068; exact 7.46874) |
| 122 | (at the join carried out by `lib/_rill/parts/linear/symmetric.py`, one test for both parts) a complex matrix counts as Hermitian if rows 1, 2, n - 1 and n pass row 131 and the mean size of the differences is at most 100 eps of the mean size of the entries that differ | HP isSymmetric (tol = 100 * .Machine$double.eps, conjugates for a complex matrix); obs5 types, herm (relative change 2.2e-14 yes, 2.25e-14 no) |
| 123 | qr() of an object that is a QR already: an error | obs5 types (qr of qr) |
| 124 | norm(NULL, "2") is 0; the other types stop | obs5 types (norm NULL) |
| 125 | svd: from 40 columns on the start of row 17 and the test of all pairs by one product; below, none | own, by timing; rows 15-17 give the same result up to rounding on both ways (test.py round5: sizes 38 to 42) |
| 126 | a 2 x 2 block (a b; c d) of the Schur form with real values: rotated so that its first column is a vector to z = d + t, t = p + sign(p) sqrt(q), p = (a - d)/2, q = p^2 + bc; pairs if q < 0: d + p +- i sqrt(-q) | derivation: z^2 - (a + d) z + ad - bc = 0 gives z - d = p +- sqrt(q); the second line of (H - zI)x = 0 is c x1 = (z - d) x2, so x = (t, c). The sign of p makes t a sum of like signs |

Rows 121 to 126 describe code that is older than the row (the reader's list of steps without one); 115 to 120 were written before their code.

# Round 6
Rows 127-130 and the changes in rows 23, 24, 117 written 2026-12-25 08:47 UTC, before the code of this round.

| # | Step | Basis |
|---|---|---|
| 127 | couplings: with b the entry at the tear and s its sign, g_i = sqrt(abs(b)) times the last entry of vector i of the upper piece, or s sqrt(abs(b)) times the first entry of vector i of the lower piece. The joined matrix is D + gg' without any factor in front | derivation: row 115 gives D + abs(b) uu' with u = (last row of Z1, s first row of Z2); g = sqrt(abs(b)) u, so gg' = abs(b) uu'. s^2 = 1, so the sign only has to be right within g |
| 128 | what a join may lose: L = eps S, S = max abs(d) + g'g, but S at least 2^-800. The smallest couplings are set to 0 together, as many as fit into 2 abs(g) sqrt(sum of their squares) <= L | derivation: S bounds the norm of D + gg' (triangle inequality), and storing its entries alone costs eps S / 2; so L is the size of an error that is there anyway. Let h be g with a set of entries set to 0, k = g - h, h'k = 0. gg' - hh' = gk' + kh', norm <= abs(k)(abs(g) + abs(h)) <= 2 abs(g) abs(k), abs(k)^2 = the sum of the squares dropped. The limit is on the whole set, not on each entry, so a join loses at most L here for any size. Floor: T has size 1 (row 59), a change of 2^-852 is far below eps, and the squares of the couplings kept, >= (L / (2 abs(g)))^2, stay above 2^-910 |
| 129 | poles that count as equal: from the smallest on, all poles within L of the first of the group form a group. One reflector (row 1) on the group takes its couplings into the first member; the vectors of the group are multiplied by it, the values stay | derivation: for the group's block, H D H - D = H(D - m)H - (D - m), m the middle of the group, norm <= 2 (spread / 2) = spread <= L; groups are disjoint, so the whole change is <= L. H is orthogonal and takes g of the group to (r, 0..0)'. What remains has poles more than L apart and no coupling 0, as eq. 1 needs. With row 128 a join changes the matrix by at most 2 L, all joins (log2 n levels, disjoint on each) by at most 2 L log2 n |
| 130 | a root: the search starts in the middle between the poles; the sign of the function there tells the nearer pole, and distances are measured from that one. It stops when abs(f) <= 4 eps (1 + sum of abs(g_i^2 / (d_i - x))), or when the bracket has no number left inside, or after 200 steps | start: derivation: f grows from -infinity to +infinity between two poles, so one value in the middle decides the half (L89 measures from the nearer pole too). Stop: derivation: a rounded difference, a rounded quotient and the rounded square give every term a relative error of at most 2 eps, the sum is exact but for eps of the result; f can't be known better than 2 eps (1 + sum), 4 is twice that. L89, section "Two Stopping Criteria", names a limit of this kind, by Gu and Eisenstat, with the factor n, and says that n is too much for large n |

Rows 131-135 and the changes in rows 13, 29, 118, 122 written 2026-12-25 08:49 UTC, before their code. "obs6 X" = file X.json in observed6/, answers in X.ans.json.

| # | Step | Basis |
|---|---|---|
| 131 | (at the join carried out by `lib/_rill/parts/linear/symmetric.py`, one test for both parts) before the whole matrix, each of rows 1, 2, n - 1 and n is compared with the column of the same number, by the measure of row 29 (only the entries of that row), limit 800 eps; one that fails makes the matrix general. The same with conjugates for complex ones | HP isSymmetric (tol1 = 8 * tol, "pre-tests the first and last few rows"); obs6 ask2: one small uneven pair (i, j) is seen if i or j is 1, 2, n - 1 or n, and never otherwise (n = 4 to 40, every pair); obs6 ask1 limit: 799.5 eps still symmetric, just above not (n = 3, 5, 10; rows 1, 2, n - 1, n) |
| 132 | (withdrawn, replaced by row 137) | - |
| 133 | qr.resid() with rank 0 gives back every y, of any length and type (NULL, list, data frame, text) | obs6 ask3 "Z qr.resid"; other side: rank 1 stops for a wrong length (obs H2) |
| 134 | qr.coef() with rank 0: NA for every coefficient; y is asked for its extents only, so text, factor, list and complex values give no warning. A wrong number of rows is an error | obs6 ask3 "Z qr.coef" |
| 136 | (withdrawn, replaced by row 137) | - |
| 135 | qr.coef, qr.solve, backsolve, forwardsolve: NA or NaN is decided for each column of y by itself, not for y as a whole | derivation: the columns of y are separate problems (HP qr, backsolve) |

# Round 7
Rows 137, 138 and the changes in rows 13, 73, 132, 136 written 2026-12-25 09:19 UTC, before the code of this round.

| # | Step | Basis |
|---|---|---|
| 137 | qr.qty(), qr.qy(), qr.coef(), qr.solve() (and solve.qr(), the same function) of an object made with LAPACK = TRUE: each column of y is judged by itself before anything is computed. All finite: worked out as usual. An NA in it: every element of the result's column is NA. NaN and no NA: every element is NaN. An infinite value and neither: the call is refused. In qr.coef() the coefficients beyond the rank stay NA in a NaN column too. R was not asked | decided by the project: how such a value spreads through the steps says nothing about the data: with `x <- cbind(1, 1:4)`, `qr.qty(qr(x, LAPACK = TRUE), c(1, NA, 3, 4))` is four NA; R may show something else, it wasn't compared |
| 138 | qr.solve() after LAPACK = TRUE: the 0 of row 14 for coefficients that are free belongs to columns worked out as usual; a column with NA or NaN holds that value everywhere | decided by the project: every element of the result's column, by the example of row 137; that this holds for the free coefficients too is our reading |

# At the join
Written 2026-12-25, when the part was joined to Rill, before the code of these rows. The other changes: rows 28, 34, 35, 86, 97, 122 and 131 (eigen() of size 1 and 2 and the test for a symmetric matrix are the part `linear`'s), 52, 53, 77 and 95 (determinant() too), 50, 70, 74 and 83 (what the second reader asked for in the last report).

| # | Step | Basis |
|---|---|---|
| 139 | an argument is evaluated when it is read, in the order R showed: qr(): x, LAPACK, tol (tol only without LAPACK); qr.fitted(): qr, k, y; qr.X(): ncol, and complete only without it; qr.solve(): a, tol, b; svd(): x, nu, nv; chol(): x, pivot, tol; norm(): type, x; rcond(): norm, x, triangular, uplo; kappa(): z, norm, exact, then method and what it needs. The others: the order of the formals | observed: 82 calls whose arguments write their names; test/rill-part-decomp.test.ts has them |
| 140 | an argument that isn't reached isn't evaluated: `qr.coef(1, stop("late"))` is the error about the first argument, `backsolve(u, 1:2, k = 9, upper.tri = stop("late"))` the late one. The warning of a conversion comes after the check of the length; none before the errors of `kappa(exact = TRUE)` and `norm(type = "2")` | observed: 49 calls |
| 141 | a factor as y of qr.fitted(), qr.resid(), qr.qy(), qr.qty() (without LAPACK) is an error, as a data frame is; as z of kappa() too (our own choice: R gives 1) | second reader, last report, remark 1; observed: both sides |
| 142 | products of matrices from order 40 on are the engine's: the two matrices of a join, the start of svd() (row 17) and its test of all pairs (row 125) | derivation: the products are the same but for rounding; the bounds of DESIGN are tested with them |
| 143 | attributes of a matrix x besides extents and names (assign and contrasts of a model matrix, a class; a fitted model of Rill keeps none, DIFFERENCES.md) stay: in `$qr` of qr(), with LAPACK = TRUE only if x wasn't of type double; in qr.X() if it has as many columns as x; in qr.R(complete = TRUE); in chol(). Not in qr.Q(), qr.R(), svd(), backsolve(), qr.solve(), qr.coef() | observed: 177 calls, square and not, with and without exchanged columns |
| 144 | a "qr" object without LAPACK whose first `rank` numbers of `pivot` don't rise isn't one that qr() makes (row 5): refused | observed: R gives numbers for such an object that don't follow the pivot; linear, row Q1a |
| 145 | solve() of a "qr" object is this part's solve.qr() | HP qr (solve.qr is the method for solve()); observed: 28 calls |
| 146 | a complex number as pivot of chol() counts by its real part, as in row 39, with a warning if the other part isn't 0; NaN in either part is an error | recorded cases chol-coercible-arguments, chol-pivot-integer-coercion, chol-pivot-complex-nan; observed: `1.9+0i`, `c(1+2i, 5)` |
| 147 | qr() and qr.solve() of a fitted linear model (class "lm") take the decomposition kept in the fit, as kappa() does (row 121); tol, LAPACK and the rest aren't read | HP qr (method for class "lm"); observed, R 4.5.3, 12-26: 29 programs with `lm(mpg ~ wt, mtcars)`, among them `qr(fit, tol = stop("x"))$rank`, which is 2 |
| 148 | qr.R(complete = TRUE) of a decomposition without rows: no rows, its column names. Without `complete` the error of row 66. An argument that qr.R() doesn't know is an error | observed, R 4.5.3, 12-26: extents 0 x 0 and 0 x 3; `qr.R(q, foo = 1)` |
| 149 | norm(x, "2") of a data frame: as of its matrix of numbers; NA if it holds NA or NaN; a column of text or a factor stops; columns without rows stop, no column gives 0. The other types stop for any data frame | HP norm (type "2": the svd); observed, R 4.5.3, 12-26: 25 frames. `norm(data.frame(a = c(1, NaN)), "2")` is NA there |
| 150 | an argument the caller left out and that has no value there (linear's row O4) counts as not given for b of qr.solve() and solve.qr(), Dvec of qr.Q() and LINPACK of svd() and chol(); for the others the error about the missing argument | observed, R 4.5.3, 12-26: the calls of linear's row O4 |
| 151 | qr.X(), qr.Q(), qr.qy() and qr.qty() use every reflector that the decomposition holds, those of dependent columns (row 67) too: only then Q R is the matrix and Q the same in all four. qr.coef(), qr.fitted() and qr.resid() need the first rank columns of Q, which the later reflectors leave alone | derivation: X P = H1 ... Hk R with all k reflectors; HP QR.Auxiliaries (qr.X gives the matrix back). `qr.X(qr(matrix(c(1,0,0,1e8,0,9), 3)))` had its 9 in the wrong row |
| 152 | kappa(method = "direct", triangular = TRUE) looks for missing and infinite values in the named triangle only, as rcond() does | HP kappa (uplo: the triangle that is used); definition |
