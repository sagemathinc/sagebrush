# Differences from Sage 10.10

T numbers are the inputs of `test_matrix_eigen.sage` and `test_matrix_real.sage`; "ours" is Sagebrush, "Sage" is Sage 10.10. `design/sage-deviations.md` has the summary.
K2 = QuadraticField(2,'a'), N = NumberField(x^2-2,'b'), F9 = GF(9,'v').

## Exact fields

**D1. Eigenvectors for a factor with irrational coefficients, field with an embedding** (T39, T44).
`matrix(K2,2,2,[0,a,1,0]).eigenvectors_right()`
- ours: `[(-1.189207115002722?, [(1, -0.8408964152537146?)], 1), (1.189207115002722?, [(1, 0.8408964152537146?)], 1)]`
- Sage: these two, and also the values `-1.189207115002722?*I` and `1.189207115002722?*I`

Reason: the other two are not eigenvalues; a 2 x 2 matrix has two. Ours are the values that `eigenvalues()` gives in both programs.

**D2. The same without an embedding** (T47, T49).
`matrix(N,2,2,[0,b,1,0]).eigenvectors_right()`
- ours: ValueError
- Sage: four values, those listed under D1 for Sage

Reason: without an embedding it isn't defined which roots are meant. `eigenvalues()` raises ValueError in both programs.

**D3. Display of algebraic numbers** (T18, T25, T31, T32, T42).
`matrix(K2,2,2,[10^25/7*a,1,1,-10^25/7*a]).eigenvectors_right()[0]`
- ours: `(-2.020305089104422?e24, [(1, -4.040610178208843?e24)], 1)`
- Sage: `(-2.020305089104422?e24, [(1, 0.?e31)], 1)`

Reason: the same numbers, with another enclosure. Rational entries are printed exactly.

**D5. Diagonalizing a matrix over GF(p^k) over QQbar** (T57, T58).
`diagonal_matrix(F9,[v,v+1,v,0,2,1]).is_diagonalizable(QQbar)`
- ours: ValueError
- Sage: TypeError

Reason: the field has another characteristic, so there is nothing to convert.

**D6. More inputs answered: polynomial entries.**
`matrix([[x,1],[0,2]]).eigenvalues()` with x the generator of QQ['x']
- ours: `[2, x]`
- Sage: NotImplementedError

Reason: the eigenvalues lie in the ring; `eigenvectors_right()` gives the same list in both programs.

**D7. Fewer inputs answered: relative number fields, QQbar.**
`matrix(L,2,2,[0,a,1,0]).eigenvalues()` with L = K2.extension(y^2-a, 's')
- ours: NotImplementedError
- Sage: `[s, -s]`

Reason: no factoring over relative fields here; only characteristic polynomials that descend to the base field and split there work, and diagonal matrices over L with entries of the base field. `matrix(QQbar,2,2,[QQbar(2).sqrt(),0,0,1]).eigenvalues()` is refused as well (no roots of polynomials with irrational coefficients over QQbar).

**D8. Parent of the empty D.** `matrix(GF(5),0,0).diagonalization()[0].parent()`
- ours: dense matrices
- Sage: sparse matrices

Reason: only the storage differs.

## Real and complex fields

All answers are computed for the numbers as stored and rounded once, so the last digits are right and Sage's often aren't.

**D9. Last digits of det, inverse, solve_right** (T60, T61, T66, T67, T71, T74, T76; other roundings such as RNDZ).
`matrix(RR,4,4,[1/(i+j+1) for i in range(4) for j in range(4)]).det()`
- ours: `1.65343915343937e-7`
- Sage: `1.65343915337068e-7`

Reason: rounding errors of elimination in Sage.

**D9a. A determinant with an infinite entry** is computed with infinities up to 3 x 3, as in Sage. The inverse stays refused (D12).

**D10. Negative zeros** (T63, T68).
`matrix(RealField(100),2,2,[0,-1,1,0]).inverse()[1,1]`
- ours: `0.00000000000000000000000000000`
- Sage: `-0.00000000000000000000000000000`

Reason: an exact zero has no sign.

**D11. Singular as stored** (T63).
`matrix(RR,2,2,[0.1,0.3,0.2,0.6]).inverse()`
- ours: ZeroDivisionError
- Sage: entries of size 1e16

Reason: the stored numbers form a singular matrix.

**D12. NaN and infinity** (T77).
`matrix(RR,2,2,[NaN,1,1,1]).inverse()`
- ours: ValueError
- Sage: a matrix with 0, 1, NaN, NaN

Reason: there is no inverse to round.

**D13. Eigenvalues** (T63, T65, T66, T70, T71).
`matrix(RR,3,3,[1,2,3,4,5,6,7,8,9]).eigenvalues()`
- ours: `[-1.11684396980704299, 0.000000000000000000, 16.1168439698070430]`
- Sage: `[-1.11684396980704299, 2.40933816107889874e-20, 16.1168439698070430]`

Reason: ours are the rounded roots of the exact characteristic polynomial. T65 shows it most: `1e-200` twice, where Sage gives 0.

`eigenvalues()` rounds to nearest whatever the rounding mode of the field is, as Sage does. The entries of
`eigenmatrix_left()` and `eigenmatrix_right()` for a real matrix with real eigenvalues are rounded once in the matrix's own field, in its
rounding mode; Sage's are complex and rounded to nearest: `matrix(RealField(8, rnd='RNDU'),2,2,[0,1,2,0])` has $\sqrt2$ as 91/64.

**D14. Precision above 64 bits** (T67, T68, T69, T74, T76).
`matrix(RealField(100),2,2,[3,1,0,3]).eigenvalues()`
- ours: `[3.0000000000000000000000000000, 3.0000000000000000000000000000]`
- Sage: `[3.00000000000000000, 3.00000000000000000]`

Reason: Sage answers in 64 bits whatever the field; ours lie in ComplexField(p) for p > 64.

**D15. Order and scaling of eigenvectors; eigenmatrix_\*** (T62, T63, T66, T67, T68, T70, T71, T74, T75, T76).
`matrix(RR,2,2,[1,2,2,4]).eigenvectors_right()[0]`
- ours: `(0.000000000000000, [(0.894427190999916, -0.447213595499958)], 1)`
- Sage: `(0.000000000000000, [(-0.894427190999916, 0.447213595499958)], 1)`

Reason: an eigenvector is fixed only up to a factor. Ours have 2-norm 1 and a positive first nonzero entry, and come in the order of `eigenvalues()`. Sage's length isn't always 1 (T70).

**D16. extend=False** (T64, T66, T67, T68, T70, T71).
`matrix(RR,2,2,[1e-20,1,1,1]).eigenvectors_right(extend=False)`
- ours: both pairs, for -0.618033988749895 and 1.61803398874989
- Sage: `[]`

Reason: both eigenvalues are real. Where they aren't (T68), we give `[]`, also for `eigenvalues(extend=False)`, where Sage gives the complex ones.

**D17. Very low precision** (T60, T61).
`matrix(RealField(2),2,2,[2,1,1,3]).eigenvectors_right()`
- ours: `[(1.5, [(0.75, -0.50)], 1), (4.0, [(0.50, 0.75)], 1)]`
- Sage: ValueError

Reason: the exact problem has an answer, which can be rounded to 2 bits.

An exact 0 or a tie in an eigenvector is decided exactly while the proof needs at most 8192 bits, which holds for small matrices with
entries of ordinary size. Past that, a part that isn't decided with a relative error of $2^{-(4p+64+2h)}$ ($h$ the bits of the integer
row sums) is rounded from its approximation: it can then be the neighbour at a tie, or 0 for a part smaller than that.

**D18. Exception for a repeated eigenvalue.**
`diagonal_matrix(RR,[3,-5,1/2,3]).eigenvectors_right()`
- ours: ValueError
- Sage: NotImplementedError

Reason: always ValueError, as Sage raises for the other repeated cases.

**D19. A system without a solution.**
`matrix(RR,2,2,[1,2,2,4]).solve_right(vector(RR,[1,3]))`
- ours: ValueError, matrix equation has no solutions
- Sage: `(1.00000000000000, 0.000000000000000)`

Reason: Sage's answer doesn't solve the system. Ours is refused when no vector satisfies every equation up to half of the field's digits (relative to the size of its terms); with `check=False` it is Sage's, the solution of the first independent rows.

**D20. A system without unknowns.**
`matrix(RR,2,0).solve_right(vector(RR,[1,0]))`
- ours: ValueError, matrix equation has no solutions
- Sage: `()`; over QQ Sage raises ValueError as well

Reason: the system says 1 = 0. With `check=False` ours is `()` too.

**D21. The argument `algorithm`.**
`matrix(RR,1,1,[1]).eigenvalues(algorithm=t)` for `sage`, `flint`, `mpmath`
- ours: `[1.00000000000000000]` for all
- Sage: `[1.00000000000000]`

Reason: there is one algorithm here, whose answers are those of D13 and D14. The message of a wrong name is Sage's.

**D22. A cubic field with a real embedding** (the values are D1's case).
`eigenvectors_right()` of the 3 x 3 and the 6 x 6 matrix over `NumberField(x^3-2,'c',embedding=1.26)`
- ours: 3 and 6 eigenvalues, each with $|Mv-\lambda v|<2^{-200}$ at the embedding
- Sage: 9 and 18 values, those of the three conjugate matrices together

**D23. Diagonalizing over AA with an eigenvalue that isn't real.**
`matrix(QuadraticField(-1,'i'),2,2,[0,1,-1,0]).diagonalization(AA)`: a ValueError in both, with another text.

**Integers in AA** are printed `2`, not `2.000000000000000?` (as D3).
