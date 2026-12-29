# test_measurement_units: recorded deviations from Sage 10.10

Every line of `test_measurement_units.out` is Sage 10.10's output and Sagebrush's, but four. The examples of the manual's page are in it, but two.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 30, `unitdocs('amu')` | 1.660538782*10^-27 kilograms (CODATA 2006) | 1.66053906892e-27 (CODATA 2022), with its uncertainty and its source |
| 37, `2*pi*foot` in foot | `(2*pi)*foot` | `foot*(2*pi)`: the order of the two factors is ours |
| 37, `x^2*foot/second` in foot/second | `x^2*(foot/second)` | `(foot/second)*x^2`: the order of the two factors is ours |
| 38, `2*x/second` in 1/second | `(2*x)/second` | `1/second*(2*x)`: the order of the two factors is ours |
| 45, `pi*foot` in inch | `(12*pi)*inch` | `inch*(12*pi)`: the order of the two factors is ours |

Two examples of the manual print a help text of Sage's, `unitdocs('meter')` and the dyne's. Our texts are our own for every unit, so these two are in `test_measurement_units_deviations`.

The last lines are the sizes of all units but those whose value differs, the temperatures, and the four prefixes of 2022, which Sage 10.10 lacks (`quecto`, `quetta`, `ronna`, `ronto`); `candela` is written as `candle`, Sage's name, to compare them.
