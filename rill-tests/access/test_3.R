# Rill corpus: options(scipen =) truncates to an integer and keeps it within -9..9999, warning when it clamps (#3374).
#-- scipen-below-range
s <- -99; options(scipen = s); print(123456)
#-- scipen-just-below-range
s <- -10; options(scipen = s); print(123456)
#-- scipen-truncates-into-range
options(scipen = -9.5); print(123456)
#-- scipen-truncates-negative
options(scipen = -1.5); print(123456)
#-- scipen-truncates-positive
options(scipen = 2.7); print(c(1e5, 1))
#-- scipen-top
options(scipen = 9999); print(1e20)
#-- scipen-above-range
options(scipen = 10000); print(1e20)
#-- scipen-above-range-double
s <- 1e5; options(scipen = s); print(1e20)
#-- scipen-int-max
options(scipen = 2147483647); print(1e20)
#-- scipen-na
options(scipen = NA); print(123456)
#-- scipen-na-integer
options(scipen = NA_integer_); print(123456)
#-- scipen-na-real
options(scipen = NA_real_); print(1e5)
#-- scipen-nan
options(scipen = NaN); print(1e5)
#-- scipen-integer-below
options(scipen = -99L); print(123456)
#-- scipen-logical
options(scipen = TRUE); print(1e5)
#-- scipen-out-of-range-big
options(scipen = 1e300)
#-- scipen-out-of-range-negative
options(scipen = -1e300)
#-- scipen-int-min
options(scipen = -2147483648)
#-- scipen-past-int-max
options(scipen = 2147483648)
#-- scipen-with-digits
s <- -99; d <- 3; options(scipen = s, digits = d); print(123456)
#-- scipen-clamped-then-valid
s <- -50; options(scipen = s); print(1); options(scipen = 0); print(1)
#-- scipen-length-two
options(scipen = c(1, 2))
#-- scipen-fraction-above-int-max
s <- 2147483647.5; options(scipen = s); print(1e20)
#-- scipen-fraction-below-negative-int-max
s <- -2147483647.5; options(scipen = s); print(1e20)
#-- scipen-fraction-just-above-int-max
s <- 2147483647.000001; options(scipen = s); print(1e20)
#-- scipen-fraction-near-int-max-negative
s <- -2147483647.9; options(scipen = s); print(1e20)
#-- scipen-negative-int-max
s <- -2147483647; options(scipen = s); print(1e20)
#-- scipen-rounds-to-two-to-31
s <- 2147483647.99999999; options(scipen = s)
#-- scipen-two-to-31-variable
s <- 2147483648; options(scipen = s)
#-- scipen-factor
options(scipen = factor("b")); print(1e5)
#-- scipen-null
options(scipen = NULL)
