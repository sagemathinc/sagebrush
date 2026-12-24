# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 5.07 | 0.224 | 22.7 |
| 1-D loop | `total_direct` | compiled |  | 3.31 | 0.218 | 15.2 |
| 1-D loop | `total_enumerate` | compiled |  | 4.92 | 0.235 | 21.0 |
| 1-D loop | `dot_zip` | compiled |  | 6.64 | 0.397 | 16.7 |
| 1-D loop | `dot` | compiled |  | 9.39 | 0.427 | 22.0 |
| 1-D loop | `variance` | compiled |  | 13.4 | 0.711 | 18.8 |
| 1-D loop | `argmax` | compiled |  | 8.76 | 0.292 | 30.0 |
| 1-D loop | `min_max` | compiled |  | 12.2 | 0.306 | 39.8 |
| 1-D loop | `cumsum` | compiled |  | 9.75 | 0.526 | 18.5 |
| 1-D loop | `cumsum_like` | compiled |  | 11.5 | 0.857 | 13.4 |
| 1-D loop | `moving_average` | compiled |  | 16.4 | 0.941 | 17.4 |
| 1-D loop | `clip_inplace` | compiled |  | 10.5 | 0.873 | 12.0 |
| 1-D loop | `histogram` | compiled |  | 126 | 1.37 | 92.3 |
| 1-D loop | `count_above` | compiled |  | 13.9 | 0.591 | 23.6 |
| 1-D loop | `bisect` | compiled |  | 0.00978 | 0.003 | 3.3 |
| 1-D loop | `find_first` | compiled |  | 18.1 | 0.295 | 61.4 |
| 1-D loop | `reversed_dot` | compiled |  | 10.2 | 0.599 | 17.0 |
| 2-D | `sum2d` | compiled |  | 13.6 | 0.397 | 34.3 |
| 2-D | `sum2d_unpack` | compiled |  | 12.4 | 0.29 | 42.8 |
| 2-D | `matmul` | compiled |  | 413 | 9.03 | 45.7 |
| 2-D | `row_sums` | compiled |  | 8.52 | 0.584 | 14.6 |
| 2-D | `row_iter` | compiled |  | 2.6 | 0.252 | 10.3 |
| 2-D | `heat` | compiled |  | 1.02e+03 | 27.4 | 37.2 |
| 2-D | `life` | compiled |  | 338 | 11.2 | 30.2 |
| 2-D | `pairwise` | compiled |  | 154 | 3.2 | 48.1 |
| 2-D | `gauss` | compiled |  | 81.9 | 2.66 | 30.8 |
| 2-D | `trace_flat` | compiled |  | 3.01 | 0.143 | 21.1 |
| 2-D | `index_chain` | compiled |  | 12.8 | 0.384 | 33.4 |
| slices | `window_max` | compiled |  | 162 | 22.8 | 7.1 |
| slices | `window_sum` | compiled |  | 46.3 | 20.2 | 2.3 |
| slices | `smooth` | compiled |  | 3.94 | 2.39 | 1.6 |
| slices | `normalize_rows` | compiled |  | 1.06 | 0.519 | 2.0 |
| slices | `column_means` | compiled |  | 0.693 | 0.149 | 4.7 |
| slices | `insertion_sort` | compiled |  | 8.99 | 0.318 | 28.2 |
| scalar | `collatz` | compiled |  | 5.63 | 1.82 | 3.1 |
| scalar | `primes` | compiled |  | 724 | 11 | 65.6 |
| scalar | `leibniz` | compiled |  | 0.88 | 0.467 | 1.9 |
| scalar | `julia` | compiled |  | 26.9 | 1.19 | 22.6 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 16.2 | 16.6 | 1.0 |
| scalar | `simpson` | compiled |  | 17.4 | 11.5 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.35 | 0.903 | 9.2 |
| scalar | `gcd_sum` | compiled |  | 0.437 | 0.419 | 1.0 |
| scalar | `lorenz` | compiled |  | 59.5 | 1.66 | 35.8 |
| scalar | `lcg` | compiled |  | 0.507 | 0.0241 | 21.0 |
| calls | `trapezoid` | compiled |  | 12.9 | 8.39 | 1.5 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.325 | 0.327 | 1.0 |
| calls | `fib` | compiled |  | 0.0934 | 0.0508 | 1.8 |
| calls | `rmse` | compiled |  | 0.193 | 0.0994 | 1.9 |
| calls | `gaussian` | compiled |  | 0.377 | 0.246 | 1.5 |
| calls | `power_iteration` | compiled |  | 16.5 | 16.4 | 1.0 |
| calls | `where_mask` | compiled |  | 0.79 | 0.384 | 2.1 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.0248 | 0.0254 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0426 | 0.0425 | 1.0 |
| calls | `default_argument` | compiled |  | 10.3 | 2.84 | 3.6 |
| calls | `random_walk` | compiled |  | 62.8 | 5.53 | 11.3 |
| calls | `total_f32` | compiled |  | 31.7 | 0.407 | 78.0 |
| calls | `total_i32` | compiled |  | 86.8 | 0.362 | 240.1 |
| calls | `checked` | compiled |  | 0.446 | 0.0238 | 18.8 |
| wide ints | `fnv` | compiled |  | 0.277 | 0.279 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.204 | 0.207 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0142 | 0.0146 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.17 | 0.541 | 2.2 |
| wide ints | `rolling_hash` | compiled |  | 1.65 | 0.773 | 2.1 |

63 functions: 59 compiled, 0 rolled back, 4 refused. 0 different results.
