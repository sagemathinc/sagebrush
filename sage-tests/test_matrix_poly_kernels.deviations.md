# test_matrix_poly_kernels: recorded deviations from Sage 10.10

The rows named in `SKIP` are not run.

1. **The basis of a kernel over `QQ['x']`.** Sage prints a free module over `QQ['x']` whose basis has no fractions, `[-x 1 0]`. Here the kernel is printed over the Symbolic Ring with the basis `[1 -1/x 0]`, as before, so the test doesn't print these kernels. What is in them is answered as in Sage. A combination of our basis that has fractions (`1x0 right_kernel basis in`, `f1/x`) isn't in Sage's module; here it is refused in words.
2. **Row and column spaces over `QQ['x']`** are refused in words. Those over the fractions are as in Sage.

Not in the test, refused in words here: vectors over `RR`, `RDF`, `AA`, a number field, `QQ['s', 't']` or `SR` in one of these spaces. Sage's answer for `RR` and `SR` depends on the space and on what the session did before.
