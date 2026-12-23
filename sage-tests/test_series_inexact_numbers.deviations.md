# test_series_inexact_numbers: where Sagebrush differs from Sage

`test_series_inexact_numbers.out` is Sagebrush's output. Every line that is not `refused` is as Sage 10.10. In the
refused ones (`NotImplementedError`) Sage computes over the field of the inexact number:

| Lines | Sage 10.10 | Sagebrush |
|---|---|---|
| `series over K`: a series over Q(sqrt(2)) with a real or complex number | a series over that number's field: `a*x*RealField(100).pi()` is `4.4428829381583662470158809901*x` | refused, as the product `a*RR(1)` of the elements is |
| `fractions over ...`: the product or quotient of a vector over a fraction field and one | over the fractions of its polynomials, `RDF(x)` | refused |
| `fractions over Number Field ...`: such a vector and a vector or matrix with one | over `RDF(x)` | refused, as the product `a*RR(1)` of the elements is |

Before, the number was replaced by the simplest fraction that rounds to it, and the result was presented as exact.
