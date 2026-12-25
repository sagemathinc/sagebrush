# test_interval_exp_tiny: recorded deviations from Sage 10.10
- The ends of these intervals: Sage's exponent has no practical bound, so its interval is around `1.249534271921014?e-434294482` for `RIF(exp(-SR(10^9)))`. Here it is from 0 to 2^(-2^16). The test asks only for what both satisfy.
- Line 7, `floor(exp(-SR(10^20)))` and `ceil`: Sage has `0` and `ValueError cannot compute ceil(e^(-100000000000000000000)) using 256 bits of precision`. The values 0 and 1 are proved.
- Line 8, `RIF(10^12).exp()`: Sage has `1.785778751592560?e434294481903`. Here the ends are exact rationals, which would need more memory than there is.
