# Powers of polynomials: recorded deviations from Sage 10.10

test_poly_power_size.out is Sage 10.10's output, unchanged. These rows are not in it (doctests of
lib/_sage_poly.py and probes of Dec 22):

- `R(0)^(10^30)`, `R(1)^(10^30)`, `R(-1)^(10^30 + 1)` over ZZ[x]: Sage raises OverflowError (a C long). Ours are
  0, 1 and -1, the powers of 0, 1 and -1.
- `(2*e + 1)^(2^40)` over Zmod(4)[e]: Sage aborts in FLINT's allocator. Ours is 1: (2e + 1)^2 = 4e^2 + 4e + 1 = 1.
- `x^(2^24)`, `(x + 1)^(2^14)` over ZZ[x] and QQ[x]: Sage computes them. Ours raises SagebrushMemoryError before the
  first product, for a result of more than 2^20 coefficients or one that a provable lower bound puts past the engine's
  2^25 bits for one product (such a power raised the engine's ValueError after the work before).
