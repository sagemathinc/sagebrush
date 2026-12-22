# Backlog #18312 items 1-2 and #17223 (found reviewing #18258 and #17204): formatC()'s fractional width and negative
# fractional digits (R 4.5.3).
#-- fmtc-18312-fractional-width
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
cat(f(formatC(5L, width = -0.5, flag = "0")), f(formatC(5L, width = 0.5)), f(formatC(5L, width = -0.5)), f(formatC(5L, width = 0.5, digits = 3)), f(formatC(5, width = 0.9)), f(formatC(5L, width = "0.5")), "\n")
cat(f(formatC(5L, width = 1.5)), f(formatC(5L, width = 2.7)), f(formatC(5L, width = -2.7)), f(formatC("a", width = 0.5)), "\n")
cat(f(formatC(5L, width = "0.0", digits = -0.5)), f(formatC(5L, width = "00", digits = -0.5)), f(formatC(5L, width = "-0", digits = -0.5)), f(formatC(5L, width = " 0 ", digits = -0.5)), f(formatC(5L, width = "0", digits = -0.5)), "\n")
cat(f(formatC(5L, width = "0x1p-1", digits = 3)), f(formatC(5L, width = "0.0", digits = 3)), f(formatC(5L, width = "0", digits = 3)), f(formatC(5L, width = 0, digits = 3)), "\n")
cat(f(formatC(5L, width = 0.5, digits = 100)), "\n")
cat(f(formatC(5L, width = 0.5, format = "f", digits = 400)), "\n")
#-- fmtc-18312-negative-fractional-digits
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
cat(f(formatC(5L, format = "d", digits = -0.5)), f(formatC(5L, digits = -0.5)), f(formatC(-1234567890L, digits = -0.5)), f(formatC(c(a = 5L), digits = -0.5)), "\n")
cat(f(formatC(1/3, digits = -0.5)), f(formatC(1/3, digits = -0.5, format = "f")), f(formatC(1/3, digits = -0.5, format = "e")), f(formatC(1/3, digits = -0.5, format = "g")), "\n")
cat(f(formatC(2, digits = -0.5)), f(formatC(2, digits = -0.5, width = 3)), f(formatC(5L, digits = -0.5, width = 0.5)), "\n")
cat(f(formatC(c(1.5, -2.25), digits = -0.25, format = "f")), f(formatC(123456.789, digits = -0.5, format = "E")), f(formatC(123456.789, digits = -0.5, format = "G")), f(formatC(5L, digits = -0.5, big.mark = ",")), f(formatC(1234567L, digits = -0.5, big.mark = ",")), "\n")
#-- fmtc-18312-controls
f <- function(e) tryCatch(sprintf("[%s]", e), error = function(err) paste("ERR:", conditionMessage(err)))
cat(f(formatC(5L, digits = 0.5)), f(formatC(-1234567890L, digits = 0.5)), f(formatC(-1234567890L, digits = -1L)), f(formatC(2, digits = -1)), f(formatC(1e-5, format = "fg", digits = -0.5)), "\n")
cat(f(formatC(5L, width = 0, digits = 3)), f(formatC(5L, width = 0)), f(formatC(5L, width = 1)), f(formatC(5L, width = -1)), "\n")
#-- negative-text-width-missing
formatC(c(1L, 2L), width = "-6")
formatC(c(1L, NA), width = "-6")
#-- negative-text-width-outside-integer-range
formatC(1e10, width = "-6", format = "d")
#-- negative-text-width-infinite
formatC(c(Inf, 1), width = "-6")
#-- negative-number-width-missing
formatC(c(1L, NA), width = -6)
formatC(c(NaN, 1), width = -6)
