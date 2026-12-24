#-- t-fg-tie-edge
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (k in c(2, 3, 5, 7, 10, 13, 17, 21)) for (p in c(1, 2, 4, 7, 10)) { x <- 10^k * (1 - 0.5 * 10^-p - c(0.996, 1.005) * 1e-13); tryCatch(cat(k, p, formatC(x[1], format = "fg", digits = p), formatC(x[2], format = "fg", digits = p), "\n"), error = e) }
#-- t-fg-almost-edge
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (k in c(-31, -25, -18, -11, -6, 13, 14, 17, 20, 22)) { x <- 10^k * (1 - c(2.2995, 2.3105) * 1e-12); tryCatch(cat(k, formatC(x[1], format = "fg", digits = 1, flag = "#"), formatC(x[2], format = "fg", digits = 1, flag = "#"), "\n"), error = e) }
#-- t-fg-almost-edge-far
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (k in c(-300, -272, -250, -145, -100, -54, -33)) { x <- 10^k * (1 - c(2.2995, 2.4505) * 1e-12); tryCatch(cat(k, nchar(formatC(x[1], format = "fg", digits = 1, flag = "#")), nchar(formatC(x[2], format = "fg", digits = 1, flag = "#")), "\n"), error = e) }
#-- t-fg-strip-ends
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (k in c(2, 3, 7, 13, 21)) for (p in c(1, 2, 4, 7)) { x <- 10^k * (1 - 0.5 * 10^-p - c(0.998, 1.003) * 1e-13); tryCatch(cat(k, p, formatC(x[1], format = "fg", digits = p), formatC(x[2], format = "fg", digits = p), "\n"), error = e) }
for (k in c(-31, -18, -6, 13, 22)) { x <- 10^k * (1 - c(2.3, 2.31) * 1e-12); tryCatch(cat(k, formatC(x[1], format = "fg", digits = 1, flag = "#"), formatC(x[2], format = "fg", digits = 1, flag = "#"), "\n"), error = e) }
for (k in c(-300, -272, -145, -54, -33)) { x <- 10^k * (1 - c(2.3, 2.45) * 1e-12); tryCatch(cat(k, nchar(formatC(x[1], format = "fg", digits = 1, flag = "#")), nchar(formatC(x[2], format = "fg", digits = 1, flag = "#")), "\n"), error = e) }
