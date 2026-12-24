# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 5.09 | 0.214 | 23.8 |
| 1-D loop | `total_direct` | compiled |  | 3.14 | 0.211 | 14.9 |
| 1-D loop | `total_enumerate` | compiled |  | 4.82 | 0.223 | 21.6 |
| 1-D loop | `dot_zip` | compiled |  | 6.53 | 0.391 | 16.7 |
| 1-D loop | `dot` | compiled |  | 9.46 | 0.416 | 22.7 |
| 1-D loop | `variance` | compiled |  | 13.3 | 0.691 | 19.3 |
| 1-D loop | `argmax` | compiled |  | 8.9 | 0.287 | 31.0 |
| 1-D loop | `min_max` | compiled |  | 12.5 | 0.226 | 55.6 |
| 1-D loop | `cumsum` | compiled |  | 9.81 | 0.412 | 23.8 |
| 1-D loop | `cumsum_like` | compiled |  | 11.5 | 0.816 | 14.1 |
| 1-D loop | `moving_average` | compiled |  | 16.3 | 0.946 | 17.3 |
| 1-D loop | `clip_inplace` | compiled |  | 10.5 | 0.873 | 12.0 |
| 1-D loop | `histogram` | compiled |  | 122 | 1.4 | 86.9 |
| 1-D loop | `count_above` | compiled |  | 14 | 0.603 | 23.2 |
| 1-D loop | `bisect` | compiled |  | 0.0101 | 0.00305 | 3.3 |
| 1-D loop | `find_first` | compiled |  | 18 | 0.31 | 58.0 |
| 1-D loop | `reversed_dot` | compiled |  | 10 | 0.59 | 17.0 |
| 2-D | `sum2d` | compiled |  | 12.4 | 0.365 | 34.1 |
| 2-D | `sum2d_unpack` | compiled |  | 12.8 | 0.367 | 34.9 |
| 2-D | `matmul` | compiled |  | 440 | 8.95 | 49.1 |
| 2-D | `row_sums` | compiled |  | 8.49 | 0.605 | 14.0 |
| 2-D | `row_iter` | compiled |  | 2.56 | 0.247 | 10.4 |
| 2-D | `heat` | compiled |  | 1.01e+03 | 27 | 37.2 |
| 2-D | `life` | compiled |  | 326 | 11.1 | 29.4 |
| 2-D | `pairwise` | compiled |  | 153 | 3.44 | 44.6 |
| 2-D | `gauss` | compiled |  | 79.2 | 2.57 | 30.8 |
| 2-D | `trace_flat` | compiled |  | 2.9 | 0.142 | 20.4 |
| 2-D | `index_chain` | compiled |  | 13.2 | 0.366 | 36.2 |
| slices | `window_max` | compiled |  | 148 | 22.2 | 6.7 |
| slices | `window_sum` | compiled |  | 41.5 | 18.1 | 2.3 |
| slices | `smooth` | compiled |  | 3.81 | 2.3 | 1.7 |
| slices | `normalize_rows` | compiled |  | 1.03 | 0.514 | 2.0 |
| slices | `column_means` | compiled |  | 0.67 | 0.149 | 4.5 |
| slices | `insertion_sort` | compiled |  | 8.93 | 0.315 | 28.4 |
| scalar | `collatz` | compiled |  | 5.74 | 1.82 | 3.2 |
| scalar | `primes` | compiled |  | 624 | 8.15 | 76.5 |
| scalar | `leibniz` | compiled |  | 0.878 | 0.467 | 1.9 |
| scalar | `julia` | compiled |  | 24.6 | 1.69 | 14.5 |
| scalar | `mandel_complex` | refused | c is of type complex, which is not supported | 16.8 | 16.9 | 1.0 |
| scalar | `simpson` | compiled |  | 17.4 | 11.4 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.16 | 0.982 | 8.3 |
| scalar | `gcd_sum` | compiled |  | 0.44 | 0.395 | 1.1 |
| scalar | `lorenz` | compiled |  | 53.2 | 0.887 | 60.0 |
| scalar | `lcg` | compiled |  | 0.475 | 0.0171 | 27.8 |
| calls | `trapezoid` | compiled |  | 12.9 | 8.61 | 1.5 |
| calls | `calls_unmarked` | refused | Line 518: it calls _plain, which is not marked with @njit | 0.328 | 0.327 | 1.0 |
| calls | `fib` | compiled |  | 0.0934 | 0.0507 | 1.8 |
| calls | `rmse` | compiled |  | 0.181 | 0.0961 | 1.9 |
| calls | `gaussian` | compiled |  | 0.367 | 0.236 | 1.6 |
| calls | `power_iteration` | compiled |  | 16.4 | 16 | 1.0 |
| calls | `where_mask` | compiled |  | 0.775 | 0.388 | 2.0 |
| calls | `list_append` | refused | Line 555: lists are not supported | 0.025 | 0.025 | 1.0 |
| calls | `comprehension` | refused | Line 564: it calls sum, which is not supported | 0.0415 | 0.0419 | 1.0 |
| calls | `default_argument` | compiled |  | 10.2 | 2.81 | 3.6 |
| calls | `random_walk` | compiled |  | 57.8 | 5.42 | 10.7 |
| calls | `total_f32` | refused | a is a 1-D array of float32, which is not supported | 34.8 | 34.9 | 1.0 |
| calls | `total_i32` | refused | a is a 1-D array of int32, which is not supported | 79.8 | 81.4 | 1.0 |
| calls | `checked` | compiled |  | 0.442 | 0.0239 | 18.5 |
| wide ints | `fnv` | compiled |  | 0.573 | 0.603 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.432 | 0.447 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0248 | 0.0266 | 0.9 |
| wide ints | `sum_of_cubes` | compiled |  | 2.35 | 1.18 | 2.0 |
| wide ints | `rolling_hash` | compiled |  | 1.53 | 0.802 | 1.9 |

63 functions: 57 compiled, 0 rolled back, 6 refused. 0 different results.
