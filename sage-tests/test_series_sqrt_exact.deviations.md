# test_series_sqrt_exact: recorded deviations from Sage 10.10

Sage gives the terms of a square root as an exact series when one term was asked for, or when their square agrees with the series below the precision: `(1 + x).sqrt(prec=1)` is 1 and `((1 + x^3)^2).sqrt(prec=3)` is 1, precision +Infinity. The squares of these answers aren't the given series. Here such a root has its O(x^n); every coefficient below it is Sage's. A root is exact only where its square is the whole series.
