# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 4.98 | 0.215 | 23.2 |
| 1-D loop | `total_direct` | compiled |  | 3.11 | 0.215 | 14.5 |
| 1-D loop | `total_enumerate` | compiled |  | 4.76 | 0.225 | 21.2 |
| 1-D loop | `dot_zip` | compiled |  | 6.62 | 0.384 | 17.2 |
| 1-D loop | `dot` | compiled |  | 9.35 | 0.512 | 18.2 |
| 1-D loop | `variance` | compiled |  | 13.2 | 0.648 | 20.4 |
| 1-D loop | `argmax` | compiled |  | 9.3 | 0.283 | 32.8 |
| 1-D loop | `min_max` | compiled |  | 13.3 | 0.299 | 44.6 |
| 1-D loop | `cumsum` | compiled |  | 9.7 | 0.398 | 24.4 |
| 1-D loop | `cumsum_like` | compiled |  | 11.5 | 0.736 | 15.6 |
| 1-D loop | `moving_average` | compiled |  | 16.2 | 0.727 | 22.2 |
| 1-D loop | `clip_inplace` | compiled |  | 11.4 | 0.845 | 13.5 |
| 1-D loop | `histogram` | compiled |  | 122 | 1.37 | 89.2 |
| 1-D loop | `count_above` | compiled |  | 14.6 | 0.59 | 24.7 |
| 1-D loop | `bisect` | compiled |  | 0.0106 | 0.00582 | 1.8 |
| 1-D loop | `find_first` | compiled |  | 18.3 | 0.295 | 62.0 |
| 1-D loop | `reversed_dot` | compiled |  | 9.77 | 0.584 | 16.7 |
| 2-D | `sum2d` | compiled |  | 12.6 | 0.283 | 44.6 |
| 2-D | `sum2d_unpack` | compiled |  | 12.6 | 0.368 | 34.2 |
| 2-D | `matmul` | compiled |  | 403 | 8.93 | 45.1 |
| 2-D | `row_sums` | compiled |  | 8.41 | 0.615 | 13.7 |
| 2-D | `row_iter` | compiled |  | 2.68 | 0.249 | 10.8 |
| 2-D | `heat` | compiled |  | 1.02e+03 | 27.4 | 37.1 |
| 2-D | `life` | compiled |  | 328 | 11.1 | 29.5 |
| 2-D | `pairwise` | compiled |  | 151 | 3.26 | 46.1 |
| 2-D | `gauss` | compiled |  | 80.7 | 2.51 | 32.1 |
| 2-D | `trace_flat` | compiled |  | 2.97 | 0.145 | 20.6 |
| 2-D | `index_chain` | compiled |  | 12.7 | 0.352 | 36.1 |
| slices | `window_max` | compiled |  | 152 | 22.9 | 6.6 |
| slices | `window_sum` | compiled |  | 41.9 | 19.7 | 2.1 |
| slices | `smooth` | refused | Line 348: a slice is not supported | 3.76 | 3.76 | 1.0 |
| slices | `normalize_rows` | refused | Line 356: a slice is not supported | 1.01 | 1.02 | 1.0 |
| slices | `column_means` | compiled |  | 0.701 | 0.151 | 4.6 |
| slices | `insertion_sort` | compiled |  | 10.6 | 0.363 | 29.1 |
| scalar | `collatz` | compiled |  | 5.8 | 1.81 | 3.2 |
| scalar | `primes` | compiled |  | 565 | 9.06 | 62.4 |
| scalar | `leibniz` | compiled |  | 0.886 | 0.469 | 1.9 |
| scalar | `julia` | compiled |  | 24.9 | 1.65 | 15.1 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 16 | 16.1 | 1.0 |
| scalar | `simpson` | compiled |  | 17.2 | 11.2 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.33 | 0.996 | 8.4 |
| scalar | `gcd_sum` | compiled |  | 0.439 | 0.379 | 1.2 |
| scalar | `lorenz` | compiled |  | 52.5 | 0.861 | 60.9 |
| scalar | `lcg` | compiled |  | 0.481 | 0.0172 | 27.9 |
| calls | `trapezoid` | compiled |  | 24 | 8.46 | 2.8 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.327 | 0.326 | 1.0 |
| calls | `fib` | compiled |  | 0.0934 | 0.0454 | 2.1 |
| calls | `rmse` | refused | Line 531: ** of a 1-D array is not supported | 0.168 | 0.175 | 1.0 |
| calls | `gaussian` | refused | Line 536: ** of a 1-D array is not supported | 0.357 | 0.365 | 1.0 |
| calls | `power_iteration` | refused | Line 542: the operator @ is not supported | 16.1 | 16.2 | 1.0 |
| calls | `where_mask` | refused | Line 549: it calls np.where, which is not supported | 0.766 | 0.777 | 1.0 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.025 | 0.0249 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0414 | 0.0423 | 1.0 |
| calls | `default_argument` | compiled |  | 10 | 2.79 | 3.6 |
| calls | `random_walk` | compiled |  | 61.9 | 5.46 | 11.3 |
| calls | `total_f32` | refused | a is a 1-D array of float32, which is not supported | 35.4 | 35.4 | 1.0 |
| calls | `total_i32` | refused | a is a 1-D array of int32, which is not supported | 81 | 81.1 | 1.0 |
| calls | `checked` | compiled |  | 0.443 | 0.0252 | 17.6 |
| wide ints | `fnv` | compiled |  | 0.278 | 0.281 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.203 | 0.204 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.015 | 0.0156 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.17 | 0.541 | 2.2 |
| wide ints | `rolling_hash` | compiled |  | 1.63 | 0.788 | 2.1 |

63 functions: 51 compiled, 0 rolled back, 12 refused. 0 different results.
