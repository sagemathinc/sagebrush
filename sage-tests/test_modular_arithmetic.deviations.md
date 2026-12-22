# test_modular_arithmetic: recorded deviations from Sage 10.10

No line of test_modular_arithmetic.out deviates. One neighbouring input answers where Sage refuses:

| input | Sage 10.10 | Sagebrush | why ours is right |
|---|---|---|---|
| `inverse_mod(QQ(6), 7)` | TypeError (its modulus is not iterable) | `6` in ZZ | 6 is an integer, and 6*6 = 36 = 5*7 + 1 |

A rational that is not an integer (`inverse_mod(QQ(1)/3, 7)`) is a TypeError in both.
