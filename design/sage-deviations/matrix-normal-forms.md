# Matrices: normal forms, eigenspaces, entries, hashes

Where Sagebrush differs from Sage 10.10 on purpose, or not yet agrees.

**Eigenvalues and eigenspaces**

- Over `RR`, `CC`, `RDF` and `CDF` right eigenspaces are computed (Sage refuses them), and a left one never has dimension 0 (Sage often gives 0 for an eigenvalue that it lists). A stored number is an exact binary fraction, so the matrix has exact eigenvalues and eigenspaces; we compute those and round at the end. They are listed by descending real, then imaginary part. Over `RR` and `RDF` a matrix with nonreal eigenvalues is refused; `change_ring(CC)` gives them.
- Over `SR` eigenspaces are computed (Sage refuses them). Where we can't decide whether an entry is zero, we say so in an error.
- Eigenvalues outside a number field with a chosen embedding are counted by that embedding. Sage lists the roots for every embedding, so a 2 by 2 matrix can have 4 "eigenvalues" there; here it has 2.
- `format='galois'` over `GF(p)` names the field "Finite Field in a0 of size p^k"; Sage prints a quotient ring. Over `GF(p^k)`, `SR`, and over `AA` with nonreal roots, it is refused.
- Eigenspaces of polynomial matrices over a finite field or a number field are refused.
- `eigenmatrix_right(B)` over `RDF` and `CDF` is a NotImplementedError; Sage computes it.
- Numerical eigenvectors can have another order, another scale and other last digits.

**`maxspin`**

- A vector and a matrix over different rings of characteristic 0 meet in a common field; Sage raises TypeError for many such pairs.
- A vector of integers and a matrix over a finite field: independence is asked over that field, where `v*A` lies. `matrix(GF(5),2,[2,0,0,2]).maxspin(vector(ZZ,[1,3]))` is `[(1, 3)]`; Sage gives `[(1, 3), (2, 1)]`, which are independent only as integers. Over `Zmod(n)`, `n` not a prime, it is a TypeError.
- With rounded entries, dependence is judged on the exact stored numbers. So a multiple of the identity always gives one vector; Sage gives two for `matrix(RR,2,[0.1,0,0,0.1]).maxspin(vector(RR,[0.1,0.7]))`, because it compares rounded products.

**Smith forms and elementary divisors**

- The transformation matrices of `D, U, V = A.smith_form()` aren't unique. Ours satisfy `U*A*V == D` with `U` and `V` invertible over the ring; they are other matrices than Sage's. `D` is the same but for the constants of the next point.
- An elementary divisor is fixed up to a unit only. Ours have the leading coefficient 1 (over `ZZ['t']` a positive one, over a field they are 1 therefore); Sage prints the constant that its elimination leaves. `matrix([[t,2*t,3*t],[2*t,4*t,6*t],[1,1,1]])` over `QQ['t']` has `[1, t, 0]` (Sage `[1, 2*t, 0]`), and `matrix(QQ,[[2]])` has `[1]` (Sage `[2]`).
- Over `ZZ['t']`, where not every matrix has a Smith form, we answer when the entries divide one another and otherwise say that none is known. Signs can differ from Sage's.

**Other**

- The QR decomposition over `RDF` and `CDF` raises OverflowError when `R` doesn't fit a float; Sage has NaN or infinity there. `Q` is finite for entries near 1e308, where Sage has NaN.
- A mutable matrix over a finite field, `Zmod(n)` or a number field has a hash (Sage: TypeError). Put only matrices that no longer change into a set or a dictionary.
- Exact algebraic numbers in results print as `1` and `I`, where Sage has `1.000000000000000?` and `1*I`.
- A string that isn't a number, as an entry over `RR`, is a ValueError (Sage: TypeError). Strings with `I` over `CC` and strings of intervals are refused.
- `integer_kernel` over `RR`, `RDF`, `CC`, `AA`, `QQbar` and finite fields is a TypeError; Sage answers some of these. Over `SR` it needs rational entries, or a field given as `ring=`.

**Random matrices** (compared with Sage 10.9)
- `random_matrix(ZZ, 30, 30, x=3, y=3)` and `x=3, y=1` are a TypeError, as `ZZ.random_element(3, 1)` is. Sage ignores both bounds without a word and draws from -2 to 2.
- `random_matrix(ZZ, 30, 30, y=2)`, without `x`, is a TypeError that asks for `x`. Sage draws large scattered numbers, which `y` doesn't bound.
- `sparse=True` gives a dense matrix with the same entries, as everywhere in Sage mode. Sage's is sparse.
- The algorithms other than `'unimodular'` over ZZ and QQ aren't available yet, and are refused by name.

Pinned by `test/sage-random-matrix.test.ts`.
