# test_symbolic_to_mpoly: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `w/y`, `w = 1/(t - 1)` over SR, `y` symbolic | `1/y/(t - 1)` | `1/(y*t - y)`, the same fraction |
