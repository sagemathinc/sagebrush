#-- fuzz-14677-empty-named-list
mapply(c, character(0), logical(0))
Map(c, character(0), logical(0))
str(Filter(is.numeric, list(a = "x")))
#-- fuzz-14677-str-empty-named-list
str(list(a = list(), b = list(z = 1)[0]))
str(list(list(x = 1)[0]))
str(list()); str(Filter(is.numeric, list("x")))
mapply(c, logical(0)); mapply(c, c(a = 1)[0]); Map(c, list(a = 1)[0]); str(Filter(function(v) v > 5, c(a = 1, b = 2)))
#-- fuzz-14678-match-complex-na
match(c(1i, NA_complex_), NA)
NA_complex_ %in% NA
#-- fuzz-14678-match-complex-na-grid
print(match(NA_complex_, NA_real_)); print(match(NA_complex_, NA_integer_)); print(match(NA, NA_complex_)); print(match(NA_real_, NA_complex_))
print(match(complex(real = NA, imaginary = 1), NA)); print(match(complex(real = 1, imaginary = NA), NA_complex_)); print(match(complex(real = NaN, imaginary = 0), NA))
print(match(c(1i, 2, NA), c(NA, 2+0i))); print(match(NaN, NA_complex_)); print(match(complex(real = NaN, imaginary = 0), NaN))
print(c(1i, NA) %in% NA); print(match(c(1i, NA), c(NA, 1i))); print(c(1+0i, NA) %in% c(TRUE, NA))
print(unique(c(complex(real = NA, imaginary = 1), NA_complex_, complex(real = 1, imaginary = NA)))); print(duplicated(c(NA_complex_, complex(real = NA, imaginary = 2), NaN)))
#-- fuzz-14678-match-complex-na-one-incomparable
X <- c(NA_complex_, complex(real = NaN, imaginary = 0), complex(real = NA, imaginary = 1), complex(real = 1, imaginary = NA), 1i, complex(real = 0, imaginary = NaN))
T <- c(1i, X[4], X[3], X[2], NA_complex_, X[6])
for (inc in list(NA, NaN, NA_complex_, X[3], X[6], c(NA, 1i), c(1i, NaN))) print(match(X, T, incomparables = inc))
print(duplicated(c(X, X), incomparables = NA)); print(duplicated(c(X, X), incomparables = NaN)); print(unique(c(X, X), incomparables = X[4]))
print(match(NA_complex_, c(NaN, NA_complex_), incomparables = NA)); print(match(complex(real = NA, imaginary = 1), c(NaN, NA), incomparables = NaN))
