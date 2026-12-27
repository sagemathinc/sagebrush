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
| `(float('-1e308'), float('1e308'))`: a tuple of Python floats wider than the largest double | refused | starts in the middle, `0.0` |
| a slider of integers beyond the doubles with more than 100001 values, `range_slider(-10^309, 10^309)` | refused | starts exactly; its handle moves on about 1000 of the values |
| `Color((0.2, 0.3, 0.4), space='hsv')`: one triple and a space | the space is ignored: RGB (0.2, 0.3, 0.4) | refused; `Color(0.2, 0.3, 0.4, space='hsv')` converts |
| `len(Color('red'))` | `TypeError` | `3` |
| a slider from an element of `RR` to an instance of a subclass of `float` | gives a Python `float` | gives an element of `RR` with the same value |
| `def f(z=1/3)`: a rational as the default | the function gets floats, starting at `0.3333333333333333`; the slider runs from `-0.3333333333333333` to `1.0` | exact values: it starts at `1/3` and runs from `-1/3` to `1` |
| `def f(z=log)`: a function of the library whose printed form is not its name | the function is never called | it is called with `log` |
| `slider(1, 5, 0)`, `slider(1, 5, -1)`, `range_slider(1, 5, 0)`: a step that is zero or negative | taken as it is | `ValueError` in words; `(1, 5, 0)` as an abbreviation is refused by both |
| `slider(0, 1000, 1/3)`: a slider of 1000 or more exact rational steps | a list of all values, each with its label | the page shows the values as decimal numbers; the function gets the exact rational |
| `def f(z=AA(2))`: a real algebraic number as the default | a slider of floats | a box to type in |
| `z=('lab', matrix(QQ, [[1, 2]]))`: a label with a matrix | the function is never called | a labelled box with the matrix |
| `def f(z=GF(4,'a').0)`, a class group, the kernel of a matrix, an element of a quotient of `QQ['x']` as the default | a list of choices: the coordinates or the elements | a box with the printed form; an error is shown where that isn't an expression |
