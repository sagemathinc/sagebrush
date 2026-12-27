Not rows of this file, but where Sagebrush differs from Sage 10.10 nearby:

- `matrix(ZZ, [[2, 1]]).solve_right(vector([z]), extend=False)`, for `z` in `ZZ['z']`, is the integral solution `(0, z)`. Sage raises an `ArithmeticError` or a `NotImplementedError` ("Ideal ... not principal") for this and for every system where it would have to combine two entries of which neither divides the other.
- Two of 741 integral systems that Sage solves have another solution here: `matrix(ZZ, [[0, 0, 6], [4, -1, 1]])` with `(0, 4*z)` on the right gives `(z, 0, 0)`; Sage gives `(0, -4*z, 0)`. Both are solutions.
- Several equations over a real or complex field with `extend=False`: Sage raises a `NotImplementedError`; here it is the solution over the fraction field, as polynomials.
- A coefficient that is 1 over `AA` is printed as 1: with `a = AA(2).sqrt()` and `u = AA['u'].gen()`, `matrix(AA, [[a]]).solve_right(vector([a*u]))` is `(u)`; Sage prints `(1.000000000000000?*u)`. `matrix(AA, [[a]]).solve_right(vector(AA, [a]))` is `(1)` here in the same way.
- A symbolic matrix, or one with polynomials, beside a polynomial over `CC`, as `matrix([[x]]).solve_right(vector([CC['w'].gen()]))`: a `NotImplementedError` ("the fraction field of ... is not available in sagebrush yet"), with and without `extend=False`. Sage answers `(1.00000000000000*w/x)`.
- `matrix([[1, w]]).solve_right(vector([w]), extend=False)` with `w` in `RR['w']` is `(w, 0)` as in Sage, but over the fraction field of `RR['w']` instead of `RR['w']`.
