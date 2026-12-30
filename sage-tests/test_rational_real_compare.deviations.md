# test_rational_real_compare: recorded deviations from Sage 10.10

Every line of test_rational_real_compare.out is Sage 10.10's output. One case is left out of the file because Sagebrush answers it differently.

**A rational next to a subnormal number, against `CC`.** With `m = 1/2^1022` and `s = 1/2^1074`, Sage gives `(False, False, True, True)` for `(a == z, z == a, a != z, z != a)` with `a = m - s/2` and `z = CC(m)`, and Sagebrush gives `(True, True, False, False)`. An element of Sagebrush's `CC` is two doubles, and below `2^-1022` a double keeps fewer than 53 bits, so `CC(m - s/2)` and `CC(m)` are one number there; in Sage they are two. A rational is compared after the same conversion, so that `q == CC(q)` is True for every rational `q` that `CC` can hold, as in Sage. The same comparisons with `RR` and `RealField(100)` follow Sage and are in the file.
