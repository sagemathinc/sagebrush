#-- f-is-two
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
p <- c(0.1999, 0.2, 0.2001, 0.38)
for (ty in 1:9) {
  cat("type", ty, "\n")
  show(quantile(x, p, type = ty, fuzz = 2, names = FALSE))
}
#-- w-slack-above-7
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# position 60 plus d * fuzz
x <- as.double(1:100)
for (d in c(0.1, 0.9, 1.1, 59.9)) bits(quantile(x, 59 / 99 + d * 1e-7 / 99, type = 7, fuzz = 1e-7))
#-- x2-date-storage
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(typeof(quantile(structure(1:4, class = "Date"), 0.5, type = 1)))
show(typeof(quantile(structure(c(1, 2), class = "Date"), 0.5, type = 1)))
#-- c-fuzz-past
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
# types 1 and 4, n = 5 and 8: fuzz = 1 doubles the place 3.5, 3.9 to 7, 4 to 8, and 5, 5.45 to 10, 5.5 to 11
for (ty in c(1, 4)) show(quantile(as.double(1:5), c(3.5, 3.9, 4) / 5, type = ty, fuzz = 1, names = FALSE))
for (ty in c(1, 4)) show(quantile(as.double(1:8), c(5, 5.45, 5.5) / 8, type = ty, fuzz = 1, names = FALSE))
# type 3 takes the value after the place: 5 of n = 3 is the first NA; types 2 and 3 of n = 5 at 6 and 7
show(quantile(c(1, 2, 3), c(0.8, 1), type = 3, fuzz = 1, names = FALSE))
for (ty in 2:3) show(quantile(as.double(1:5), c(3, 3.5, 3.9) / 5, type = ty, fuzz = 1, names = FALSE))
#-- sum-factor-maxsum-string-compare
s <- function(n, m, ...) tryCatch(print(summary(factor(rep(letters[1:n], n:1)), maxsum = m)), error = function(e, ...) cat(conditionMessage(e), "\n"))
s(3, "10"); s(7, "10"); s(3, " 3"); s(3, "1e1"); s(3, "07"); s(12, "2"); s(12, "10"); s(7, "3")
#-- sum-default-digits-16
x <- c(1/3, 2/3, 1/7)
for (d in c(14, 15, 16, 22)) print(as.numeric(summary(x, digits = d)) - as.numeric(summary(x)))
#-- c-digits-order-1
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), digits = 0))
#-- c-digits-order-2
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, NULL, digits = "a"))
#-- c-digits-order-3
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, NA, digits = 0))
#-- c-digits-order-4
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, digits = NA_real_))
#-- c-digits-order-5
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, digits = c(3, NA)))
#-- c-digits-order-9
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), names = NA))
#-- c-digits-order-10
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), names = "a"))
#-- c-digits-order-11
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), names = NULL))
#-- c-digits-many-1
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 0))[1:2])
#-- c-digits-many-2
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 0.5))[1:2])
#-- c-digits-many-3
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 18))[1:2])
#-- c-digits-many-4
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 22))[1:2])
#-- c-digits-many-5
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 23))[1:2])
#-- c-digits-many-6
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 50))[1:2])
#-- c-digits-many-7
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 1e10))[1:2])
#-- c-digits-many-8
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = Inf))[1:2])
#-- c-digits-many-9
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = "a"))[1:2])
#-- c-digits-many-10
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = NA))[1:2])
#-- c-digits-many-11
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = NULL))[1:2])
#-- c-digits-many-12
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = c(3, 5)))[1:2])
#-- c-digits-many-13
show <- function(expr, ...) tryCatch(withCallingHandlers(print(expr), warning = function(w, ...) { cat("warning: ", conditionMessage(w), "\n", sep = ""), invokeRestart("muffleWarning") }), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
p <- c(1/3, rep(0.5, 99))
show(names(quantile(1:3, p, digits = 3.9))[1:2])
#-- c-fuzz-odd-1
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, fuzz = 1i))
#-- c-fuzz-odd-2
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, fuzz = 0+0i))
#-- c-fuzz-odd-4
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, fuzz = list(0)))
#-- c-fuzz-odd-5
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, fuzz = factor(1)))
#-- c-fuzz-odd-6
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, 0.5, fuzz = FALSE))
#-- c-fuzz-odd-7
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(numeric(0), 0.5, fuzz = -1))
#-- c-fuzz-odd-8
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), fuzz = -1))
#-- c-fuzz-odd-9
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:3, numeric(0), type = 1, fuzz = -1))
