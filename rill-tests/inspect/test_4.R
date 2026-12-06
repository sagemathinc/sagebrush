# str() of numbers in scientific notation (R 4.5.3): formatted together; trailing zeros kept; a value whose
# exponent is 0 written without it when it has decimals.
#-- str-sci-exponent-zero
str(c(2147483648, 1))
str(c(1.5e9, 1))
str(c(2.15e9, 1.25))
#-- str-sci-no-decimals
str(c(1e5, 2))
str(c(2e9, 1))
str(c(1e-10, 1))
#-- str-sci-decimals-kept
str(c(1e5, 2.5))
str(c(2.15e9, 0.001))
str(c(2.15e9, 100))
str(c(2.1e9, 10))
str(c(1.5e10, 2e10))
str(c(1.25e10, 1.5e10))
#-- str-sci-order-and-sign
str(c(1, 2.15e9))
str(c(1.5e10, -1))
str(c(-1.5e10, 1))
str(c(1.5e10, 0))
str(c(1.5e10, 0.5))
#-- str-sci-several
str(c(2.15e9, 1, 3))
str(c(1.5e10, 2e10, 1))
str(c(3e10, 1.5, 2))
str(c(1.25e-10, 1))
str(c(1.25e-10, 1.5))
#-- str-sci-rounding
str(c(1.5e10, 9.99))
str(c(1.5e10, 9.999))
str(c(2.15e9, 123456))
#-- str-sci-special
str(c(2.15e9, NA, 1))
str(c(2.15e9, Inf, 1))
#-- str-sci-or-fixed
str(c(123456, 1))
str(c(1234567, 1))
str(c(1e15, 1))
str(c(1.5e15, 2.5))
str(2147483648)
#-- str-sci-nested
str(list(a = c(2.15e9, 1)))
str(data.frame(x = c(2.15e9, 1)))
