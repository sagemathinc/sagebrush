# test_matrix_ff_spaces: recorded deviations from Sage 10.10

No row differs. Not in the test:

1. **Refused in words here:** vectors over a larger finite field (`GF(25)` in a space over the fractions of `GF(5)['x']`), a ring of series, a number field over characteristic 2, and vectors over `GF(p)`, `GF(p)['x']` in a space over `ZZ['x']` or its fractions. Sage answers them; its answers depend on the kind of the space.
2. **Refused in words here:** `2*b`, `b/3` and other multiples of a basis vector `b` of a kernel over `QQ['x']` when `b` has fractions. Sage's basis has none, so all its multiples by polynomials are in the kernel; and a vector of fractions that is typed in, `(1, -1/x)`, isn't in it.
3. **`vector(QQ, [1/5, 2/5])` in a space over the fractions of `GF(5)['x']`:** False here, since 1/5 has no image. Sage 10.10 ends the process.
4. **Kernels over `ZZ['x']`.** `vector(ZZ['x'], [1, 2])` in the kernel of `[1 2]` is False here and True in Sage, though 1*1 + 2*2 is 5. `vector([2, -1])` over `ZZ` is True here and False in Sage.
5. **Kernels over `QQ['x']`: another basis.** Ours may have fractions where Sage's has none, so `span` is refused in words, and so are the coordinates of any vector but 0 and the basis vectors, unless the kernel is the whole space.
6. **`vector(SR, [1, -1/x])`, equal to our basis vector of the kernel of `[1 x]` over `QQ['x']`:** True here, False in Sage, where no vector over `SR` is in such a kernel. Our basis vectors are over `SR`, so the two can't be told apart.
7. **Refused in words here:** coordinates of vectors over `RR` and `SR` in a space over the fractions of `QQ['x']`.
