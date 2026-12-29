# la.qz: the generalized eigenproblem A x = lambda B x

A standalone crate (`qz`). It uses std and the matrix product of `sagebrush-nd`. No `unsafe`.
`check/` (`qz-check`) shares no code with `src/`.

## 1. What is computed
Matrices are n x n and column-major: entry (i, j) is at `a[i + j*n]`. Real routines take `&[f64]`, those with a `z`
take `&[C64]`. Buffers hold exactly n*n entries; n has no limit but the address space. In this text ulp = 2^-52, norms are Frobenius norms.

| routine | result | serves |
|---|---|---|
| `qz`, `zqz` | A = Q S Z^H, B = Q T Z^H (generalized Schur form), pairs (alpha, beta), residuals | scipy.linalg.qz; MATLAB qz; R geigen::gqz with sort "N" |
| `eigvals`, `zeigvals` | pairs and quotients, no vectors | scipy.linalg.eigvals(a, b), also homogeneous; MATLAB eig(A, B) with one output; geigen(only.values) |
| `eig`, `zeig` | the same with right and left eigenvectors, a residual for each, condition numbers | scipy.linalg.eig(a, b); MATLAB [V, D, W] = eig(A, B, "qz"); geigen |
| `ordqz`, `zordqz` | the Schur form with the chosen eigenvalues at the top | scipy.linalg.ordqz |
| `reorder`, `zreorder` | a given Schur form sorted by cluster numbers | MATLAB ordqz(AA, BB, Q, Z, select, keyword or clusters) |
| `ordeig`, `zordeig` | the eigenvalues of a given quasi-triangular pair in the order of its diagonal. No `singular` flag: for a pair that is singular within rounding they are arbitrary, and nothing says so | MATLAB ordeig(AA, BB) |
| `values`, `pack_pairs`, `Region` | quotients, real layout of the vectors, named regions | front ends |

## 2. Output conventions
**Schur form.** T is upper triangular with a real diagonal >= 0. Complex: S is upper triangular. Real: S is quasi-upper
triangular. A 1 x 1 block is a real eigenvalue. A 2 x 2 block has two complex eigenvalues, and T's part of it is
diagonal, with t1 >= t2 > 0 up to rounding (SciPy's "standardized" block). Where T's diagonal entry of a 1 x 1 block is 0, S's is real
and >= 0 (LAPACK leaves its sign open), so MATLAB's quotient is +Inf there. Zeros below the diagonal are exact zeros.

**alpha and beta.** For a 1 x 1 block they are the diagonal entries of S and T. For a 2 x 2 block they are the diagonal
entries of the triangular pair to which unitary transformations take it (LAPACK's definition), with beta > 0, the
eigenvalue with positive imaginary part first. Derivation: let w be an eigenvalue and (S - w T) x = 0, ||x|| = 1. With x as the first
column of the right transformation, the first diagonal entry of the new T has modulus ||T x||. A
unitary transformation keeps |det T| = t1 t2, so the second one is t1 t2 / ||T x||. alpha = w beta.
In `eig` and `eigvals` a pair whose alpha or beta would overflow or be subnormal is multiplied as a whole by a power
of 2; otherwise the pairs are those of `qz`. In a real pencil an imaginary part that is not 0 never becomes 0 by scaling, so it still
marks a pair, and a beta > 0 never becomes 0, which would say that the eigenvalue is infinite.

**Quotients** (`w`, `values`): SciPy's rule. beta = 0: infinity + 0i, or NaN for (0, 0) (with a NaN imaginary part
when some alpha isn't real). A quotient beyond the range of f64 is infinite although beta isn't 0. `w` is computed from
the pairs before they are scaled back, so it is right also where alpha or beta would be subnormal.

**Order.** That of the diagonal. As with the references it means nothing by itself, and it differs from LAPACK's.
Triangular input comes back in its own order.

**Eigenvectors** are columns: beta A x = alpha B x (right), beta y^H A = alpha y^H B (left; MATLAB's W, SciPy's vl).
`Normalize::Two`: 2-norm 1 (scipy.linalg.eig, both kinds). `Normalize::Max`: the largest |re| + |im| is 1 (LAPACK's
dggev; MATLAB's page only says that the 2-norm need not be 1). Sign and phase are free in SciPy and MATLAB; here
the first of the largest entries (within 1e-6) is real and positive, and vectors of a pair are conjugate. SciPy
returns real arrays when all eigenvalues are real: take the real parts then, the imaginary ones are exactly 0. A pair (0, 0) gives a vector
that means nothing. For several equal eigenvalues the vectors may be parallel (defective pencils).

**Q.** A = Q S Z^H as in SciPy. MATLAB's Q is Q^H. MATLAB's qz has the complex form as its default: convert a real
pencil and call `zqz`; "real" is `qz`, with V and W packed by `pack_pairs`.

**Ordering.** `ordqz` takes a predicate on (alpha, beta); of a conjugate pair either both or none are chosen: both if one is.
Exchanges of neighbours keep the order within the chosen ones and within the others. `Region` holds the named orders:

| | SciPy | MATLAB |
|---|---|---|
| lhp | beta != 0, re < 0 | re < 0 |
| rhp | beta != 0, re > 0 | re >= 0, +Inf included |
| iuc / udi | beta != 0, abs < 1 | abs < 1 |
| ouc / udo | abs > 1, infinity included | abs >= 1, infinity included |

(0, 0) is in none. |alpha| is compared with beta, not the rounded quotient with 1. In `reorder` larger cluster numbers come first, and a pair with two different
numbers takes the larger one (MATLAB); a logical `select` is the numbers 1 and 0. `selected` counts the chosen rows
(SciPy's sdim), in `reorder` those with the largest number.
R's gqz has more sort letters. Their meaning is in a section of its manual that we don't read; a front end can
pass its own predicate.

**Left to the front ends:** MATLAB's eig(A, B) uses Cholesky for symmetric A and symmetric positive definite B (not in this pack;
`eig` is its "qz" choice). MATLAB returns NaN for input with NaN or Inf, SciPy raises ValueError; here it is an error value.

## 3. Errors and flags
`TooLarge` (n*n entries exceed the address space), `BadLength`, `NonFinite` (NaN or infinity in the input), `BadArgument` (`reorder`, `ordeig`: the
pair isn't quasi-triangular, or Q, Z are further than 1e-3 from unitary; MATLAB documents wrong results without an error here), `NoConvergence`
(more than 30 max(m, 10) steps, m the order of what the permutations of section 5 leave), `Cancelled`, `Overflow` (an entry of S or T, or an alpha or beta of a Schur form, is outside f64),
`Inaccurate`.

**Acceptance.** Every Schur form carries `backward`: ||A - Q S Z^H|| / ||A||, ||B - Q T Z^H|| / ||B||, ||Q^H Q - I||, ||Z^H Z - I||, computed
from the matrices that are returned. `eig` also computes ||beta A x - alpha B x|| / ((|beta| ||A|| + |alpha| ||B||) ||x||) for each returned
vector. A result is withheld (`Inaccurate`) when one of them exceeds 100 max(n, 10) ulp, or is NaN. `eig` takes these residuals before S, T, alpha and beta are scaled back (it returns no S and T): where alpha or beta
must be returned as a subnormal number, the pair as returned has fewer digits than the residual says; `w` has them all. Matrices whose largest entry is below about 1e-310 are often withheld by `qz`: their entries have too few digits for the bound. In `reorder` the reference is the product of
the given factors, and four times what their own Q and Z lack in orthogonality is added to the bound. No routine returns NaN but in `w` for a pair (0, 0). **`eigvals` has no residual**: without Q and Z there is
nothing to check it with. Whoever wants a checked result calls `eig` or `qz`.

**Reordering.** An exchange is refused when what it leaves below the diagonal of S or T exceeds 20 ulp times the norm of the two blocks together (dtgex2's bound). Then `failed` holds its position, `complete` is false, and the
form returned is a valid one, sorted only in part (SciPy raises ValueError). An exchange with an eigenvalue (0, 0) (both entries at most 20 ulp of the largest entry of the two blocks) is refused as well: the order in a singular
pencil can't be claimed. LAPACK reports success there. `ordqz` applies the predicate again to the
eigenvalues of the final form: `complete` also says that exactly the first `selected` satisfy it (a conjugate pair counts when one of its members does: within an ulp of a boundary the two can differ). It is false without a refused exchange where
an eigenvalue lies on the boundary within rounding. Eigenvalues that are exactly infinite or 0 stay so when they move.

## 4. Singular pencils
If det(A - lambda B) is identically 0, every number is an eigenvalue, and what any QZ program prints is
arbitrary. Rounding hides this: the computed pairs usually look like ordinary numbers. `regularity` says what can be known.

Scale A and B to norm 1 and let M = s A - c B with c^2 + s^2 = 1.
1. If (A + E, B + F) is singular, then M + s E - c F is a singular matrix, so sigma_min(M) <= |s| ||E|| + |c| ||F|| <= sqrt(||E||^2 + ||F||^2).
   So one point (c, s) with sigma_min(M) > d proves that no singular pencil is within d. `distance` is the largest value found of 1/||M^-1||, which is at most sigma_min(M). A point where a diagonal entry of M's R factor is at most tol (this shows 1/||M^-1|| <= tol) counts as 0, so with `singular = true` it is often 0: nothing is proved then.
2. If sigma_min(M) <= d, then (c, s) itself is an eigenvalue of a pencil within d: subtract the smallest singular triple u sigma v^H from M by
   E = -s sigma u v^H, F = c sigma u v^H.

The test takes up to 8 fixed points and stops at the first one above tol = 10 n ulp. `singular` is true when none is. By 2, and
sigma_min <= sqrt(n)/||M^-1||, all 8 points, chosen without looking at the pencil, are then eigenvalues of pencils within sqrt(n) tol: **the eigenvalues
returned with `singular = true` must be taken as arbitrary**, and front ends must say so. (One exception by construction: the points are fixed, so a regular pencil of order 8 or more that has all 8 of them as eigenvalues is called singular too, although its eigenvalues are right.) The numbers are still returned, since the regular part of such a pencil is often found.
`singular = false` is 1, computed in floating point on the Hessenberg-triangular form, which has the usual rounding errors of a few n ulp against
A and B; tol is above those. It is a computed bound, not an interval proof. It concerns ||E||/||A|| and ||F||/||B||: a pencil that is regular only
thanks to tiny entries, such as A = B = diag(1, 1e-20), is called singular, although its computed eigenvalues may be right.

**Condition numbers** (`condition`, with both kinds of vectors): ||x|| ||y|| / hypot(|y^H A x| / ||A||, |y^H B x| / ||B||). To first
order a change (E, F) moves (alpha/||A|| : beta/||B||) by at most this times sqrt((||E||/||A||)^2 + (||F||/||B||)^2) in the chordal distance.
Derivation: y^H A x : y^H B x = alpha : beta; the perturbed pair is, to first order, (y^H (A+E) x, y^H (B+F) x), and pairs (p, q), (p+e, q+f) are |p f - q e| /
(||(p,q)|| ||(p+e,q+f)||) apart. A large value (times n ulp near 1) means that this eigenvalue is not determined by the data. For a multiple eigenvalue it depends on the
vectors chosen.

## 5. Method
1. A and B are multiplied by powers of 2 so that their largest entries are in [2^600, 2^601). A block that is tiny beside the rest so keeps its digits during the iteration: entries down to 2^-1570 of the largest one lose nothing (with largest entries near 1, a block of B at 1e-300 loses digits, and the iteration often doesn't converge). Shifts and 2 x 2 blocks are computed from the window divided by powers of 2, so that no quotient overflows; the substitution for the vectors divides by 2^600. Scaling A or B by powers of 2 changes nothing but S, T, unless entries become subnormal or overflow.
2. **Permutations** take rows and columns that isolate an eigenvalue to the ends (dggbal's 'P'), counted so that all of it is O(n^2). No other balancing (dggbal's 'S') is done or offered.
3. **Hessenberg-triangular reduction**: B by reflectors, A by rotations. The rotations of a column of A are applied to rows first and to columns afterwards, which is the same
   as alternating them, because they act on different sides.
   Reflector: P = I - tau v v^H, v = (x + u ||x|| e1) / (u (|x0| + ||x||)), u = x0/|x0|, tau = 2/(v^H v). x^H (x + u||x|| e1) = ||x|| (||x|| + |x0|) and ||x + u||x|| e1||^2 = 2 ||x|| (||x|| + |x0|)
   give P x = -u ||x|| e1.
4. The test of section 4.
5. **The iteration** (dhgeqz, zhgeqz). A subdiagonal entry of H is set to 0 beside its two neighbours on the diagonal (ulp times the sum of their sizes, or below 2^-1022 in the scaled matrix). An entry on T's diagonal is set to 0 at ulp times the norm of T;
   its zero is moved to an end and an infinite eigenvalue split off. Complex: single shift (Wilkinson's). Real: a real shift by rotations when the last 2 x 2 block has real eigenvalues, else a double shift by reflectors.
   Differences from LAPACK 3.12.1: the norm of T is that of the active window, not of the whole matrix, so a small decoupled block isn't cut; after 20 steps without a deflation subdiagonal entries are also compared with ulp times the window's norm of H (backward stable as well);
   no test for two small consecutive subdiagonals; other exceptional shifts; blocks as in 6.
   **The real sweep**: after the reflector on rows k..k+2, T(k+1,k) and T(k+2,k) must vanish by a reflector on columns. Let a, b be rows k+1, k+2 of T in these columns. Three rotations G = G1 G2 G3 with [a; b] G = [0 * *; 0 0 *]
   give x = G e1, which is orthogonal to a and b. The reflector with P x = -+e1 is symmetric, so its first column is -+x, and [a; b] P has a zero first column.
6. **2 x 2 blocks**, real eigenvalues: for an eigenvalue w the null vector of A - w B gives the rotation of the columns; the rows are rotated to make A or B triangular. Of the four choices the one with the smallest remainder is taken, and the remainder is dropped only if it is at
   most 8 ulp of the block. **Standard 2 x 2 blocks**, complex eigenvalues: one-sided Jacobi rotations make the columns of T's block orthogonal, a rotation of rows then makes it diagonal. The rotation with u'.v' = 0 has t^2 + 2 z t - 1 = 0, z = (v.v - u.u) / (2 u.v).
7. **Eigenvectors** by substitution with beta S - alpha T; pivots below ulp times the norm are replaced by that; large vectors are scaled by powers of 2.
8. **Exchanges**: 1 x 1 blocks by rotations (dtgex2, ztgex2). Others (Kagstrom and Poromaa): S11 R - L S22 = S12, T11 R - L T22 = T12 by elimination with complete pivoting; the first columns of the new Z and Q span [-R; I] and [-L; I]. S [-R; I] = [-L; I] S22 and the same for T, so
   the second block comes first.

**Cost**: O(n^3), unblocked but for the products of the residuals and the vectors; no threads. Memory at the peak, at most this at n = 1000 beside A and B, in matrices of the input's type (a review's counting allocator found 5.0, 12.2, 12.0, 16.0; 5.0, 13.0, 12.0): `eigvals` 5.2, `qz` and `ordqz` 14.5, `eig` with right vectors 17.5; `zeigvals` 5.2, `zqz` 15.8, `zeig` 12.8. `cancel` is polled in each step of the reduction, the test, the iteration, the vectors and the exchanges; the matrix products of
the residuals and the vectors go by slabs of columns of about 2^25 multiply-adds, with a poll before each. The scratch of the products is kept by the thread until `release` is called.

**Build**: native and wasm32-unknown-unknown, beside the engine/nd in base/, which is an rlib without a panic handler. An nd that has its own `#[panic_handler]` and `crate-type = ["rlib", "cdylib"]` stops the
wasm32 build (error E0152, a second `panic_impl`: a program can have only one), and both must go: with the handler behind a feature but the cdylib kept, nd itself doesn't compile ("`#[panic_handler]` function required"). With the handler behind a feature and
`crate-type = ["rlib"]` the pack builds. All three cases were tried. On wasm32 the unit tests, fixed.rs, order.rs, special.rs and tiny.rs pass in node. The largest sizes don't fit there: `zqz` needs more than 4 GiB from n = 3900 on.

## 6. What is proved, what is measured
- Nothing here is a proof about rounding. Backward stability is that of reflections and rotations plus the entries dropped, each at most a few ulp of the norm; it is **measured** for each Schur form (section 3).
- Eigenvalues of an accepted `qz` or `eig` are those of a pencil with the reported small `backward`. How far they are from those of (A, B) is a matter of `condition`: ill-conditioned eigenvalues (defective pencils, chains at infinity) can be far away, as with every backward stable method. An
  eigenvalue at infinity with a Jordan block of size k is typically returned as finite numbers of size about ulp^(-1/k).
- Accuracy relative to small entries of graded matrices is not promised. It is often good (RESULTS.md).

## 7. Left out
Balancing by scaling, blocked or multishift QZ and aggressive early deflation, rectangular pencils and the Kronecker structure of singular ones, dtgsen's condition estimates for subspaces, generalized eigenproblems with symmetric definite B by Cholesky, single precision.
