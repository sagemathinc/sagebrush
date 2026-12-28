# test_series_embedded_numbers: recorded deviations from Sage 10.10

3 of the 4 lines (the last repeats the first): over `RR` and `CC`, Sagebrush refuses to compare the rounded image of $\sqrt 2$ in an embedded number field with a rounded number. Sage says `False` over `RR` and `True` over `CC`.

Over `AA` the image is exact and both say `True`.
