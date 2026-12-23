# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 4.96 | 0.211 | 23.5 |
| 1-D loop | `total_direct` | compiled |  | 3.22 | 0.211 | 15.2 |
| 1-D loop | `total_enumerate` | compiled |  | 4.75 | 0.222 | 21.4 |
| 1-D loop | `dot_zip` | compiled |  | 6.43 | 0.383 | 16.8 |
| 1-D loop | `dot` | compiled |  | 9.42 | 0.413 | 22.8 |
| 1-D loop | `variance` | compiled |  | 13.2 | 0.678 | 19.4 |
| 1-D loop | `argmax` | compiled |  | 9.04 | 0.282 | 32.0 |
| 1-D loop | `min_max` | compiled |  | 13 | 0.315 | 41.3 |
| 1-D loop | `cumsum` | compiled |  | 9.71 | 0.512 | 19.0 |
| 1-D loop | `cumsum_like` | compiled |  | 11.3 | 0.796 | 14.2 |
| 1-D loop | `moving_average` | compiled |  | 16.2 | 0.939 | 17.2 |
| 1-D loop | `clip_inplace` | compiled |  | 10.7 | 0.87 | 12.3 |
| 1-D loop | `histogram` | compiled |  | 123 | 1.38 | 89.3 |
| 1-D loop | `count_above` | compiled |  | 14.4 | 0.578 | 25.0 |
| 1-D loop | `bisect` | compiled |  | 0.0101 | 0.00274 | 3.7 |
| 1-D loop | `find_first` | compiled |  | 18.2 | 0.289 | 63.1 |
| 1-D loop | `reversed_dot` | compiled |  | 9.91 | 0.582 | 17.0 |
| 2-D | `sum2d` | compiled |  | 12.5 | 0.366 | 34.2 |
| 2-D | `sum2d_unpack` | compiled |  | 12.5 | 0.366 | 34.0 |
| 2-D | `matmul` | compiled |  | 399 | 8.89 | 44.9 |
| 2-D | `row_sums` | compiled |  | 8.5 | 0.616 | 13.8 |
| 2-D | `row_iter` | compiled |  | 2.5 | 0.241 | 10.4 |
| 2-D | `heat` | compiled |  | 1.02e+03 | 26.4 | 38.5 |
| 2-D | `life` | compiled |  | 327 | 11 | 29.7 |
| 2-D | `pairwise` | compiled |  | 149 | 3 | 49.7 |
| 2-D | `gauss` | compiled |  | 78.3 | 2.58 | 30.3 |
| 2-D | `trace_flat` | compiled |  | 2.86 | 0.142 | 20.2 |
| 2-D | `index_chain` | compiled |  | 12.5 | 0.296 | 42.4 |
| slices | `window_max` | compiled |  | 148 | 23.1 | 6.4 |
| slices | `window_sum` | compiled |  | 41.3 | 19 | 2.2 |
| slices | `smooth` | compiled |  | 3.88 | 2.32 | 1.7 |
| slices | `normalize_rows` | compiled |  | 1.02 | 0.518 | 2.0 |
| slices | `column_means` | compiled |  | 0.665 | 0.148 | 4.5 |
| slices | `insertion_sort` | compiled |  | 9.01 | 0.318 | 28.4 |
| scalar | `collatz` | compiled |  | 5.68 | 1.82 | 3.1 |
| scalar | `primes` | compiled |  | 641 | 7.86 | 81.5 |
| scalar | `leibniz` | compiled |  | 0.874 | 0.468 | 1.9 |
| scalar | `julia` | compiled |  | 25.2 | 1.14 | 22.1 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 17 | 17 | 1.0 |
| scalar | `simpson` | compiled |  | 17.1 | 11.5 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.15 | 0.953 | 8.6 |
| scalar | `gcd_sum` | compiled |  | 0.439 | 0.377 | 1.2 |
| scalar | `lorenz` | compiled |  | 52.9 | 0.879 | 60.2 |
| scalar | `lcg` | compiled |  | 0.493 | 0.017 | 29.0 |
| calls | `trapezoid` | compiled |  | 12.8 | 8.4 | 1.5 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.325 | 0.326 | 1.0 |
| calls | `fib` | compiled |  | 0.0935 | 0.0509 | 1.8 |
| calls | `rmse` | compiled |  | 0.182 | 0.0956 | 1.9 |
| calls | `gaussian` | compiled |  | 0.367 | 0.234 | 1.6 |
| calls | `power_iteration` | compiled |  | 16.3 | 16 | 1.0 |
| calls | `where_mask` | compiled |  | 0.776 | 0.38 | 2.0 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.0248 | 0.0251 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0417 | 0.0422 | 1.0 |
| calls | `default_argument` | compiled |  | 10 | 2.81 | 3.6 |
| calls | `random_walk` | compiled |  | 58.2 | 5.5 | 10.6 |
| calls | `total_f32` | compiled |  | 31.2 | 0.397 | 78.7 |
| calls | `total_i32` | compiled |  | 79.4 | 0.356 | 223.4 |
| calls | `checked` | compiled |  | 0.416 | 0.0237 | 17.6 |

58 functions: 54 compiled, 0 rolled back, 4 refused. 0 different results.
