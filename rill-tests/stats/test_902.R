#-- c-slack-above
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# explicit fuzz, printed at 7 digits: position 60 plus 0.9 and 1.1 times fuzz
x <- as.double(1:100)
for (d in c(0.9, 1.1)) {
  show(quantile(x, 60 / 100 + d * 1e-3 / 100, type = 4, fuzz = 1e-3, names = FALSE))
  show(quantile(x, 59.5 / 100 + d * 1e-3 / 100, type = 5, fuzz = 1e-3, names = FALSE))
  show(quantile(x, 60 / 101 + d * 1e-3 / 101, type = 6, fuzz = 1e-3, names = FALSE))
  show(quantile(x, (60 - 1/3) / (100 + 1/3) + d * 1e-3 / (100 + 1/3), type = 8, fuzz = 1e-3, names = FALSE))
  show(quantile(x, (60 - 3/8) / 100.25 + d * 1e-3 / 100.25, type = 9, fuzz = 1e-3, names = FALSE))
}
#-- c-slack-below
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less 59.9 and 60.1 times fuzz
x <- as.double(1:100)
for (d in c(59.9, 60.1)) {
  show(quantile(x, 60 / 100 - d * 1e-5 / 100, type = 4, fuzz = 1e-5, names = FALSE))
  show(quantile(x, 59.5 / 100 - d * 1e-5 / 100, type = 5, fuzz = 1e-5, names = FALSE))
  show(quantile(x, 60 / 101 - d * 1e-5 / 101, type = 6, fuzz = 1e-5, names = FALSE))
  show(quantile(x, (60 - 1/3) / (100 + 1/3) - d * 1e-5 / (100 + 1/3), type = 8, fuzz = 1e-5, names = FALSE))
  show(quantile(x, (60 - 3/8) / 100.25 - d * 1e-5 / 100.25, type = 9, fuzz = 1e-5, names = FALSE))
}
#-- c-default-date
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# the default fuzz of types 4-9 decides whether a Date must be averaged: the limits of f-limit-4..9 of n = 10
x <- as.Date("2024-01-01") + 0:9
for (p in c(0x1.333333333332dp-2, 0x1.333333333332ep-2, 0x1.3333333333334p-2, 0x1.3333333333335p-2)) show(quantile(x, p, type = 4))
for (p in c(0x1.ffffffffffff5p-3, 0x1.ffffffffffff6p-3, 0x1.0000000000001p-2, 0x1.0000000000002p-2)) show(quantile(x, p, type = 5))
for (p in c(0x1.1745d1745d16fp-2, 0x1.1745d1745d17p-2, 0x1.1745d1745d175p-2, 0x1.1745d1745d176p-2)) show(quantile(x, p, type = 6))
for (p in c(0x1.084210842107fp-2, 0x1.084210842108p-2, 0x1.0842108421085p-2, 0x1.0842108421086p-2)) show(quantile(x, p, type = 8))
for (p in c(0x1.063e7063e705ep-2, 0x1.063e7063e705fp-2, 0x1.063e7063e7065p-2, 0x1.063e7063e7066p-2)) show(quantile(x, p, type = 9))
#-- c-default-inf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# the same limits beside an infinite value
x <- c(1, 2, 4, rep(Inf, 7))
show(quantile(x, c(0x1.3333333333334p-2, 0x1.3333333333335p-2), type = 4))
show(quantile(x, c(0x1.0000000000001p-2, 0x1.0000000000002p-2), type = 5))
show(quantile(x, c(0x1.1745d1745d175p-2, 0x1.1745d1745d176p-2), type = 6))
show(quantile(x, c(0x1.0842108421085p-2, 0x1.0842108421086p-2), type = 8))
show(quantile(x, c(0x1.063e7063e7065p-2, 0x1.063e7063e7066p-2), type = 9))
x <- c(rep(-Inf, 2), 4, 8, 16, 32, 64, 128, 256, 512)
show(quantile(x, c(0x1.333333333332dp-2, 0x1.333333333332ep-2), type = 4))
show(quantile(x, c(0x1.ffffffffffff5p-3, 0x1.ffffffffffff6p-3), type = 5))
show(quantile(x, c(0x1.1745d1745d16fp-2, 0x1.1745d1745d17p-2), type = 6))
show(quantile(x, c(0x1.084210842107fp-2, 0x1.084210842108p-2), type = 8))
show(quantile(x, c(0x1.063e7063e705ep-2, 0x1.063e7063e705fp-2), type = 9))
#-- c-equal-neighbours
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# does a place between two equal values need averaging?
for (ty in c(2, 4:9)) show(quantile(as.Date(c("2024-01-01", "2024-01-01", "2024-01-01")), 0.45, type = ty))
for (ty in c(2, 4:9)) show(quantile(c("a", "a", "a"), 0.45, type = ty))
show(quantile(as.Date(c("2024-01-01", "2024-01-01")), 0.5, type = 2))
show(quantile(c("a", "a"), 0.5, type = 2))
#-- c-string-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) show(quantile(character(0), 0.5, type = ty))
for (ty in 1:9) show(quantile(as.Date(character(0)), 0.5, type = ty))
for (ty in 1:9) show(quantile(as.Date(NA), c(0.5, NA), type = ty, na.rm = TRUE))
#-- c-names-odd
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, names = 2))
show(quantile(1:3, 0.5, names = NaN))
show(quantile(1:3, 0.5, names = 1i))
show(quantile(1:3, 0.5, names = factor("a")))
show(quantile(1:3, 0.5, names = c("a", "b")))
show(quantile(1:3, 0.5, names = NA_character_))
#-- c-narm-odd
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, na.rm = 1i))
show(quantile(1:3, 0.5, na.rm = NaN))
show(quantile(1:3, 0.5, na.rm = "T"))
show(quantile(1:3, 0.5, na.rm = "false"))
show(quantile(1:3, 0.5, na.rm = NA_character_))
show(quantile(1:3, 0.5, na.rm = factor("TRUE")))
show(quantile(1:3, 0.5, na.rm = c(NA, TRUE)))
#-- c-fuzz-value
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, type = 6, fuzz = c(a = 1e-3)))
show(quantile(1:30, 0.4, fuzz = 0.3, type = 2))
#-- c-probs-odd
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, "NA"))
show(quantile(1:3, NA_character_))
show(quantile(1:3, "1"))
show(quantile(1:3, "0"))
show(quantile(1:3, "2"))
show(quantile(1:3, character(0)))
show(quantile(1:3, list()))
show(quantile(1:3, c("0.2", NA)))
show(quantile(c("b", "a"), "0.5", type = 1))
#-- c-complex-odd
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1+1i, 1+1i, 1+1i), 0.45))
show(quantile(c(2+1i, 2-1i, 1+0i, 2+0i), type = 1))
show(quantile(complex(0)))
show(quantile(c(1+1i, NA)))
show(quantile(c(1+1i, NA), na.rm = TRUE))
show(quantile(c(1+1i, 2), NA))
show(quantile(c(1+1i, 2), NaN))
#-- c-date-lt
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + 0:3
show(quantile(x, 0.5, type = 1, names = FALSE))
show(quantile(x, c(0.5, NaN), type = 1))
show(quantile(as.difftime(c(1, 2, 5), units = "days"), c(0.5, NaN, NA)))
show(quantile(as.difftime(numeric(0), units = "days"), 0.5))
show(quantile(c(x, NA), 0.5))
#-- c-ordered-attr
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
f <- factor(c(u = "a", v = "b", w = "b"), ordered = TRUE)
show(quantile(f, c(NaN, 0.5), type = 3))
show(quantile(f, "a", type = 1))
#-- c-near-half-type3
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# where n p - 1/2 is whole on paper
for (n in c(10, 20, 50, 100, 200)) { p <- (seq(0, n - 1, by = 7) + 0.5) / n; show(quantile(as.double(1:n), p, type = 3, names = FALSE)) }
#-- c-tie-print
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# exact answers 450.46925, 368.40705: a tie at 7 digits, which the last bit of the place decides
show(quantile(c(117.99, 487.20, 91.49, 79.34, 238.13, 272.00, 123.38, 375.81, 459.54, 461.24), 22/30, type = 9))
show(quantile(c(177.66, 330.61, 31.05), 80/100, type = 9))
#-- c-digits-na-warn
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, NA, digits = 1e10))
show(formatC(100 * 1e-7, digits = 16, format = "fg", width = 1))
#-- c-nan-prob
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:3) show(quantile(c("a", "b"), c(NaN, NA, 0.3), type = ty))
for (ty in c(1, 5, 7)) show(quantile(c(1+1i, 2), c(NaN, NA), type = ty))
#-- c-date-storage
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date(1L) + 0:3
show(typeof(x))
for (p in list(0.5, c(0.5, NA), c(0.5, NaN))) show(typeof(quantile(x, p, type = 1)))
#-- c-list-order
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(list(1, 2), 2))
show(quantile(list(1, 2), 0.5, na.rm = TRUE))
show(quantile(function(...) 1, 0.5, type = 10))
show(quantile(data.frame(a = 1:2), 2))
show(quantile(data.frame(a = 1:2), 0.5, fuzz = -1))
show(quantile(1:3, numeric(0), names = c(TRUE, FALSE)))
show(quantile(c(b = "b", a = "a"), 0.5, type = 1, names = FALSE))
#-- d-default-both-sides
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# per type: places 2 - 8 eps, 2 - 10 eps, 1 + 3 eps, 1 + 4 eps: the same double in either way of writing the place
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.ffffffffffff8p-2, type = 4, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.ffffffffffff6p-2, type = 4, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.5555555555559p-2, type = 4, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.555555555555ap-2, type = 4, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.7fffffffffff8p-2, type = 5, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.7fffffffffff6p-2, type = 5, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.555555555555dp-3, type = 5, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.555555555555fp-3, type = 5, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.9999999999993p-2, type = 6, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.9999999999992p-2, type = 6, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.0000000000003p-2, type = 6, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.0000000000004p-2, type = 6, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.89d89d89d89d1p-2, type = 8, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.89d89d89d89cfp-2, type = 8, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.99999999999a1p-3, type = 8, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.99999999999a3p-3, type = 8, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.8787878787871p-2, type = 9, names = FALSE))
show(quantile(c(rep(-Inf, 1), 1.0, 2.0, 4.0), 0x1.878787878786fp-2, type = 9, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.89d89d89d89e0p-3, type = 9, names = FALSE))
show(quantile(c(1.0, rep(Inf, 2)), 0x1.89d89d89d89e1p-3, type = 9, names = FALSE))
#-- d-weight-equal
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# weight equal to fuzz = 2^-10, the double before and after (n = 8, place 1 + 2^-10)
x <- c(1, 3, 5, 7, 9, 11, 13, 15)
for (d in c(-1, 0, 1)) show(quantile(x, (1 + 2^-10) / 8 + d * 2^-40, type = 4, fuzz = 2^-10, names = FALSE))
for (d in c(-1, 0, 1)) show(quantile(x, (0.5 + 2^-10) / 8 + d * 2^-40, type = 5, fuzz = 2^-10, names = FALSE))
#-- d-weight-far
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# a weight below fuzz at place 60 and at place 6 of the same n; below 1 (place 0.4)
x <- as.double(1:100)
for (k in c(6, 60)) for (d in c(0.95, 1.05)) show(quantile(x, k / 100 + d * 1e-3 / 100, type = 4, fuzz = 1e-3, names = FALSE))
show(quantile(x, 0.004, type = 4, fuzz = 0.3, names = FALSE))
#-- d-type7-inf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# type 7 beside infinite values, probs in hundredths
show(quantile(c(1:8, rep(Inf, 93)), 0.07))
show(quantile(c(1:8, rep(Inf, 18)), 0.28))
show(quantile(c(1:8, rep(Inf, 43)), 0.14))
show(quantile(c(1, 2, Inf), 0.5 + 2^-53))
show(quantile(c(1, 2, Inf), 0.5 + 2^-52))
#-- d-type8-symmetric
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# type 8, data symmetric about 0; medians beside infinite values
show(quantile(c(-2.1, -1.4, -0.7, 0.7, 1.4, 2.1), 0.5, type = 8))
show(quantile(-10:10, c(0.25, 0.5, 0.75), type = 8))
show(quantile(c(1:11, rep(Inf, 10)), 0.5, type = 8))
show(quantile(as.Date("2024-01-01") + 0:20, 0.5, type = 8))
#-- d-names-none
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), names = TRUE))
show(quantile(1:3, NULL, names = 1))
show(quantile(1:3, numeric(0), names = c(TRUE, TRUE)))
#-- d-digits-50
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (d in c(49, 50, 50.5, 51)) show(names(quantile(1:3, 1/3, digits = d)))
#-- d-type7-ties
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# exact answers at a decimal tie of 7 digits
show(quantile(c(1292.05, 1293.3, 5000, 6000, 7000), 0.0125))
show(quantile(c(1000.01, 1000.06, 1000.11), 0.05))
