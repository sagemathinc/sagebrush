# test_complex_exact: deviations from Sage 10.10

Lines of `test_complex_exact.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

With a zero base or divisor the size of the value is known and its direction isn't: `+infinity + NaN*I`, and $0^0 = 1$, $0^w = 0$ for a $w$ with a positive real part (same section). Sage gives `NaN + NaN*I`; for a power of CDF's 0 to an element of RDF or CDF its C library's value.

At an infinite point the value is the limit where there is one, as in C99's Annex G (same section).

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 4 | `CC(125).log(5) == 3: False` | `CC(125).log(5) == 3: True` |
| 5 | `CC(1000).log(10) == 3: False` | `CC(1000).log(10) == 3: True` |
| 6 | `RR(243).log(3) == 5: False` | `RR(243).log(3) == 5: True` |
| 7 | `RR(125).log(5) == 3: False` | `RR(125).log(5) == 3: True` |
| 8 | `CC(1+2^-52,1)*CC(1-2^-53,1): 2.00000000000000*I` | `CC(1+2^-52,1)*CC(1-2^-53,1): 1.11022302462516e-16 + 2.00000000000000*I` |
| 9 | `CC(1,1)/CC(1,1-2^-53): 1.00000000000000 + 1.11022302462516e-16*I` | `CC(1,1)/CC(1,1-2^-53): 1.00000000000000 + 5.55111512312578e-17*I` |
| 10 | `CC(1,2)^(10^6): 3.63059437381274e349484 + 9.37134944458420e349484*I` | `CC(1,2)^(10^6): 3.63059437381554e349484 + 9.37134944459025e349484*I` |
| 11 | `CC(3,1)^200: 5.25143522871481e98 + 9.98620169435737e99*I` | `CC(3,1)^200: 5.25143522871482e98 + 9.98620169435738e99*I` |
| 12 | `CC(100000,-3).arccos(): 0.0000299999999909722 + 12.2060726461838*I` | `CC(100000,-3).arccos(): 0.0000299999999925000 + 12.2060726459552*I` |
| 13 | `CC(3/2,2^-200).arctan(): 0.982793723247329` | `CC(3/2,2^-200).arctan(): 0.982793723247329 + 1.91477393164958e-61*I` |
| 14 | `CC(1,1e-10).log(): 1.00000000000000e-10*I` | `CC(1,1e-10).log(): 5.00000000000000e-21 + 1.00000000000000e-10*I` |
| 15 | `CC(3/5,4/5).log(): 0.927295218001612*I` | `CC(3/5,4/5).log(): 2.22044604925031e-17 + 0.927295218001612*I` |
| 16 | `CC(-1)^(1/2): 6.12323399573677e-17 + 1.00000000000000*I` | `CC(-1)^(1/2): 1.00000000000000*I` |
| 17 | `CC(-4)^(3/2): -1.46957615897682e-15 - 8.00000000000000*I` | `CC(-4)^(3/2): -8.00000000000000*I` |
| 18 | `CC(-4)^CC(2): 16.0000000000000 - 3.91886975727153e-15*I` | `CC(-4)^CC(2): 16.0000000000000` |
| 19 | `CC(1,1)^RR(4): -4.00000000000000 + 4.89858719658941e-16*I` | `CC(1,1)^RR(4): -4.00000000000000` |
| 21 | `CC(1).nth_root(4, all=True): [1.00000000000000, 6.12323399573677e-17 + 1.00000000000000*I, -1.00000000000000 + 1.22464679914735e-16*I, -1.83697019872103e-16 - 1.00000000000000*I]` | `CC(1).nth_root(4, all=True): [1.00000000000000, 1.00000000000000*I, -1.00000000000000, -1.00000000000000*I]` |
| 22 | `CC(1,1).nth_root(1) == CC(1,1): False` | `CC(1,1).nth_root(1) == CC(1,1): True` |
| 23 | `1/CC(0): NaN + NaN*I` | `1/CC(0): +infinity + NaN*I` |
| 24 | `~CC(0): NaN + NaN*I` | `~CC(0): +infinity + NaN*I` |
| 25 | `CC(0)^-1: NaN + NaN*I` | `CC(0)^-1: +infinity + NaN*I` |
| 26 | `CC(1,2)/CC(oo): NaN + NaN*I` | `CC(1,2)/CC(oo): 0.000000000000000` |
| 27 | `CC(2,0)*CC(oo,-oo): NaN + NaN*I` | `CC(2,0)*CC(oo,-oo): +infinity - +infinity*I` |
| 28 | `~CC(oo): NaN` | `~CC(oo): 0.000000000000000` |
| 29 | `CC(oo)^2: +infinity + NaN*I` | `CC(oo)^2: +infinity` |
| 30 | `CC(-oo)^3: NaN + NaN*I` | `CC(-oo)^3: -infinity` |
| 31 | `CC(oo)^-2: NaN + NaN*I` | `CC(oo)^-2: 0.000000000000000` |
| 32 | `CC(oo)^RR(0.5): NaN + NaN*I` | `CC(oo)^RR(0.5): +infinity` |
| 33 | `CC(0)^(1/2): NaN + NaN*I` | `CC(0)^(1/2): 0.000000000000000` |
| 34 | `CC(0)^CC(2): NaN + NaN*I` | `CC(0)^CC(2): 0.000000000000000` |
| 35 | `CC(0)^(-1/2): NaN + NaN*I` | `CC(0)^(-1/2): +infinity + NaN*I` |
| 37 | `CC(0)^CC(0): NaN + NaN*I` | `CC(0)^CC(0): 1.00000000000000` |
| 38 | `abs(CC(oo,NAN)): NaN` | `abs(CC(oo,NAN)): +infinity` |
| 39 | `CC(1,oo).sqrt(): +infinity + NaN*I` | `CC(1,oo).sqrt(): +infinity + +infinity*I` |
| 40 | `CC(-oo,oo).sqrt(): NaN + NaN*I` | `CC(-oo,oo).sqrt(): +infinity + +infinity*I` |
| 41 | `CC(oo).exp(): +infinity + NaN*I` | `CC(oo).exp(): +infinity` |
| 42 | `CC(oo,oo).exp(): NaN + NaN*I` | `CC(oo,oo).exp(): +infinity + NaN*I` |
| 43 | `CC(-oo,oo).exp(): NaN + NaN*I` | `CC(-oo,oo).exp(): 0.000000000000000` |
| 44 | `CC(oo,1).tanh(): NaN` | `CC(oo,1).tanh(): 1.00000000000000` |
| 45 | `CC(1,oo).tan(): NaN*I` | `CC(1,oo).tan(): 1.00000000000000*I` |
| 46 | `CC(oo).sech(): NaN + NaN*I` | `CC(oo).sech(): 0.000000000000000` |
| 47 | `CC(0).cot(): NaN + NaN*I` | `CC(0).cot(): +infinity + NaN*I` |
| 49 | `CC(oo).arcsinh(): ValueError` | `CC(oo).arcsinh(): +infinity` |
| 50 | `CC(1).arctanh(): PariError` | `CC(1).arctanh(): +infinity` |
| 51 | `CC(0,1).arctan(): PariError` | `CC(0,1).arctan(): +infinity*I` |
| 52 | `CC(0).arccoth(): ValueError` | `CC(0).arccoth(): -1.57079632679490*I` |
| 53 | `CC(0).arcsech(): ValueError` | `CC(0).arcsech(): +infinity` |
| 54 | `CC(1e10,1).arcsin(): PariError` | `CC(1e10,1).arcsin(): 1.57079632669490 + 23.7189981105004*I` |
| 66 | `CC(-4,-0.0)^(1/2): 1.22464679914735e-16 - 2.00000000000000*I` | `CC(-4,-0.0)^(1/2): -2.00000000000000*I` |
| 68 | `CC(1,2).nth_root(10^30): OverflowError` | `CC(1,2).nth_root(10^30): 1.00000000000000 + 1.10714871779409e-30*I` |
| 69 | `CC(1,1).nth_root(0): NaN + NaN*I` | `CC(1,1).nth_root(0): ValueError` |
| 70 | `CC(0).nth_root(-1): 0.000000000000000` | `CC(0).nth_root(-1): ValueError` |
| 71 | `CC(1,1).nth_root(5/2): 1.13100317594790 + 0.367485208367443*I` | `CC(1,1).nth_root(5/2): TypeError` |
| 72 | `CC(1,2).log(-2): TypeError` | `CC(1,2).log(-2): 0.389949426565120 - 0.170113273604011*I` |
| 73 | `CC(I).log(I): TypeError` | `CC(I).log(I): 1.00000000000000` |
| 74 | `CC(0).log(-2): TypeError` | `CC(0).log(-2): -infinity + +infinity*I` |
| 75 | `CC(3/5,-4/5).log(1): NaN - +infinity*I` | `CC(3/5,-4/5).log(1): +infinity - +infinity*I` |
| 77 | `8.4784276603688996439587014694e-32 + 1.0000000000000000000000000000*I` | `1.0000000000000000000000000000*I` |
| 78 | `-2.0348226384885359145500883527e-30 - 8.0000000000000000000000000000*I` | `-8.0000000000000000000000000000*I` |
| 79 | `5.2514352287148180104347694804e98 + 9.9862016943573761102123325623e99*I` | `5.2514352287148180104347694803e98 + 9.9862016943573761102123325623e99*I` |
| 81 | `4.9999999990997937386738048141e-21 + 9.9999999999999999999666666667e-11*I` | `4.9999999999999999999750000000e-21 + 9.9999999999999999999666666667e-11*I` |
