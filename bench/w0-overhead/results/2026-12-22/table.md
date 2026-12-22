# Public calls and engine dispatch

Times in µs, shown as median [min, max] after one warm-up. N/A indicates no matching engine call.
T is paired median b/(c−a), K is a/c and F is c−a at the smallest size (c alone with no dispatch).
Composite ratios use the sum of dispatched subcalls. See the benchmark README for boundaries.

| Runtime | Row | n | a | b | c | c/a | T | K | F | Route and attribution |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| pyjs | rankZZ | 2 | 31.34 [21.21, 37.81] | 371.2 [184.6, 682.8] | 418 [226.7, 762.7] | 13.34 | 93.9% | 7.5% | 386.7 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| pyjs | rankZZ | 32 | 586.3 [558.3, 2836] | 536 [455.5, 2404] | 1136 [1065, 5097] | 1.94 | 94.5% | 51.6% | 386.7 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| pyjs | rankZZ | 96 | 4040 [3018, 9212] | 4943 [2510, 8744] | 8129 [6581, 1.8e+04] | 2.01 | 99.3% | 49.7% | 386.7 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| pyjs | mul61 | 8 | 46.94 [46.43, 48.5] | 2724 [910.3, 4306] | 3994 [1821, 5158] | 85.09 | 80.5% | 1.2% | 3947 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul61 | 24 | 152.8 [144.5, 1.334e+04] | 3220 [1662, 8387] | 6274 [4207, 1.591e+04] | 41.07 | 68.6% | 2.4% | 3947 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul61 | 64 | 1159 [1149, 1467] | 9887 [5889, 1.298e+04] | 1.558e+04 [1.182e+04, 2.066e+04] | 13.45 | 70.6% | 7.4% | 3947 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul61 | 160 | 1.396e+04 [1.332e+04, 1.663e+04] | 3.514e+04 [3.265e+04, 4.685e+04] | 6.704e+04 [6.259e+04, 7.804e+04] | 4.80 | 69.3% | 20.8% | 3947 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| pyjs | mul89 | 4 | N/A | N/A | 1198 [1047, 4382] | N/A | N/A | N/A | 1198 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | mul89 | 24 | N/A | N/A | 9.92e+04 [9.511e+04, 1.08e+05] | N/A | N/A | N/A | 1198 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | mul89 | 64 | N/A | N/A | 1.811e+06 [1.804e+06, 1.816e+06] | N/A | N/A | N/A | 1198 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | mul89 | 160 | N/A | N/A | 2.831e+07 [2.828e+07, 2.851e+07] | N/A | N/A | N/A | 1198 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| pyjs | kernel | 4 | 50.12 [48, 60.36] | 2522 [1619, 3669] | 3524 [2365, 4279] | 70.31 | 72.8% | 1.4% | 3474 | direct · right_kernel and basis construction `_sage_ffmat.py:2803` |
| pyjs | kernel | 32 | 125.7 [109.8, 128.7] | 6654 [5275, 8735] | 9143 [6490, 1.069e+04] | 72.73 | 84.7% | 1.4% | 3474 | direct · right_kernel and basis construction `_sage_ffmat.py:2803` |
| pyjs | kernel | 64 | 310.2 [279.5, 555.8] | 1.21e+04 [9004, 1.351e+04] | 1.479e+04 [1.141e+04, 2.545e+04] | 47.69 | 80.9% | 2.1% | 3474 | direct · right_kernel and basis construction `_sage_ffmat.py:2803` |
| pyjs | minpoly | 2 | 61.79 [60.17, 82.1] | 2004 [1735, 4033] | 3966 [3186, 5587] | 64.19 | 59.2% | 1.6% | 3904 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| pyjs | minpoly | 8 | 481.9 [453.6, 521.7] | 5.334e+04 [4.562e+04, 6.147e+04] | 6.771e+04 [5.628e+04, 8.12e+04] | 140.49 | 78.1% | 0.7% | 3904 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| pyjs | inv2 | 4 | 23.54 [19.58, 30.17] | 1837 [1618, 2633] | 2074 [1833, 2910] | 88.07 | 89.7% | 1.1% | 2050 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| pyjs | inv2 | 32 | 101.2 [98.82, 112.9] | 1.672e+04 [1.27e+04, 1.976e+04] | 1.822e+04 [1.556e+04, 2.119e+04] | 180.06 | 92.0% | 0.6% | 2050 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| pyjs | inv2 | 64 | 353.8 [339.7, 366.6] | 3.232e+04 [2.764e+04, 3.865e+04] | 3.546e+04 [3.293e+04, 4.187e+04] | 100.22 | 91.6% | 1.0% | 2050 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| pyjs | rankK | 2 | N/A | N/A | 2735 [1278, 5721] | N/A | N/A | N/A | 2735 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| pyjs | rankK | 6 | N/A | N/A | 1.664e+04 [1.181e+04, 3.144e+04] | N/A | N/A | N/A | 2735 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| pyjs | charK | 2 | N/A | N/A | 2027 [1922, 2611] | N/A | N/A | N/A | 2027 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| pyjs | charK | 6 | N/A | N/A | 2.167e+04 [1.66e+04, 3.216e+04] | N/A | N/A | N/A | 2027 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| pyjs | LLL | 2 | 40.15 [33.63, 57.21] | 126.1 [105.2, 354.8] | 323 [262.6, 2508] | 8.04 | 49.4% | 12.4% | 282.8 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | LLL | 16 | 1715 [748.6, 1.273e+04] | 764.1 [537.8, 4477] | 8727 [7040, 1.441e+04] | 5.09 | 43.6% | 19.7% | 282.8 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | LLL | 40 | 8907 [7026, 1.594e+04] | 4403 [2818, 7272] | 2.052e+04 [1.623e+04, 3.271e+04] | 2.30 | 34.9% | 43.4% | 282.8 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | LLL | 72 | 2.912e+04 [2.83e+04, 3.898e+04] | 6434 [2730, 6774] | 4.597e+04 [4.2e+04, 6.557e+04] | 1.58 | 24.4% | 63.3% | 282.8 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| pyjs | mulQ | 2 | 35.31 [28.77, 58.53] | 230.3 [172.5, 759.1] | 489.2 [324.5, 951] | 13.85 | 68.6% | 7.2% | 453.9 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mulQ | 64 | 574.1 [200.2, 2994] | 3189 [1430, 1.038e+04] | 5519 [3972, 1.439e+04] | 9.61 | 66.7% | 10.4% | 453.9 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mulQ | 1024 | 2277 [2200, 8815] | 2.964e+04 [1.558e+04, 3.785e+04] | 4.665e+04 [3.206e+04, 6.868e+04] | 20.49 | 63.2% | 4.9% | 453.9 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mulQ | 4096 | 8790 [8491, 9252] | 4.937e+04 [4.79e+04, 5.263e+04] | 1.088e+05 [1.077e+05, 1.137e+05] | 12.38 | 49.2% | 8.1% | 453.9 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| pyjs | mul2 | 16 | 10.33 [9.584, 16.81] | 249.3 [139.6, 384.9] | 298.6 [191.9, 444.9] | 28.91 | 82.1% | 3.5% | 288.3 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| pyjs | mul2 | 256 | 138 [123.2, 158.3] | 338 [238.5, 3492] | 577.3 [410.9, 3728] | 4.18 | 81.6% | 23.9% | 288.3 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| pyjs | mul2 | 1024 | 435.4 [404.8, 5053] | 669.1 [644.3, 1428] | 1980 [1132, 5778] | 4.55 | 88.6% | 22.0% | 288.3 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| pyjs | quo | 32 | 14.79 [12.87, 28.6] | 130.5 [97.57, 2769] | 181.7 [138.7, 2847] | 12.29 | 78.2% | 8.1% | 167 | direct · quo_rem word frames `_sage_ff.py:5168` |
| pyjs | quo | 256 | 300.7 [247.6, 4682] | 312 [286.8, 321.4] | 656.1 [632.1, 5079] | 2.18 | 80.8% | 45.8% | 167 | direct · quo_rem word frames `_sage_ff.py:5168` |
| pyjs | compose | 3 | N/A | N/A | 963 [930.3, 1795] | N/A | N/A | N/A | 963 | Python · compose_mod Horner loop `_sage_ff.py:5713` |
| pyjs | compose | 24 | 523.5 [485.5, 6837] | 4490 [3513, 8169] | 2.011e+04 [1.437e+04, 2.368e+04] | 38.42 | 26.6% | 2.6% | 963 | composite · compose_mod Horner loop `_sage_ff.py:5713` |
| pyjs | multi | 2 | N/A | N/A | 93.15 [54.05, 183.2] | N/A | N/A | N/A | 93.15 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| pyjs | multi | 64 | N/A | N/A | 2.526e+04 [2.334e+04, 3.337e+04] | N/A | N/A | N/A | 93.15 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| pyjs | resultant | 2 | 108.5 [99.44, 109.5] | 582.4 [525, 688.2] | 2502 [1664, 3361] | 23.07 | 24.3% | 4.3% | 2393 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| pyjs | resultant | 5 | 853.4 [791.9, 6926] | 6807 [3953, 1.261e+04] | 1.815e+04 [1.269e+04, 2.751e+04] | 21.27 | 45.4% | 4.7% | 2393 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| pyjs | elim | 2 | 935.9 [923.4, 5395] | 346.4 [311.1, 383.1] | 3366 [2001, 7145] | 3.60 | 26.4% | 27.8% | 2430 | composite · elimination_ideal changes order twice `_sage_mpoly.py:4896` |
| pyjs | sat | 2 | 3736 [2643, 7723] | 5436 [1822, 7069] | 1.458e+04 [1.059e+04, 1.769e+04] | 3.90 | 48.6% | 25.6% | 1.085e+04 | composite · saturation repeats colon ideals `_sage_mpoly.py:4973` |
| pyjs | quotient | 2 | 964.2 [956.5, 1217] | 749.4 [707, 1713] | 6065 [5075, 1.089e+04] | 6.29 | 14.7% | 15.9% | 5101 | composite · quotient intersects and divides `_sage_mpoly.py:4939` |
| pyjs | intersect | 2 | 696.1 [672, 4756] | 324.8 [290.9, 344.7] | 2717 [1680, 5816] | 3.90 | 29.2% | 25.6% | 2021 | composite · intersection lifts and eliminates `_sage_mpoly.py:4919` |
| pyjs | minK | 2 | N/A | N/A | 1.734e+04 [1.133e+04, 2.124e+04] | N/A | N/A | N/A | 1.734e+04 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| pyjs | minK | 4 | N/A | N/A | 6.059e+04 [3.575e+04, 9.523e+04] | N/A | N/A | N/A | 1.734e+04 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| pyjs | galois | 2 | 5477 [2209, 7405] | 59.58 [50.02, 112.7] | 7583 [7389, 8209] | 1.38 | 5.0% | 72.2% | 2106 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| pyjs | galois | 3 | 4342 [2070, 5890] | 41.17 [37.13, 42.54] | 4923 [2621, 6509] | 1.13 | 6.6% | 88.2% | 2106 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| pyjs | Tate | 37 | N/A | N/A | 1017 [638, 2779] | N/A | N/A | N/A | 1017 | Python · tate via local_data on a fresh curve `_sage_ec_local.py:108` |
| pyjs | Delta | 8 | 2376 [848.3, 1.184e+04] | 54.09 [45.43, 2315] | 4557 [1855, 1.293e+04] | 1.92 | 4.7% | 52.1% | 2182 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| pyjs | Delta | 32 | 2083 [1704, 5213] | 62.5 [48.89, 75.21] | 8766 [2766, 1.284e+04] | 4.21 | 1.6% | 23.8% | 2182 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| pyjs | E4 | 8 | 142.1 [109, 3136] | 71.01 [41.78, 2747] | 4959 [1128, 8604] | 34.89 | 1.5% | 2.9% | 4817 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| pyjs | E4 | 32 | 178.3 [166.9, 941.7] | 67.65 [58.59, 75.06] | 3978 [2924, 5038] | 22.31 | 2.1% | 4.5% | 4817 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| pyjs | cusp | 12 | 23.64 [19.7, 27.6] | 14.02 [8.946, 17.23] | 175.9 [156, 574] | 7.44 | 9.0% | 13.4% | 152.2 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| pyjs | cusp | 24 | 18.29 [17.14, 21.13] | 9.029 [6.73, 10.59] | 118.5 [106, 155.8] | 6.48 | 7.7% | 15.4% | 152.2 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| cpython | rankZZ | 2 | 14.03 [12.82, 20.81] | 12.88 [9.609, 29.25] | 28.59 [23.8, 54.71] | 2.04 | 87.6% | 49.1% | 14.55 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| cpython | rankZZ | 32 | 122.1 [115.5, 132.6] | 148.9 [138.9, 160] | 277.3 [255.8, 289.8] | 2.27 | 98.9% | 44.0% | 14.55 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| cpython | rankZZ | 96 | 1307 [1276, 1345] | 1215 [1195, 1226] | 2529 [2480, 2567] | 1.93 | 99.6% | 51.7% | 14.55 | direct · scale rows and encode mat_rank `sagebrush/linalg.py:117` |
| cpython | mul61 | 8 | 18.25 [16.99, 21] | 44.9 [43.87, 56.66] | 108.4 [103.7, 146.1] | 5.94 | 49.8% | 16.8% | 90.14 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul61 | 24 | 33.98 [32.85, 37.25] | 225.3 [221, 228] | 385.9 [384.6, 403.6] | 11.36 | 64.0% | 8.8% | 90.14 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul61 | 64 | 273.8 [266.3, 287.1] | 1642 [1620, 1924] | 2605 [2563, 2858] | 9.51 | 71.0% | 10.5% | 90.14 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul61 | 160 | 4389 [4299, 4450] | 1.123e+04 [1.072e+04, 2.135e+04] | 1.985e+04 [1.925e+04, 3.068e+04] | 4.52 | 72.9% | 22.1% | 90.14 | direct · prime-field product and result packing `_sage_ffmat_bin.py:699` |
| cpython | mul89 | 4 | N/A | N/A | 162.3 [161, 173.5] | N/A | N/A | N/A | 162.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | mul89 | 24 | N/A | N/A | 2.705e+04 [2.685e+04, 2.729e+04] | N/A | N/A | N/A | 162.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | mul89 | 64 | N/A | N/A | 5.048e+05 [5.04e+05, 5.054e+05] | N/A | N/A | N/A | 162.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | mul89 | 160 | N/A | N/A | 8.115e+06 [8.084e+06, 8.117e+06] | N/A | N/A | N/A | 162.3 | Python · FFMatrix.__mul__ scalar loop `_sage_ffmat.py:2386` |
| cpython | kernel | 4 | 37.14 [34.44, 38.57] | 76.02 [70.69, 83.26] | 175.6 [163.4, 199.5] | 4.73 | 54.7% | 21.2% | 138.4 | direct · right_kernel and basis construction `_sage_ffmat.py:2803` |
| cpython | kernel | 32 | 57.89 [55.62, 61.69] | 189.2 [185.9, 201.1] | 388.3 [374, 394.1] | 6.71 | 58.6% | 14.9% | 138.4 | direct · right_kernel and basis construction `_sage_ffmat.py:2803` |
| cpython | kernel | 64 | 125 [122.2, 137.2] | 447.9 [443.5, 464.4] | 852.6 [849.5, 861.8] | 6.82 | 62.4% | 14.7% | 138.4 | direct · right_kernel and basis construction `_sage_ffmat.py:2803` |
| cpython | minpoly | 2 | 47.69 [46.66, 66.87] | 94.48 [93.26, 98.59] | 414.2 [394.9, 455.3] | 8.69 | 25.9% | 11.5% | 366.5 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| cpython | minpoly | 8 | 269 [263.5, 273.9] | 1142 [1134, 1150] | 3902 [3894, 3943] | 14.51 | 31.3% | 6.9% | 366.5 | composite · minpoly powers and repeated left kernels `_sage_ffmat.py:3120` |
| cpython | inv2 | 4 | 12.34 [11.66, 15.26] | 40.61 [39.64, 46.85] | 93.41 [85.92, 106.9] | 7.57 | 53.1% | 13.2% | 81.07 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| cpython | inv2 | 32 | 42.29 [41.1, 48.21] | 379.3 [376.5, 386.7] | 624.2 [611.5, 627.1] | 14.76 | 66.0% | 6.8% | 81.07 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| cpython | inv2 | 64 | 184 [171.7, 198.6] | 1478 [1443, 1731] | 2436 [2291, 2567] | 13.24 | 68.8% | 7.6% | 81.07 | direct · inverse augments and extracts GF(2) rows `_sage_ffmat.py:2698` |
| cpython | rankK | 2 | N/A | N/A | 155.7 [150.8, 167.9] | N/A | N/A | N/A | 155.7 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| cpython | rankK | 6 | N/A | N/A | 1417 [1402, 1426] | N/A | N/A | N/A | 155.7 | Python · rank via generic _echelon `_sage_ffmat.py:1719` |
| cpython | charK | 2 | N/A | N/A | 177 [174.8, 203.8] | N/A | N/A | N/A | 177 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| cpython | charK | 6 | N/A | N/A | 1631 [1613, 1637] | N/A | N/A | N/A | 177 | Python · charpoly Hessenberg recurrence `_sage_ffmat.py:3093` |
| cpython | LLL | 2 | 19.68 [17.78, 28.75] | 13.17 [11.68, 17.57] | 48.31 [44.99, 67.18] | 2.45 | 44.2% | 40.7% | 28.62 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | LLL | 16 | 356 [334.7, 385.8] | 72.75 [69.44, 87.89] | 603.1 [577, 775] | 1.69 | 29.3% | 59.0% | 28.62 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | LLL | 40 | 4002 [3955, 4088] | 357.8 [353.5, 619.4] | 5348 [5314, 5530] | 1.34 | 27.0% | 74.8% | 28.62 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | LLL | 72 | 2.093e+04 [2.079e+04, 2.1e+04] | 1109 [1089, 1370] | 2.517e+04 [2.508e+04, 2.535e+04] | 1.20 | 26.5% | 83.2% | 28.62 | direct · LLL integer basis conversion and reduction `_sage_matrix.py:2867` |
| cpython | mulQ | 2 | 15.82 [15.16, 20.92] | 14.46 [13.39, 19.8] | 40.65 [38.1, 54.99] | 2.57 | 58.2% | 38.9% | 24.83 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mulQ | 64 | 71.47 [68.16, 76.15] | 170.3 [161.9, 409.1] | 375.3 [358.3, 625.7] | 5.25 | 56.9% | 19.0% | 24.83 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mulQ | 1024 | 1010 [1008, 1037] | 2430 [2417, 2541] | 5406 [5399, 5549] | 5.35 | 55.3% | 18.7% | 24.83 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mulQ | 4096 | 3978 [3944, 3991] | 9892 [9839, 1.045e+04] | 2.229e+04 [2.197e+04, 2.249e+04] | 5.60 | 54.9% | 17.8% | 24.83 | direct · qmul rational tokens and normalization `_sage_poly.py:1596` |
| cpython | mul2 | 16 | 11.71 [10.96, 16.72] | 9.454 [8.423, 17.81] | 25.97 [23.71, 44.96] | 2.22 | 64.6% | 45.1% | 14.25 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| cpython | mul2 | 256 | 42.8 [41.96, 49.32] | 28.9 [28.01, 30.67] | 77.98 [75.03, 87.12] | 1.82 | 84.0% | 54.9% | 14.25 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| cpython | mul2 | 1024 | 131.8 [128.6, 135] | 90.48 [83.12, 360.5] | 234.2 [221.9, 505.4] | 1.78 | 90.4% | 56.3% | 14.25 | direct · nmod_poly_mul word frames `_sage_ff.py:5031` |
| cpython | quo | 32 | 11.97 [11.56, 13.63] | 10.04 [9.01, 12.8] | 26.14 [23.42, 32.27] | 2.18 | 74.7% | 45.8% | 14.17 | direct · quo_rem word frames `_sage_ff.py:5168` |
| cpython | quo | 256 | 64.92 [63.4, 72.28] | 23.73 [23.42, 25.71] | 92.06 [90.69, 102.7] | 1.42 | 86.3% | 70.5% | 14.17 | direct · quo_rem word frames `_sage_ff.py:5168` |
| cpython | compose | 3 | N/A | N/A | 110.7 [107.8, 127.1] | N/A | N/A | N/A | 110.7 | Python · compose_mod Horner loop `_sage_ff.py:5713` |
| cpython | compose | 24 | 551.4 [546.8, 554.6] | 369.9 [365.3, 377.1] | 2391 [2385, 2409] | 4.34 | 20.0% | 23.1% | 110.7 | composite · compose_mod Horner loop `_sage_ff.py:5713` |
| cpython | multi | 2 | N/A | N/A | 11.06 [10.87, 11.53] | N/A | N/A | N/A | 11.06 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| cpython | multi | 64 | N/A | N/A | 6215 [6208, 6234] | N/A | N/A | N/A | 11.06 | Python · Polynomial_ff.__call__ once per point `_sage_ff.py:5273` |
| cpython | resultant | 2 | 19.68 [19.49, 21.75] | 44.87 [44.54, 46.32] | 151.5 [146.6, 168] | 7.70 | 34.0% | 13.0% | 131.8 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| cpython | resultant | 5 | 151.9 [145.3, 159.6] | 464.1 [452.5, 716.3] | 1034 [1015, 1305] | 6.81 | 52.5% | 14.7% | 131.8 | composite · _resultant Sylvester matrix and Bareiss elimination `_sage_mpoly.py:3095` |
| cpython | elim | 2 | 619.4 [597, 623.3] | 39.11 [35.54, 45.64] | 742.6 [703, 751.2] | 1.20 | 33.7% | 83.4% | 123.2 | composite · elimination_ideal changes order twice `_sage_mpoly.py:4896` |
| cpython | sat | 2 | 1885 [1861, 1940] | 211.3 [206.6, 217.4] | 2562 [2504, 2627] | 1.36 | 31.3% | 73.6% | 676.9 | composite · saturation repeats colon ideals `_sage_mpoly.py:4973` |
| cpython | quotient | 2 | 633.7 [622.4, 650.7] | 86.42 [83.74, 94.14] | 890.4 [871.9, 922.3] | 1.41 | 33.6% | 71.2% | 256.7 | composite · quotient intersects and divides `_sage_mpoly.py:4939` |
| cpython | intersect | 2 | 492.7 [469.2, 502.1] | 38.34 [36.54, 50.31] | 629.8 [593.2, 644.4] | 1.28 | 29.5% | 78.2% | 137.2 | composite · intersection lifts and eliminates `_sage_mpoly.py:4919` |
| cpython | minK | 2 | N/A | N/A | 860.1 [856.8, 879.2] | N/A | N/A | N/A | 860.1 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| cpython | minK | 4 | N/A | N/A | 5333 [5303, 5351] | N/A | N/A | N/A | 860.1 | Python · minpoly over QQ(sqrt 2) via left_kernel `_sage_ffmat.py:3122` |
| cpython | galois | 2 | 750.4 [744, 785.7] | 4.572 [4.255, 5.337] | 799.4 [792.1, 861.1] | 1.07 | 8.7% | 93.9% | 49.02 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| cpython | galois | 3 | 722.9 [708.2, 738.3] | 4.605 [4.329, 4.905] | 773.5 [756.5, 791.5] | 1.07 | 9.0% | 93.5% | 49.02 | composite · galois_group and transitive group construction `sage_permgroup.py:1993` |
| cpython | Tate | 37 | N/A | N/A | 52.53 [48.38, 80.52] | N/A | N/A | N/A | 52.53 | Python · tate via local_data on a fresh curve `_sage_ec_local.py:108` |
| cpython | Delta | 8 | 411.5 [374.6, 413.9] | 93.73 [86.07, 153.2] | 552.5 [519.8, 646] | 1.34 | 61.2% | 74.5% | 140.9 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| cpython | Delta | 32 | 949.2 [901.3, 984.1] | 107.1 [76.7, 349.6] | 1116 [1111, 1404] | 1.18 | 60.9% | 85.1% | 140.9 | composite · newform traces to cusp series `_sage_modular.py:1706` |
| cpython | E4 | 8 | 28.01 [26.67, 36.32] | 6.023 [5.755, 6.744] | 107.3 [100.8, 138.1] | 3.83 | 7.6% | 26.1% | 79.3 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| cpython | E4 | 32 | 39.43 [36.42, 47.93] | 6.052 [5.648, 6.369] | 187.2 [176.2, 210] | 4.75 | 4.1% | 21.1% | 79.3 | composite · Eisenstein basis and series conversion `_sage_modular.py:1924` |
| cpython | cusp | 12 | 0.633 [0.623, 0.716] | 0.923 [0.914, 0.998] | 4.454 [4.233, 6.873] | 7.04 | 24.1% | 14.2% | 3.821 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| cpython | cusp | 24 | 0.655 [0.642, 45.93] | 0.875 [0.851, 1.359] | 4.378 [4.203, 50.56] | 6.68 | 24.0% | 15.0% | 3.821 | direct · dimension_cusp_forms via dims `_sage_modular.py:608` |
| pyjs | gemm | 16 | 4.606 [3.947, 5.768] | 48.63 [39.55, 236.8] | 74.02 [49.52, 252.4] | 16.07 | 86.8% | 6.2% | 69.41 | direct · matmul layout and SIMD copies `numpy.ts:6612` |
| pyjs | gemm | 96 | 138.7 [136.9, 151.3] | 63.97 [47.05, 207] | 206.8 [189.6, 365] | 1.49 | 90.7% | 67.1% | 69.41 | direct · matmul layout and SIMD copies `numpy.ts:6612` |
| pyjs | gemm | 1024 | 1.765e+05 [1.762e+05, 1.776e+05] | 1.757e+04 [9530, 3.287e+04] | 1.952e+05 [1.859e+05, 2.091e+05] | 1.11 | 99.9% | 90.4% | 69.41 | direct · matmul layout and nd copies `numpy.ts:6605` |
| pyjs | gemv | 4 | 1.593 [1.282, 2.346] | 12.71 [10.93, 18.99] | 18.74 [16.21, 28.05] | 11.76 | 73.9% | 8.5% | 17.15 | direct · matmul dispatch to gemvT `numpy.ts:6561` |
| pyjs | gemv | 128 | 229.3 [220.8, 235.1] | 20.58 [19.34, 25.02] | 260 [248.7, 265.8] | 1.13 | 77.6% | 88.2% | 17.15 | direct · matmul dispatch to gemvT `numpy.ts:6561` |
| pyjs | gemv | 1024 | 1.395e+04 [1.391e+04, 1.436e+04] | 72.31 [70.24, 85.06] | 1.404e+04 [1.399e+04, 1.444e+04] | 1.01 | 83.5% | 99.3% | 17.15 | direct · matmul dispatch to gemvT `numpy.ts:6561` |
| pyjs | fft | 4 | 2.863 [2.496, 5.908] | 11.62 [10.39, 140.6] | 521.4 [329, 1204] | 182.13 | 3.4% | 0.5% | 518.6 | direct · fft axis and plan dispatch `numpy/fft.py:401` |
| pyjs | fft | 1024 | 40.17 [39.23, 3744] | 13.06 [11.33, 19.42] | 327.5 [224.4, 3999] | 8.15 | 6.0% | 12.3% | 518.6 | direct · fft axis and plan dispatch `numpy/fft.py:401` |
| pyjs | fft2 | 4 | 6.357 [5.264, 8.801] | 22.46 [21.34, 27.42] | 1276 [921.4, 2009] | 200.78 | 1.7% | 0.5% | 1270 | direct · fft2 axis passes and transpose `numpy/fft.py:516` |
| pyjs | fft2 | 32 | 29.39 [27.11, 54.95] | 30.08 [22.37, 3100] | 1801 [847.2, 4095] | 61.28 | 2.8% | 1.6% | 1270 | direct · fft2 axis passes and transpose `numpy/fft.py:516` |
| pyjs | conv | 4 | N/A | N/A | 134.9 [99.43, 291.7] | N/A | N/A | N/A | 134.9 | Python · convolve nested Python sums `numpy/__init__.py:7440` |
| pyjs | conv | 256 | N/A | N/A | 1.681e+04 [1.63e+04, 1.784e+04] | N/A | N/A | N/A | 134.9 | Python · convolve nested Python sums `numpy/__init__.py:7440` |
| pyjs | minimize | 1 | N/A | N/A | 1.048e+04 [7766, 1.642e+04] | N/A | N/A | N/A | 1.048e+04 | Python · _minimize_bfgs iterations and callbacks `scipy/optimize.py:829` |
| pyjs | minimize | 4 | 5.691 [5.504, 6.055] | 47.42 [43, 61.7] | 1.546e+04 [1.202e+04, 1.666e+04] | 2716.65 | 0.3% | 0.0% | 1.048e+04 | composite · _minimize_bfgs iterations and callbacks `scipy/optimize.py:829` |
| pyjs | ivp | 1 | N/A | N/A | 2395 [1928, 3518] | N/A | N/A | N/A | 2395 | Python · solve_ivp via RK45 Python stages `scipy/integrate.py:1473` |
| pyjs | ivp | 4 | N/A | N/A | 1188 [1054, 2119] | N/A | N/A | N/A | 2395 | Python · solve_ivp via RK45 Python stages `scipy/integrate.py:1473` |
| pyjs | quad | 1 | N/A | N/A | 346.9 [105.9, 505.2] | N/A | N/A | N/A | 346.9 | Python · quad via _qags and _qk21 callbacks `scipy/integrate.py:2719` |
| pyjs | quad | 8 | N/A | N/A | 126.2 [90.45, 746.5] | N/A | N/A | N/A | 346.9 | Python · quad via _qags and _qk21 callbacks `scipy/integrate.py:2719` |
| pyjs | assign | 2 | N/A | N/A | 165.3 [82.42, 457.9] | N/A | N/A | N/A | 165.3 | Python · linear_sum_assignment augmenting paths `scipy/optimize.py:4710` |
| pyjs | assign | 32 | N/A | N/A | 5384 [1864, 8053] | N/A | N/A | N/A | 165.3 | Python · linear_sum_assignment augmenting paths `scipy/optimize.py:4710` |
| pyjs | multiDot | 16 | 7.345 [6.432, 8.599] | 96.62 [67.54, 176.2] | 192.3 [123.9, 293.6] | 26.18 | 58.5% | 3.8% | 185 | composite · multi_dot left fold `numpy/linalg.py:775` |
| pyjs | multiDot | 128 | 251.6 [85.36, 303.2] | 83.18 [70.86, 122] | 388.8 [356.4, 477.5] | 1.55 | 66.9% | 64.7% | 185 | composite · multi_dot left fold `numpy/linalg.py:775` |
| cpython | gemm | 16 | N/A | N/A | 2.176 [1.976, 3.744] | N/A | N/A | N/A | 2.176 | upstream · upstream package |
| cpython | gemm | 96 | N/A | N/A | 34.33 [33.97, 77.65] | N/A | N/A | N/A | 2.176 | upstream · upstream package |
| cpython | gemm | 1024 | N/A | N/A | 3.255e+04 [3.218e+04, 3.299e+04] | N/A | N/A | N/A | 2.176 | upstream · upstream package |
| cpython | gemv | 4 | N/A | N/A | 1.604 [1.528, 2.171] | N/A | N/A | N/A | 1.604 | upstream · upstream package |
| cpython | gemv | 128 | N/A | N/A | 3.965 [3.84, 5.892] | N/A | N/A | N/A | 1.604 | upstream · upstream package |
| cpython | gemv | 1024 | N/A | N/A | 293.7 [270, 552.5] | N/A | N/A | N/A | 1.604 | upstream · upstream package |
| cpython | fft | 4 | N/A | N/A | 8.435 [7.942, 13.91] | N/A | N/A | N/A | 8.435 | upstream · upstream package |
| cpython | fft | 1024 | N/A | N/A | 18.76 [18.26, 19.34] | N/A | N/A | N/A | 8.435 | upstream · upstream package |
| cpython | fft2 | 4 | N/A | N/A | 26.14 [25.23, 32.54] | N/A | N/A | N/A | 26.14 | upstream · upstream package |
| cpython | fft2 | 32 | N/A | N/A | 35.85 [35.68, 47.8] | N/A | N/A | N/A | 26.14 | upstream · upstream package |
| cpython | conv | 4 | N/A | N/A | 2.334 [1.989, 5.195] | N/A | N/A | N/A | 2.334 | upstream · upstream package |
| cpython | conv | 256 | N/A | N/A | 16.75 [16.4, 19.57] | N/A | N/A | N/A | 2.334 | upstream · upstream package |
| cpython | minimize | 1 | N/A | N/A | 448 [416.7, 494.2] | N/A | N/A | N/A | 448 | upstream · upstream package |
| cpython | minimize | 4 | N/A | N/A | 721.2 [709.9, 747.5] | N/A | N/A | N/A | 448 | upstream · upstream package |
| cpython | ivp | 1 | N/A | N/A | 346.9 [319.3, 403.1] | N/A | N/A | N/A | 346.9 | upstream · upstream package |
| cpython | ivp | 4 | N/A | N/A | 375.1 [353, 761.9] | N/A | N/A | N/A | 346.9 | upstream · upstream package |
| cpython | quad | 1 | N/A | N/A | 4.393 [4.172, 9.54] | N/A | N/A | N/A | 4.393 | upstream · upstream package |
| cpython | quad | 8 | N/A | N/A | 4.063 [4.027, 4.32] | N/A | N/A | N/A | 4.393 | upstream · upstream package |
| cpython | assign | 2 | N/A | N/A | 0.869 [0.825, 1.73] | N/A | N/A | N/A | 0.869 | upstream · upstream package |
| cpython | assign | 32 | N/A | N/A | 6.177 [5.846, 8.04] | N/A | N/A | N/A | 0.869 | upstream · upstream package |
| cpython | multiDot | 16 | N/A | N/A | 5.835 [4.81, 14.59] | N/A | N/A | N/A | 5.835 | upstream · upstream package |
| cpython | multiDot | 128 | N/A | N/A | 8.56 [7.989, 8.813] | N/A | N/A | N/A | 5.835 | upstream · upstream package |
| pyjs | A*B | 16 | 4.336 [3.589, 14.01] | 44.02 [34.75, 55.66] | 413.8 [308.9, 2350] | 95.43 | 10.4% | 1.0% | 409.4 | direct · mtimes and matmul layout `_matlab.py:975` |
| pyjs | A*B | 96 | 137 [135.6, 149.1] | 62.95 [34.89, 252.1] | 707 [664.3, 1606] | 5.16 | 8.7% | 19.4% | 409.4 | direct · mtimes and matmul layout `_matlab.py:975` |
| pyjs | chol | 48 | 40 [39.67, 50.63] | 27.05 [25.02, 103] | 895.1 [656.7, 1859] | 22.38 | 4.4% | 4.5% | 855.1 | direct · chol_ transpose and triangle conversion `_matlab.py:8906` |
| pyjs | chol | 96 | 167.1 [151, 5340] | 41.9 [36.66, 48.59] | 813.6 [608.5, 6305] | 4.87 | 6.3% | 20.5% | 855.1 | direct · chol_ transpose and triangle conversion `_matlab.py:8906` |
| pyjs | lu | 256 | 1353 [1325, 2565] | 844.1 [717, 5387] | 2.108e+04 [1.534e+04, 3.763e+04] | 15.58 | 4.9% | 6.4% | 1.973e+04 | direct · lu_ split factors and permutation `_matlab.py:8769` |
| pyjs | lu | 320 | 5611 [2524, 8773] | 796.2 [771.6, 4540] | 3.242e+04 [2.472e+04, 7.34e+04] | 5.78 | 2.6% | 17.3% | 1.973e+04 | direct · lu_ split factors and permutation `_matlab.py:8769` |
| pyjs | solve | 16 | 14.59 [13.59, 18.62] | 21.04 [19.21, 39.59] | 406.1 [280.2, 1315] | 27.83 | 5.4% | 3.6% | 391.5 | direct · mldivide structure and condition handling `_matlab.py:1353` |
| pyjs | solve | 96 | 223.6 [216.9, 233.3] | 42.7 [39.36, 70.06] | 978.6 [809.7, 2451] | 4.38 | 5.6% | 22.9% | 391.5 | direct · mldivide structure and condition handling `_matlab.py:1353` |
