# test_log_two_fields: deviations from Sage 10.10

Lines of `test_log_two_fields.out` that are Sagebrush's; every other line is Sage's.

`log(z, b)` is computed from the two values themselves and rounded once to the coarser field. Sage rounds the number of the finer field or its logarithm first in some of these cases, so a base near 1 gives `+infinity` there. A logarithm that is 0 is in the coarser field here too. In CDF last digits can differ. A double as the base of a number with fewer bits is taken as it is, in the function and in the method. In lines 46 to 51, a number of CDF with a base of 24 bits, Sage's digits are the better ones.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 27 | `log(C100(1+2^-60), RDF(-2)) -> 5.808753701602504e-20 - 2.6327363750834356e-19*I \| Complex Double Field` | `log(C100(1+2^-60), RDF(-2)) -> 5.808753701602502e-20 - 2.6327363750834356e-19*I \| Complex Double Field` |
| 31 | `log(CC(1,1e-9), C24(2)) -> 1.44269504088896e-9*I \| Complex Field with 53 bits of precision` | `log(CC(1,1e-9), C24(2)) -> 7.21347520444482e-19 + 1.44269504088896e-9*I \| Complex Field with 53 bits of precision` |
| 32 | `log(CC(1,1e-9), R24(2)) -> 1.44269504088896e-9*I \| Complex Field with 53 bits of precision` | `log(CC(1,1e-9), R24(2)) -> 7.21347520444482e-19 + 1.44269504088896e-9*I \| Complex Field with 53 bits of precision` |
| 35 | `log(CC(1,1e-9), RR(-7)) -> 2.30049310413683e-10 + 1.42493103587329e-10*I \| Complex Field with 53 bits of precision` | `log(CC(1,1e-9), RR(-7)) -> 2.30049310413684e-10 + 1.42493103587329e-10*I \| Complex Field with 53 bits of precision` |
| 46 | `log(CDF(1.00000001), C24(I)) -> -6.366197653154444e-09*I \| Complex Double Field` | `log(CDF(1.00000001), C24(I)) -> -6.366197475998858e-09*I \| Complex Double Field` |
| 47 | `log(CDF(1.00000001), R24(-2)) -> 6.697036983355916e-10 - 3.035338349170498e-09*I \| Complex Double Field` | `log(CDF(1.00000001), R24(-2)) -> 6.697036644627703e-10 - 3.035338271772044e-09*I \| Complex Double Field` |
| 48 | `log(CDF(1.00000001), C24(-2)) -> 6.697036983355916e-10 - 3.035338349170498e-09*I \| Complex Double Field` | `log(CDF(1.00000001), C24(-2)) -> 6.697036644627703e-10 - 3.035338271772044e-09*I \| Complex Double Field` |
| 49 | `log(CDF(1.00000001), C24(2)) -> 1.442695024907551e-08 \| Complex Double Field` | `log(CDF(1.00000001), C24(2)) -> 1.4426950209432625e-08 \| Complex Double Field` |
| 50 | `log(CDF(1.00000001), R24(2)) -> 1.442695024907551e-08 \| Complex Double Field` | `log(CDF(1.00000001), R24(2)) -> 1.4426950209432625e-08 \| Complex Double Field` |
| 51 | `log(CDF(1.00000001), C24(3,4)) -> 4.6648118214582805e-09 - 2.6876822407976995e-09*I \| Complex Double Field` | `log(CDF(1.00000001), C24(3,4)) -> 4.6648118028809215e-09 - 2.687682150822837e-09*I \| Complex Double Field` |
| 52 | `log(CDF(1.00000001), CC(0,1)) -> -6.366197653154444e-09*I \| Complex Double Field` | `log(CDF(1.00000001), CC(0,1)) -> -6.366197653154443e-09*I \| Complex Double Field` |
| 53 | `log(CDF(1.00000001), RR(-7)) -> 1.4249310212389068e-09 - 2.300493077940724e-09*I \| Complex Double Field` | `log(CDF(1.00000001), RR(-7)) -> 1.4249310212389066e-09 - 2.300493077940724e-09*I \| Complex Double Field` |
| 60 | `log(C100(3,4), C24(3,4)) -> 1.00000 - 2.98023e-8*I \| Complex Field with 24 bits of precision` | `log(C100(3,4), C24(3,4)) -> 1.00000 \| Complex Field with 24 bits of precision` |
| 63 | `log(C100(3,4), RDF(-2)) -> 0.3892501301520412 - 0.42641756265118275*I \| Complex Double Field` | `log(C100(3,4), RDF(-2)) -> 0.3892501301520412 - 0.4264175626511828*I \| Complex Double Field` |
| 65 | `log(CC(1), R24(-2)) -> 0.000000000000000 \| Complex Field with 53 bits of precision` | `log(CC(1), R24(-2)) -> 0.000000 \| Complex Field with 24 bits of precision` |
| 66 | `log(CC(1), C24(-2)) -> 0.000000000000000 \| Complex Field with 53 bits of precision` | `log(CC(1), C24(-2)) -> 0.000000 \| Complex Field with 24 bits of precision` |
| 73 | `log(C24(I), CC(1.00000001)) -> NaN + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(I), CC(1.00000001)) -> 1.57080e8*I \| Complex Field with 24 bits of precision` |
| 74 | `log(C24(I), CC(1.000001)) -> 1.64710e6*I \| Complex Field with 24 bits of precision` | `log(C24(I), CC(1.000001)) -> 1.57080e6*I \| Complex Field with 24 bits of precision` |
| 75 | `log(C24(I), C100(1+2^-60)) -> NaN + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(I), C100(1+2^-60)) -> 1.81100e18*I \| Complex Field with 24 bits of precision` |
| 83 | `log(C24(-2), CC(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(-2), CC(1.00000001)) -> 6.93147e7 + 3.14159e8*I \| Complex Field with 24 bits of precision` |
| 84 | `log(C24(-2), CC(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(C24(-2), CC(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 85 | `log(C24(-2), C100(1+2^-60)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(-2), C100(1+2^-60)) -> 7.99144e17 + 3.62201e18*I \| Complex Field with 24 bits of precision` |
| 88 | `log(C24(2), CC(1.00000001)) -> +infinity + NaN*I \| Complex Field with 24 bits of precision` | `log(C24(2), CC(1.00000001)) -> 6.93147e7 \| Complex Field with 24 bits of precision` |
| 89 | `log(C24(2), CC(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `log(C24(2), CC(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 90 | `log(C24(2), C100(1+2^-60)) -> +infinity + NaN*I \| Complex Field with 24 bits of precision` | `log(C24(2), C100(1+2^-60)) -> 7.99144e17 \| Complex Field with 24 bits of precision` |
| 93 | `log(R24(2), CC(1.00000001)) -> +infinity \| Real Field with 24 bits of precision` | `log(R24(2), CC(1.00000001)) -> 6.93147e7 \| Complex Field with 24 bits of precision` |
| 94 | `log(R24(2), CC(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `log(R24(2), CC(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 95 | `log(R24(2), C100(1+2^-60)) -> +infinity \| Real Field with 24 bits of precision` | `log(R24(2), C100(1+2^-60)) -> 7.99144e17 \| Complex Field with 24 bits of precision` |
| 97 | `log(R24(2), CC(-1.00000001)) -> -0.220636*I \| Complex Field with 24 bits of precision` | `log(R24(2), CC(-1.00000001)) -> 7.02305e-10 - 0.220636*I \| Complex Field with 24 bits of precision` |
| 98 | `log(C24(3,4), CC(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(3,4), CC(1.00000001)) -> 1.60944e8 + 9.27295e7*I \| Complex Field with 24 bits of precision` |
| 99 | `log(C24(3,4), CC(1.000001)) -> 1.68762e6 + 972340.*I \| Complex Field with 24 bits of precision` | `log(C24(3,4), CC(1.000001)) -> 1.60944e6 + 927296.*I \| Complex Field with 24 bits of precision` |
| 100 | `log(C24(3,4), C100(1+2^-60)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(3,4), C100(1+2^-60)) -> 1.85556e18 + 1.06910e18*I \| Complex Field with 24 bits of precision` |
| 105 | `log(CC(0,1), C100(1+2^-60)) -> NaN + +infinity*I \| Complex Field with 53 bits of precision` | `log(CC(0,1), C100(1+2^-60)) -> 1.81100486451928e18*I \| Complex Field with 53 bits of precision` |
| 118 | `log(R24(2), RR(1.00000001)) -> +infinity \| Real Field with 24 bits of precision` | `log(R24(2), RR(1.00000001)) -> 6.93147e7 \| Real Field with 24 bits of precision` |
| 119 | `log(R24(2), R100(1+2^-60)) -> +infinity \| Real Field with 24 bits of precision` | `log(R24(2), R100(1+2^-60)) -> 7.99144e17 \| Real Field with 24 bits of precision` |
| 120 | `log(R24(2), R100(-1-2^-60)) -> -0.220636*I \| Complex Field with 24 bits of precision` | `log(R24(2), R100(-1-2^-60)) -> 6.09152e-20 - 0.220636*I \| Complex Field with 24 bits of precision` |
| 122 | `log(C24(2,1), RR(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), RR(1.00000001)) -> 8.04719e7 + 4.63648e7*I \| Complex Field with 24 bits of precision` |
| 123 | `log(C24(2,1), R100(1+2^-60)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), R100(1+2^-60)) -> 9.27778e17 + 5.34549e17*I \| Complex Field with 24 bits of precision` |
| 131 | `log(RR(3), R100(1+2^-60)) -> +infinity \| Real Field with 53 bits of precision` | `log(RR(3), R100(1+2^-60)) -> 1.26661373283081e18 \| Real Field with 53 bits of precision` |
| 132 | `log(RR(3), R100(-1-2^-60)) -> -0.349699152566060*I \| Complex Field with 53 bits of precision` | `log(RR(3), R100(-1-2^-60)) -> 9.65483747220318e-20 - 0.349699152566060*I \| Complex Field with 53 bits of precision` |
| 188 | `log(-CC(2), C100(0,3)) -> 1.55028838196259 + 0.642997866505348*I \| Complex Field with 53 bits of precision` | `log(-CC(2), C100(0,3)) -> 1.55028838196259 + 0.642997866505349*I \| Complex Field with 53 bits of precision` |
| 200 | `log(CC(-2), C100(0,3)) -> 1.55028838196259 + 0.642997866505348*I \| Complex Field with 53 bits of precision` | `log(CC(-2), C100(0,3)) -> 1.55028838196259 + 0.642997866505349*I \| Complex Field with 53 bits of precision` |
| 230 | `log(R24(2), RDF(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `log(R24(2), RDF(1.000001)) -> 693148. \| Real Field with 24 bits of precision` |
| 231 | `R24(2).log(RDF(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `R24(2).log(RDF(1.000001)) -> 693148. \| Real Field with 24 bits of precision` |
| 232 | `log(R24(2), RDF(1.00000001)) -> +infinity \| Real Field with 24 bits of precision` | `log(R24(2), RDF(1.00000001)) -> 6.93147e7 \| Real Field with 24 bits of precision` |
| 233 | `R24(2).log(RDF(1.00000001)) -> +infinity \| Real Field with 24 bits of precision` | `R24(2).log(RDF(1.00000001)) -> 6.93147e7 \| Real Field with 24 bits of precision` |
| 234 | `log(R24(2), RDF(0.999999)) -> -684063. \| Real Field with 24 bits of precision` | `log(R24(2), RDF(0.999999)) -> -693147. \| Real Field with 24 bits of precision` |
| 235 | `R24(2).log(RDF(0.999999)) -> -684063. \| Real Field with 24 bits of precision` | `R24(2).log(RDF(0.999999)) -> -693147. \| Real Field with 24 bits of precision` |
| 236 | `log(R24(2), RDF(-1.000001)) -> 6.69770e-8 - 0.220636*I \| Complex Field with 24 bits of precision` | `log(R24(2), RDF(-1.000001)) -> 7.02305e-8 - 0.220636*I \| Complex Field with 24 bits of precision` |
| 237 | `R24(2).log(RDF(-1.000001)) -> 6.69770e-8 - 0.220636*I \| Complex Field with 24 bits of precision` | `R24(2).log(RDF(-1.000001)) -> 7.02305e-8 - 0.220636*I \| Complex Field with 24 bits of precision` |
| 238 | `log(R24(2), CDF(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `log(R24(2), CDF(1.000001)) -> 693148. \| Symbolic Ring` |
| 239 | `R24(2).log(CDF(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `R24(2).log(CDF(1.000001)) -> 693148. \| Real Field with 24 bits of precision` |
| 240 | `log(R24(2), CDF(1,1e-9)) -> 0.346574 - 6.93147e8*I \| Complex Field with 24 bits of precision` | `log(R24(2), CDF(1,1e-9)) -> 0.346574 - 6.93147e8*I \| Symbolic Ring` |
| 241 | `R24(2).log(CDF(1,1e-9)) !! TypeError` | `R24(2).log(CDF(1,1e-9)) -> 0.346574 - 6.93147e8*I \| Complex Field with 24 bits of precision` |
| 242 | `log(R24(2), float(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `log(R24(2), float(1.000001)) -> 693148. \| Real Field with 24 bits of precision` |
| 243 | `R24(2).log(float(1.000001)) -> 726818. \| Real Field with 24 bits of precision` | `R24(2).log(float(1.000001)) -> 693148. \| Real Field with 24 bits of precision` |
| 252 | `log(C24(2), RDF(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `log(C24(2), RDF(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 253 | `C24(2).log(RDF(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `C24(2).log(RDF(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 254 | `log(C24(2), RDF(1.00000001)) -> +infinity + NaN*I \| Complex Field with 24 bits of precision` | `log(C24(2), RDF(1.00000001)) -> 6.93147e7 \| Complex Field with 24 bits of precision` |
| 255 | `C24(2).log(RDF(1.00000001)) -> +infinity + NaN*I \| Complex Field with 24 bits of precision` | `C24(2).log(RDF(1.00000001)) -> 6.93147e7 \| Complex Field with 24 bits of precision` |
| 256 | `log(C24(2), RDF(0.999999)) -> -684063. \| Complex Field with 24 bits of precision` | `log(C24(2), RDF(0.999999)) -> -693147. \| Complex Field with 24 bits of precision` |
| 257 | `C24(2).log(RDF(0.999999)) -> -684063. \| Complex Field with 24 bits of precision` | `C24(2).log(RDF(0.999999)) -> -693147. \| Complex Field with 24 bits of precision` |
| 259 | `C24(2).log(RDF(-1.000001)) !! TypeError` | `C24(2).log(RDF(-1.000001)) -> 7.02305e-8 - 0.220636*I \| Complex Field with 24 bits of precision` |
| 260 | `log(C24(2), CDF(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `log(C24(2), CDF(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 261 | `C24(2).log(CDF(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `C24(2).log(CDF(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 263 | `C24(2).log(CDF(1,1e-9)) !! TypeError` | `C24(2).log(CDF(1,1e-9)) -> 0.346574 - 6.93147e8*I \| Complex Field with 24 bits of precision` |
| 264 | `log(C24(2), float(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `log(C24(2), float(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 265 | `C24(2).log(float(1.000001)) -> 726818. \| Complex Field with 24 bits of precision` | `C24(2).log(float(1.000001)) -> 693148. \| Complex Field with 24 bits of precision` |
| 274 | `log(-C24(2), RDF(1.000001)) -> 726818. - 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(-C24(2), RDF(1.000001)) -> 693148. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 275 | `-C24(2).log(RDF(1.000001)) -> 726818. - 3.29420e6*I \| Complex Field with 24 bits of precision` | `-C24(2).log(RDF(1.000001)) -> 693148. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 276 | `log(-C24(2), RDF(1.00000001)) -> +infinity - +infinity*I \| Complex Field with 24 bits of precision` | `log(-C24(2), RDF(1.00000001)) -> 6.93147e7 - 3.14159e8*I \| Complex Field with 24 bits of precision` |
| 277 | `-C24(2).log(RDF(1.00000001)) -> +infinity - +infinity*I \| Complex Field with 24 bits of precision` | `-C24(2).log(RDF(1.00000001)) -> 6.93147e7 - 3.14159e8*I \| Complex Field with 24 bits of precision` |
| 278 | `log(-C24(2), RDF(0.999999)) -> -684063. + 3.10042e6*I \| Complex Field with 24 bits of precision` | `log(-C24(2), RDF(0.999999)) -> -693147. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 279 | `-C24(2).log(RDF(0.999999)) -> -684063. + 3.10042e6*I \| Complex Field with 24 bits of precision` | `-C24(2).log(RDF(0.999999)) -> -693147. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 281 | `-C24(2).log(RDF(-1.000001)) !! TypeError` | `-C24(2).log(RDF(-1.000001)) -> -1.00000 - 0.220636*I \| Complex Field with 24 bits of precision` |
| 282 | `log(-C24(2), CDF(1.000001)) -> 726818. - 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(-C24(2), CDF(1.000001)) -> 693148. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 283 | `-C24(2).log(CDF(1.000001)) -> 726818. - 3.29420e6*I \| Complex Field with 24 bits of precision` | `-C24(2).log(CDF(1.000001)) -> 693148. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 285 | `-C24(2).log(CDF(1,1e-9)) !! TypeError` | `-C24(2).log(CDF(1,1e-9)) -> -3.14159e9 - 6.93147e8*I \| Complex Field with 24 bits of precision` |
| 286 | `log(-C24(2), float(1.000001)) -> 726818. - 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(-C24(2), float(1.000001)) -> 693148. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 287 | `-C24(2).log(float(1.000001)) -> 726818. - 3.29420e6*I \| Complex Field with 24 bits of precision` | `-C24(2).log(float(1.000001)) -> 693148. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 296 | `log(C24(2,1), RDF(1.000001)) -> 843809. + 486170.*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), RDF(1.000001)) -> 804719. + 463648.*I \| Complex Field with 24 bits of precision` |
| 297 | `C24(2,1).log(RDF(1.000001)) -> 843809. + 486170.*I \| Complex Field with 24 bits of precision` | `C24(2,1).log(RDF(1.000001)) -> 804719. + 463648.*I \| Complex Field with 24 bits of precision` |
| 298 | `log(C24(2,1), RDF(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), RDF(1.00000001)) -> 8.04719e7 + 4.63648e7*I \| Complex Field with 24 bits of precision` |
| 299 | `C24(2,1).log(RDF(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `C24(2,1).log(RDF(1.00000001)) -> 8.04719e7 + 4.63648e7*I \| Complex Field with 24 bits of precision` |
| 300 | `log(C24(2,1), RDF(0.999999)) -> -794173. - 457571.*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), RDF(0.999999)) -> -804719. - 463647.*I \| Complex Field with 24 bits of precision` |
| 301 | `C24(2,1).log(RDF(0.999999)) -> -794173. - 457571.*I \| Complex Field with 24 bits of precision` | `C24(2,1).log(RDF(0.999999)) -> -804719. - 463647.*I \| Complex Field with 24 bits of precision` |
| 303 | `C24(2,1).log(RDF(-1.000001)) !! TypeError` | `C24(2,1).log(RDF(-1.000001)) -> 0.147584 - 0.256150*I \| Complex Field with 24 bits of precision` |
| 304 | `log(C24(2,1), CDF(1.000001)) -> 843809. + 486170.*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), CDF(1.000001)) -> 804719. + 463648.*I \| Complex Field with 24 bits of precision` |
| 305 | `C24(2,1).log(CDF(1.000001)) -> 843809. + 486170.*I \| Complex Field with 24 bits of precision` | `C24(2,1).log(CDF(1.000001)) -> 804719. + 463648.*I \| Complex Field with 24 bits of precision` |
| 307 | `C24(2,1).log(CDF(1,1e-9)) !! TypeError` | `C24(2,1).log(CDF(1,1e-9)) -> 4.63648e8 - 8.04719e8*I \| Complex Field with 24 bits of precision` |
| 308 | `log(C24(2,1), float(1.000001)) -> 843809. + 486170.*I \| Complex Field with 24 bits of precision` | `log(C24(2,1), float(1.000001)) -> 804719. + 463648.*I \| Complex Field with 24 bits of precision` |
| 309 | `C24(2,1).log(float(1.000001)) -> 843809. + 486170.*I \| Complex Field with 24 bits of precision` | `C24(2,1).log(float(1.000001)) -> 804719. + 463648.*I \| Complex Field with 24 bits of precision` |
| 318 | `log(R24(-2), RDF(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(R24(-2), RDF(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 319 | `R24(-2).log(RDF(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `R24(-2).log(RDF(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 320 | `log(R24(-2), RDF(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `log(R24(-2), RDF(1.00000001)) -> 6.93147e7 + 3.14159e8*I \| Complex Field with 24 bits of precision` |
| 321 | `R24(-2).log(RDF(1.00000001)) -> +infinity + +infinity*I \| Complex Field with 24 bits of precision` | `R24(-2).log(RDF(1.00000001)) -> 6.93147e7 + 3.14159e8*I \| Complex Field with 24 bits of precision` |
| 322 | `log(R24(-2), RDF(0.999999)) -> -684063. - 3.10042e6*I \| Complex Field with 24 bits of precision` | `log(R24(-2), RDF(0.999999)) -> -693147. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 323 | `R24(-2).log(RDF(0.999999)) -> -684063. - 3.10042e6*I \| Complex Field with 24 bits of precision` | `R24(-2).log(RDF(0.999999)) -> -693147. - 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 325 | `R24(-2).log(RDF(-1.000001)) !! TypeError` | `R24(-2).log(RDF(-1.000001)) -> 1.00000 - 0.220635*I \| Complex Field with 24 bits of precision` |
| 326 | `log(R24(-2), CDF(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(R24(-2), CDF(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 327 | `R24(-2).log(CDF(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `R24(-2).log(CDF(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 329 | `R24(-2).log(CDF(1,1e-9)) !! TypeError` | `R24(-2).log(CDF(1,1e-9)) -> 3.14159e9 - 6.93147e8*I \| Complex Field with 24 bits of precision` |
| 330 | `log(R24(-2), float(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `log(R24(-2), float(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 331 | `R24(-2).log(float(1.000001)) -> 726818. + 3.29420e6*I \| Complex Field with 24 bits of precision` | `R24(-2).log(float(1.000001)) -> 693148. + 3.14159e6*I \| Complex Field with 24 bits of precision` |
| 340 | `log(RealField(10)(5), RDF(1.000001)) -> +infinity \| Real Field with 10 bits of precision` | `log(RealField(10)(5), RDF(1.000001)) -> 1.6e6 \| Real Field with 10 bits of precision` |
| 341 | `RealField(10)(5).log(RDF(1.000001)) -> +infinity \| Real Field with 10 bits of precision` | `RealField(10)(5).log(RDF(1.000001)) -> 1.6e6 \| Real Field with 10 bits of precision` |
| 342 | `log(RealField(10)(5), RDF(1.00000001)) -> +infinity \| Real Field with 10 bits of precision` | `log(RealField(10)(5), RDF(1.00000001)) -> 1.6e8 \| Real Field with 10 bits of precision` |
| 343 | `RealField(10)(5).log(RDF(1.00000001)) -> +infinity \| Real Field with 10 bits of precision` | `RealField(10)(5).log(RDF(1.00000001)) -> 1.6e8 \| Real Field with 10 bits of precision` |
| 344 | `log(RealField(10)(5), RDF(0.999999)) -> +infinity \| Real Field with 10 bits of precision` | `log(RealField(10)(5), RDF(0.999999)) -> -1.6e6 \| Real Field with 10 bits of precision` |
| 345 | `RealField(10)(5).log(RDF(0.999999)) -> +infinity \| Real Field with 10 bits of precision` | `RealField(10)(5).log(RDF(0.999999)) -> -1.6e6 \| Real Field with 10 bits of precision` |
| 346 | `log(RealField(10)(5), RDF(-1.000001)) -> -0.51*I \| Complex Field with 10 bits of precision` | `log(RealField(10)(5), RDF(-1.000001)) -> 1.6e-7 - 0.51*I \| Complex Field with 10 bits of precision` |
| 347 | `RealField(10)(5).log(RDF(-1.000001)) -> -0.51*I \| Complex Field with 10 bits of precision` | `RealField(10)(5).log(RDF(-1.000001)) -> 1.6e-7 - 0.51*I \| Complex Field with 10 bits of precision` |
| 348 | `log(RealField(10)(5), CDF(1.000001)) -> +infinity \| Real Field with 10 bits of precision` | `log(RealField(10)(5), CDF(1.000001)) -> 1.6e6 \| Symbolic Ring` |
| 349 | `RealField(10)(5).log(CDF(1.000001)) -> +infinity \| Real Field with 10 bits of precision` | `RealField(10)(5).log(CDF(1.000001)) -> 1.6e6 \| Real Field with 10 bits of precision` |
| 350 | `log(RealField(10)(5), CDF(1,1e-9)) -> 0.80 - 1.6e9*I \| Complex Field with 10 bits of precision` | `log(RealField(10)(5), CDF(1,1e-9)) -> 0.80 - 1.6e9*I \| Symbolic Ring` |
| 351 | `RealField(10)(5).log(CDF(1,1e-9)) !! TypeError` | `RealField(10)(5).log(CDF(1,1e-9)) -> 0.80 - 1.6e9*I \| Complex Field with 10 bits of precision` |
| 352 | `log(RealField(10)(5), float(1.000001)) -> +infinity \| Real Field with 10 bits of precision` | `log(RealField(10)(5), float(1.000001)) -> 1.6e6 \| Real Field with 10 bits of precision` |
| 353 | `RealField(10)(5).log(float(1.000001)) -> +infinity \| Real Field with 10 bits of precision` | `RealField(10)(5).log(float(1.000001)) -> 1.6e6 \| Real Field with 10 bits of precision` |
