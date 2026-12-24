# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 5.03 | 0.213 | 23.7 |
| 1-D loop | `total_direct` | compiled |  | 3.11 | 0.21 | 14.8 |
| 1-D loop | `total_enumerate` | compiled |  | 4.93 | 0.219 | 22.5 |
| 1-D loop | `dot_zip` | compiled |  | 6.23 | 0.38 | 16.4 |
| 1-D loop | `dot` | compiled |  | 9.04 | 0.432 | 20.9 |
| 1-D loop | `variance` | compiled |  | 13 | 0.464 | 28.0 |
| 1-D loop | `argmax` | compiled |  | 8.84 | 0.281 | 31.5 |
| 1-D loop | `min_max` | compiled |  | 13.2 | 0.301 | 43.7 |
| 1-D loop | `cumsum` | compiled |  | 9.62 | 0.513 | 18.7 |
| 1-D loop | `cumsum_like` | compiled |  | 11 | 0.744 | 14.8 |
| 1-D loop | `moving_average` | compiled |  | 16.5 | 0.934 | 17.7 |
| 1-D loop | `clip_inplace` | compiled |  | 10.5 | 0.868 | 12.1 |
| 1-D loop | `histogram` | compiled |  | 123 | 1.38 | 88.9 |
| 1-D loop | `count_above` | compiled |  | 13.9 | 0.576 | 24.2 |
| 1-D loop | `bisect` | compiled |  | 0.0102 | 0.00309 | 3.3 |
| 1-D loop | `find_first` | compiled |  | 18 | 0.288 | 62.3 |
| 1-D loop | `reversed_dot` | compiled |  | 10 | 0.581 | 17.3 |
| 2-D | `sum2d` | compiled |  | 13.4 | 0.372 | 35.9 |
| 2-D | `sum2d_unpack` | compiled |  | 13.3 | 0.369 | 36.0 |
| 2-D | `matmul` | compiled |  | 455 | 9.09 | 50.0 |
| 2-D | `row_sums` | compiled |  | 10.8 | 0.615 | 17.6 |
| 2-D | `row_iter` | compiled |  | 2.43 | 0.245 | 9.9 |
| 2-D | `heat` | compiled |  | 1.08e+03 | 27.5 | 39.1 |
| 2-D | `life` | compiled |  | 331 | 9.67 | 34.2 |
| 2-D | `pairwise` | compiled |  | 150 | 2.99 | 50.2 |
| 2-D | `gauss` | compiled |  | 82.7 | 2.6 | 31.7 |
| 2-D | `trace_flat` | compiled |  | 2.84 | 0.146 | 19.5 |
| 2-D | `index_chain` | compiled |  | 13.4 | 0.359 | 37.5 |
| slices | `window_max` | compiled |  | 140 | 22.8 | 6.2 |
| slices | `window_sum` | compiled |  | 42.8 | 20.2 | 2.1 |
| slices | `smooth` | compiled |  | 3.71 | 2.42 | 1.5 |
| slices | `normalize_rows` | compiled |  | 1.09 | 0.551 | 2.0 |
| slices | `column_means` | compiled |  | 0.589 | 0.163 | 3.6 |
| slices | `insertion_sort` | compiled |  | 8.88 | 0.31 | 28.6 |
| scalar | `collatz` | compiled |  | 5.79 | 1.62 | 3.6 |
| scalar | `primes` | compiled |  | 562 | 5.62 | 99.9 |
| scalar | `leibniz` | compiled |  | 0.94 | 0.48 | 2.0 |
| scalar | `julia` | compiled |  | 25.1 | 2.72 | 9.3 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 16.3 | 16.4 | 1.0 |
| scalar | `simpson` | compiled |  | 17.5 | 11.5 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.41 | 0.967 | 8.7 |
| scalar | `gcd_sum` | compiled |  | 0.391 | 0.386 | 1.0 |
| scalar | `lorenz` | compiled |  | 56.1 | 1.12 | 50.0 |
| scalar | `lcg` | compiled |  | 0.442 | 0.0173 | 25.6 |
| calls | `trapezoid` | compiled |  | 13 | 8.72 | 1.5 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.368 | 0.37 | 1.0 |
| calls | `fib` | compiled |  | 0.0922 | 0.0508 | 1.8 |
| calls | `rmse` | compiled |  | 0.202 | 0.121 | 1.7 |
| calls | `gaussian` | compiled |  | 0.373 | 0.239 | 1.6 |
| calls | `power_iteration` | compiled |  | 16.2 | 15.9 | 1.0 |
| calls | `where_mask` | compiled |  | 0.76 | 0.391 | 1.9 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.0248 | 0.0252 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0436 | 0.0431 | 1.0 |
| calls | `default_argument` | compiled |  | 8.61 | 0.969 | 8.9 |
| calls | `random_walk` | compiled |  | 61.4 | 5.43 | 11.3 |
| calls | `total_f32` | compiled |  | 34.7 | 0.414 | 83.9 |
| calls | `total_i32` | compiled |  | 90.4 | 0.359 | 251.7 |
| calls | `checked` | compiled |  | 0.433 | 0.0237 | 18.3 |
| wide ints | `fnv` | compiled |  | 0.312 | 0.314 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.249 | 0.25 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0153 | 0.016 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.45 | 0.571 | 2.5 |
| wide ints | `rolling_hash` | compiled |  | 1.64 | 0.847 | 1.9 |

63 functions: 59 compiled, 0 rolled back, 4 refused. 0 different results.
