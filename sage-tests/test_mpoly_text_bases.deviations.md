# test_mpoly_text_bases: deviations from Sage 10.10

10 of the 454 lines differ.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `1/3+x+1/3`, `x-1/2-y`, `2/4*x` over GF(5)[t] | `TypeError`, though `x/2` is `3*x` there | the polynomial: 2, 3 and 4 are units of GF(5) |
| `2^-1`, `4^0.5`, `2^1.0`, `0.5+0.5`, `1.0` over QQ(t) | `TypeError`, though `1/2` is an element and all of them are over QQ[t] | the number |
| `x^2.5`, `x^1e1000000000` over QQ(t) | `ValueError`, `OverflowError` | `TypeError`, as over the other rings |
