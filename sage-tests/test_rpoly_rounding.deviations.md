Not rows of this file, but where Sagebrush differs from Sage 10.10 nearby, on purpose:

- `RealField(30, rnd='RNDD')(3) // R(3)`, for a constant polynomial, is `1.0000000`: one exact division. Sage prints `0.99999999`, the product of 3 and a rounded 1/3.
- `divmod(RR(2), t)` is `(0, 2.00000000000000)`, which is `(RR(2)//t, RR(2) % t)`. Sage's `//` and `%` give the same two values, but its `divmod` gives `(2.00000000000000/t, 0.000000000000000)`.
- `RR['t'].gen()/RDF['t'].gen()` is a fraction over `RR`; Sage's is over `RDF`, whose fractions Sagebrush does not have yet.
- A Python `fractions.Fraction` is taken as a point, `RR['t'].gen()(Fraction(1, 3))` being `0.333333333333333`; Sage raises a TypeError.
- The value at a Python `float` or `complex`, where it is a double, is an element of `RDF` or `CDF`; Sage's is Python's own number. The rows print the two alike.
- The value over `RealField(53, rnd=...)` at a NumPy `float64` is rounded the field's way; Sage's is NumPy's, to the nearest. Over the other fields too the value at one is in the real field of 53 bits; Sage's is a NumPy number or an element of `RDF`.
- `(RR['t'].gen() - 1)(RR('NaN'))` is `NaN`; Sage prints `0.000000000000000`, which is wrong.
- `f // float(0.7)` over `ComplexField(100)` is over `ComplexField(53)`, as `f/RR(0.7)` is; Sage's stays over `ComplexField(100)`.
- `y/(2*x) + 1/3` over `RR` is `(0.666666666666667*x + y)/(2.00000000000000*x)`; Sage adds the fraction 1/3 with its denominator, `(2.00000000000000*x + 3.00000000000000*y)/(6.00000000000000*x)`.
