# test_series_embedded_numbers: recorded deviations from Sage 10.10

2 of the 4 lines (the last repeats the first): over `RR`, Sagebrush says `True` and Sage `False`. Sagebrush takes the double nearest to $\sqrt 2$ for the generator of the embedded number field, which is `RR(sqrt(2))`; Sage takes a neighbor of it.

Over `CC` and `AA` both say `True`.
