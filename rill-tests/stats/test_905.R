#-- t-is-complex
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 7+0i))
#-- t-is-sevenL
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 7L))
#-- t-is-big
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 1e10))
#-- t-frac-1
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 1 + d))
#-- t-frac-2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 2 + d))
#-- t-frac-3
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 3 + d))
#-- t-frac-4
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 4 + d))
#-- t-frac-5
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 5 + d))
#-- t-frac-6
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 6 + d))
#-- t-frac-7
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 7 + d))
#-- t-frac-8
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
for (d in c(2^-40, 0.25, 0.5, 0.75, 0.999)) bits(quantile(x, c(0, 0.05, 0.3, 0.35, 0.41, 1), type = 8 + d))
#-- f-default
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0.1, 0.3, 0.7, 0.57, 0.35)
for (ty in c(1:6, 8, 9)) show(identical(quantile(x, p, type = ty), quantile(x, p, type = ty, fuzz = 4 * .Machine$double.eps)))
show(identical(quantile(x, p), quantile(x, p, fuzz = 0)))
#-- f-is-zero
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
p <- c(0.1999, 0.2, 0.2001, 0.38)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, p, type = ty, fuzz = 0, names = FALSE))
}
#-- f-is-neg
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
p <- c(0.1999, 0.2, 0.2001, 0.38)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, p, type = ty, fuzz = -1e-3, names = FALSE))
}
#-- f-is-negbig
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
p <- c(0.1999, 0.2, 0.2001, 0.38)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, p, type = ty, fuzz = -0.5, names = FALSE))
}
#-- f-type7
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0, 1e6, 3e6)
p <- 0.5 + c(-4, -2, -1, 0, 1, 2, 4) * 2^-52
bits(quantile(x, p))
#-- f-type7L
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0, 1e6, 3e6)
p <- 0.5 + c(-1, 1) * 2^-52
bits(quantile(x, p, type = 7L))
bits(quantile(x, p, type = 7))
#-- f-large-n
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:100000)
p <- c(0.1, 0.3, 0.7, 0.29, 0.57)
for (ty in 1:3) bits(quantile(x, p, type = ty))
for (ty in 1:3) bits(quantile(x, p, type = ty, fuzz = 0))
for (ty in c(4, 5, 6, 8, 9)) bits(quantile(x, p, type = ty))
#-- d-abbrev
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 4), p = 0.5, na = TRUE))
show(quantile(c(1, 4), pr = 0.3, t = 1))
show(quantile(c(1, 4), 1/3, d = 2))
show(quantile(c(1, 4), 1/3, f = 0))
show(quantile(c(1, 4), 1/3, n = FALSE))
show(quantile(c(1, 4), 1/3, na = FALSE))
#-- d-position
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 4), 1/3, TRUE, FALSE, 6, 3, 0))
show(quantile(c(1, NA, 4), 1/3, TRUE, TRUE, 6, 3, 0))
show(quantile(c(1, 4), 1/3, FALSE, TRUE, 6, 3, 0, 99))
#-- d-extra
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 4), 0.5, foo = 1))
show(quantile(c(1, 4), 0.5, stop("evaluated")))
show(quantile(c(1, 4), 0.5, FALSE, TRUE, 7, 7, 0, stop("evaluated")))
show(quantile(c(1, 4), 0.5, foo = stop("evaluated")))
#-- d-xname
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(probs = 0.5, x = c(1, 4)))
show(quantile(0.5, x = c(1, 4)))
#-- d-twice
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 4), probs = 0.5, probs = 0.2))
#-- o-xna
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("xna + prange\n")
show(quantile(x = c(1, NA), probs = 2))
cat("xna + prange, type = 2\n")
show(quantile(x = c(1, NA), probs = 2, type = 2))
cat("xna + pchar\n")
show(quantile(x = c(1, NA), probs = "a"))
cat("xna + pchar, type = 2\n")
show(quantile(x = c(1, NA), probs = "a", type = 2))
cat("xna + type0\n")
show(quantile(x = c(1, NA), type = 0))
cat("xna + type10\n")
show(quantile(x = c(1, NA), type = 10))
cat("xna + typena\n")
show(quantile(x = c(1, NA), type = NA))
cat("xna + narm\n")
show(quantile(x = c(1, NA), na.rm = NA))
cat("xna + narm, type = 2\n")
show(quantile(x = c(1, NA), na.rm = NA, type = 2))
cat("xna + names\n")
show(quantile(x = c(1, NA), names = NA))
cat("xna + names, type = 2\n")
show(quantile(x = c(1, NA), names = NA, type = 2))
cat("xna + digits\n")
show(quantile(x = c(1, NA), digits = 0))
cat("xna + digits, type = 2\n")
show(quantile(x = c(1, NA), digits = 0, type = 2))
cat("xna + fuzz\n")
show(quantile(x = c(1, NA), fuzz = "a"))
cat("xna + fuzz, type = 2\n")
show(quantile(x = c(1, NA), fuzz = "a", type = 2))
#-- o-xfac
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("xfac + prange\n")
show(quantile(x = factor(c("a", "b")), probs = 2))
cat("xfac + prange, type = 2\n")
show(quantile(x = factor(c("a", "b")), probs = 2, type = 2))
cat("xfac + pchar\n")
show(quantile(x = factor(c("a", "b")), probs = "a"))
cat("xfac + pchar, type = 2\n")
show(quantile(x = factor(c("a", "b")), probs = "a", type = 2))
cat("xfac + type0\n")
show(quantile(x = factor(c("a", "b")), type = 0))
cat("xfac + type10\n")
show(quantile(x = factor(c("a", "b")), type = 10))
cat("xfac + typena\n")
show(quantile(x = factor(c("a", "b")), type = NA))
cat("xfac + narm\n")
show(quantile(x = factor(c("a", "b")), na.rm = NA))
cat("xfac + narm, type = 2\n")
show(quantile(x = factor(c("a", "b")), na.rm = NA, type = 2))
cat("xfac + names\n")
show(quantile(x = factor(c("a", "b")), names = NA))
cat("xfac + names, type = 2\n")
show(quantile(x = factor(c("a", "b")), names = NA, type = 2))
cat("xfac + digits\n")
show(quantile(x = factor(c("a", "b")), digits = 0))
cat("xfac + digits, type = 2\n")
show(quantile(x = factor(c("a", "b")), digits = 0, type = 2))
cat("xfac + fuzz\n")
show(quantile(x = factor(c("a", "b")), fuzz = "a"))
cat("xfac + fuzz, type = 2\n")
show(quantile(x = factor(c("a", "b")), fuzz = "a", type = 2))
#-- o-prange
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("prange + type0\n")
show(quantile(x = c(1, 2), probs = 2, type = 0))
cat("prange + type10\n")
show(quantile(x = c(1, 2), probs = 2, type = 10))
cat("prange + typena\n")
show(quantile(x = c(1, 2), probs = 2, type = NA))
cat("prange + narm\n")
show(quantile(x = c(1, 2), probs = 2, na.rm = NA))
cat("prange + narm, type = 2\n")
show(quantile(x = c(1, 2), probs = 2, na.rm = NA, type = 2))
cat("prange + names\n")
show(quantile(x = c(1, 2), probs = 2, names = NA))
cat("prange + names, type = 2\n")
show(quantile(x = c(1, 2), probs = 2, names = NA, type = 2))
cat("prange + digits\n")
show(quantile(x = c(1, 2), probs = 2, digits = 0))
cat("prange + digits, type = 2\n")
show(quantile(x = c(1, 2), probs = 2, digits = 0, type = 2))
cat("prange + fuzz\n")
show(quantile(x = c(1, 2), probs = 2, fuzz = "a"))
cat("prange + fuzz, type = 2\n")
show(quantile(x = c(1, 2), probs = 2, fuzz = "a", type = 2))
#-- o-pchar
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("pchar + type0\n")
show(quantile(x = c(1, 2), probs = "a", type = 0))
cat("pchar + type10\n")
show(quantile(x = c(1, 2), probs = "a", type = 10))
cat("pchar + typena\n")
show(quantile(x = c(1, 2), probs = "a", type = NA))
cat("pchar + narm\n")
show(quantile(x = c(1, 2), probs = "a", na.rm = NA))
cat("pchar + narm, type = 2\n")
show(quantile(x = c(1, 2), probs = "a", na.rm = NA, type = 2))
cat("pchar + names\n")
show(quantile(x = c(1, 2), probs = "a", names = NA))
cat("pchar + names, type = 2\n")
show(quantile(x = c(1, 2), probs = "a", names = NA, type = 2))
cat("pchar + digits\n")
show(quantile(x = c(1, 2), probs = "a", digits = 0))
cat("pchar + digits, type = 2\n")
show(quantile(x = c(1, 2), probs = "a", digits = 0, type = 2))
cat("pchar + fuzz\n")
show(quantile(x = c(1, 2), probs = "a", fuzz = "a"))
cat("pchar + fuzz, type = 2\n")
show(quantile(x = c(1, 2), probs = "a", fuzz = "a", type = 2))
#-- o-type0
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("type0 + narm\n")
show(quantile(x = c(1, 2), type = 0, na.rm = NA))
cat("type0 + names\n")
show(quantile(x = c(1, 2), type = 0, names = NA))
cat("type0 + digits\n")
show(quantile(x = c(1, 2), type = 0, digits = 0))
cat("type0 + fuzz\n")
show(quantile(x = c(1, 2), type = 0, fuzz = "a"))
#-- o-type10
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("type10 + narm\n")
show(quantile(x = c(1, 2), type = 10, na.rm = NA))
cat("type10 + names\n")
show(quantile(x = c(1, 2), type = 10, names = NA))
cat("type10 + digits\n")
show(quantile(x = c(1, 2), type = 10, digits = 0))
cat("type10 + fuzz\n")
show(quantile(x = c(1, 2), type = 10, fuzz = "a"))
#-- o-typena
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("typena + narm\n")
show(quantile(x = c(1, 2), type = NA, na.rm = NA))
cat("typena + names\n")
show(quantile(x = c(1, 2), type = NA, names = NA))
cat("typena + digits\n")
show(quantile(x = c(1, 2), type = NA, digits = 0))
cat("typena + fuzz\n")
show(quantile(x = c(1, 2), type = NA, fuzz = "a"))
#-- o-narm
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
cat("narm + names\n")
show(quantile(x = c(1, 2), na.rm = NA, names = NA))
cat("narm + names, type = 2\n")
show(quantile(x = c(1, 2), na.rm = NA, names = NA, type = 2))
cat("narm + digits\n")
show(quantile(x = c(1, 2), na.rm = NA, digits = 0))
cat("narm + digits, type = 2\n")
show(quantile(x = c(1, 2), na.rm = NA, digits = 0, type = 2))
cat("narm + fuzz\n")
show(quantile(x = c(1, 2), na.rm = NA, fuzz = "a"))
cat("narm + fuzz, type = 2\n")
show(quantile(x = c(1, 2), na.rm = NA, fuzz = "a", type = 2))
#-- o-xnafac
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(factor(c("a", NA))))
show(quantile(factor(c("a", NA), ordered = TRUE), type = 7))
show(quantile(factor(c("a", NA), ordered = TRUE), type = 1))
#-- b-interp
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0.1, 0.7, 1/3, 2.2, 5.9, 1e-3, 12.7)
for (ty in 4:9) bits(quantile(x, c(0.05, 0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.9, 0.95), type = ty))
#-- b-type2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0.1, 0.7, 1/3, 2.2, 5.9, 1e-3, 12.7)
bits(quantile(x, (1:6) / 7, type = 2))
bits(quantile(c(0.1, 0.7), 0.5, type = 2))
bits(quantile(c(1e16, 1e16 + 2), 0.5, type = 2))
#-- b-equal
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (v in c(0.1, 0.7, 1/3, 1e300, 5e-324)) for (ty in 4:9) bits(quantile(rep(v, 5), c(0.13, 0.37, 0.61, 0.83), type = ty))
#-- b-cancel
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(-1e16, 1, 1e16)
for (ty in 4:9) bits(quantile(x, c(0.35, 0.45, 0.55, 0.65), type = ty))
#-- b-large-n
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- sqrt(1:1000)
p <- c(0.001, 0.123, 0.33, 0.777, 0.999)
for (ty in 1:9) bits(quantile(x, p, type = ty))
#-- b-integer
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1L, 4L, 11L, 30L)
for (ty in 1:9) bits(quantile(x, c(0.1, 0.3, 0.55, 0.9), type = ty))
#-- b-weight-near-one
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0.1, 0.7, 1.9)
p <- 0.5 + c(-3, -2, -1, 0, 1, 2, 3) * 2^-53
bits(quantile(x, p))
bits(quantile(x, p, type = 6))
bits(quantile(x, p, type = 8))
#-- w-whole-n100
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:100)
p <- c(0.07, 0.14, 0.28, 0.29, 0.55, 0.56, 0.57, 0.58, 0.3, 0.6, 0.7)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-whole-n25
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:25)
p <- c(0.28, 0.56, 0.32, 0.6)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-whole-n50
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:50)
p <- c(0.14, 0.28, 0.56, 0.58, 0.3)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-whole-n75
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:75)
p <- c(0.28, 0.56, 0.68, 0.04)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-whole-n90
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:90)
p <- c(0.7, 0.35, 0.1, 0.3)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-whole-n10
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:10)
p <- c(0.1, 0.2, 0.3, 0.6, 0.7, 0.9)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-whole-n1000
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:1000)
p <- c(0.007, 0.07, 0.29, 0.57, 0.601)
for (ty in 1:9) show(quantile(x, p, type = ty))
for (ty in 1:3) show(quantile(x, p, type = ty, fuzz = 0))
#-- w-half-type3
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(0.145, 0.285, 0.545, 0.565, 0.575, 0.125, 0.135)
show(quantile(as.double(1:100), p, type = 3))
show(quantile(as.double(1:100), p, type = 3, fuzz = 0))
show(quantile(as.double(1:25), c(0.58, 0.02, 0.1, 0.3, 0.5), type = 3))
show(quantile(as.double(1:50), c(0.29, 0.57, 0.01, 0.03), type = 3))
#-- w-default-below
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:1000)
p <- 0.6 - (0:12) * 2^-53
for (ty in 1:4) bits(quantile(x, p, type = ty))
#-- w-default-above
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.double(1:1000)
for (k in c(1, 3, 5, 7, 8, 9, 600)) for (ty in 1:4) bits(quantile(x, k / 1000 + (0:3) * 2^-52 * 2^floor(log2(k / 1000)), type = ty))
#-- w-slack-below-2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, 60 / 100 - d * 1e-7 / 100, type = 2, fuzz = 1e-7))
#-- w-slack-above-2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, 60 / 100 + d * 1e-7 / 100, type = 2, fuzz = 1e-7))
#-- w-slack-below-3
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, 60.5 / 100 - d * 1e-7 / 100, type = 3, fuzz = 1e-7))
#-- w-slack-above-3
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, 60.5 / 100 + d * 1e-7 / 100, type = 3, fuzz = 1e-7))
#-- w-slack-below-4
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, 60 / 100 - d * 1e-7 / 100, type = 4, fuzz = 1e-7))
#-- w-slack-above-4
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, 60 / 100 + d * 1e-7 / 100, type = 4, fuzz = 1e-7))
#-- w-slack-below-5
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, 59.5 / 100 - d * 1e-7 / 100, type = 5, fuzz = 1e-7))
#-- w-slack-above-5
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, 59.5 / 100 + d * 1e-7 / 100, type = 5, fuzz = 1e-7))
#-- w-slack-below-6
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, 60 / 101 - d * 1e-7 / 101, type = 6, fuzz = 1e-7))
#-- w-slack-above-6
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, 60 / 101 + d * 1e-7 / 101, type = 6, fuzz = 1e-7))
#-- w-slack-below-8
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, (60 - 1/3) / (100 + 1/3) - d * 1e-7 / (100 + 1/3), type = 8, fuzz = 1e-7))
#-- w-slack-above-8
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, (60 - 1/3) / (100 + 1/3) + d * 1e-7 / (100 + 1/3), type = 8, fuzz = 1e-7))
#-- w-slack-below-9
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 less d * fuzz
x <- as.double(1:100)
for (d in c(1.1, 59.9, 60.1)) bits(quantile(x, (60 - 3/8) / 100.25 - d * 1e-7 / 100.25, type = 9, fuzz = 1e-7))
#-- w-slack-above-9
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, (60 - 3/8) / 100.25 + d * 1e-7 / 100.25, type = 9, fuzz = 1e-7))
#-- w-slack-scale
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# type 4: the slack below grows with the position, not with n
for (n in c(10, 100, 1000)) for (k in c(2, 7)) for (d in c(0.99, 1.01)) bits(quantile(as.double(1:n), (k - d * k * 1e-7) / n, type = 4, fuzz = 1e-7) == k)
#-- l-99
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(0.005, 1/3, rep(0.5, 97))))[1:4])
#-- l-100
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(0.005, 1/3, rep(0.5, 98))))[1:4])
#-- l-100-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# first 99, then 100 probs, NA counted
show(names(quantile(1:5, c(0.005, NA, rep(0.5, 97))))[1:4])
show(names(quantile(1:5, c(0.005, NA, NaN, rep(0.5, 97))))[1:4])
#-- l-100-digits
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (d in c(1, 2, 3, 7, 8, 15, 16, 17)) show(names(quantile(1:5, c(1/3, 0.5, 1, rep(0.25, 97)), digits = d))[1:5])
#-- l-100-small
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (s in 10^-(3:12)) show(names(quantile(1:5, c(s, 0.5, 1, rep(0.25, 97))))[1:4])
#-- l-100-small-digits
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (d in c(1, 2, 3, 7, 15)) show(names(quantile(1:5, c(1/3, 1e-10, 1, rep(0.25, 97)), digits = d))[1:4])
#-- l-100-scipen
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
options(scipen = -20)
show(names(quantile(1:5, c(1/3, rep(0.5, 99))))[1:3])
options(scipen = 100)
show(names(quantile(1:5, c(1e-10, rep(0.5, 99))))[1:3])
#-- l-100-outdec
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, rep(0.5, 99))))[1:3])
#-- l-100-whole
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, rep(c(0, 0.25, 0.5, 1), 25)))[1:4])
#-- l-100-values
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, rep(c(0.1, 0.375), 50))[1:4])
#-- l-few-digits
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (d in 1:5) show(names(quantile(1:5, c(0.12345, 0.9995, 0.99949, 0.0005, 0.995, 0.985), digits = d)))
#-- x2-date-p
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + 0:3
show(quantile(x, NA, type = 1))
show(quantile(x, NA, type = 3))
show(quantile(x, NA, type = 7))
show(quantile(x, NA, type = 2))
show(quantile(x, numeric(0), type = 1))
show(quantile(x, numeric(0), type = 3))
show(quantile(x, numeric(0), type = 7))
show(quantile(x, numeric(0), type = 2))
show(quantile(x, 0, type = 1))
show(quantile(x, 0, type = 3))
show(quantile(x, 0, type = 7))
show(quantile(x, 0, type = 2))
show(quantile(x, 1, type = 1))
show(quantile(x, 1, type = 3))
show(quantile(x, 1, type = 7))
show(quantile(x, 1, type = 2))
show(quantile(x, c(0.5, NA), type = 1))
show(quantile(x, c(0.5, NA), type = 3))
show(quantile(x, c(0.5, NA), type = 7))
show(quantile(x, c(0.5, NA), type = 2))
#-- x2-ordered-p
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
look <- function(expr, ...) tryCatch(str(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("a", "b", "b"), ordered = TRUE)
show(quantile(x, NA, type = 1))
show(quantile(x, NA, type = 3))
show(quantile(x, numeric(0), type = 1))
show(quantile(x, numeric(0), type = 3))
show(quantile(x, 0:1, type = 1))
show(quantile(x, 0:1, type = 3))
look(quantile(x, 0.5, type = 1))
look(quantile(x, type = 3, names = FALSE))
#-- x2-ordered-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(character(0), levels = c("a", "b"), ordered = TRUE)
show(quantile(x, type = 1))
show(quantile(x, type = 3, names = FALSE))
#-- x2-ordered-notype
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("a", "b", "b"), ordered = TRUE)
show(quantile(x))
show(quantile(x, 2))
show(quantile(x, 2, type = 1))
#-- x2-string-p
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c("b", "a", "c")
show(quantile(x, NA, type = 1))
show(quantile(x, NA, type = 3))
show(quantile(x, NA, type = 7))
show(quantile(x, NA, type = 2))
show(quantile(x, numeric(0), type = 1))
show(quantile(x, numeric(0), type = 3))
show(quantile(x, numeric(0), type = 7))
show(quantile(x, numeric(0), type = 2))
show(quantile(x, 0:1, type = 1))
show(quantile(x, 0:1, type = 3))
show(quantile(x, 0:1, type = 7))
show(quantile(x, 0:1, type = 2))
show(quantile(x, c(NA, 0.5), type = 1))
show(quantile(x, c(NA, 0.5), type = 3))
show(quantile(x, c(NA, 0.5), type = 7))
show(quantile(x, c(NA, 0.5), type = 2))
#-- x2-string-order
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c("b", "A", "a", "B", "10", "9", ""), type = 1))
show(quantile(character(0), type = 1))
show(quantile(character(0), type = 3))
#-- x2-date-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(as.Date(character(0)), type = 1))
show(quantile(as.Date(character(0))))
show(quantile(as.difftime(numeric(0), units = "days")))
#-- x2-posixct-seconds
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(sprintf("%.6f", as.numeric(quantile(x, c(0.1, 0.6)))))
show(quantile(x, c(NA, 0.5)))
show(quantile(x, NA))
show(quantile(x, numeric(0)))
#-- x2-difftime-p
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.difftime(c(1, 5, 2), units = "mins")
show(quantile(x, NA))
show(quantile(x, numeric(0)))
show(quantile(x, c(NA, 0.5)))
show(quantile(x, 0.5, names = FALSE))
x <- as.difftime(c(1, NA, 5), units = "mins")
show(quantile(x, 0.5, na.rm = TRUE))
show(quantile(x, 0.5))
#-- x2-pstring-types
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) show(quantile(c(1, 2, 4), "0.5", type = ty))
for (ty in 1:3) show(quantile(c(1, 2, 4), "0.5", type = ty, names = FALSE))
#-- x2-logical-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(TRUE, NA, FALSE), na.rm = TRUE))
show(quantile(c(TRUE, NA)))
show(quantile(c(TRUE, FALSE), type = 1))
#-- x2-named-types
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) show(names(quantile(c(u = 3, v = 1, w = 2), 0.5, type = ty, names = FALSE)))
#-- x2-ordered-messages
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- factor(c("a", NA), ordered = TRUE)
show(quantile(x, 2, type = 1))
show(quantile(x, 0.5, type = 1, fuzz = -1))
show(quantile(x, 0.5, type = 1, na.rm = NA))
show(quantile(x, 0.5, type = 2, na.rm = NA))
show(quantile(factor("a"), 0.5, type = 1, na.rm = NA))
#-- x2-type2-no-average
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + 0:3
for (p in c(0, 0.1, 0.25, 0.3, 0.5, 0.75, 0.9, 1)) show(quantile(x, p, type = 2))
show(quantile(x, c(0.1, 0.3), type = 2))
show(quantile(x, c(0.1, 0.25), type = 2))
for (p in c(0, 0.1, 0.25, 0.5, 0.75, 1)) show(quantile(c("a", "b", "c", "d"), p, type = 2))
#-- x2-interp-no-fraction
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + 0:4
for (ty in 4:9) { show(quantile(x, 0, type = ty)); show(quantile(x, 1, type = ty)); show(quantile(x, 0.5, type = ty)); show(quantile(x, 0.3, type = ty)) }
for (ty in 4:9) { show(quantile(letters[1:5], 0, type = ty)); show(quantile(letters[1:5], 0.5, type = ty)) }
#-- x2-date-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) show(quantile(as.Date("2024-01-01"), 0.4, type = ty))
#-- w-type3-even-odd
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# n = 16: positions 4, 5, 6, 7 are exact; p a few doubles below, at, above
for (k in 4:7) bits(quantile(as.double(1:16), (k + 0.5) / 16 + (-8:3) * 2^-54, type = 3))
for (k in 4:7) bits(quantile(as.double(1:16), (k + 0.5) / 16 + (-8:3) * 2^-54, type = 3, fuzz = 0))
#-- b-equal-many
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- (0:97) / 97
for (v in c(0.1, 0.7, 1/3, 5.9)) for (ty in 4:9) show(all(quantile(rep(v, 6), p, type = ty) == v))
#-- b-equal-inside
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(0, 0.1, 0.1, 0.1, 0.7, 0.7, 0.7, 9)
for (ty in 4:9) bits(quantile(x, c(0.29, 0.31, 0.33, 0.35, 0.67, 0.69, 0.71, 0.73), type = ty))
