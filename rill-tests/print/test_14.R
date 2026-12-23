# Rill corpus: formatC(format = "fg") of numbers that keep their number of digits when rounded, as R 4.5.3 prints them (formatc.py).
#-- fg-small-numbers
for (x in c(1e-10, 1e-6, 1.5e-5, 0.0001, 0.00012345, 0.05, -1e-6, -0.00012345)) { for (d in c(1, 2, 4, 8)) cat(sprintf("[%s]", formatC(x, format = "fg", digits = d, width = 14)), ""); for (fl in c("-", "0", "#", "+", " ", "-0", "+0")) cat(sprintf("[%s]", formatC(x, format = "fg", digits = 4, width = 14, flag = fl)), ""); cat("\n") }
cat(sprintf("[%s]", formatC(c(1e-6, 1, 0, NA), format = "fg", digits = 3, width = 8)), "\n")
#-- fg-powers-of-ten
for (k in c(-23:-20, -7:-1, 0:8, 15, 22, 23)) cat(k, formatC(10^k, format = "fg", digits = 1), formatC(-10^k, format = "fg", digits = 3), formatC(10^k, format = "fg", digits = 4, flag = "#"), "\n")
#-- fg-keeps-its-digits
formatC(1, format = "d"); formatC(1e-5, format = "fg")
formatC(c(0, 9.994, 12345.67, 0.000012345), format = "fg", digits = 3, flag = "#")
formatC(c(-9.994, -0.9994, -0.09994, -12345.67, -99.94), format = "fg", digits = 3)
for (d in 1:6) print(formatC(c(3.14159265, 0.0271828, 1234.5678, -42345.6789, 0.5), format = "fg", digits = d))
