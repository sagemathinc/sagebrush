# Rill corpus: aggregate(): how often data = is evaluated with `.` on the left, a formula's response with its names for R's
# own functions, and the arguments quantile() and mean() never read there (Codex on train 6)
#-- dot-reads-data-thrice
k <- 0; D <- function() { k <<- k + 1; data.frame(x = k, g = 1) }
aggregate(. ~ g, D(), function(v) sum(v))$x; k; aggregate(. ~ g, D(), sum)$x; k; aggregate(. ~ g, D(), sum, subset = x > 0, na.action = na.pass)$x; k
aggregate(x ~ ., D(), sum)$x; k; aggregate(x ~ g, D(), sum)$x; k; aggregate(cbind(x) ~ g, D(), sum)$x; k; aggregate(D(), . ~ g, sum)$x; k
#-- dot-takes-its-names-from-the-second
k <- 0; D <- function() { k <<- k + 1; d <- data.frame(x = k, y = k * 10, g = 1); if (k == n) d$x <- NULL; d }
n <- 1; aggregate(. ~ g, D(), sum); k <- 0; n <- 2; aggregate(. ~ g, D(), sum)
k <- 0; n <- 3; tryCatch(aggregate(. ~ g, D(), sum), error = function(e) cat(conditionMessage(e), "\n")); k
#-- dot-reads-data-before-the-others
D <- function() { cat("D "); data.frame(x = 1, g = 1) }
aggregate(. ~ g, D(), FUN = { cat("F\n"); sum }, subset = { cat("S "); TRUE }, na.action = { cat("N "); na.omit })
#-- dot-error-in-the-third
k <- 0; D <- function() { k <<- k + 1; if (k == 3) stop("third"); data.frame(x = k, g = 1) }
aggregate(. ~ g, D(), sum)
#-- dot-data-of-a-function
k <- 0; D <- function() { k <<- k + 1; data.frame(x = k, g = 1) }
f <- function(d) aggregate(. ~ g, d, sum)$x; f(D()); k; aggregate(. ~ g, subset(D(), x > 0), sum)$x; k
#-- dot-data-not-a-frame-the-third-time
k <- 0; D <- function() { k <<- k + 1; if (k == 3) list(x = 9, g = 1) else data.frame(x = k, g = 1) }
aggregate(. ~ g, D(), sum)
#-- names-of-the-response-for-names
x <- c(a = 1, b = 2); g <- 1:2; aggregate(x ~ g, FUN = names)$x
g <- c(1, 1); colnames(aggregate(x ~ g, FUN = identity)$x); aggregate(x ~ g, FUN = identity)
#-- quantile-digits-not-read-in-aggregate
k <- 0; r <- aggregate(1:2, list(c(1, 1)), quantile, names = FALSE, digits = { k <- 1; 5 }); k; r
r <- aggregate(1:4, list(c(1, 1, 2, 2)), quantile, names = { k <- k + 1; TRUE }, digits = { k <- k + 10; 5 }); k; r
aggregate(x ~ g, data.frame(x = 1:4, g = 1), quantile, probs = .5, digits = stop("d"), names = FALSE)
#-- mean-trim-not-read-in-aggregate
k <- 0; d <- data.frame(a = c("x", "y"), b = 1:2)
r <- suppressWarnings(aggregate(d["a"], list(c(1, 1)), mean, trim = { k <- k + 1; 0 }, na.rm = { k <- k + 10; TRUE })); r; k
r <- suppressWarnings(aggregate(d, list(c(1, 1)), mean, trim = { k <- k + 1; 0 })); r; k
#-- quantile-errors-before-its-arguments-in-aggregate
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); g <- list(c(1, 1, 2, 2))
m(aggregate(c(NA, 2, 3, 4), g, quantile, names = stop("n"))); m(aggregate(1:4, g, quantile, probs = 2, names = stop("n"))); m(aggregate(1:4, g, quantile, names = "a")); m(aggregate(1:4, g, quantile, names = NA)); m(aggregate(1:4, g, quantile, names = stop("n")))
#-- dot-error-in-the-second
k <- 0; D <- function() { k <<- k + 1; if (k == 2) stop("second"); data.frame(x = k, g = 1) }
aggregate(. ~ g, D(), sum)
#-- dot-error-in-the-first
D <- function() stop("first"); aggregate(. ~ g, D(), sum)
#-- dot-no-such-data
aggregate(. ~ g, nosuch, sum)
#-- data-error-inside-a-function
D <- function() stop("e"); f <- function() aggregate(x ~ g, D(), sum); f()
