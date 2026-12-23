# test_mpoly_from_text: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `GF(5)['x, y'](1/5)` | `ZeroDivisionError` | `ValueError` |
