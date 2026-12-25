# test_integer_double_constants: recorded deviations from Sage 10.10
- `QQ(floor(real_part(gamma(1+I))*10))` is 4. Sage keeps the expression and raises a TypeError ("unable to convert floor(10*real_part(gamma(I + 1))) to a rational"). Here the expression is the number 4.00000000000000 already, and a decimal over SR converts by its value, as `QQ(SR(4.0))` does in Sage.
