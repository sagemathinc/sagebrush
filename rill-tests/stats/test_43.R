# Rill corpus: the arguments quantile() and mean() read, and those they never do (Codex on train 6)
#-- quantile-digits-only-for-names
k <- 0; r <- quantile(1:2, names = FALSE, digits = { k <- 1; 5 }); k; r
quantile(1:2, names = FALSE, digits = stop("d")); quantile(1:2, probs = NULL, digits = stop("d")); quantile(1:2, type = 1, names = FALSE, digits = stop("d")); quantile(c(1, NA), na.rm = TRUE, names = FALSE, digits = 0); quantile(numeric(0), names = FALSE, digits = stop("d"))
quantile(digits = stop("d"), names = FALSE, x = 1:2); quantile(as.difftime(1:2, units = "hours"), names = FALSE, digits = stop("d"))
#-- quantile-errors-in-their-order
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
m(quantile(1:2, type = 10, na.rm = stop("r"), probs = stop("p"), names = stop("n"))); m(quantile(c(1, NA), type = 10)); m(quantile(c(1, NA), probs = stop("p"), names = stop("n"), digits = stop("d"))); m(quantile(c(1, NA), probs = 2)); m(quantile(1:2, na.rm = stop("r"), probs = stop("p"))); m(quantile(1:2, na.rm = stop("r"), type = stop("t")))
m(quantile(1:2, probs = 2, names = stop("n"), digits = stop("d"))); m(quantile(1:2, probs = NULL, names = stop("n"))); m(quantile(1:2, names = stop("n"), digits = stop("d"))); m(quantile(1:2, digits = stop("d"))); m(quantile(1:2, digits = 0))
m(quantile(factor("a"), probs = stop("p"), na.rm = stop("r"))); m(quantile(factor("a"), type = stop("t")))
#-- quantile-of-strings
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
m(quantile("a", names = stop("n"))); m(quantile("a", digits = stop("d"))); m(quantile("a", probs = stop("p"))); m(quantile("a", type = 1, names = stop("n"))); m(quantile("a", type = 1, digits = stop("d"))); m(quantile("a", type = 1, names = FALSE, digits = 0)); m(quantile(c("a", NA), names = stop("n")))
#-- quantile-kinds-of-names
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
m(quantile(1:2, names = NA)); m(quantile(1:2, names = NULL)); m(quantile(1:2, names = list(TRUE))); m(quantile(1:2, names = "FALSE", digits = stop("d"))); m(quantile(1:2, names = c(TRUE, FALSE))); m(quantile(1:2, names = logical(0)))
quantile(1:2, names = 0L, digits = stop("d")); quantile(1:2, names = 2); quantile(1:2, names = 1i); quantile(1:2, probs = NULL, names = NA); m(quantile(1:2, probs = NULL, names = "a")); quantile(1:2, probs = NULL, names = logical(0))
#-- quantile-through-other-functions
k <- 0; f <- function(x, ...) quantile(x, ...); f(1:2, names = FALSE, digits = stop("d")); sapply(split(1:4, c(1, 1, 2, 2)), quantile, names = FALSE, digits = { k <- k + 1; 5 }); k
apply(matrix(1:4, 2), 1, quantile, names = FALSE, digits = { k <- k + 1; 5 }); k; tapply(1:4, c(1, 1, 2, 2), quantile, .5, names = FALSE, digits = stop("d")); do.call("quantile", list(1:2, names = FALSE, digits = quote(stop("d"))))
with(data.frame(x = 1:2), quantile(x, names = FALSE, digits = stop("d"))); f <- function(x, d) quantile(x, names = FALSE, digits = d); f(1:2)
#-- mean-reads-trim-only-of-numbers
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"), warning = function(w) cat("W:", conditionMessage(w), "\n"))
k <- 0; m(mean("a", trim = { k <- 1; 0 }, na.rm = { k <- 2; TRUE })); k; m(mean("a", trim = stop("t"), na.rm = stop("n"))); m(mean(factor(1), trim = stop("t"))); m(mean(NULL, trim = stop("t"))); m(mean(trim = stop("t"), x = "a"))
m(mean(1:3, trim = stop("t"), na.rm = stop("n"))); m(mean(c(1, NA), trim = stop("t"))); m(mean(numeric(0), trim = stop("t"))); m(mean(TRUE, trim = stop("t"))); m(mean(1i, trim = stop("t"))); m(mean(as.Date(1), trim = stop("t")))
#-- mean-trim-through-other-functions
k <- 0; r <- suppressWarnings(sapply(list("a", 1), mean, trim = { k <- k + 1; 0 })); r; k; suppressWarnings(sapply(list("a", "b"), mean, trim = stop("t")))
f <- function(x, ...) { y <- mean(x, ...); y }; f("a", trim = stop("t")); f <- function(x, t) mean(x, trim = t); f("a")
#-- mean-visible-after-an-argument
mean(1:3, trim = invisible(0)); mean("a", na.rm = invisible(TRUE)); quantile(1:2, digits = invisible(3)); quantile(1:2, names = invisible(FALSE))
#-- filter-of-numbers
Filter(function(i) c(i - 1, NaN, NA), 1:3); Filter(function(i) i > 1, c(a = 1, b = 2)); Filter(function(i) i - 1L, 1:3); Filter(function(i) if (i > 1) 0.5 else NA, 1:3); Filter(function(i) c(TRUE, 0, 2)[i], 1:3)
#-- quantile-of-dates-by-type-one
quantile(as.Date(1:2), type = 1, names = FALSE, digits = stop("d"))
