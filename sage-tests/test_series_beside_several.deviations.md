# test_series_beside_several: recorded deviations from Sage 10.10

4 of the 878 lines: series in `x` over `Frac(QQ['y'])` beside the generator `x` of `QQ['x,y']` (power and Laurent series), and of `QQ['x,z']` and `QQ['x,w']` (Laurent series). Sage finds no common ring there and calls the two unequal. Sagebrush compares them by the names of their variables: `x` is `x`, and `x == x + 1` is False. Sage does the same for power series beside `QQ['x,z']` and `QQ['x,w']`.

The other lines are Sage's output.
