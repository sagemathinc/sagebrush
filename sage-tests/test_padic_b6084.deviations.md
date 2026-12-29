# test_padic_b6084: deviations from Sage 10.10

Lines of `test_padic_b6084.out` that are Sagebrush's; every other line is Sage's.

A result keeps the precision that its input has (`design/sage-deviations.md`, "p-adic zeros keep their precision"). In Sage `x - x` prints as `O(3^2)*x`, and its value at `t` is the exact 0; an `O(3)` of the extension becomes the exact 0 in the ground field; and `add_bigoh(-1)` of an element of an Eisenstein ring changes nothing.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 233 | `(x-x)(t) => 0` | `(x-x)(t) => O(3^2)` |
| 234 | `(x-x+3)(t) => 3 + O(3^3)` | `(x-x+3)(t) => 3 + O(3^2)` |
| 235 | `(x-x+1)(1/3) => 1 + O(3^2)` | `(x-x+1)(1/3) => 1 + O(3)` |
| 236 | `B["x"](B(0,1))(t) => 0` | `B["x"](B(0,1))(t) => O(3)` |
| 237 | `B(K(0,1)) => 0` | `B(K(0,1)) => O(3)` |
| 238 | `B(t-t) => 0` | `B(t-t) => O(3^2)` |
| 239 | `(1+w).add_bigoh(-1) => 1 + w + O(w^6)` | `(1+w).add_bigoh(-1) => O(w^-1)` |
