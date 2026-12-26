Not rows of this file, but where Sagebrush differs from Sage 10.10 nearby, on purpose:

- `RealField(30, rnd='RNDD')(3) // R(3)`, for a constant polynomial, is `1.0000000`: one exact division. Sage prints `0.99999999`, the product of 3 and a rounded 1/3.
- `divmod(RR(2), t)` is `(0, 2.00000000000000)`, which is `(RR(2)//t, RR(2) % t)`. Sage's `//` and `%` give the same two values, but its `divmod` gives `(2.00000000000000/t, 0.000000000000000)`.
- `RR['t'].gen()/RDF['t'].gen()` is a fraction over `RR`; Sage's is over `RDF`, whose fractions Sagebrush does not have yet.
