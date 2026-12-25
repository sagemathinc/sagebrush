# test_quadrature_absorbed: recorded deviations from Sage 10.10
The values in `test_quadrature_absorbed.sage` are mpmath's (30 digits, the interval cut into short parts). `.n()` of the held integral in Sage 10.10, whose integrand is computed in doubles, gives:
- Lines 1, 4, 6: NaN for 2.0147177, 49.9999445 and 60.
- Line 2: 0.0 for 0.2911076.
- Line 3: 0.0011332 for 0.0077154.
- Line 5: no answer within 60 s.
- Line 7 was not compared. The integral is below the smallest double.
