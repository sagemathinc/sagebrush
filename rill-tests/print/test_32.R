# The fixed field's width when a value carries at `digits` significant digits (99999.5 at 4 digits is 1e+05).
#-- carry-units-widens
format(c(99999.5, 20.62), digits = 4)
#-- carry-below-half-does-not
format(c(99999.4, 20.62), digits = 4)
#-- carry-three-decimals
options(scipen = 100)
format(c(999.6, 0.083), digits = 1)
format(c(999.4, 0.083), digits = 1)
#-- carry-negative
format(c(-99999.5, 20.62), digits = 4)
format(c(-99999.4, 20.62), digits = 4)
#-- carry-vector-and-names
options(digits = 4)
c(99999.5, 20.62)
c(a = 99999.5, b = 20.62)
#-- carry-matrix-and-frame
options(digits = 4)
matrix(c(99999.5, 20.62, 3, 4), 2)
data.frame(a = c(99999.5, 20.62))
#-- carry-makes-it-scientific
format(c(99.7, 0.083), digits = 1)
format(c(99.4, 0.083), digits = 1)
#-- carry-in-a-summary
options(digits = 4)
summary(c(-99999.96, -9.7, 60, 3))
options(digits = 1)
format(summary(c(99.7, -99.5)))
#-- no-carry-at-the-units
options(scipen = 100)
format(c(10^27 - 10^18, 20.62), digits = 7)
