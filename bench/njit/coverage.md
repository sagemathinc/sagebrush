# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 4.96 | 0.214 | 23.2 |
| 1-D loop | `total_direct` | compiled |  | 3.26 | 0.213 | 15.3 |
| 1-D loop | `total_enumerate` | refused | for target | 4.85 | 4.86 | 1.0 |
| 1-D loop | `dot_zip` | refused | for target | 6.56 | 6.58 | 1.0 |
| 1-D loop | `dot` | compiled |  | 9.4 | 0.44 | 21.4 |
| 1-D loop | `variance` | compiled |  | 13.3 | 0.475 | 27.9 |
| 1-D loop | `argmax` | compiled |  | 8.97 | 0.284 | 31.6 |
| 1-D loop | `min_max` | compiled |  | 12.5 | 0.227 | 55.4 |
| 1-D loop | `cumsum` | compiled |  | 9.8 | 0.502 | 19.5 |
| 1-D loop | `cumsum_like` | refused | calling unknown | 11.6 | 11.6 | 1.0 |
| 1-D loop | `moving_average` | compiled |  | 16.1 | 0.728 | 22.1 |
| 1-D loop | `clip_inplace` | compiled |  | 10.5 | 0.843 | 12.5 |
| 1-D loop | `histogram` | compiled |  | 120 | 1.4 | 85.2 |
| 1-D loop | `count_above` | compiled |  | 14.1 | 0.593 | 23.7 |
| 1-D loop | `bisect` | compiled |  | 0.0103 | 0.00592 | 1.7 |
| 1-D loop | `find_first` | compiled |  | 17.7 | 0.292 | 60.5 |
| 1-D loop | `reversed_dot` | compiled |  | 9.98 | 0.568 | 17.6 |
| 2-D | `sum2d` | compiled |  | 12.5 | 0.344 | 36.4 |
| 2-D | `sum2d_unpack` | compiled |  | 12.5 | 0.357 | 34.9 |
| 2-D | `matmul` | compiled |  | 406 | 8.87 | 45.8 |
| 2-D | `row_sums` | compiled |  | 8.47 | 0.619 | 13.7 |
| 2-D | `row_iter` | compiled |  | 2.69 | 0.247 | 10.9 |
| 2-D | `heat` | compiled |  | 1.02e+03 | 26.9 | 38.1 |
| 2-D | `life` | refused | len of a tuple | 325 | 324 | 1.0 |
| 2-D | `pairwise` | compiled |  | 149 | 3.18 | 47.0 |
| 2-D | `gauss` | compiled |  | 76.6 | 2.46 | 31.1 |
| 2-D | `trace_flat` | refused | an indirect call | 2.9 | 2.88 | 1.0 |
| 2-D | `index_chain` | compiled |  | 12.4 | 0.295 | 42.2 |
| slices | `window_max` | refused | calling unknown | 146 | 146 | 1.0 |
| slices | `window_sum` | refused | an indirect call | 41.2 | 41.4 | 1.0 |
| slices | `smooth` | refused | the expression Slice | 3.62 | 3.64 | 1.0 |
| slices | `normalize_rows` | refused | the expression Slice | 0.999 | 1 | 1.0 |
| slices | `column_means` | compiled |  | 0.676 | 0.149 | 4.5 |
| slices | `insertion_sort` | compiled |  | 9.01 | 0.302 | 29.9 |
| scalar | `collatz` | compiled |  | 5.76 | 1.81 | 3.2 |
| scalar | `primes` | compiled |  | 562 | 9.05 | 62.1 |
| scalar | `leibniz` | compiled |  | 0.884 | 0.471 | 1.9 |
| scalar | `julia` | compiled |  | 24.5 | 1.62 | 15.2 |
| scalar | `mandel_complex` | refused | its arguments | 16.7 | 16.5 | 1.0 |
| scalar | `simpson` | compiled |  | 17.3 | 11.2 | 1.5 |
| scalar | `black_scholes` | compiled |  | 8.21 | 0.994 | 8.3 |
| scalar | `gcd_sum` | compiled |  | 0.44 | 0.399 | 1.1 |
| scalar | `lorenz` | compiled |  | 52.3 | 0.832 | 62.9 |
| scalar | `lcg` | compiled |  | 0.482 | 0.0172 | 28.1 |
| calls | `trapezoid` | compiled |  | 22.5 | 8.43 | 2.7 |
| calls | `calls_unmarked` | refused | calling unknown | 0.325 | 0.326 | 1.0 |
| calls | `fib` | compiled |  | 0.0935 | 0.0455 | 2.1 |
| calls | `rmse` | refused | ** of a arr | 0.177 | 0.18 | 1.0 |
| calls | `gaussian` | refused | ** of a arr | 0.362 | 0.37 | 1.0 |
| calls | `power_iteration` | refused | operator @ | 16.1 | 16.2 | 1.0 |
| calls | `where_mask` | refused | an indirect call | 0.768 | 0.779 | 1.0 |
| calls | `list_append` | refused | the expression List | 0.0246 | 0.0252 | 1.0 |
| calls | `comprehension` | refused | the expression Comp | 0.0418 | 0.042 | 1.0 |
| calls | `default_argument` | refused | its arguments | 10.1 | 10.1 | 1.0 |
| calls | `random_walk` | refused | calling unknown | 69.7 | 69.7 | 1.0 |
| calls | `total_f32` | refused | its arguments | 32.6 | 32.9 | 1.0 |
| calls | `total_i32` | refused | its arguments | 80.4 | 79.7 | 1.0 |
| calls | `checked` | refused | statement Assert | 0.431 | 0.435 | 1.0 |
| wide ints | `fnv` | compiled |  | 0.279 | 0.28 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.211 | 0.212 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0148 | 0.0151 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.19 | 0.555 | 2.1 |
| wide ints | `rolling_hash` | compiled |  | 1.52 | 0.78 | 2.0 |

63 functions: 41 compiled, 0 rolled back, 22 refused. 0 different results.
