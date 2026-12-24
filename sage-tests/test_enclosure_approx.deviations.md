# test_enclosure_approx: deviations from Sage 10.10

23 of the 835 lines differ.

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `RDF(v)`, `CDF(v)` for `v` = `K(1)/3*sqrt(2)` and `sqrt(2)/K(3)`, the fields `K` of 100 and 150 bits (20 lines) | `0.4714045207910316` | `0.4714045207910317`, the double nearest to 0.47140452079103168293…; Sage's `float(v)` is this one too |
| `RR(CBF(1, RBF(2, 1/4)))` | `ValueError` | `TypeError`: a number that is not real |
| `CC(RealIntervalField(100)(10)^400)`, `CC(RIF(2)^-1100)` | the value | `NotImplementedError`: CC holds doubles in Sagebrush, and no wrong value is given |

`v.n(prec)` of `RIF(pi) + sqrt(2)` rounds the middle of the enclosure of the sum, once. Sage evaluates the sum at the
middle of `RIF(pi)`. The two agree to the precision of the enclosure's field; digits asked for beyond it have no meaning in
either (`n(100)` of a 53-bit interval: `4.5558062159628884835…` here, `4.5558062159628883868…` in Sage, both inside the
enclosure). The line `outside []` checks 200 values at five precisions against 300 bits.
