# test_number_field_parents: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `NumberField(f, 'b')` with a constant `f` over a number field | `PariError` | `ValueError` |
| `NumberField(y^2 - 3, 'b', embedding=1.7)` and `latex_name=` over a number field | the field, the keyword dropped without a word | `NotImplementedError` |
| A field over a relative field whose polynomial has irrational coefficients | the field | `NotImplementedError` |
| `N.ideal((1, 2), 3)`, `N` cubic | the zero ideal: a tuple of the wrong length is no generator | `ValueError` |
| `gcd` of irrational elements of an order that is not maximal | a generator of the ideal in the maximal order: `-2*a` for `2*a` and `4` in the order of conductor 2 | `NotImplementedError` |
| `lcm` and `xgcd` of elements of an order | `AttributeError` | the least common multiple in a maximal order; `xgcd` of two integers, else `NotImplementedError` |
| `O(2).divides(O(3))`, `O(0).divides(0)` | `True`, as in the field; `TypeError` | `False`: `3/2` is not in the order; `True` |
| An element converted to an embedded field that does not hold it | `ValueError` | `TypeError` |
| `w^2` for `w = 2^(1/4)`, converted to `CyclotomicField(8)`, and the equality with it | converted; unequal to its image | converted; equal |
| `vector([w])*a`, `a` in a smaller embedded field | in the larger field | `NotImplementedError` |
| `(t^2 + 3).change_ring(SR)`, `t` in `QQ['t']` | the polynomial over `SR` | `NotImplementedError` |
| `C5(-5/4).sqrt()` | `1/2*sqrt(-5)` | `1/2*I*sqrt(5)` |
| `pow(y, -1, y^2 + 1)`, `pow(y, -1, y)` over a number field | `1/y`: the modulus is ignored | `-y`, the inverse modulo `y^2 + 1`; `ZeroDivisionError` |
| `pow(y, 0, 0)` | 1 | `ZeroDivisionError` |
| `pow(y, 0, R(3))`, not in this file | 1, but 0 modulo `R(1)` | 0 modulo every nonzero constant |
| `a^K(3)`, `c^N(2)`, `2^K(3)`, `A4(4)^C8(2)`: an integer of a number field as exponent | `NotImplementedError` | the power, in the field of the base |
| `(t + h)(RDF(0))`, `(t + h)(CC(0))`, `(RR['s'].gen() + 1)(q)` for a square root `h` of 2 and `q` of 1/2, and the like in the lines `h` to `a` | `-1.414213562373095`, `-1.41421356237309`, `0.292893218813453`: the root is often the neighbor of the nearest number | `-1.4142135623730951`, `-1.41421356237310`, `0.292893218813452`: the nearest number, as `RR(h)` |

Beside this file:

- `O(2) == K.order(2*a)(2)` is `True`, and the sum of elements of two orders is in the field; in Sage they are unequal and don't add.
- `lcm` and `gcd` in a maximal order are determined up to a unit; the unit can be another than Sage's.
- `K.ideal(L)` for a list `L` that contains itself: the zero ideal in Sage, a ValueError here.
- `CyclotomicField(5)(-1)^(1/2)`: a ValueError in Sage, which looks for I in the field. The number is I, in the symbolic ring, here.
