# test_series_unruled_rings: recorded deviation from Sage 10.10

1 of the 84 lines: `PowerSeriesRing(ZZ, 'y').gen() + LaurentSeriesRing(Frac(QQ['y']), 'y').gen()`. Sage gives `y + y`, a series in `y` whose coefficients hold another `y`. Sagebrush raises `TypeError`, as on master.

The other lines are Sage's output.
