# Backlog #17230 (found reviewing #17204): formatC()'s grouping with the space flag, a backslash big.mark, a negative
# width with the 0 flag and format "d" of doubles outside the integer range; "fg" controls, unchanged (R 4.5.3).
#-- fmtc-17230-grouping-space
cat(sprintf("[%s]", formatC(c(1234567890L, 12345L, -12345L, 5L), digits = 0L, flag = " ", big.mark = ",")), "\n")
cat(sprintf("[%s]", formatC(c(12345L, 5L), flag = " ", big.mark = ",")), sprintf("[%s]", formatC(12345L, flag = "+", big.mark = ",")), sprintf("[%s]", formatC(12345.5, flag = " ", big.mark = ",", format = "f", digits = 1)), "\n")
cat(sprintf("[%s]", formatC(12345L, width = 10, big.mark = ",")), sprintf("[%s]", formatC(12345L, width = 10, flag = " ", big.mark = ",")), sprintf("[%s]", formatC(-5L, flag = " ", big.mark = ",")), "\n")
#-- fmtc-17230-backslash-mark
cat(sprintf("[%s]", formatC(c(12345L, 123L), digits = 0L, big.mark = "\\")), sprintf("[%s]", formatC(1234567L, big.mark = "\\")), sprintf("[%s]", formatC(12345.25, big.mark = "\\", format = "f")), "\n")
print(prettyNum(12345, big.mark = "\\")); print(format(12345, big.mark = "\\")); print(prettyNum(c(123, 12345678), big.mark = "\\"))
print(formatC(c(123L, 12345678L), big.mark = "\\", width = 10)); print(formatC(12345L, big.mark = "\\", flag = " "))
#-- fmtc-17230-negative-width-zero
cat(sprintf("[%s]", formatC(5L, digits = 0L, width = -8, flag = "0")), sprintf("[%s]", formatC(-5L, width = -8, flag = "0")), sprintf("[%s]", formatC(5L, width = 8, flag = "0")), sprintf("[%s]", formatC(c(5L, NA), width = -6, flag = "0")), sprintf("[%s]", formatC(5L, width = -3, flag = "0+")), "\n")
cat(sprintf("[%s]", formatC(5, width = -8, flag = "0", format = "f", digits = 1)), sprintf("[%s]", formatC(5, width = -8, flag = "0", format = "f", digits = 2)), sprintf("[%s]", formatC(5, width = -8, flag = "0", format = "e", digits = 1)), sprintf("[%s]", formatC(5, width = -8, flag = "0")), "\n")
#-- fmtc-17230-d-of-nonfinite
r <- formatC(Inf, digits = 0L, format = "d"); print(r)
print(formatC(c(-Inf, NaN, NA, 2), format = "d")); print(formatC(c(Inf, 1), format = "d", width = 5))
print(formatC(NaN, format = "d")); print(formatC(c(NaN, 1), format = "d", width = 4))
print(formatC(c(1234567890, 12345678901), format = "d")); print(formatC(c(1234567890, 2147483648), format = "d", big.mark = ","))
print(formatC(c(2.5, -2.5, 3.5, 2.7, -2.7), format = "d")); print(formatC(2147483647.6, format = "d")); print(formatC(-2147483648, format = "d"))
#-- fmtc-17230-fg-zero-controls
cat(sprintf("[%s]", formatC(c(1e-4, 0.0004, 0.004, 0.4, 0, 3), digits = 0L, format = "fg")), sprintf("[%s]", formatC(1e-7, digits = 1L, format = "fg")), sprintf("[%s]", formatC(c(0.4, 3), digits = 0L, format = "fg", width = 6)), "\n")
print(formatC(c(9.9e-5, -9.9e-5, 9.5e-5, 9.6e-5), format = "fg", digits = 0)); print(formatC(1e-5, format = "fg", digits = -0.5))
