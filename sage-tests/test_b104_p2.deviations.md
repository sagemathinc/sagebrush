# B104 continued fractions and constructors: deviations from Sage 10.10

The first line 34 of `test_b104_p2.out`, `(AA(0)^(-1/3), QQbar(0)^(-1/2))`: Sage 10.10 returns `(0, 0)`. Sagebrush raises
ZeroDivisionError, as both systems do for `AA(0)^(-1)`: 0 has no inverse, and y = 0^(-1/3) would give y * 0^(1/3) = 1.
Every other line is Sage 10.10's output.
