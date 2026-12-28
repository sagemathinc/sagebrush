# test_series_vectors: recorded deviations from Sage 10.10

test_series_vectors.out is SageMath 10.10's output (the project's oracle), verbatim. This input is not in the .sage file, because Sagebrush's answer differs on purpose. It is pinned in test/sage-ff-deviations.test.ts.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `GF(25)[['t']].gen()*vector(GF(5), [1,2])` | TypeError | `(t, 2*t)` over `GF(25)[['t']]` | GF(5) coerces into GF(25): Sage's own `GF(25)[['t']].gen()*GF(5)(2)` is `2*t`, and `GF(5)[['t']].gen()*vector(GF(25), [1,2])` is a vector over `GF(25)[['t']]`. |
