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
#-- fg-near-a-power
for (k in c(-7, 0, 2, 5)) for (d in 13:16) for (fl in c("", "#")) cat(formatC(10^k * (1 - 4e-12), format = "fg", digits = d, flag = fl), formatC(-10^k * (1 + 4e-12), format = "fg", digits = d, flag = fl), "\n")
#-- fg-close-below-a-power-refused
for (g in c(1e-15, 1e-13, 1e-12, 2.2e-12)) for (d in 13:16) cat(g, d, formatC(1e-7 * (1 - g), format = "fg", digits = d), formatC(100 * (1 - g), format = "fg", digits = d, flag = "#"), "\n")
#-- fg-no-digits-refused
formatC(0, format = "fg", digits = 0, width = 3); formatC(c(62591, 3), format = "fg", digits = 0, width = 8)
#-- fg-below-a-power-without-a-carry-refused
formatC(1e-7 * (1 - 1e-12), digits = 16, format = "fg")
#-- fg-doubles-below-their-power
formatC(c(1e23, 1e24, 1e28), format = "fg", digits = 3)
formatC(c(1e22, 1e25, 1e40), format = "fg", digits = 3, flag = "#")
#-- fg-double-below-its-power-with-a-point-refused
formatC(99999999999999991611392, format = "fg", digits = 3, flag = "#")
