# test_measurement_units: recorded deviations from Sage 10.10

Every line of `test_measurement_units.out` is Sage 10.10's output and Sagebrush's, but one. The examples of the manual's page are in it, but two.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 30, `unitdocs('amu')` | 1.660538782*10^-27 kilograms (CODATA 2006) | 1.66053906892e-27 (CODATA 2022), with its uncertainty and its source |

Two examples of the manual print a help text of Sage's, `unitdocs('meter')` and the dyne's. Our texts are our own for every unit, so these two are in `test_measurement_units_deviations`.
