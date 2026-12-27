# test_infinity_powers: deviations from Sage 10.10

## Lines of `test_infinity_powers.out` that are Sagebrush's; every other line is Sage's

Each part of `log(z, b)` for `z` in CDF is the exact value rounded once to a double (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"), so last digits differ from Sage's, which divides two rounded logarithms.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 12 | `1.00000000000000 0.04642032354540813 + 0.2103936242079302*I True 1.0 -0.9071593529091838 - 0.4207872484158604*I -0.9071593529091838 + 0.4207872484158604*I (0.6931471805599453 + 3.141592653589793*I)/log(x) -1.0 + 4.532360141827193*I` | `1.00000000000000 0.04642032354540813 + 0.2103936242079302*I True 1.0 -0.9071593529091837 - 0.4207872484158604*I -0.9071593529091837 + 0.4207872484158604*I (0.6931471805599453 + 3.141592653589793*I)/log(x) -1.0 + 4.532360141827194*I` |
