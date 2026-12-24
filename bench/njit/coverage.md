# What @njit compiles

Made by `node dist/src/cli.js bench/njit/coverage.py` on Linux, 16 vCPUs, Intel(R) Xeon(R) CPU @ 2.80GHz, Node v24.21.0. The shortest of many calls.

| group | function | outcome | reason | unmarked, ms | marked, ms | times faster |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 1-D loop | `total` | compiled |  | 6.32 | 0.303 | 20.9 |
| 1-D loop | `total_direct` | compiled |  | 4.4 | 0.298 | 14.8 |
| 1-D loop | `total_enumerate` | refused | for target | 6.51 | 6.52 | 1.0 |
| 1-D loop | `dot_zip` | refused | for target | 8.48 | 8.51 | 1.0 |
| 1-D loop | `dot` | compiled |  | 11.2 | 0.716 | 15.7 |
| 1-D loop | `variance` | compiled |  | 16.1 | 0.946 | 17.0 |
| 1-D loop | `argmax` | compiled |  | 10.4 | 0.402 | 25.8 |
| 1-D loop | `min_max` | compiled |  | 15.5 | 0.378 | 41.0 |
| 1-D loop | `cumsum` | compiled |  | 12.2 | 0.568 | 21.5 |
| 1-D loop | `cumsum_like` | refused | calling unknown | 13.6 | 13.7 | 1.0 |
| 1-D loop | `moving_average` | compiled |  | 18.6 | 1.12 | 16.6 |
| 1-D loop | `clip_inplace` | compiled |  | 12 | 1.17 | 10.3 |
| 1-D loop | `histogram` | compiled |  | 146 | 2.09 | 69.9 |
| 1-D loop | `count_above` | compiled |  | 16.2 | 0.74 | 21.9 |
| 1-D loop | `bisect` | compiled |  | 0.0137 | 0.00422 | 3.3 |
| 1-D loop | `find_first` | compiled |  | 21.3 | 0.406 | 52.4 |
| 1-D loop | `reversed_dot` | compiled |  | 12.5 | 0.816 | 15.3 |
| 2-D | `sum2d` | compiled |  | 16.3 | 0.553 | 29.5 |
| 2-D | `sum2d_unpack` | compiled |  | 15.6 | 0.529 | 29.4 |
| 2-D | `matmul` | compiled |  | 474 | 13.3 | 35.8 |
| 2-D | `row_sums` | compiled |  | 10.5 | 0.873 | 12.1 |
| 2-D | `row_iter` | compiled |  | 3.79 | 0.331 | 11.4 |
| 2-D | `heat` | compiled |  | 1.16e+03 | 38.1 | 30.3 |
| 2-D | `life` | refused | len of a tuple | 378 | 377 | 1.0 |
| 2-D | `pairwise` | compiled |  | 169 | 4.15 | 40.8 |
| 2-D | `gauss` | compiled |  | 109 | 4.03 | 27.1 |
| 2-D | `trace_flat` | refused | an indirect call | 3.87 | 3.88 | 1.0 |
| 2-D | `index_chain` | compiled |  | 14.6 | 0.546 | 26.7 |
| slices | `window_max` | refused | calling unknown | 181 | 183 | 1.0 |
| slices | `window_sum` | compiled |  | 48.4 | 20.8 | 2.3 |
| slices | `smooth` | refused | the expression Slice | 4.47 | 4.46 | 1.0 |
| slices | `normalize_rows` | refused | the expression Slice | 1.24 | 1.25 | 1.0 |
| slices | `column_means` | compiled |  | 0.826 | 0.167 | 4.9 |
| slices | `insertion_sort` | compiled |  | 10.4 | 0.475 | 21.9 |
| scalar | `collatz` | compiled |  | 6.53 | 1.78 | 3.7 |
| scalar | `primes` | compiled |  | 746 | 16.1 | 46.3 |
| scalar | `leibniz` | compiled |  | 1.08 | 0.552 | 2.0 |
| scalar | `julia` | compiled |  | 30.6 | 1.32 | 23.2 |
| scalar | `mandel_complex` | refused | its arguments | 22.2 | 22.3 | 1.0 |
| scalar | `simpson` | compiled |  | 19.6 | 13.1 | 1.5 |
| scalar | `black_scholes` | compiled |  | 9.41 | 1.22 | 7.7 |
| scalar | `gcd_sum` | compiled |  | 0.562 | 0.532 | 1.1 |
| scalar | `lorenz` | compiled |  | 57.6 | 1.22 | 47.2 |
| scalar | `lcg` | compiled |  | 0.599 | 0.0184 | 32.6 |
| calls | `trapezoid` | compiled |  | 14.7 | 9.71 | 1.5 |
| calls | `calls_unmarked` | refused | calling unknown | 0.428 | 0.43 | 1.0 |
| calls | `fib` | compiled |  | 0.108 | 0.0567 | 1.9 |
| calls | `rmse` | refused | ** of a arr | 0.253 | 0.256 | 1.0 |
| calls | `gaussian` | refused | ** of a arr | 0.491 | 0.496 | 1.0 |
| calls | `power_iteration` | refused | operator @ | 18.8 | 18.7 | 1.0 |
| calls | `where_mask` | refused | calling unknown | 0.938 | 0.941 | 1.0 |
| calls | `list_append` | refused | the expression List | 0.0331 | 0.0332 | 1.0 |
| calls | `comprehension` | refused | the expression Comp | 0.0614 | 0.0617 | 1.0 |
| calls | `default_argument` | refused | its arguments | 10.9 | 10.9 | 1.0 |
| calls | `random_walk` | refused | calling unknown | 71.5 | 70.9 | 1.0 |
| calls | `total_f32` | refused | its arguments | 39.1 | 39.8 | 1.0 |
| calls | `total_i32` | refused | its arguments | 100 | 102 | 1.0 |
| calls | `checked` | refused | statement Assert | 0.667 | 0.668 | 1.0 |
| wide ints | `fnv` | compiled |  | 0.41 | 0.413 | 1.0 |
| wide ints | `lcg64` | compiled |  | 0.331 | 0.333 | 1.0 |
| wide ints | `fibonacci` | compiled |  | 0.0199 | 0.0205 | 1.0 |
| wide ints | `sum_of_cubes` | compiled |  | 1.58 | 0.704 | 2.2 |
| wide ints | `rolling_hash` | compiled |  | 1.82 | 1.09 | 1.7 |

63 functions: 42 compiled, 0 rolled back, 21 refused. 0 different results.
