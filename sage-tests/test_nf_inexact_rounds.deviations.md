# test_nf_inexact_rounds: a test of Sagebrush's own functions

The `.out` file is Sagebrush's. The test counts how often two functions of `lib/_sage_qqbar.py` and `lib/_sage_rpoly.py` are called, so it doesn't run in Sage. Each number is compared with the rounding of its value to 3000 bits, or of the rational number that it is: a number of a quadratic field in a real or complex field, and a value at a complex point whose real or imaginary part is 0 or the middle of two numbers. Sage 10.10 rounds more than once there (test_nf_inexact_dev).

The last rows are numbers of `CC` of a size that a double does not have, such as `CC((1 + 2*i)^1000)`: `CC` has no limit of the exponent, as in Sage, while `RDF` and `CDF` have the doubles' range. Each is reached in 14 ways (`CC(e)`, `e.n()`, products, `QQbar`, values of polynomials, a vector, a matrix).
