# cut() with a number of breaks, infinite and repeated breaks, its labels; diff() of a factor's levels.
# Each case runs in a fresh R session; its recorded output is the .out.json beside this file (run.py --regen).
#-- cut-equal-breaks-from-a-number
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
x <- c(606.12948207892009, 606.12948207892043)
m(table(cut(seq(x[1], x[2], length.out = 20), 4)))
m(cut(x, 3))
m(cut(c(1, 1 + 2 * .Machine$double.eps), 2, labels = FALSE))
m(cut(c(1, 1 + 2 * .Machine$double.eps), 3, labels = FALSE))
#-- cut-number-ends
levels(cut(c(1, 5, 9), 3, dig.lab = 12))
levels(cut(c(1, 9), 2.5, dig.lab = 20))
levels(cut(0:1000, 4, dig.lab = 10))
levels(cut(c(-5, 7), 5, dig.lab = 15))
#-- cut-number-constant
cut(rep(1, 5), 4)
levels(cut(rep(-3, 5), 2, dig.lab = 10))
levels(cut(rep(0, 5), 4))
levels(cut(rep(2, 3), 3, dig.lab = 7))
levels(cut(rep(1, 5), 2.5))
#-- cut-number-invalid
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(cut(c(1, 5), 1.99))
m(cut(c(1, 5), NaN))
m(cut(c(1, 5), 0))
m(cut(c(1, 2, -Inf), 2))
m(cut(c(1, 9), 2, labels = "a"))
m(cut(c(1, 9), 2, labels = c("a", "b", "c")))
#-- cut-dig-lab-fraction
levels(cut(c(1, 5, 9), 3, dig.lab = 2.7))
levels(cut(c(1, 5, 9), 3, dig.lab = 11.5))
levels(cut(c(1, 5, 9), 3, dig.lab = 13))
levels(cut(c(1, 5, 9), 3, dig.lab = -2))
levels(cut(c(1, 5, 9), 3, dig.lab = TRUE))
#-- cut-infinite-breaks
levels(cut(9, c(0, 30, Inf)))
levels(cut(9, c(-Inf, 30, Inf)))
levels(cut(9, c(-Inf, 30)))
levels(cut(9, c(-Inf, 30, Inf), right = FALSE, include.lowest = TRUE))
cut(c(-Inf, 9, Inf), c(-Inf, 30, Inf))
#-- cut-end-labels
levels(cut(c(1, 5, 9), 3, include.lowest = TRUE))
levels(cut(c(1, 5, 9), 3, include.lowest = TRUE, right = FALSE))
levels(cut(c(1, 1.0000000000003), 3, include.lowest = TRUE))
#-- diff-factor-levels
diff(factor("a"))
levels(diff(factor(c(u = "a", v = "b")), lag = 2))
names(diff(factor(c(u = "a", v = "b")), lag = 2))
diff(ordered("a"))
