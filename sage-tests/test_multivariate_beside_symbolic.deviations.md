# test_multivariate_beside_symbolic: deviations from Sage 10.10

The values are equal; only what the table says differs.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| Sums with a square root beside variables, as `sqrt(5)*a + b` | in this order | `b + sqrt(5)*a` |
| `p(y, 1)` and `p.subs(a=y)` for a constant polynomial `p` | an element of the symbolic ring, a `TypeError` over GF(7) and Z/6 | the constant, in its own ring |
| `p in SR` | `True` | `TypeError`, not available yet |
| `p^y` for a polynomial `p` | `a^y` | `TypeError`, not available yet |
| `sin(R(2))` for `R` over CC, `sin(R(I))` over QQbar | `0.909297426825682` in CC, `I*sinh(1)` | the same value in the symbolic ring, `sin(I)` |
