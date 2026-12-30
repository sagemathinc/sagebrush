# test_function_fields: recorded deviations from Sage 10.10

Every line of test_function_fields.out is Sage 10.10's output and Sagebrush's. The inputs below are not in that file, because Sagebrush answers them differently. K is `FunctionField(GF(5), 'x')`, x its generator.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| the reduction of `1/(x^2 + 2)` at x^2 + 2 | TypeError | ValueError: has a pole at the place | The words of `evaluate`. |
| `K.gen()/0` | ZeroDivisionError, no words | ZeroDivisionError: fraction has denominator 0 | |
| `K(GF(7)(3))` | 3 | TypeError: 3 is of characteristic 7, not 5 | No ring map leads from GF(7) to GF(5); Sage goes through the integer 3. |

Refused or missing for now: extensions (`K[]`), `hom`, `matrix`, `minimal_polynomial`, `function_space`, points of curves over function fields, the reduction of curves over QQ(t), and constant fields with 2^64 or more elements where places are listed or curves reduced.
