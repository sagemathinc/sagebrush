# interact controls: where Sagebrush differs from Sage 10.10

Pinned by `test/interact-sage-values.test.ts`.

| Call | Sage 10.10 | Sagebrush |
|---|---|---|
| a control that can't be built, such as `slider(1, 0)` or `selector([1], default=2)` | `TraitError` or `ValueError` with ipywidgets' or Sage's words | an error of our own words: `ValueError`, or `TypeError` for arguments that don't go together |
| `(1/3, 2)`, `(1/10, 1/2, 1/5)`: a tuple of rational numbers | the start is a float: `1.1666666666666667`, `0.3` | the start is the exact rational number: `7/6`, `3/10` |
| `range_slider(2^53, 2^53 + 4)`: the starting range of integers | quartiles rounded to floats: `2^53` and `2^53 + 4` | the exact quartiles: `2^53 + 1` and `2^53 + 3` |
| `range_slider(10^309, 10^309 + 4)` and ranges a few last places wide | refused: an infinite quartile, or quartiles that cross | the exact quartiles |
| a slider from an element of `RR` to an instance of a subclass of `float` | gives a Python `float` | gives an element of `RR` with the same value |
