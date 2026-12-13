# Printing review regressions and nearby boundaries, recorded from R 4.5.3.
#-- print-right-numeric
print(1:3, right = FALSE)
#-- print-null-explicit-max
print(NULL, max = 1)
#-- character-format-width
nchar(format("a", width = 1000))
nchar(format(c("a", "bb"), width = 1001))
#-- numeric-format-width-still-capped
nchar(format(1, width = 1000))
nchar(format(TRUE, width = 1000))
#-- formatC-empty-matrix-drops-dim
dim(formatC(matrix(numeric(0), 0, 2)))
#-- sprintf-long-bare-string
nchar(sprintf("%s", paste0(rep("x", 8193), collapse = "")))
#-- sprintf-vector-usage
sprintf(c("%d", "literal"), 1:4)
sprintf(c("%d", "literal"), 1L, 2L)
sprintf(c("%d", "%2$d"), 1L, 2L)
#-- sprintf-first-conversion-error
sprintf(c("%f", "%"), "a")
#-- sprintf-numbered-mixed-conversions
sprintf("%1$d %1$f", 1L)
sprintf("%1$d %1$f %1$g", 2L)
#-- sprintf-negative-dynamic-precision
sprintf("%.*f", -1L, 1.25)
sprintf("[%8.*f]", -1L, 1.25)
sprintf("[%+.*e]", -2L, 1.25)
#-- sprintf-missing-format
sprintf(NA_character_, 1)
#-- formatC-fixed-significant-carry
formatC(9999, format = "fg", digits = 3)
formatC(c(9999, 999.9, 9.999, .9999), format = "fg", digits = 3)
formatC(c(9999, 12345.67), format = "fg", digits = 3, flag = "#")
#-- formatC-nan-integer
formatC(NaN, format = "d")
#-- format-missing-scientific-numeric
format(1, scientific = NA_real_)
format(1, scientific = NA_integer_)
format(1, scientific = NaN)
