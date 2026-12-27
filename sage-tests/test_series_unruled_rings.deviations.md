# test_series_unruled_rings: recorded deviation from Sage 10.10

4 of the 84 lines.

In 3, the generator of a Laurent series ring in `x` over `CC` or `RDF` equals the generator of `Frac(QQ['y'])['x']` here (`lc == fx`, `fx != lc`, `ld == fx`); Sage finds no common ring and calls them unequal. The two are equal by the names of their variables, the rule of `design/sage-deviations.md`, "Series over fraction fields beside other rings".

The fourth is `PowerSeriesRing(ZZ, 'y').gen() + LaurentSeriesRing(Frac(QQ['y']), 'y').gen()`. Sage gives `y + y`, a series in `y` whose coefficients hold another `y`. Sagebrush raises `TypeError`, as on master.

The other lines are Sage's output.
