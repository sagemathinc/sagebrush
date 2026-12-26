# test_order_cdf_algebraic: deviations from Sage 10.10

Line 55 of `test_order_cdf_algebraic.out` is Sagebrush's; every other line is Sage 10.10's. It compares `CDF(oo)` with
`AA(10)^400`. Sage rounds the exact number to a double, which overflows, and finds the two equal (`<=` and `>=` True).
In Sagebrush infinity is greater than every finite number.
