# Matrices: normal forms, entries, hashes

Where Sagebrush differs from Sage 10.10 on purpose, or not yet agrees.

- The transformation matrices of `D, U, V = A.smith_form()` aren't unique. Ours satisfy `U*A*V == D` with `U` and `V` invertible over the ring; they are other matrices than Sage's. `D` is the same.
- Elementary divisors over a field's polynomials are fixed up to a unit. A divisor that is a unit is 1, as in Sage; another one can differ from Sage's by a constant: `matrix([[t,2*t,3*t],[2*t,4*t,6*t],[1,1,1]])` over `QQ['t']` has `[1, -t, 0]` (Sage `[1, 2*t, 0]`).
- A mutable matrix over a finite field has a hash (Sage: TypeError for `GF(4)`). Put only matrices that no longer change into a set or a dictionary.
- `eigenmatrix_right(B)` over `RDF` and `CDF` is a NotImplementedError; Sage computes it.
- Numerical eigenvectors can have another order, another scale and other last digits.
- `integer_kernel` over `SR`, `RR` and `CC` is a TypeError; Sage answers some of these.
