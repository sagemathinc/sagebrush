# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 5 | 0.212 | 23.7 |
| 1-D loop | `total_direct` | compiled |  | 3.12 | 0.21 | 14.9 |
| 1-D loop | `total_enumerate` | compiled |  | 4.98 | 0.221 | 22.6 |
| 1-D loop | `dot_zip` | compiled |  | 6.34 | 0.397 | 16.0 |
| 1-D loop | `dot` | compiled |  | 9.08 | 0.394 | 23.0 |
| 1-D loop | `variance` | compiled |  | 13.1 | 0.666 | 19.7 |
| 1-D loop | `argmax` | compiled |  | 8.68 | 0.28 | 31.0 |
| 1-D loop | `min_max` | compiled |  | 13 | 0.24 | 54.2 |
| 1-D loop | `cumsum` | compiled |  | 9.6 | 0.506 | 19.0 |
| 1-D loop | `cumsum_like` | compiled |  | 10.8 | 0.728 | 14.9 |
| 1-D loop | `moving_average` | compiled |  | 15.4 | 0.931 | 16.6 |
| 1-D loop | `clip_inplace` | compiled |  | 10.3 | 0.858 | 12.0 |
| 1-D loop | `histogram` | compiled |  | 120 | 1.42 | 84.1 |
| 1-D loop | `count_above` | compiled |  | 13.8 | 0.594 | 23.2 |
| 1-D loop | `bisect` | compiled |  | 0.01 | 0.00273 | 3.7 |
| 1-D loop | `find_first` | compiled |  | 17.9 | 0.287 | 62.5 |
| 1-D loop | `reversed_dot` | compiled |  | 10.2 | 0.576 | 17.7 |
| 2-D | `sum2d` | compiled |  | 13.7 | 0.37 | 37.1 |
| 2-D | `sum2d_unpack` | compiled |  | 14.4 | 0.367 | 39.3 |
| 2-D | `matmul` | compiled |  | 422 | 8.99 | 47.0 |
| 2-D | `row_sums` | compiled |  | 8.52 | 0.618 | 13.8 |
| 2-D | `row_iter` | compiled |  | 2.51 | 0.244 | 10.3 |
| 2-D | `heat` | compiled |  | 1.04e+03 | 27.1 | 38.2 |
| 2-D | `life` | compiled |  | 334 | 9.7 | 34.4 |
| 2-D | `pairwise` | compiled |  | 150 | 2.99 | 50.1 |
| 2-D | `gauss` | compiled |  | 79.3 | 2.57 | 30.8 |
| 2-D | `trace_flat` | compiled |  | 2.85 | 0.142 | 20.1 |
| 2-D | `index_chain` | compiled |  | 12.8 | 0.363 | 35.2 |
| slices | `window_max` | compiled |  | 141 | 23.3 | 6.0 |
| slices | `window_sum` | compiled |  | 43.2 | 20 | 2.2 |
| slices | `smooth` | compiled |  | 3.71 | 2.36 | 1.6 |
| slices | `normalize_rows` | compiled |  | 1.06 | 0.538 | 2.0 |
| slices | `column_means` | compiled |  | 0.587 | 0.157 | 3.7 |
| slices | `insertion_sort` | compiled |  | 9.66 | 0.305 | 31.7 |
| scalar | `collatz` | compiled |  | 5.76 | 1.62 | 3.5 |
| scalar | `primes` | compiled |  | 583 | 8.19 | 71.2 |
| scalar | `leibniz` | compiled |  | 0.944 | 0.468 | 2.0 |
| scalar | `julia` | compiled |  | 24.5 | 2.6 | 9.4 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 16.5 | 16.4 | 1.0 |
| scalar | `simpson` | compiled |  | 17.4 | 11.4 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.2 | 0.955 | 8.6 |
| scalar | `gcd_sum` | compiled |  | 0.397 | 0.373 | 1.1 |
| scalar | `lorenz` | compiled |  | 55.3 | 1.1 | 50.2 |
| scalar | `lcg` | compiled |  | 0.455 | 0.0173 | 26.3 |
| calls | `trapezoid` | compiled |  | 13 | 8.38 | 1.5 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.366 | 0.372 | 1.0 |
| calls | `fib` | compiled |  | 0.0926 | 0.0508 | 1.8 |
| calls | `rmse` | compiled |  | 0.19 | 0.121 | 1.6 |
| calls | `gaussian` | compiled |  | 0.365 | 0.233 | 1.6 |
| calls | `power_iteration` | compiled |  | 16.2 | 16 | 1.0 |
| calls | `where_mask` | compiled |  | 0.744 | 0.385 | 1.9 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.0247 | 0.0247 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0419 | 0.0434 | 1.0 |
| calls | `default_argument` | compiled |  | 8.6 | 0.941 | 9.1 |
| calls | `random_walk` | compiled |  | 61.8 | 5.51 | 11.2 |
| calls | `total_f32` | refused | a is a 1-D array of float32, which is not supported | 35 | 34.9 | 1.0 |
| calls | `total_i32` | refused | a is a 1-D array of int32, which is not supported | 83.7 | 83.9 | 1.0 |
| calls | `checked` | compiled |  | 0.427 | 0.0237 | 18.0 |
| wide ints | `fnv` | compiled |  | 0.305 | 0.308 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.248 | 0.25 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0146 | 0.0152 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.37 | 0.558 | 2.4 |
| wide ints | `rolling_hash` | compiled |  | 1.59 | 0.85 | 1.9 |

63 functions: 57 compiled, 0 rolled back, 6 refused. 0 different results.
