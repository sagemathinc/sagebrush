# scipy.linalg.qz and ordqz

`lib/scipy/linalg.py` has the arguments, types, messages and eigenvalue predicates. `src/runtime/scipy_qz.ts` has the
algorithm, on row-major `Float64Array`s with complex values interleaved. `eig(A, B)` in that file does not have a QZ
iteration (it solves with B, or handles diagonal and 2 x 2 pencils), so there was nothing there to build on. It can
move to this kernel later, and then need not refuse a singular B.

## Method

1. Permute isolated eigenvalues to the ends (GGBAL 'P'). They are entries of A and B, and stay exactly that.
2. Scale A and B apart if their largest entries are outside [sqrt(safmin)/ulp, its inverse], as GGES does. GGES does this
   first, to the isolated entries too.
3. Householder QR of B, applied to A; then rotations take A to Hessenberg form and keep B triangular (GGHRD).
4. Implicit double-shift QZ for real pencils, single-shift for complex ones (Moler and Stewart 1973; Golub and Van Loan
   7.7), as DHGEQZ and ZHGEQZ: the same deflation tests, the zeros on B's diagonal chased to the end of the window,
   an exceptional shift every tenth step (see below for ours), and at most 30 sweeps for each row of the window. A complex pair's 2 x 2
   block gets a diagonal, positive B block.
5. `ordqz` exchanges adjacent blocks by direct swapping (Kagstrom and Poromaa 1996), as TGSEN, TGEXC and TGEX2. Every
   exchange is tested first (the new zeros, and the backward error of the local block, against 20 ulp of its norm) and
   refused if it fails.

Q and Z are stored transposed, so their rotations run along rows. Work is bounded and admitted from n alone, and each
sweep polls for interrupts.

Single precision input is computed in double and rounded, as in the rest of `scipy.linalg`.

## Singular pencils

If det(A - w B) = 0 for all w, LAPACK gives no error: up to rounding, some pair (alpha, beta) is (0, 0), and the other
ratios are arbitrary. We do the same. The factors still reproduce A and B with orthogonal Q and Z (tested); only the
ratios mean nothing. The iteration cap holds here too.

## Where we differ from SciPy 1.18.1 on purpose

`design/python-deviations.md` has a short entry for these.

| Case | SciPy 1.18.1 | Here | Check |
| --- | --- | --- | --- |
| `ordqz`, A and B of opposite scales (1e150 and 1e-150), or either near 1e160 and beyond | the exchange multiplies entries of A and B, which over- or underflow: ValueError, or wrong order | each block is first scaled by a power of two, which is exact | "scaled": backward error and orthogonality below 20 n u, and the selection leads |
| `ordqz`, both tiny (about 1e-200 and 1e-300, and below) | the same, or silently wrong factors | the same scaling | "scaled", "tiny" |
| `ordqz` in complex form, a diagonal entry of B at or below 2^-1022 | set to 0 once something is exchanged, so a finite eigenvalue becomes infinite. (Exact if all or none are selected) | kept, if permutations isolate the eigenvalue or the entry is above rounding for the rest (see below). Its phase is computed from the scaled entry, as a subnormal one has too few digits for a phase of modulus one | "tiny", "tiny b", "one tiny entry"; the "tiny" rows are SciPy's own values with nothing to exchange |
| `qz` in complex form, one diagonal entry of B that small beside larger ones | 0 | kept, under the same condition | "one tiny entry" |
| an eigenvalue that permutations isolate, with an entry far below the largest of A or B, which is itself outside 1e-138 to 1e138: `ordqz(diag([1, -1e-309]), diag([1e160, 1e-309]))` | GGES scales the whole matrix first, which rounds the entry, here to 0: a finite eigenvalue becomes infinite | the entry is not scaled, and the diagonals of AA and BB hold it exactly | "isolated beside an active window": the entries, exactly |
| `ordqz`, two eigenvalues of which one has entries of both A and B less than about 1e-120 of their blocks' largest | the products that give the rotations vanish, and the two are left in place, or their entries set to 0 | the entries of that eigenvalue are first multiplied by a power of two, which changes the rotations only by its own factor | diagonal pencils of entries from 5e-324 to 1e307 in any order: alpha, beta and their order |
| `ordqz`, alpha and beta of a 2 x 2 block with an entry of A or B near 1e308 | (0, 0): LAG2 adds two entries of a column, which overflows | the block is scaled first | det(beta A - alpha B) = 0 in exact arithmetic |
| `ordqz`, alpha and beta of a 2 x 2 block with B below 2^-1022 | wrong: LAG2 raises such entries of B to 2^-1022 | the block's rows are scaled first | det(beta A - alpha B) = 0 in exact arithmetic for every block |
| the named selections where alpha / beta leaves the range: entries of 1e-163 against 1e163, or 1e-23 against 1e23 in single precision, and subnormal ones | the quotient is 0 or infinite, so nothing or the wrong set is selected, silently | decided without a quotient: beta is not negative, so 'lhp' and 'rhp' are the sign of alpha's real part, and 'iuc' and 'ouc' compare the modulus of alpha with beta, both scaled by one power of two. beta = 0 counts as in SciPy, and a callable gets alpha and beta as they are | double and single precision, real and complex form, seven to ten pairs of scales; the predicates on single pairs |
| alpha and beta of a 2 x 2 block whose entries of B are more than 2^511 apart | wrong: LAG2 raises the smaller | the rows are scaled, and the off-diagonal entries of A balanced, which matter only by their product | det(beta A - alpha B) = 0 in exact arithmetic |
| `ordqz` with A = 0 (or a zero column in the block), real form | ValueError, "too far from generalized Schur form" | if the rotation LAPACK takes from one matrix fails the exchange's test, the other's is tried under the same test | "zero a": the same bounds |
| BB's diagonal in the 2 x 2 blocks after `ordqz` | often negative. `qz` documents a nonnegative diagonal, `ordqz` says nothing of it | the row of AA and BB and the column of Q are negated, which leaves both products as they are | the form check in every family |
| the real iteration cycles, as for I + C with C a cyclic permutation (`qz([[1,1,0],[0,1,1],[1,0,1]], eye(3))`) | a warning and factors that are not in Schur form | converges: see below | "identity plus cyclic": 20 n u, the form, and no warning |
| the active rows of A are 1e120 times smaller than its norm, or more (rows of 1e-300, 1 and 1e300) | the shift is computed from entries over the norm, whose products underflow. The iteration can stall: a warning, and wrong factors | the shift is computed from entries over the size of the active rows | seven such pencils: no warning, 20 n u, the form |
| after a failed iteration (rare for a finite pencil now: see the known limits) | factors without the permutations and scaling undone; `ordqz` reorders a matrix that is not in Schur form | both are undone; the reordering is refused with SciPy's own ValueError if AA has a block larger than 2 x 2 and something is to move | the refusal on a finite 5 x 5 matrix and on NaN input. The undoing is not covered by a test |
| a complex matrix paired with an object array, output "real" | a real result: the imaginary part is dropped | complex128 | a residual |
| `lwork=[-1]` | a workspace query, whose unset output is returned as the factors | the decomposition | by reading |

### What happens to a very small entry of B

An eigenvalue that permutations alone isolate keeps its entries of A and B, whatever the size of the others. For all pencils
that are triangular, or triangular up to an order of the rows and columns, those are all of them. In an active window the
rule is LAPACK's: a diagonal entry of B up to ulp times the norm of the window's B is a zero, so the eigenvalue is infinite. That
is within rounding of B, and nothing better can be had from the rotations, which mix the entry with ones of that norm. An
exchange in `ordqz` does the same to two eigenvalues whose block has a large entry off the diagonal.

### The exceptional shift

For I + C the ordinary shifts are the double eigenvalue 1 of the trailing block, and LAPACK's exceptional real shift is 1
again. Since C is orthogonal, a step with shift 1 only permutes the pencil, and all 30 n sweeps are used up. The first
exceptional shift, at step 10 without a deflation, is still LAPACK's. From step 20 on it is the last ratio of the
diagonals plus 0.75 to 1.75 times the size of the two last subdiagonal ratios, the form DHSEQR uses, with a factor that varies.
So only pencils that need 20 steps for one eigenvalue can come out differently from LAPACK. (Four pencils that need the tenth
step's shift and no twentieth step are pinned to SciPy's factors.) The complex iteration keeps
ZHGEQZ's shifts: they change each time, and every pencil tried converged with them in SciPy too.

## Known limits

- A 2 x 2 block whose off-diagonal entries of A are very far apart, while its entries of B are normal numbers within
  2^511 of each other. It is not balanced first, and LAG2 can lose the complex pair. For
  `A = [[0, 8.5e-95], [-4.57e248, 0]]`, `B = diag(1.6e146, 2.94e159)` the eigenvalues are about 9e-76 i and its conjugate,
  but `ordqz(A, B, sort="rhp")` gives alpha = 0, with the warning that the iteration failed. SciPy 1.18.1 gives the same
  alpha and warning. In real form our factors reproduce A and B (SciPy's don't); in complex form AA is not triangular,
  in either. alpha = 0 is within rounding of the norm of A. Taking the balanced path for such entries of A too would
  mend alpha and beta; the iteration's own use of LAG2 would need the same.

## What is not pinned, and why

- Order, signs and phases for larger pencils: they follow rounding, which differs between BLAS kernels. The spectrum is
  compared instead, as a multiset in the chordal distance, and the properties are checked.
- The complex form of a real pencil with complex eigenvalues can take either of a conjugate pair first: the first
  shift is a tie. SciPy's docstring example is one, so only its spectrum is pinned.
- Pencils that take LAPACK 20 steps or more for one eigenvalue: only their properties.
- Signs after an exchange of 2 x 2 blocks can depend on a comparison of two rounding errors (RQ or QR in TGEX2).
- Spectra of singular pencils, and multiple eigenvalues beyond what their conditioning allows.
- Which side an eigenvalue takes if it lies on the boundary of the selection to rounding, or if the pencil is singular or
  so ill-posed that a change of A and B by rounding moves it across. The exchange makes such changes, so a selected
  eigenvalue may then not lead. SciPy has the same.
- alpha and beta of a complex pair in single precision: they share a factor that differs from SciPy's where LAG2's double
  precision one would leave the range.
- SciPy's DeprecationWarning for bool and object arrays: `scipy.linalg` here gives it nowhere yet.
- The file a convergence warning names: here the caller's line, in SciPy its own decorator's.
