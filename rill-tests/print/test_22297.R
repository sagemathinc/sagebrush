# Review of #22297: formatC()'s negative fractional digits in format "fg", a negative width given as a string, a
# fractional width of strings, "fg" padding of 0 and of small values, and the 0 flag with a negative width (R 4.5.3).
#-- fmtc-22297-fg-negative-fractional-digits
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
for (d in c(-0.5, -0.99, -1)) for (x in c(1/3, 123.456, 1e-5, 0, 12345678)) cat(d, f(formatC(x, digits = d, format = "fg")), f(formatC(x, digits = d, format = "fg", width = 0)), f(formatC(x, digits = d, format = "fg", width = 12)), f(formatC(x, digits = d, format = "fg", flag = "#")), f(formatC(x, digits = d, format = "fg", flag = "0", width = 12)), "\n")
for (d in c(0, 0.5)) for (x in c(1/3, 123.456, 0, 12345678)) cat(d, f(formatC(x, digits = d, format = "fg")), f(formatC(x, digits = d, format = "fg", width = 0)), f(formatC(x, digits = d, format = "fg", width = 12)), "\n")
#-- fmtc-22297-negative-text-width
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
for (w in c("-0.5", "-6", "-0", " 5", "-1.5", "0.5", "6", "-0.0")) for (d in list(3, 0, NULL, -0.5)) cat(w, ":", f(formatC(c(1L, NA), width = w, digits = d)), f(formatC(c(1L, 2L), width = w, digits = d)), f(formatC(c(1, NaN), width = w, digits = d)), f(formatC(c(1, Inf), width = w, digits = d, format = "f")), f(formatC(c(NA, 1/3), width = w, digits = d, format = "fg")), "\n")
#-- fmtc-22297-negative-text-width-digits-warning
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
f(formatC(c(1L, NA), width = "-0.5", digits = 100))
f(formatC(c(1L, NA), width = "-6", digits = 100))
f(formatC(c(1L, 2L), width = "-6", digits = 100))
f(formatC(c(1, NaN), width = "-6", digits = 100))
#-- fmtc-22297-fractional-width-of-strings
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
for (w in list(-0.5, 0.5, -0.99, 0, 2, -2, "0.5", "-0.5", 1.5, -1.5, -2.7)) cat(f(formatC(c("a", "ab"), width = w)), f(formatC(c("a", NA), width = w)), f(formatC("a", width = w)), f(formatC(c("a", "ab"), width = w, flag = "0")), f(formatC(c("a", "ab"), width = w, flag = "-")), "\n")
#-- fmtc-22297-fg-zero-unpadded
for (fl in c("", "-", "0", "+", " ", "#", "-0", "+0")) { for (w in c(-6, 0, 1, 4, 6)) cat(sprintf("[%s]", formatC(0, format = "fg", width = w, flag = fl)), ""); cat(sprintf("[%s]", formatC(c(0, 1.5), format = "fg", width = 6, digits = 3, flag = fl)), "\n") }
cat(sprintf("[%s]", formatC(0, format = "fg", width = 4, big.mark = ",")), sprintf("[%s]", formatC(c(0, 12345), format = "fg", width = 8, big.mark = ",")), "\n")
#-- fmtc-22297-fg-small-unpadded
for (x in c(1e-10, 1e-6, 1.5e-5, 9.9e-5, 0.0001, 0.00012345, 0.05, -1e-6, -0.00012345)) { for (d in c(1, 2, 4, 8)) cat(sprintf("[%s]", formatC(x, format = "fg", digits = d, width = 14)), ""); for (fl in c("-", "0", "#", "+", " ", "-0", "+0")) cat(sprintf("[%s]", formatC(x, format = "fg", digits = 4, width = 14, flag = fl)), ""); cat(sprintf("[%s]", formatC(x, format = "fg", digits = 4, width = -14)), sprintf("[%s]", formatC(x, format = "fg", digits = 4, width = 14, big.mark = ",")), "\n") }
cat(sprintf("[%s]", formatC(c(1e-6, 1, 0, NA), format = "fg", digits = 3, width = 8)), "\n")
#-- fmtc-22297-negative-width-zero-flag
for (fm in c("g", "f", "e", "E", "G", "fg")) for (fl in c("0", "0+", "0 ", "0#")) { for (x in c(5, -5.25)) cat(sprintf("[%s]", formatC(x, width = -12, flag = fl, format = fm)), sprintf("[%s]", formatC(x, width = -12, flag = fl, format = fm, digits = 2)), ""); cat(sprintf("[%s]", formatC(5L, width = -12, flag = fl, format = fm)), "\n") }
#-- fmtc-22297-left-justified-controls
for (fm in c("g", "f", "e", "E", "G", "fg")) for (fl in c("-0", "0-", "-", "")) cat(sprintf("[%s]", formatC(5, width = -12, flag = fl, format = fm)), sprintf("[%s]", formatC(-5.25, width = -12, flag = fl, format = fm, digits = 2)), "\n")
cat(sprintf("[%s]", formatC(5, width = -8, flag = "0", format = "d")), sprintf("[%s]", formatC(5L, width = -8, flag = "0")), sprintf("[%s]", formatC("a", width = -8, flag = "0")), sprintf("[%s]", sprintf("%-08g", 5)), sprintf("[%s]", sprintf("%-08d", 5L)), sprintf("[%s]", sprintf("%-08.2f", 5)), "\n")
