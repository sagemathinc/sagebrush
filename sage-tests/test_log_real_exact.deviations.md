# test_log_real_exact: deviations from Sage 10.10

Lines of `test_log_real_exact.out` that are Sagebrush's; every other line is Sage's.

A base may be any number the field holds, also a negative one, and the method `log_gamma` takes a negative real, with the value of Sage's function `log_gamma(x)`; Sage's methods raise TypeError.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 31 | `log to 2, 10, 7: values that differ from the exact one rounded once: 147 of 900` | `log to 2, 10, 7: values that differ from the exact one rounded once: 0 of 900` |
| 32 | `log to a number of the field: values that differ from the exact one rounded once: 138 of 300` | `log to a number of the field: values that differ from the exact one rounded once: 0 of 300` |
| 44 | `53 log_gamma(-inf): TypeError` | `53 log_gamma(-inf): NaN + NaN*I` |
| 45 | `53 log(-inf) to -2: TypeError` | `53 log(-inf) to -2: +infinity - +infinity*I` |
| 49 | `53 log(-8): [2.07944154167984 + 3.14159265358979*I, 3.00000000000000 + 4.53236014182719*I, 0.903089986991943 + 1.36437635384184*I, +infinity + +infinity*I, -0.000000000000000, 3.00000000000000 + 4.53236014182719*I, 0.903089986991943 + 1.36437635384184*I]` | `53 log(-8): [2.07944154167984 + 3.14159265358979*I, 3.00000000000000 + 4.53236014182719*I, 0.903089986991944 + 1.36437635384184*I, +infinity + +infinity*I, -0.000000000000000, 3.00000000000000 + 4.53236014182719*I, 0.903089986991944 + 1.36437635384184*I]` |
| 50 | `53 log_gamma(-8): TypeError` | `53 log_gamma(-8): NaN + NaN*I` |
| 51 | `53 log(-8) to -2: TypeError` | `53 log(-8) to -2: 1.09284064709082 - 0.420787248415860*I` |
| 53 | `53 log_gamma(-1): TypeError` | `53 log_gamma(-1): NaN + NaN*I` |
| 54 | `53 log(-1) to -2: TypeError` | `53 log(-1) to -2: 0.953579676454592 + 0.210393624207930*I` |
| 61 | `53 log_gamma(-5/2): TypeError` | `53 log_gamma(-5/2): [-0.0562437164976741 - 9.42477796076938*I, -0.0562437164976741 - 9.42477796076938*I]` |
| 62 | `53 log_gamma(-7/2): TypeError` | `53 log_gamma(-7/2): [-1.30900668499304 - 12.5663706143592*I, -1.30900668499304 - 12.5663706143592*I]` |
| 75 | `100 log_gamma(-inf): TypeError` | `100 log_gamma(-inf): NaN + NaN*I` |
| 76 | `100 log(-inf) to -2: TypeError` | `100 log(-inf) to -2: +infinity - +infinity*I` |
| 81 | `100 log_gamma(-8): TypeError` | `100 log_gamma(-8): NaN + NaN*I` |
| 82 | `100 log(-8) to -2: TypeError` | `100 log(-8) to -2: 1.0928406470908162561147958994 - 0.42078724841586041492490001324*I` |
| 84 | `100 log_gamma(-1): TypeError` | `100 log_gamma(-1): NaN + NaN*I` |
| 85 | `100 log(-1) to -2: TypeError` | `100 log(-1) to -2: 0.95357967645459187194260205032 + 0.21039362420793020746245000662*I` |
| 92 | `100 log_gamma(-5/2): TypeError` | `100 log_gamma(-5/2): [-0.056243716497674050672594530098 - 9.4247779607693797153879301498*I, -0.056243716497674050672594530098 - 9.4247779607693797153879301498*I]` |
| 93 | `100 log_gamma(-7/2): TypeError` | `100 log_gamma(-7/2): [-1.3090066849930420463607151521 - 12.566370614359172953850573533*I, -1.3090066849930420463607151521 - 12.566370614359172953850573533*I]` |
