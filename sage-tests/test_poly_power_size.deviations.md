# Powers of polynomials: recorded deviations from Sage 10.10

test_poly_power_size.out is Sage 10.10's output, unchanged. These rows are not in it (doctests of
lib/_sage_poly.py and probes of Dec 22):

- `R(0)^(10^30)`, `R(1)^(10^30)`, `R(-1)^(10^30 + 1)` over ZZ[x]: Sage raises OverflowError (a C long). Ours are
  0, 1 and -1, the powers of 0, 1 and -1.
- `(2*e + 1)^(2^40)` over Zmod(4)[e]: Sage aborts in FLINT's allocator. Ours is 1: (2e + 1)^2 = 4e^2 + 4e + 1 = 1.
- `(x + 1)^(2^40)`: ours raises SagebrushMemoryError before any work, as every power that a provable lower bound puts
  past a quarter of the memory.
