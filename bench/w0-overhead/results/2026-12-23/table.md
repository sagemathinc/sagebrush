# Public calls and engine dispatch

Times in µs, shown as median [min, max] after one warm-up. N/A indicates no matching engine call.
T is paired median b/(c−a), K is a/c and F is c−a at the smallest size (c alone with no dispatch).
Composite ratios use the sum of dispatched subcalls. See the benchmark README for boundaries.

| Runtime | Row | n | a | b | c | c/a | T | K | F | Route and attribution |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| pyjs | rankZZ | 2 | 25 [19.45, 32.52] | 318.8 [195.4, 764.5] | 369 [235.9, 835.8] | 14.76 | 93.7% | 6.8% | 344 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| pyjs | rankZZ | 32 | 595 [358.1, 7351] | 499.4 [440.1, 4288] | 4671 [1046, 7812] | 7.85 | 95.6% | 12.7% | 344 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| pyjs | rankZZ | 96 | 4138 [2760, 1.535e+04] | 3570 [1889, 8649] | 6869 [6362, 1.728e+04] | 1.66 | 99.1% | 60.2% | 344 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| pyjs | mul61 | 8 | 40.54 [35.59, 49.84] | 1260 [545.5, 2628] | 1735 [942.6, 3871] | 42.80 | 68.6% | 2.3% | 1694 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul61 | 24 | 158.2 [106, 171.7] | 3974 [2809, 8519] | 5766 [4165, 9437] | 36.46 | 70.8% | 2.7% | 1694 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul61 | 64 | 1160 [1138, 1421] | 8848 [7833, 1.678e+04] | 1.373e+04 [1.196e+04, 2.226e+04] | 11.84 | 70.6% | 8.4% | 1694 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul61 | 160 | 1.386e+04 [1.323e+04, 1.74e+04] | 3.475e+04 [3.258e+04, 4.463e+04] | 6.616e+04 [6.007e+04, 7.626e+04] | 4.77 | 70.5% | 20.9% | 1694 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul89 | 4 | N/A | N/A | 3946 [1064, 7101] | N/A | N/A | N/A | 3946 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | mul89 | 24 | N/A | N/A | 9.756e+04 [9.604e+04, 1.179e+05] | N/A | N/A | N/A | 3946 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | mul89 | 64 | N/A | N/A | 1.805e+06 [1.802e+06, 1.828e+06] | N/A | N/A | N/A | 3946 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | mul89 | 160 | N/A | N/A | 2.821e+07 [2.818e+07, 2.827e+07] | N/A | N/A | N/A | 3946 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | kernel | 4 | 50.88 [48.39, 69.36] | 2788 [2127, 3866] | 3586 [2839, 4404] | 70.48 | 77.1% | 1.4% | 3535 | composite · right_kernel and basis construction `_sage_ffmat.py:2803` |
| pyjs | kernel | 32 | 99.67 [99.19, 119.3] | 7433 [5603, 8165] | 9051 [7442, 1.111e+04] | 90.81 | 87.5% | 1.1% | 3535 | composite · right_kernel and basis construction `_sage_ffmat.py:2803` |
| pyjs | kernel | 64 | 279.1 [272.1, 517.7] | 1.274e+04 [9790, 1.44e+04] | 1.493e+04 [1.196e+04, 1.806e+04] | 53.49 | 83.8% | 1.9% | 3535 | composite · right_kernel and basis construction `_sage_ffmat.py:2803` |
| pyjs | minpoly | 2 | 65.29 [63.42, 71.59] | 2760 [2119, 3559] | 4462 [3724, 5380] | 68.35 | 62.7% | 1.5% | 4397 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| pyjs | minpoly | 8 | 399.2 [387.4, 1184] | 5.396e+04 [5.041e+04, 6.304e+04] | 6.703e+04 [6.24e+04, 8.156e+04] | 167.92 | 82.8% | 0.6% | 4397 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| pyjs | inv2 | 4 | 16.17 [15.41, 16.63] | 2072 [1757, 2431] | 2282 [1951, 4625] | 141.16 | 90.7% | 0.7% | 2266 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| pyjs | inv2 | 32 | 99.53 [97.11, 105] | 1.662e+04 [1.265e+04, 1.935e+04] | 1.765e+04 [1.387e+04, 2.036e+04] | 177.38 | 94.7% | 0.6% | 2266 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| pyjs | inv2 | 64 | 350.2 [344.7, 357.6] | 3.287e+04 [2.813e+04, 3.891e+04] | 3.598e+04 [3.223e+04, 4.257e+04] | 102.74 | 91.5% | 1.0% | 2266 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| pyjs | rankK | 2 | N/A | N/A | 3730 [1381, 5450] | N/A | N/A | N/A | 3730 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| pyjs | rankK | 6 | N/A | N/A | 1.909e+04 [1.354e+04, 2.321e+04] | N/A | N/A | N/A | 3730 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| pyjs | charK | 2 | N/A | N/A | 2107 [1996, 2387] | N/A | N/A | N/A | 2107 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| pyjs | charK | 6 | N/A | N/A | 2.444e+04 [1.699e+04, 3.156e+04] | N/A | N/A | N/A | 2107 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| pyjs | LLL | 2 | 35.93 [33.26, 61.95] | 121.7 [99.44, 1857] | 267.8 [235.1, 2180] | 7.45 | 54.5% | 13.4% | 231.9 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | LLL | 16 | 2065 [876.2, 6327] | 546.2 [466.3, 2610] | 5232 [2270, 9270] | 2.53 | 39.2% | 39.5% | 231.9 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | LLL | 40 | 8951 [7087, 2.349e+04] | 3672 [1848, 7678] | 2.324e+04 [1.583e+04, 3.318e+04] | 2.60 | 34.4% | 38.5% | 231.9 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | LLL | 72 | 3.012e+04 [2.818e+04, 3.499e+04] | 4716 [2671, 7205] | 5.315e+04 [4.135e+04, 5.704e+04] | 1.76 | 29.0% | 56.7% | 231.9 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | mulQ | 2 | 32.2 [29.77, 40.66] | 217.9 [178.1, 755.6] | 431.2 [304.3, 931.3] | 13.39 | 68.2% | 7.5% | 399 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mulQ | 64 | 234.1 [212.3, 6133] | 3201 [1666, 5370] | 6775 [5142, 1.125e+04] | 28.94 | 60.7% | 3.5% | 399 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mulQ | 1024 | 3486 [2160, 7104] | 2.877e+04 [1.466e+04, 4.262e+04] | 4.796e+04 [3.261e+04, 6.533e+04] | 13.76 | 62.8% | 7.3% | 399 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mulQ | 4096 | 8412 [8377, 9092] | 5.074e+04 [4.959e+04, 5.442e+04] | 1.093e+05 [1.077e+05, 1.129e+05] | 13.00 | 50.3% | 7.7% | 399 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mul2 | 16 | 10.15 [9.885, 13.75] | 184.1 [143.7, 249.3] | 264.8 [200.2, 316.5] | 26.10 | 78.6% | 3.8% | 254.7 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| pyjs | mul2 | 256 | 131.4 [122.6, 148.7] | 276.1 [237, 302.4] | 472.7 [412.5, 516] | 3.60 | 81.7% | 27.8% | 254.7 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| pyjs | mul2 | 1024 | 413.4 [397.4, 4958] | 561.5 [544.8, 588.6] | 1656 [1017, 5552] | 4.01 | 90.2% | 25.0% | 254.7 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| pyjs | quo | 32 | 12.83 [12.35, 14.31] | 122.8 [103.6, 1362] | 171.1 [146, 1412] | 13.33 | 78.0% | 7.5% | 158.3 | direct · quo_rem word frames `_sage_ff.py:5168` |
| pyjs | quo | 256 | 247 [236.6, 1919] | 241.6 [231.5, 2067] | 548 [524.6, 2424] | 2.22 | 82.3% | 45.1% | 158.3 | direct · quo_rem word frames `_sage_ff.py:5168` |
| pyjs | compose | 3 | N/A | N/A | 933.2 [610.3, 1731] | N/A | N/A | N/A | 933.2 | Python · compose_mod Horner loop `_sage_ff.py:5713` |
| pyjs | compose | 24 | 547.5 [489.9, 6552] | 4050 [3457, 4953] | 1.998e+04 [1.39e+04, 2.278e+04] | 36.50 | 30.2% | 2.7% | 933.2 | composite · compose_mod Horner loop `_sage_ff.py:5713` |
| pyjs | multi | 2 | N/A | N/A | 89.55 [55.65, 168.2] | N/A | N/A | N/A | 89.55 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| pyjs | multi | 64 | N/A | N/A | 2.429e+04 [2.409e+04, 3.339e+04] | N/A | N/A | N/A | 89.55 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| pyjs | resultant | 2 | 110.1 [102.4, 121.2] | 569.8 [538.3, 627.3] | 2185 [1667, 3229] | 19.84 | 26.4% | 5.0% | 2074 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| pyjs | resultant | 5 | 931.3 [770, 3615] | 9514 [3949, 1.299e+04] | 1.651e+04 [1.229e+04, 2.811e+04] | 17.73 | 47.8% | 5.6% | 2074 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| pyjs | elim | 2 | 973.5 [894.8, 4108] | 372.1 [315.7, 402.1] | 3732 [3383, 5519] | 3.83 | 15.0% | 26.1% | 2759 | composite · elimination_ideal changes order twice `_sage_mpoly.py:4896` |
| pyjs | sat | 2 | 3515 [2649, 5725] | 3187 [1771, 7077] | 1.427e+04 [1.059e+04, 2.116e+04] | 4.06 | 25.6% | 24.6% | 1.075e+04 | composite · saturation repeats colon ideals `_sage_mpoly.py:4973` |
| pyjs | quotient | 2 | 961.6 [954.3, 5455] | 772 [722.2, 4931] | 6633 [3055, 1.181e+04] | 6.90 | 20.0% | 14.5% | 5672 | composite · quotient intersects and divides `_sage_mpoly.py:4939` |
| pyjs | intersect | 2 | 706.4 [667.1, 3797] | 343.6 [307.7, 375.3] | 6016 [2526, 1.398e+04] | 8.52 | 15.5% | 11.7% | 5309 | composite · intersection lifts and eliminates `_sage_mpoly.py:4919` |
| pyjs | minK | 2 | N/A | N/A | 6378 [4024, 1.022e+04] | N/A | N/A | N/A | 6378 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| pyjs | minK | 4 | N/A | N/A | 4.142e+04 [3.125e+04, 5.165e+04] | N/A | N/A | N/A | 6378 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| pyjs | galois | 2 | 5671 [2056, 6260] | 39.29 [32.52, 3700] | 6774 [5584, 1.292e+04] | 1.19 | 6.6% | 83.7% | 1103 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| pyjs | galois | 3 | 2008 [1983, 6123] | 35.32 [25.24, 38.9] | 6178 [2444, 7815] | 3.08 | 5.8% | 32.5% | 1103 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| pyjs | Tate | 37 | N/A | N/A | 537.2 [475.2, 4608] | N/A | N/A | N/A | 537.2 | Python · tate via local_data on a fresh curve `_sage_ec_local.py:108` |
| pyjs | Delta | 8 | 1339 [781.9, 3482] | 38.44 [33.68, 52.81] | 2996 [1663, 4277] | 2.24 | 4.4% | 44.7% | 1657 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| pyjs | Delta | 32 | 1575 [1538, 5386] | 36.42 [32.38, 49.99] | 2948 [2288, 6577] | 1.87 | 3.6% | 53.4% | 1657 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| pyjs | E4 | 8 | 95.13 [91.94, 111.2] | 37.38 [34.98, 38.64] | 1042 [906.9, 1222] | 10.96 | 4.0% | 9.1% | 947.1 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| pyjs | E4 | 32 | 116.9 [113.1, 139.1] | 35.73 [33.72, 38.28] | 1758 [1049, 2494] | 15.03 | 2.2% | 6.7% | 947.1 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| pyjs | cusp | 12 | 14.41 [13.42, 20.09] | 5.068 [4.627, 9.542] | 72.24 [68.96, 128] | 5.01 | 8.5% | 20.0% | 57.83 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| pyjs | cusp | 24 | 14.84 [13.51, 18.72] | 5.706 [4.841, 8.762] | 82.43 [68.68, 109.7] | 5.55 | 8.8% | 18.0% | 57.83 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| cpython | rankZZ | 2 | 14.51 [12.45, 21.92] | 17.68 [11.43, 28.45] | 37.38 [26.37, 54.7] | 2.58 | 87.4% | 38.8% | 22.87 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| cpython | rankZZ | 32 | 119.5 [117, 126.5] | 146.1 [143.2, 155.7] | 267.9 [264.4, 284.6] | 2.24 | 98.9% | 44.6% | 22.87 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| cpython | rankZZ | 96 | 1267 [1246, 1274] | 1213 [1206, 1222] | 2481 [2455, 2500] | 1.96 | 99.7% | 51.1% | 22.87 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| cpython | mul61 | 8 | 18.52 [16.67, 20.88] | 44.49 [41.7, 56.91] | 108.1 [100, 134.3] | 5.84 | 49.9% | 17.1% | 89.58 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul61 | 24 | 33.74 [33.07, 37.25] | 220.8 [213, 223.2] | 382.3 [376, 388.3] | 11.33 | 63.2% | 8.8% | 89.58 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul61 | 64 | 260.4 [258.1, 282.1] | 1578 [1570, 1887] | 2552 [2509, 2816] | 9.80 | 70.4% | 10.2% | 89.58 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul61 | 160 | 4308 [4270, 4318] | 1.092e+04 [1.048e+04, 1.965e+04] | 1.952e+04 [1.883e+04, 2.877e+04] | 4.53 | 72.7% | 22.1% | 89.58 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul89 | 4 | N/A | N/A | 160.3 [159.7, 178.7] | N/A | N/A | N/A | 160.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | mul89 | 24 | N/A | N/A | 2.659e+04 [2.651e+04, 2.68e+04] | N/A | N/A | N/A | 160.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | mul89 | 64 | N/A | N/A | 4.996e+05 [4.982e+05, 5.011e+05] | N/A | N/A | N/A | 160.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | mul89 | 160 | N/A | N/A | 7.962e+06 [7.957e+06, 7.974e+06] | N/A | N/A | N/A | 160.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | kernel | 4 | 37.55 [35.55, 49.54] | 83.86 [79.89, 95.26] | 181.9 [173, 213.9] | 4.84 | 58.0% | 20.6% | 144.3 | composite · right_kernel and basis construction `_sage_ffmat.py:2803` |
| cpython | kernel | 32 | 57.32 [56.71, 68.53] | 221.5 [218, 228] | 401.1 [395.3, 415.5] | 7.00 | 64.5% | 14.3% | 144.3 | composite · right_kernel and basis construction `_sage_ffmat.py:2803` |
| cpython | kernel | 64 | 129.5 [126, 139.7] | 529.5 [513.3, 532.6] | 904.5 [896.6, 927.8] | 6.98 | 68.0% | 14.3% | 144.3 | composite · right_kernel and basis construction `_sage_ffmat.py:2803` |
| cpython | minpoly | 2 | 48.53 [47.09, 49.98] | 107.7 [104.7, 116] | 423.9 [404.8, 457.6] | 8.74 | 28.5% | 11.4% | 375.4 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| cpython | minpoly | 8 | 271.9 [263.6, 279.2] | 1526 [1509, 1540] | 4090 [4058, 4112] | 15.04 | 40.1% | 6.6% | 375.4 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| cpython | inv2 | 4 | 12.51 [12.01, 15.14] | 42.58 [41.3, 50.35] | 97.28 [87.8, 110.7] | 7.77 | 54.0% | 12.9% | 84.76 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| cpython | inv2 | 32 | 46 [41.01, 49.13] | 388.1 [383, 394.4] | 639.1 [618.7, 643.8] | 13.89 | 66.3% | 7.2% | 84.76 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| cpython | inv2 | 64 | 165.7 [154.7, 180.8] | 1473 [1454, 1709] | 2356 [2261, 2546] | 14.22 | 69.4% | 7.0% | 84.76 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| cpython | rankK | 2 | N/A | N/A | 153.7 [152, 180.7] | N/A | N/A | N/A | 153.7 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| cpython | rankK | 6 | N/A | N/A | 1413 [1403, 1425] | N/A | N/A | N/A | 153.7 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| cpython | charK | 2 | N/A | N/A | 185.5 [177.8, 202.1] | N/A | N/A | N/A | 185.5 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| cpython | charK | 6 | N/A | N/A | 1627 [1609, 1660] | N/A | N/A | N/A | 185.5 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| cpython | LLL | 2 | 21.28 [17.67, 29.89] | 13.96 [11.64, 18.23] | 51.84 [44.77, 208.3] | 2.44 | 43.8% | 41.0% | 30.56 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | LLL | 16 | 340.7 [333.5, 375.4] | 74.67 [69.6, 83.09] | 585.8 [581, 631.3] | 1.72 | 30.2% | 58.2% | 30.56 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | LLL | 40 | 3994 [3952, 4018] | 360.3 [348.2, 604.8] | 5297 [5275, 5579] | 1.33 | 27.2% | 75.4% | 30.56 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | LLL | 72 | 2.062e+04 [2.058e+04, 2.074e+04] | 1168 [1128, 1404] | 2.503e+04 [2.481e+04, 2.518e+04] | 1.21 | 27.4% | 82.4% | 30.56 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | mulQ | 2 | 15.97 [14.81, 21.03] | 14.25 [13.46, 19.5] | 40.43 [38.06, 54.99] | 2.53 | 58.3% | 39.5% | 24.46 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mulQ | 64 | 71.14 [68.8, 80.26] | 172.6 [169.3, 413.8] | 376.8 [371.1, 622.7] | 5.30 | 56.7% | 18.9% | 24.46 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mulQ | 1024 | 983.8 [977, 995] | 2414 [2404, 2418] | 5395 [5380, 5404] | 5.48 | 54.8% | 18.2% | 24.46 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mulQ | 4096 | 3913 [3907, 3918] | 9921 [9844, 1.044e+04] | 2.233e+04 [2.207e+04, 2.247e+04] | 5.71 | 54.6% | 17.5% | 24.46 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mul2 | 16 | 13.57 [11.08, 17.71] | 9.525 [8.499, 15.62] | 32.7 [24.16, 43.96] | 2.41 | 63.8% | 41.5% | 19.13 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| cpython | mul2 | 256 | 42.27 [41.39, 44.93] | 29.06 [28.67, 34.18] | 77 [75.42, 81.53] | 1.82 | 83.9% | 54.9% | 19.13 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| cpython | mul2 | 1024 | 136.4 [125, 146.7] | 85.3 [80.87, 349.4] | 232.8 [213.5, 507.9] | 1.71 | 89.8% | 58.6% | 19.13 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| cpython | quo | 32 | 11.81 [11.57, 14.49] | 9.628 [8.452, 13.05] | 24.9 [22.99, 34.83] | 2.11 | 73.6% | 47.4% | 13.09 | direct · quo_rem word frames `_sage_ff.py:5168` |
| cpython | quo | 256 | 65.56 [62.72, 68.87] | 24.08 [22.98, 24.82] | 94.81 [89.88, 98] | 1.45 | 85.1% | 69.1% | 13.09 | direct · quo_rem word frames `_sage_ff.py:5168` |
| cpython | compose | 3 | N/A | N/A | 111.1 [108.1, 118.1] | N/A | N/A | N/A | 111.1 | Python · compose_mod Horner loop `_sage_ff.py:5713` |
| cpython | compose | 24 | 545.8 [544.5, 552.3] | 369.9 [363.8, 378.4] | 2395 [2381, 2423] | 4.39 | 20.1% | 22.8% | 111.1 | composite · compose_mod Horner loop `_sage_ff.py:5713` |
| cpython | multi | 2 | N/A | N/A | 11.53 [11.15, 12.3] | N/A | N/A | N/A | 11.53 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| cpython | multi | 64 | N/A | N/A | 6309 [6296, 6316] | N/A | N/A | N/A | 11.53 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| cpython | resultant | 2 | 19.61 [19.28, 22.07] | 45.84 [44.95, 47.58] | 154.3 [151.1, 176.3] | 7.87 | 34.1% | 12.7% | 134.7 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| cpython | resultant | 5 | 149.4 [146.7, 153.8] | 462.2 [454.5, 474.9] | 1035 [1030, 1058] | 6.93 | 52.3% | 14.4% | 134.7 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| cpython | elim | 2 | 621.7 [590.3, 652.6] | 37.87 [36.84, 43.88] | 741.2 [701.8, 790.2] | 1.19 | 32.7% | 83.9% | 119.5 | composite · elimination_ideal changes order twice `_sage_mpoly.py:4896` |
| cpython | sat | 2 | 1859 [1833, 1895] | 209 [202.5, 217.6] | 2519 [2491, 2592] | 1.36 | 31.1% | 73.8% | 660.3 | composite · saturation repeats colon ideals `_sage_mpoly.py:4973` |
| cpython | quotient | 2 | 623.8 [602.4, 639.9] | 87.29 [84.97, 105] | 901.6 [886.4, 933.1] | 1.45 | 32.3% | 69.2% | 277.9 | composite · quotient intersects and divides `_sage_mpoly.py:4939` |
| cpython | intersect | 2 | 489 [478.4, 499.6] | 37.81 [36.48, 40.63] | 629.8 [610.8, 655.4] | 1.29 | 27.5% | 77.6% | 140.9 | composite · intersection lifts and eliminates `_sage_mpoly.py:4919` |
| cpython | minK | 2 | N/A | N/A | 879 [872.2, 900] | N/A | N/A | N/A | 879 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| cpython | minK | 4 | N/A | N/A | 5347 [5326, 5360] | N/A | N/A | N/A | 879 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| cpython | galois | 2 | 768.9 [749.8, 786.7] | 5.073 [4.441, 5.104] | 820.6 [806.8, 858.5] | 1.07 | 9.0% | 93.7% | 51.68 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| cpython | galois | 3 | 735.1 [724.4, 746.9] | 4.904 [4.559, 5.058] | 787 [772.4, 797.5] | 1.07 | 9.5% | 93.4% | 51.68 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| cpython | Tate | 37 | N/A | N/A | 53.29 [51.06, 82.33] | N/A | N/A | N/A | 53.29 | Python · tate via local_data on a fresh curve `_sage_ec_local.py:108` |
| cpython | Delta | 8 | 383.4 [368.1, 403.1] | 95.85 [86.53, 139] | 535.5 [509.3, 621.3] | 1.40 | 63.0% | 71.6% | 152.1 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| cpython | Delta | 32 | 936.8 [918.6, 966.6] | 105.3 [100.1, 377.5] | 1106 [1095, 1414] | 1.18 | 60.2% | 84.7% | 152.1 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| cpython | E4 | 8 | 29.9 [27.81, 39.27] | 5.932 [5.622, 7.203] | 112.2 [107.9, 150.2] | 3.75 | 6.9% | 26.7% | 82.26 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| cpython | E4 | 32 | 39.23 [38.84, 42.29] | 5.839 [5.64, 5.944] | 185.9 [178.5, 196.7] | 4.74 | 4.0% | 21.1% | 82.26 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| cpython | cusp | 12 | 0.673 [0.659, 0.72] | 0.817 [0.796, 1.033] | 4.458 [4.224, 6.7] | 6.62 | 21.6% | 15.1% | 3.785 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| cpython | cusp | 24 | 0.689 [0.637, 0.927] | 0.827 [0.716, 1.429] | 4.292 [4.241, 52.59] | 6.23 | 20.9% | 16.1% | 3.785 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| pyjs | gemm | 16 | 3.78 [3.681, 5.613] | 50.58 [40.38, 240.5] | 65.77 [50.33, 254.7] | 17.40 | 86.9% | 5.7% | 61.99 | direct · matmul layout and SIMD copies `numpy.ts:6612` |
| pyjs | gemm | 96 | 143.3 [135.1, 148.6] | 67.61 [45.13, 184.4] | 219.6 [186.1, 343.2] | 1.53 | 89.2% | 65.2% | 61.99 | direct · matmul layout and SIMD copies `numpy.ts:6612` |
| pyjs | gemm | 1024 | 1.746e+05 [1.744e+05, 1.751e+05] | 1.288e+04 [9119, 2.954e+04] | 1.873e+05 [1.839e+05, 2.042e+05] | 1.07 | 99.9% | 93.2% | 61.99 | direct · matmul layout and nd copies `numpy.ts:6605` |
| pyjs | gemv | 4 | 1.5 [1.473, 2.344] | 14.21 [12.48, 19.36] | 20.25 [18.18, 28.28] | 13.50 | 74.8% | 7.4% | 18.75 | direct · matmul dispatch to gemvT `numpy.ts:6561` |
| pyjs | gemv | 128 | 223.4 [220.1, 236.2] | 22.04 [17.5, 28.73] | 253.7 [242.3, 273] | 1.14 | 77.4% | 88.0% | 18.75 | direct · matmul dispatch to gemvT `numpy.ts:6561` |
| pyjs | gemv | 1024 | 1.394e+04 [1.391e+04, 1.86e+04] | 65.33 [59.85, 74.81] | 1.401e+04 [1.399e+04, 1.869e+04] | 1.01 | 84.0% | 99.5% | 18.75 | direct · matmul dispatch to gemvT `numpy.ts:6561` |
| pyjs | fft | 4 | 2.585 [2.465, 4.621] | 27.26 [21.39, 37.34] | 293.1 [276.7, 1524] | 113.40 | 9.3% | 0.9% | 290.6 | direct · fft axis and plan dispatch `numpy/fft.py:401` |
| pyjs | fft | 1024 | 40.4 [38.9, 43.19] | 14.17 [11.86, 16.75] | 502.9 [375, 1770] | 12.45 | 3.0% | 8.0% | 290.6 | direct · fft axis and plan dispatch `numpy/fft.py:401` |
| pyjs | fft2 | 4 | 6.229 [5.906, 7.041] | 21.85 [20.31, 23.52] | 1598 [1148, 2625] | 256.55 | 1.4% | 0.4% | 1592 | composite · fft2 axis passes and transpose `numpy/fft.py:516` |
| pyjs | fft2 | 32 | 61.08 [51.89, 64.96] | 24.45 [22.44, 29.84] | 1033 [916.7, 2977] | 16.91 | 2.6% | 5.9% | 1592 | composite · fft2 axis passes and transpose `numpy/fft.py:516` |
| pyjs | conv | 4 | N/A | N/A | 148.4 [108.6, 346.2] | N/A | N/A | N/A | 148.4 | Python · convolve nested Python sums `numpy/__init__.py:7440` |
| pyjs | conv | 256 | N/A | N/A | 1.704e+04 [1.661e+04, 1.802e+04] | N/A | N/A | N/A | 148.4 | Python · convolve nested Python sums `numpy/__init__.py:7440` |
| pyjs | minimize | 1 | N/A | N/A | 1.054e+04 [7766, 1.238e+04] | N/A | N/A | N/A | 1.054e+04 | Python · _minimize_bfgs iterations and callbacks `scipy/optimize.py:829` |
| pyjs | minimize | 4 | 4.826 [4.646, 4.968] | 39.86 [37.16, 41.54] | 1.448e+04 [1.193e+04, 1.515e+04] | 3000.28 | 0.3% | 0.0% | 1.054e+04 | composite · _minimize_bfgs iterations and callbacks `scipy/optimize.py:829` |
| pyjs | ivp | 1 | N/A | N/A | 1914 [1169, 3472] | N/A | N/A | N/A | 1914 | Python · solve_ivp via RK45 Python stages `scipy/integrate.py:1473` |
| pyjs | ivp | 4 | N/A | N/A | 3380 [1003, 3805] | N/A | N/A | N/A | 1914 | Python · solve_ivp via RK45 Python stages `scipy/integrate.py:1473` |
| pyjs | quad | 1 | N/A | N/A | 130.3 [102.7, 639.1] | N/A | N/A | N/A | 130.3 | Python · quad via _qags and _qk21 callbacks `scipy/integrate.py:2719` |
| pyjs | quad | 8 | N/A | N/A | 141 [83.77, 523.2] | N/A | N/A | N/A | 130.3 | Python · quad via _qags and _qk21 callbacks `scipy/integrate.py:2719` |
| pyjs | assign | 2 | N/A | N/A | 494.9 [123.5, 570] | N/A | N/A | N/A | 494.9 | Python · linear_sum_assignment augmenting paths `scipy/optimize.py:4710` |
| pyjs | assign | 32 | N/A | N/A | 5295 [3474, 7162] | N/A | N/A | N/A | 494.9 | Python · linear_sum_assignment augmenting paths `scipy/optimize.py:4710` |
| pyjs | multiDot | 16 | 3.025 [2.648, 4.066] | 22.63 [21.77, 34.37] | 56.12 [43.55, 68.71] | 18.55 | 52.1% | 5.4% | 53.09 | composite · multi_dot left fold `numpy/linalg.py:775` |
| pyjs | multiDot | 128 | 86.77 [84.09, 102.3] | 50.28 [43.59, 3252] | 167.6 [164.8, 3394] | 1.93 | 66.6% | 51.8% | 53.09 | composite · multi_dot left fold `numpy/linalg.py:775` |
| cpython | gemm | 16 | N/A | N/A | 2.487 [2.132, 3.645] | N/A | N/A | N/A | 2.487 | upstream · upstream package |
| cpython | gemm | 96 | N/A | N/A | 24.7 [24.38, 39.24] | N/A | N/A | N/A | 2.487 | upstream · upstream package |
| cpython | gemm | 1024 | N/A | N/A | 3.133e+04 [3.114e+04, 3.152e+04] | N/A | N/A | N/A | 2.487 | upstream · upstream package |
| cpython | gemv | 4 | N/A | N/A | 1.821 [1.685, 2.513] | N/A | N/A | N/A | 1.821 | upstream · upstream package |
| cpython | gemv | 128 | N/A | N/A | 3.526 [3.302, 5.487] | N/A | N/A | N/A | 1.821 | upstream · upstream package |
| cpython | gemv | 1024 | N/A | N/A | 259.2 [248.3, 464.8] | N/A | N/A | N/A | 1.821 | upstream · upstream package |
| cpython | fft | 4 | N/A | N/A | 9.223 [7.959, 18.96] | N/A | N/A | N/A | 9.223 | upstream · upstream package |
| cpython | fft | 1024 | N/A | N/A | 18.94 [18, 24.6] | N/A | N/A | N/A | 9.223 | upstream · upstream package |
| cpython | fft2 | 4 | N/A | N/A | 25.32 [24.16, 37.28] | N/A | N/A | N/A | 25.32 | upstream · upstream package |
| cpython | fft2 | 32 | N/A | N/A | 34.8 [33.55, 43.98] | N/A | N/A | N/A | 25.32 | upstream · upstream package |
| cpython | conv | 4 | N/A | N/A | 2.489 [2.236, 4.704] | N/A | N/A | N/A | 2.489 | upstream · upstream package |
| cpython | conv | 256 | N/A | N/A | 15.79 [15.71, 18.4] | N/A | N/A | N/A | 2.489 | upstream · upstream package |
| cpython | minimize | 1 | N/A | N/A | 456.5 [418.5, 504.6] | N/A | N/A | N/A | 456.5 | upstream · upstream package |
| cpython | minimize | 4 | N/A | N/A | 726.7 [720.5, 746] | N/A | N/A | N/A | 456.5 | upstream · upstream package |
| cpython | ivp | 1 | N/A | N/A | 359.7 [347.7, 408] | N/A | N/A | N/A | 359.7 | upstream · upstream package |
| cpython | ivp | 4 | N/A | N/A | 376.6 [356.6, 718.1] | N/A | N/A | N/A | 359.7 | upstream · upstream package |
| cpython | quad | 1 | N/A | N/A | 4.382 [4.108, 9.611] | N/A | N/A | N/A | 4.382 | upstream · upstream package |
| cpython | quad | 8 | N/A | N/A | 4.098 [4.075, 4.23] | N/A | N/A | N/A | 4.382 | upstream · upstream package |
| cpython | assign | 2 | N/A | N/A | 0.819 [0.78, 1.616] | N/A | N/A | N/A | 0.819 | upstream · upstream package |
| cpython | assign | 32 | N/A | N/A | 6.102 [5.928, 7.745] | N/A | N/A | N/A | 0.819 | upstream · upstream package |
| cpython | multiDot | 16 | N/A | N/A | 5.676 [5.512, 10.58] | N/A | N/A | N/A | 5.676 | upstream · upstream package |
| cpython | multiDot | 128 | N/A | N/A | 9.225 [8.708, 10.96] | N/A | N/A | N/A | 5.676 | upstream · upstream package |
| pyjs | A*B | 16 | 3.801 [3.739, 5.013] | 42 [35.42, 183] | 373.7 [363.6, 2135] | 98.33 | 10.5% | 1.0% | 369.9 | direct · mtimes and matmul layout `_matlab.py:975` |
| pyjs | A*B | 96 | 135.3 [135, 136.6] | 55.35 [36.66, 162.7] | 733.9 [545.9, 2030] | 5.43 | 8.6% | 18.4% | 369.9 | direct · mtimes and matmul layout `_matlab.py:975` |
| pyjs | chol | 48 | 39.08 [38.69, 48.04] | 21.61 [17.77, 110.7] | 589.1 [554.6, 853.1] | 15.08 | 4.2% | 6.6% | 550 | direct · chol_ transpose and triangle conversion `_matlab.py:8906` |
| pyjs | chol | 96 | 164.2 [147.4, 2108] | 41.47 [32.94, 43.1] | 690.5 [534.3, 2651] | 4.20 | 7.6% | 23.8% | 550 | direct · chol_ transpose and triangle conversion `_matlab.py:8906` |
| pyjs | lu | 256 | 1331 [1324, 2540] | 812.4 [678.6, 5591] | 2.531e+04 [1.431e+04, 3.621e+04] | 19.02 | 5.6% | 5.3% | 2.398e+04 | direct · lu_ split factors and permutation `_matlab.py:8769` |
| pyjs | lu | 320 | 2525 [2486, 1.033e+04] | 727.8 [677.4, 6777] | 3.076e+04 [2.227e+04, 7.308e+04] | 12.18 | 3.1% | 8.2% | 2.398e+04 | direct · lu_ split factors and permutation `_matlab.py:8769` |
| pyjs | solve | 16 | 15.02 [13.99, 20.95] | 20.08 [18.77, 45.4] | 353.1 [298.1, 419.8] | 23.50 | 6.6% | 4.3% | 338.1 | direct · mldivide structure and condition handling `_matlab.py:1353` |
| pyjs | solve | 96 | 221.5 [214.2, 226.1] | 42.24 [38.8, 66.01] | 1033 [722.8, 1978] | 4.66 | 5.2% | 21.4% | 338.1 | direct · mldivide structure and condition handling `_matlab.py:1353` |
