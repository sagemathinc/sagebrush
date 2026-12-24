# test_non_integer_arguments: recorded deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `rising_factorial(0, 2.5)`, `rising_factorial(-2, 2.5)` | the integer `0` | `0.000000000000000` | The same value, in the field of the other argument. |
| `falling_factorial(-2, 2.5)` | ValueError | `NaN` | gamma has a pole at -1 and gamma(-3.5) is finite, so the quotient has no value. |
| `rising_factorial(-2, 1.0)` | `0` | `-2.00000000000000` | x to the rising 1 is x, and Sage's own `rising_factorial(-2, 1)` is -2. |
| `falling_factorial(-2, 5.0)` | ValueError | `-720.000000000000` | (-2)(-3)(-4)(-5)(-6) = -720, as Sage's `falling_factorial(-2, 5)`. |

In the last two rows both gamma values are poles, at -m and -n with m and n whole numbers. Near -m, gamma(-m + e) is (-1)^m/(m! e) + O(1), so the quotient gamma(-m + e)/gamma(-n + e) tends to (-1)^(m - n) n!/m!, which is the finite product. Where the pole is at a rounded number, as in `rising_factorial(-2.0, 1.0)`, the result is NaN as in Sage.
