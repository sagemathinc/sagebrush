# test_nf_conversion_grid_fields: deviations from Sage

45 values into 18 fields, orders and polynomial rings over number fields: the image, whether it is 0, whether it equals `None` (both ways round), and `in`. The rows that differ from Sage 10.10:

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `v in R` for an expression with a variable that `R` doesn't have (`I*x`, `x + y`, `sqrt(2)*x` ...) | `NotImplementedError` | `False` | It has no image there; the conversion is refused by both. |
| `D(L(d))`, `L(M(l))` and `in`, also into their polynomial rings | `ValueError` or `TypeError`, `False` | `d`, `l`, `True` | An element with constant upper coordinates has one preimage. |
| `M(l) in D` | `NotImplementedError` | `False` | It isn't constant over `D`; `D(M(l))` is a `ValueError`. |
| `1/(z + 1)`, a fraction in another variable | the generator of `R`'s field is put in for `z` | `TypeError`, or the fraction with its own variable | Nobody asked for a substitution. |
| values both refuse | `ValueError`, `TypeError`, `NotImplementedError` | another one of the three | Only the kind of error differs. |
| `L['x,y'](0) == None`, `None in L['x,y']` | `True` | `False` | `None` is no number. |
