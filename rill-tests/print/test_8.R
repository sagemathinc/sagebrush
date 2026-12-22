# Additional printing review boundaries, pinned to the canonical R oracle.
#-- sprintf-long-string-with-literals
x <- paste0(rep("x", 8193), collapse = "")
nchar(sprintf("a%s", x))
nchar(sprintf("%sZ", x))
nchar(sprintf("[%1$s]", x))
nchar(sprintf("%s%s", x, x))
#-- sprintf-decorated-string-limit
sprintf("%8193s", "")
#-- sprintf-negative-precision-nonfinite
sprintf("%.*f", -1L, c(Inf, -Inf, NaN, NA_real_))
sprintf("[%+8.*e]", -2L, c(Inf, -Inf, NaN, NA_real_))
#-- sprintf-negative-precision-still-literal
sprintf("%.*f", -1L, c(1.25, 2.5))
sprintf("%.*d", -1L, NA_integer_)
sprintf("%.*s", -1L, NA_character_)
#-- print-right-missing
print(1:3, right = NA)
#-- print-right-empty
print(1:3, right = logical())
#-- print-right-null
print(1:3, right = NULL)
#-- print-right-invalid-string
print(1:3, right = "bad")
#-- print-right-valid-coercions
print(1:3, right = FALSE)
print(1:3, right = "TRUE")
print(1:3, right = c(TRUE, FALSE))
#-- formatC-negative-carry
formatC(c(-9999, -999.9, -99.99), format = "fg", digits = 3)
formatC(c(-9999, -999.9, -99.99), format = "fg", digits = 3, flag = "+")
#-- formatC-negative-noncarry
formatC(c(-9.999, -.9999, -.09999, -12345.67), format = "fg", digits = 3)
#-- complex-format-component-width
nchar(format(1+2i, width = 1000))
nchar(format(c(1+2i, NA_complex_), width = 499))
nchar(format(c(1+2i, NA_complex_), width = 500))
nchar(format(c(1+2i, NA_complex_), width = 1001))
#-- complex-format-small-width
format(c(1+2i, 10-20i, NA_complex_), width = 5)
nchar(format(NA_complex_, width = 0))
nchar(format(NA_complex_, width = 1))
nchar(format(NA_complex_, width = 499))
#-- complex-format-attributes
x <- c(a = 1+2i, b = NA_complex_)
names(format(x, width = 5))
dim(format(matrix(c(1+2i, NA_complex_), 1), width = 5))
