# interact controls: where Sagebrush differs from Sage 10.10

Pinned by `test/interact-sage-values.test.ts` and `sage-tests/test_interact_*.sage`.

| Call | Sage 10.10 | Sagebrush |
|---|---|---|
| a control that can't be built, such as `slider(1, 0)` or `selector([1], default=2)` | `TraitError` or `ValueError` with ipywidgets' or Sage's words | an error of our own words: `ValueError`, or `TypeError` for arguments that don't go together |
| `range_slider(2^53, 2^53 + 4)`: the starting range of integers | quartiles rounded to floats: `2^53` and `2^53 + 4` | the exact quartiles: `2^53 + 1` and `2^53 + 3` |
| `range_slider(10^309, 10^309 + 4)` and ranges a few last places wide | refused: an infinite quartile, or quartiles that cross | the exact quartiles |
| a list given for a parameter whose default is `None`: `def f(z=None)` with `interact(f, z=(1, [1, 2, 3]))` or `z=[1, 2, 3]` | the function gets `None`, which is none of the choices | the function gets the starting choice, `1` |
| `nan` or `None` as the lower bound or start of a slider, a color channel that isn't finite | some of these are drawn, or give a color of `nan` | refused in words |
| a selection slider that has `None` among its choices | refused at that choice | the function gets `None` |
| a slider from an element of `RR` to an instance of a subclass of `float` | gives a Python `float` | gives an element of `RR` with the same value |
