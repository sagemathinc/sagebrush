# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 4.93 | 0.226 | 21.8 |
| 1-D loop | `total_direct` | compiled |  | 3.02 | 0.221 | 13.6 |
| 1-D loop | `total_enumerate` | compiled |  | 4.81 | 0.236 | 20.4 |
| 1-D loop | `dot_zip` | compiled |  | 6.2 | 0.408 | 15.2 |
| 1-D loop | `dot` | compiled |  | 8.9 | 0.554 | 16.0 |
| 1-D loop | `variance` | compiled |  | 12.7 | 0.719 | 17.7 |
| 1-D loop | `argmax` | compiled |  | 8.89 | 0.293 | 30.4 |
| 1-D loop | `min_max` | compiled |  | 13.1 | 0.252 | 51.9 |
| 1-D loop | `cumsum` | compiled |  | 9.54 | 0.537 | 17.8 |
| 1-D loop | `cumsum_like` | compiled |  | 10.7 | 0.767 | 14.0 |
| 1-D loop | `moving_average` | compiled |  | 16 | 0.995 | 16.1 |
| 1-D loop | `clip_inplace` | compiled |  | 10.5 | 0.887 | 11.9 |
| 1-D loop | `histogram` | compiled |  | 124 | 1.44 | 86.0 |
| 1-D loop | `count_above` | compiled |  | 14.1 | 0.602 | 23.3 |
| 1-D loop | `bisect` | compiled |  | 0.0101 | 0.0029 | 3.5 |
| 1-D loop | `find_first` | compiled |  | 18.2 | 0.298 | 60.9 |
| 1-D loop | `reversed_dot` | compiled |  | 9.88 | 0.602 | 16.4 |
| 2-D | `sum2d` | compiled |  | 14.7 | 0.403 | 36.4 |
| 2-D | `sum2d_unpack` | compiled |  | 14.5 | 0.39 | 37.2 |
| 2-D | `matmul` | compiled |  | 455 | 9.51 | 47.8 |
| 2-D | `row_sums` | compiled |  | 8.51 | 0.667 | 12.8 |
| 2-D | `row_iter` | compiled |  | 2.5 | 0.255 | 9.8 |
| 2-D | `heat` | compiled |  | 1.07e+03 | 28.3 | 37.8 |
| 2-D | `life` | compiled |  | 332 | 9.87 | 33.6 |
| 2-D | `pairwise` | compiled |  | 148 | 3.07 | 48.1 |
| 2-D | `gauss` | compiled |  | 81.7 | 2.75 | 29.7 |
| 2-D | `trace_flat` | compiled |  | 2.8 | 0.141 | 19.8 |
| 2-D | `index_chain` | compiled |  | 13.3 | 0.393 | 33.7 |
| slices | `window_max` | compiled |  | 138 | 24.7 | 5.6 |
| slices | `window_sum` | compiled |  | 42.5 | 20.8 | 2.0 |
| slices | `smooth` | refused | Line 348: a slice is not supported | 3.7 | 3.72 | 1.0 |
| slices | `normalize_rows` | refused | Line 356: a slice is not supported | 1.03 | 1.03 | 1.0 |
| slices | `column_means` | compiled |  | 0.6 | 0.162 | 3.7 |
| slices | `insertion_sort` | compiled |  | 8.86 | 0.332 | 26.7 |
| scalar | `collatz` | compiled |  | 5.84 | 1.62 | 3.6 |
| scalar | `primes` | compiled |  | 628 | 12.2 | 51.7 |
| scalar | `leibniz` | compiled |  | 0.91 | 0.469 | 1.9 |
| scalar | `julia` | compiled |  | 24.2 | 2.53 | 9.6 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 16.1 | 16.4 | 1.0 |
| scalar | `simpson` | compiled |  | 17.2 | 11.2 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.4 | 0.969 | 8.7 |
| scalar | `gcd_sum` | compiled |  | 0.401 | 0.385 | 1.0 |
| scalar | `lorenz` | compiled |  | 54.2 | 1.15 | 47.3 |
| scalar | `lcg` | compiled |  | 0.463 | 0.0173 | 26.8 |
| calls | `trapezoid` | compiled |  | 12.8 | 8.23 | 1.6 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.365 | 0.364 | 1.0 |
| calls | `fib` | compiled |  | 0.0928 | 0.0455 | 2.0 |
| calls | `rmse` | refused | Line 531: ** of a 1-D array is not supported | 0.187 | 0.191 | 1.0 |
| calls | `gaussian` | refused | Line 536: ** of a 1-D array is not supported | 0.354 | 0.356 | 1.0 |
| calls | `power_iteration` | refused | Line 542: the operator @ is not supported | 16.1 | 16.2 | 1.0 |
| calls | `where_mask` | refused | Line 549: it calls np.where, which is not supported | 0.726 | 0.724 | 1.0 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.0247 | 0.0251 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0431 | 0.0436 | 1.0 |
| calls | `default_argument` | compiled |  | 8.61 | 0.98 | 8.8 |
| calls | `random_walk` | compiled |  | 69.2 | 5.57 | 12.4 |
| calls | `total_f32` | refused | a is a 1-D array of float32, which is not supported | 31.9 | 31.9 | 1.0 |
| calls | `total_i32` | refused | a is a 1-D array of int32, which is not supported | 82.6 | 85.1 | 1.0 |
| calls | `checked` | compiled |  | 0.434 | 0.0248 | 17.5 |
| wide ints | `fnv` | compiled |  | 0.297 | 0.302 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.251 | 0.252 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0145 | 0.0152 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.45 | 0.574 | 2.5 |
| wide ints | `rolling_hash` | compiled |  | 1.9 | 0.815 | 2.3 |

63 functions: 51 compiled, 0 rolled back, 12 refused. 0 different results.
