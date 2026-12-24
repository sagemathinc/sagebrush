# big.mark with numbers next to half a unit of the last digit kept, that digit 22 places or more from the units:
# doubles beside the band where R's answers don't always follow the exact value, and doubles in it.
#-- mark-beside-the-half-unit-2-digits
nchar(format(c(9.949999999999998e27, 1.25), digits = 2, width = 30, scientific = FALSE, big.mark = ","))
nchar(format(c(9.950000000000003e27, 1.25), digits = 2, width = 30, scientific = FALSE, big.mark = ","))
#-- mark-beside-the-half-unit-5-digits
nchar(format(c(9.999949999999998e28, 1.25), digits = 5, width = 32, scientific = FALSE, big.mark = ","))
nchar(format(c(9.999950000000002e28, 1.25), digits = 5, width = 32, scientific = FALSE, big.mark = ","))
format(c(9.999949999999998e28, 9.999950000000002e28), digits = 5, big.mark = ",")
#-- mark-beside-the-half-unit-7-digits
nchar(format(9.999999499999998e31, scientific = FALSE, big.mark = ","))
nchar(format(9.999999500000003e31, scientific = FALSE, big.mark = ","))
#-- mark-beside-the-half-unit-small
format(c(9.994999999999997e-23, 1), digits = 3, big.mark = ",")
format(c(9.995000000000003e-23, 1), digits = 3, big.mark = ",")
#-- mark-half-unit-21-places
format(9.95e22, digits = 2, big.mark = ",")
format(9.99995e25, digits = 5, big.mark = ",")
#-- mark-half-unit-not-shown
nchar(format(9.95e27, digits = 2, width = 40, scientific = FALSE, big.mark = ","))
format(8.605e27, digits = 3, scientific = FALSE, big.mark = ",")
format(9.95e27, digits = 2, scientific = FALSE, trim = TRUE, big.mark = ",")
format(1.25e28, digits = 2, big.mark = ",")
#-- wide-field-prettynum-and-cat
options(scipen = 100)
paste0("[", prettyNum(9.9999999e29, big.mark = ","), "]")
paste0("[", prettyNum(9.9999994e29, big.mark = ","), "]")
cat(1, 9.9999999e29, 2, "\n")
cat(1, 9.9999994e29, 2, "\n")
#-- mark-half-unit-2-digits-refused
nchar(format(c(9.95e27, 1.25), digits = 2, width = 30, scientific = FALSE, big.mark = ","))
#-- mark-half-unit-5-digits-refused
nchar(format(c(9.99995e28, 1.25), digits = 5, width = 32, scientific = FALSE, big.mark = ","))
#-- mark-half-unit-7-digits-refused
nchar(format(9.9999995e31, scientific = FALSE, big.mark = ","))
#-- mark-half-unit-small-refused
format(9.995e-23, digits = 3, big.mark = ",")
#-- mark-half-unit-14-digits-refused
format(9.99999999999995e37, digits = 14, big.mark = ",")
#-- mark-half-unit-last-digit-0-refused
format(8.605e27, digits = 3, big.mark = ",")
#-- mark-half-unit-prettynum-refused
options(scipen = 100)
prettyNum(9.9999995e31, big.mark = ",")
