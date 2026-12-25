# test_quadrature_absorbed: recorded deviations from Sage 10.10
The values in `test_quadrature_absorbed.sage` are mpmath's (30 digits, the interval cut into short parts). `.n()` of the held integral in Sage 10.10, whose integrand is computed in doubles, gives:
- Lines 1, 4, 6: NaN for 2.0147177, 49.9999445 and 60.
- Line 2: 0.0 for 0.2911076.
- Line 3: 0.0011332 for 0.0077154.
- Line 5: no answer within 60 s.
- Line 7 was not compared. The integral is below the smallest double.
- Lines 8, 14, 15: 1.0, 0.0, 0.0 for 0.3678794, 0.4859393, 0.1.
- Lines 9, 10, 11: the same values as here.
- Lines 12, 13: TypeError.
- Lines 16, 17: NaN for 0.8333333 and 2.
- Line 18: 0.30796824664 (10 digits).
- Line 19: TypeError.
- Line 20: "integral does not converge at infinity" for 3.1304010.
- Line 21: 293.59 for 0.2054309.
- Line 23: numerical_integral gives (0.0, 0.0) for 0.4859392879070151.
- Line 27: TypeError.
