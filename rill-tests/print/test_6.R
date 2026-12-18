# Printing and formatting regressions from audit B134.

#-- named-complex-line-end
print(c(b = 1i, a = 2))
print(c(a = 1, b = 2))
print(c(a = 1i, verylong = 2i))
print(c(a = 1i, b = NA))
options(width = 10)
print(c(a = 1i, b = 2i, c = 3i))

#-- decimal-carry-print
print(99995, digits = 4)
print(-99995, digits = 4)
print(99995, digits = 4, width = 80)

#-- decimal-carry-format
options(digits = 2)
format(c(9.99, 0.12))
format(c(-9.99, 0.12))
format(c(99.9, 1.2))
format(c(9.99, 0.12), trim = TRUE)

#-- format-session-options
options(digits = 1)
format(1.2)
options(scipen = -9)
format(1)

#-- format-width-limit
nchar(format(1, width = 998))
nchar(format(1, width = 999))
nchar(format(1, width = 1000))

#-- format-matrix
x <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d")))
format(x)[2, 1]
formatC(x)[2, 1]
format(x)
formatC(x)

#-- alternate-general-carry
sprintf("%#.2g", c(99.4, 99.5, -99.5, 999.5, 9.95))
sprintf("%#10.2G", 99.5)
formatC(99.5, digits = 2, format = "g", flag = "#", width = 1)

#-- format-trim-coercion
format(c(1, -1), trim = 1)
format(c(1, -1), trim = 0)
format(c(1, -1), trim = "TRUE")

#-- format-trim-missing
format(c(1, -1), trim = NA)

#-- print-max
print(1:3, max = 1)
print(1:3, max = 2)
print(1:3, max = 0)
print(1:3, max = 3)
options(max.print = 1)
c(1, 10, 100)

#-- print-width
print(1:4, width = 10)
print(1:4)

#-- print-invalid-width
print(1, width = 9)

#-- option-width
options(width = 10)
1:4

#-- scipen-missing
options(scipen = NA)
1

#-- scipen-bounds
options(scipen = -10)
1

#-- format-controls
format(1, scientific = TRUE)
format(pi, digits = 2)
format(1e5, scientific = FALSE)

#-- number-decoration
prettyNum(1234, big.mark = ",")
format(1234, big.mark = ",")
formatC(1234, big.mark = ",")
format(c(1234, 12), big.mark = ",")
formatC(c(1234, 12), big.mark = ",", width = 6)

#-- format-complex
format(c(1i, 10i))
format(1i)

#-- format-character-controls
format(1, nsmall = "2")
formatC(1, width = "2")

#-- formatc-conversions
formatC(1, format = "d")
formatC(1e-5, format = "fg")
formatC(c(0, 9.999, 12345.67, 0.000012345), format = "fg", digits = 3, flag = "#")

#-- formatc-left-zero
formatC(1, width = -2, flag = "0")
formatC(c(-2, NA), width = -4, flag = "0")

#-- formatc-empty
formatC(numeric(0), format = "z")

#-- print-list-matrix
list(matrix(1))

#-- sprintf-malformed
sprintf("%")

#-- sprintf-argument-selection
sprintf("*")
sprintf("%*d", 2L, 1L)
sprintf("%1$d", 1L)
sprintf("%2$*1$d", -4L, 1L)
sprintf("%.*f", 2L, 1)

#-- sprintf-hexadecimal
sprintf("%a", 1)
sprintf("%#A", c(0, 1.5, 2^-1074))
sprintf("%020.2a", c(1.999, Inf))

#-- sprintf-byte-boundary
nchar(sprintf("%8192s", ""))
nchar(sprintf("%4097s%4097s", "", ""))

#-- sprintf-byte-width
sprintf("%8193s", "")

#-- sprintf-byte-format
sprintf(paste0(rep("x", 8193), collapse = ""))

#-- sprintf-unused
sprintf("x", 1)

#-- sprintf-null
sprintf("%s", NULL)

#-- print-invalid-digits-overflow
print(1, digits = Inf)
