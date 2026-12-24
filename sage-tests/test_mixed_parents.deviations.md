# test_mixed_parents: where Sagebrush differs from Sage

`test_mixed_parents.out` is Sagebrush's output. Sage 10.10 differs in one line:

| Line | Sage 10.10 | Sagebrush |
|---|---|---|
| `field, a fraction`: `a - 1/t`, `1/t*a`, `a/(1/t)` for a in Q(sqrt(2)) and t in QQ[t] | `TypeError` | `(a*t - 1)/t`, `a/t`, `a*t` |

Both rings map into Frac(K[t]), K = Q(sqrt(2)), and there a - 1/t = (a*t - 1)/t, a times 1/t is a/t, and a divided by 1/t
is a*t. Sage itself computes a/(t + 1) and a*t for a polynomial t, but not with 1/t.
