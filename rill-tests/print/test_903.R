#-- fg-digits-0
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0, 1, 10, 100, 123.456, 1234.5678, 123456.7, 0.1, 0.01234, 0.000012345, 1e-10, 9.996, 99.96, 0.09996, 0.99999, 1e6, 1.5e15, -3.7)
show(formatC(x, format = "fg", digits = 0))
show(formatC(x, format = "fg", flag = "#", digits = 0))
show(formatC(x, format = "fg", width = 10, digits = 0))
#-- b-mark-group
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(formatC(c(1234567.5, 12), format = "f", digits = 1, big.mark = "\\1"))
show(formatC(c(1234567L, 12L), big.mark = "\\1"))
show(formatC(c(0.1234567, 12), format = "f", digits = 7, small.mark = "\\1"))
