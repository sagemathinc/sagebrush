# test_measurement_units: recorded deviations from Sage 10.10

Every line of `test_measurement_units.out` is Sage 10.10's output and Sagebrush's, but one. All the examples of the manual's page are in it.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 33, `unitdocs('amu')` | 1.660538782*10^-27 kilograms (CODATA 2006) | 1.66053906892e-27 (CODATA 2022), with its uncertainty and its source |

The help texts of the meter and the dyne are the manual's. Every other unit has a text of ours: its kind, definition, size in base units and source.
