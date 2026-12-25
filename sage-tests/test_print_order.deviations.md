# test_print_order: where the order still differs from Sage 10.10

The .out file is Sage's own output. The order is a total order, the same in every session. Sage's isn't: some of its answers change
between sessions, and some go in circles (`f(x)*f(y^2)`, `f(y^2)*f(x*z)`, `f(x*z)*f(x)`), so no total order gives all of them. These differ:

| Expression | Sage | Sagebrush |
| --- | --- | --- |
| `x`, `x^a` in a sum | either first, by session | `x` first |
| `4*y^(x^2) + 5/2*y` | `4*y^(x^2) + 5/2*y` | `5/2*y + 4*y^(x^2)` |
| `f(x)*f(y^2)` | `f(x)*f(y^2)` | `f(y^2)*f(x)`, as in sums |
| `y^x + x^2/y` | `y^x + x^2/y` | `x^2/y + y^x` |
| `sqrt(x) + x^I` | `x^I + sqrt(x)` (by the size of the exponent) | `sqrt(x) + x^I` (by its real part) |
| `f(pi + 1) + f(pi)` | `f(pi)` first | `f(pi + 1)` first |
| different functions with one printed name | the one made first comes first | a plain one, then one with options, then the built-in one |
