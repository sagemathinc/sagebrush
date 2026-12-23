# test_embedded_field_roots: recorded deviations from Sage 10.10

Every line of the .out file is Sage 10.10's output. With `a` in `QuadraticField(2)`, these differ, so they are not in it:

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `QuadraticField(2, embedding=RR(10)^-400)` | the root `-1.41...` | `1.41...`, the nearer root |
| `a == RR(sqrt(2))` | `False`: a rounded generator | `True`: `RR(a)` is `RR(sqrt(2))` |
| `a^2.0`, `a^RR(2)` | `NotImplementedError` | `2`, exactly |
| `NumberField(x^2 + 2, 'j', embedding=SR(I))` | `ValueError` | as `embedding=I`: `I` is one value in Sagebrush |
| `embedding=2^(1/3)` | printed as given | printed as the number, `1.259921049894873?` |
| `NumberField(..., embedding=True)` or `False` | `AttributeError` | `TypeError` |
