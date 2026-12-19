# Rill corpus: gamma, factorial, choose and zapsmall (plan80 family 2) on ordinary values: names and dim kept, NaNs warned, choose's non-integer k rounded with a warning.  Each case runs in a fresh R session.
#-- gamma-basic
gamma(5); gamma(1:6); gamma(c(a = 0.5, b = 5)); gamma(-1.5); gamma(TRUE)
#-- gamma-poles
gamma(0); gamma(-2); gamma(c(1, -1, NA))
#-- gamma-large
gamma(171); gamma(172); gamma(Inf); gamma(-171.5)
#-- factorial-basic
factorial(5); factorial(0:10); factorial(c(a = 3, b = 4)); factorial(2.5)
#-- factorial-large-negative
factorial(170); factorial(171); factorial(-1)
#-- factorial-string
factorial("a")
#-- choose-basic
choose(5, 2); choose(5, 0:6); choose(50, 25); choose(10, -1)
#-- choose-negative-fractional-n
choose(-5, 3); choose(4.5, 2); choose(0.5, 3); choose(-3, 40)
#-- choose-k-rounded
choose(5, 2.5); choose(5, c(1.5, 2.5, 3.7))
#-- choose-attrs-recycling
choose(c(a = 5, b = 6), 2); choose(5, c(x = 1, y = 2)); choose(1:3, 1:2); choose(matrix(1:4, 2), 2); choose(5, numeric(0))
#-- choose-large
choose(100, 50); choose(1000, 500); choose(60, 30); choose(Inf, 2); choose(Inf, 40); choose(5, Inf)
#-- choose-na
choose(NA, 2); choose(5, NA); choose(NaN, 2)
#-- zapsmall-basic
zapsmall(c(1, 1e-20)); zapsmall(c(1.5, 2.000000001, 1e-9)); zapsmall(c(a = 1, b = 1e-20)); zapsmall(c(-1e-20, -2))
#-- zapsmall-na-int-matrix
zapsmall(c(NA, 1, 1e-17)); zapsmall(1:3); zapsmall(matrix(c(1, 1e-12, 3, 4), 2)); zapsmall(c(0, 0))
#-- zapsmall-digits
zapsmall(c(1, 1e-5), digits = 3); zapsmall(c(123456789, 0.1)); options(digits = 4); zapsmall(c(1, 0.00001234, 3.14159))
#-- zapsmall-edges
zapsmall(c(Inf, 1)); zapsmall(c(NaN, 1, 1e-20)); zapsmall(numeric(0)); typeof(zapsmall(c(NA, NA)))
#-- zapsmall-string
zapsmall("a")
#-- zapsmall-digits-unrounded
zapsmall(c(2, 1e-7)); zapsmall(c(2, 0.12), digits = 2); zapsmall(c(99, 0.001))
#-- choose-overflow-near-integer
choose(1e200, 2); choose(-1e110, 3); choose(1100.5, 1100); choose(1100.5, 1101); choose(30.00000001, 15); choose(1e-10, 1); choose(5 + 1e-10, 1); choose(5 + 1e-10, 4)
#-- gamma-overflow-boundary
gamma(171.62); factorial(170.62); gamma(171.6144788718229); factorial(NULL)
