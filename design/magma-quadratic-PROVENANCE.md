# Quadratic elliptic curves in Magma mode

On 31 December 2026 I consulted the public Magma Handbook, [section 1545](https://magma.maths.usyd.edu.au/magma/handbook/text/1545) and [section 1552](https://magma.maths.usyd.edu.au/magma/handbook/text/1552), for constructor and point signatures. No outside program source, examples, tables or wording were used.

The implementation calls Sagebrush's existing number-field curve constructor, point validation and group law in `lib/_sage_ec_nf.py`, `lib/_sage_ecpoint.py` and `lib/_sage_ec_ff.py`. It reuses the Magma front end's existing coordinate display and writes its own diagnostics. Exact formatting of curve descriptions and diagnostics has not been compared with Magma. The binding makes no assumptions about local reduction or enumeration over a quadratic field.

The tests use the tangent line at a point on two different cubic equations. For the Gaussian example, substitution gives y² = −2i = i³ − i. The tangent through the point and (0,0) has slope −1−i. Its third intersection (0,0) is a nonidentity point fixed by negation, so doubling again gives the identity. The long Weierstrass example checks the nonzero linear term in y independently.
