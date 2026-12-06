# Control validation order and signed fg carry boundaries.
#-- print-digits-before-right
print(1:3, right = NA, digits = 0)
#-- print-digits-before-right-reversed
print(1:3, digits = 0, right = NA)
#-- print-quote-before-right
print(1:3, right = NA, quote = NA)
#-- print-max-before-width
print(1:3, width = 9, max = -1)
#-- print-right-before-width
print(1:3, width = 9, right = NA)
#-- print-quote-before-max
print(1:3, max = -1, quote = NA)
#-- formatC-small-negative-carry
formatC(-0.9999, format = "fg", digits = 1, width = 1)
formatC(-9.999, format = "fg", digits = 2, width = 1)
#-- formatC-carry-exponent-grid
for (d in 1:4) print(formatC(c(-.9999, -9.999, -99.99, -999.9, -9999), format = "fg", digits = d, width = 1))
#-- formatC-positive-small-carry
formatC(c(.9999, 9.999, 99.99), format = "fg", digits = 1, width = 1)
#-- sprintf-negative-precision-integer-coercion-na
sprintf("%.*d", -1L, -2147483648)
sprintf("%.*d", -1L, NA_integer_)
