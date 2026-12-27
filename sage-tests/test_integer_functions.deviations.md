# test_integer_functions: recorded deviations from Sage 10.10

test_integer_functions.out is SageMath 10.10's output (the project's oracle), verbatim. These inputs are not in the .sage file, because Sagebrush's answer differs on purpose. They are pinned in test/sage-integer-deviations.test.ts.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `sigma(6, -1)`, `sigma(6, -2)` | AttributeError | `2`, `25/18` | 1 + 1/2 + 1/3 + 1/6 = 2 and 1 + 1/4 + 1/9 + 1/36 = 25/18. |
| `divmod(1r, QQ(2))` | `(1/2, 1)` | `(1/2, 0)` | q*2 + r = 1 holds for r = 0 only. |
| `gcd([6.0, Mod(3,8)])` | `0` | TypeError | A real number and a residue modulo 8 have no common ring; Sage's own `gcd(6.0, Mod(3,8))` is a TypeError. |
| `divisors(6.0)` | `[1.00000000000000]` | `[1, 2, 3, 6]` | The integer 6 has these divisors; Sage's own `sigma(6.0)` is their sum, 12. `divisors(6.5)` is a TypeError here. |
| `RealField(30, rnd='RNDU')(2).log(-2)` | `0.046420323 - 0.21039362*I` | `0.046420324 - 0.21039362*I` | The real part is 0.04642032354..., rounded once here. |
| `RealField(3)(1/3).log(3)` | `-1.2` (exactly -5/4) | `-1.0` | 1/3 is 5/16 with 3 bits, log(5/16)/log(3) = -1.0587..., and the 3-bit numbers next to it are -1 and -5/4. |
| `conway_polynomial(110017, 1)` | RuntimeError (not in its table) | `x + 110012` | The Conway polynomial of degree 1 is x - g, g the least primitive root modulo p; here g = 5. |
| `pow(k, -1)`, `~2r` and `pow(k, 3r, -5r)` for the Python int k = `2r` | `0.5`, `-3`, `-2` | `1/2`, `1/2`, `3` | Sagebrush has one type for Python's int and Sage's Integer. |
| `~n` where the program's text doesn't show that n is an Integer: a function's argument (`def inverse(n): return ~n` with `inverse(3)`), an element of a list, a name from an earlier cell | `1/3` | `-4` | The same: `~n` is 1/n for a literal, arithmetic with one, and a name that only such values are given to; elsewhere it is Python's, which `L[~i]` and `bits & ~mask` need. |
