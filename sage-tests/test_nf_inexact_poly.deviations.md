# test_nf_inexact_poly: recorded deviations from Sage 10.10

The .out file is Sage 10.10's output. These are not in it:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| over `RDF`, `CDF` or `RR`: a coefficient such as `q*t`, for q = sqrt(2) | `1.414213562373095*t`, `1.41421356237309*t`: computed from a rounded square root | `1.4142135623730951*t`, `1.41421356237310*t`: the nearest number, as in test_nf_embedded |
| `//`, `%` with a polynomial over an inexact field | the quotient or remainder; `(q*t^2 + t + 1)//(1.5*t + 1)` is a polynomial of degree 2 over the number field, which is no quotient | `TypeError`: polynomials over an inexact field have no `//` and `%` yet |
| `q/(1.5*t + 1)` over `CC`, `RDF` or `CDF` | an element of the fraction field | `NotImplementedError`: that fraction field is not there yet |
