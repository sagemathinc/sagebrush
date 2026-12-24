# test_enclosure_power_approx: deviations from Sage 10.10

148 of the 664 lines differ. The values are taken at the same middle in both programs.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| powers with an irrational exponent and expressions with them | rounded at each step: `N((RIF(3)^(-pi)), 30)` is `0.031701460` | rounded once, from certified balls: `0.031701468` ($3^{-\pi} = 0.03170146783514\ldots$) |
| `float`, `complex` and `CC` of them | the double arithmetic of each step: `float(RIF(3)^pi)` is `31.544280700197525` | the double nearest to the value: `31.544280700197543` ($3^\pi = 31.5442807001975439\ldots$), the same on both engines |
| `exp(RIF(-3, -2)^pi).n(40)` | `0.00000000000` | `1.7974744357e-7 - 2.2476950010e-7*I`; Sage's own `n()` with 53 bits is near it |
| `N(pi^RIF(3), digits=10)` | `31.0062766801481?`, which does not contain $\pi^3 = 31.00627668029982\ldots$ | `31.0062766802998?`, the enclosure in the interval's own field |
| `(pi^RIF(3))^2`, `log(2)^RIF(3)` and others with an interval or a ball that is one number | an enclosure | the number: the power `pi^3` is exact |
| `e^CBF(1 +/- 1/4, 2 +/- 1/4)`, and with `sqrt(2)` | near the value at the middle of the exponent | the middle of the enclosure of all values; both lie in the enclosure |
| the enclosures of `(pi^a)^2`, `1/pi^a` and `exp(pi^a)` for a ball `a` | through `pi^(2*a)`, `pi^(-a)` | the operation on the enclosure of `pi^a`: some are narrower, some wider, all valid |
| the print of a ball | `[0.1 +/- 0.0349]` | `[1e-1 +/- 0.0349]`, the same ball |
