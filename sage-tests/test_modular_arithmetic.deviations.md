# test_modular_arithmetic: recorded deviations from Sage 10.10

No line of test_modular_arithmetic.out deviates. The inputs below are not in
it: Sagebrush gives a correct value where Sage 10.10 refuses or answers in
another sense.

A plain `int` and an `Integer` can be the same type in Sagebrush, so where
Sage accepts one and refuses the other, both get the accepted one's answer.
This covers the first two rows. An inverse of `a` modulo `m` is an `x` with
`a*x - 1` in the ideal `(m)`.

| input | Sage 10.10 | Sagebrush | why ours is right |
|---|---|---|---|
| `inverse_mod(QQ(a), m)`, `a` an integer, `m` an `Integer` other than 1 (`QQ(6), 7`; `QQ(3), -7`; `QQ(3), 14`; `QQ(6), -1`) | TypeError; a value for `int(m)` | the integer inverse: 6, 5, 5, 0 | 6*6 = 1 + 5*7; 3*5 = 1 + 2*7 = 1 + 14; modulo a unit every integer is an inverse |
| `inverse_mod(Mod(a, n), m)`, `power_mod(Mod(a, n), -k, m)`, `m` an `Integer` other than 1 (`Mod(3, 7), 7`; `Mod(2, 14), 7`; `Mod(3, 7), 4`; `GF(5)(2), 7`), also for an element of the prime subfield of GF(p^k) | TypeError; a value for `int(m)` | the inverse of the lift in 0..n-1: 5, 4, 3, 4 | the answer Sage gives for `int(m)`; 3*5 = 15, 2*4 = 8, 3*3 = 9, 2*4 = 8 are 1 modulo 7, 7, 4, 7 |
| `inverse_mod(x, int(1))` for a residue, a finite-field element or a rational | 0 in ZZ, or TypeError | 1 in the parent of `x` | the answer Sage gives for `1`; the ideal is the whole ring, so every element is an inverse |
| `inverse_mod(x, m)` for a symbolic constant `x` that is an integer (`SR(3), 7`; `log(243)/log(3), 7`) | TypeError | the integer inverse: 5, 3 | 3*5 = 15 and 5*3 = 15 are 1 modulo 7, and log(243) = 5*log(3) |
| `inverse_mod(QQ(6), QQ(7))` | `1/6` in QQ | `6` in ZZ | Sage inverts in the field QQ, where (7) is the whole ring; ours is the inverse in ZZ, 6*6 = 1 + 5*7, and an inverse in Sage's sense too, since every rational is one modulo the whole ring |
| `inverse_mod(c, f)`, `c` a unit of a finite field and `f` a nonzero polynomial (`GF(9)` generator `a` with `k^2 + a`; `GF(5)(2)` with `2*z + 1`) | ValueError (a proper ideal) | `1/c` in the field: `a + 2`; 3 | c*(1/c) - 1 = 0 is in every ideal; for a^2 = a + 1, a*(a + 2) = 3*a + 1 = 1 |
| `power_mod(c, k, f)`, `c` in GF(7) and `f = p^2 + 1` | TypeError | the constant `c^k` | `c^k` has degree 0 < 2, so it is its own remainder |
| `power_mod(c, k, f)`, `c` rational, `f = t^2 + 2` over a number field | TypeError | the constant `c^k` | as above; `QQ(3)/2` to the -3 is 8/27 |

A rational that is not an integer (`inverse_mod(QQ(1)/3, 7)`) is a TypeError in both.
