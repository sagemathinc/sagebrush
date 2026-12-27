# Powers of polynomials: recorded deviations from Sage 10.10

test_poly_power_size.out is Sage 10.10's output, unchanged. These rows are not in it (doctests of
lib/_sage_poly.py and probes of Dec 22):

- `R(0)^(10^30)`, `R(1)^(10^30)`, `R(-1)^(10^30 + 1)` over ZZ[x]: Sage raises OverflowError (a C long). Ours are
  0, 1 and -1, the powers of 0, 1 and -1.
- `(2*e + 1)^(2^40)` over Zmod(4)[e]: Sage aborts in FLINT's allocator. Ours is 1: (2e + 1)^2 = 4e^2 + 4e + 1 = 1.
- `(x + 1)^(2^19)` over ZZ[x] and QQ[x], a power whose last product takes hundreds of GB: ours raises
  SagebrushMemoryError before the first product where a provable lower bound of its size is more than the memory
  left. There is no other limit: `x^(2^24)`, refused before, is computed everywhere, and `(x + 1)^(2^14)` where
  the engine has the 700 MB its last product takes (not in WebAssembly's 4 GB with its shares: a SagebrushMemoryError).
