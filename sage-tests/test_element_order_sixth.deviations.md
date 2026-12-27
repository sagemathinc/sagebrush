# test_element_order_sixth: deviations from Sage

| Output line | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| 38, `SR(QQbar(3).sqrt())` or `SR(AA(3).sqrt())` plus `I` | `TypeError` | `1.732050807568878? + 1*I` | `I` and a real algebraic number both lie in `QQbar`, where the sum is exact. |
