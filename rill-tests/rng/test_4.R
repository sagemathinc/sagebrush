# Rill corpus: runif()/rnorm() argument order and sample()/sample.int()'s checks of size and replace (#16132).
# Recorded on R 4.5.3.  Each case runs in a fresh session.
#-- runif-rnorm-formal-order
set.seed(1); print(runif(n = 1, max = runif(1), min = runif(1)), digits = 17)
set.seed(1); print(rnorm(sd = runif(1), mean = runif(1), n = 1), digits = 17)
f <- function(name, x) { cat(name, ""); x }
set.seed(1); x <- runif(max = f("max", 2), min = f("min", 1), n = f("n", 1)); cat("\n")
set.seed(1); x <- rnorm(sd = f("sd", 2), mean = f("mean", 1), n = f("n", 1)); cat("\n")
set.seed(1); x <- runif(f("n", 1), f("min", 0), f("max", 1)); cat("\n")
#-- size-forms
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(1)
g(sample(5, c(2, 3))); g(sample.int(5, c(NA, 2))); g(sample.int(5, c(2, 3), replace = TRUE))
g(sample.int(5, 2i)); g(sample.int(5, list(2))); g(sample.int(5, integer(0))); g(sample.int(5, NULL))
g(sample.int(5, NA)); g(sample.int(5, TRUE))
g(sample.int(5, NA_integer_)); g(sample(5, NA_integer_)); g(sample.int(5, NaN)); g(sample(c("a", "b"), NaN))
g(sample.int(5, Inf)); g(sample.int(5, -Inf)); g(sample.int(5, -1))
sample.int(5, -0.5); sample.int(5, -0.9999); sample.int(5, -1e-300); sample.int(1e8, -0.5, replace = TRUE)
sample.int(5, "2"); sample.int(5, "2.9"); sample.int(5, " 3 "); sample.int(5, "-0.5"); sample(5, "2")
#-- size-coercion-warning
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(5, "x"))
#-- replace-forms
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(1); g(sample.int(5, 2, replace = c(FALSE, TRUE))); g(sample.int(5, 2, replace = c(TRUE, TRUE)))
set.seed(1); sample.int(5, 5, replace = 1i)
set.seed(1); sample.int(5, 5, replace = 0i)
set.seed(1); g(sample.int(5, 5, replace = NA_complex_))
set.seed(1); sample.int(5, 2, replace = "TRUE")
set.seed(1); sample.int(1e8, 3, replace = 1i)
set.seed(1); sample.int(1e8, 2, replace = 0i)
#-- large-population-checks
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(1)
g(sample.int(1e8, 2, replace = "TRUE")); g(sample.int(1e8, 2, replace = "FALSE"))
g(sample.int(1e8, 2, replace = c(TRUE, FALSE))); g(sample.int(1e8, c(2, 3)))
g(sample.int(1e8, NA)); g(sample.int(1e8, NA_integer_)); g(sample.int(1e8, NaN))
g(sample.int(1e8, NA_integer_, replace = TRUE)); g(sample.int(1e8, NA_real_, replace = TRUE))
g(sample.int(1e8, 3, replace = NA_complex_)); g(sample.int(1e8, Inf)); g(sample.int(1e8, -1))
#-- error-size-na
sample.int(5, NA_integer_)
#-- error-size-nan-via-sample
sample(c("a", "b"), NaN)
#-- error-size-infinite
sample.int(5, -Inf)
#-- error-replace-string-large
sample.int(1e8, 2, replace = "TRUE")
#-- error-replace-string-large-via-sample
sample(1e8, 2, replace = "TRUE")
#-- error-replace-length-large
sample.int(1e8, 2, replace = c(TRUE, FALSE))
#-- error-size-length-large
sample(1e8, c(2, 3))
#-- error-size-coercion
sample.int(5, "x")
#-- size-strings
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(7)
sample.int(5, "0x2"); sample.int(5, "0X1p1"); sample.int(5, "\t2\n")
g(sample.int(5, "NaN")); g(sample.int(5, "nan")); g(sample.int(5, "-Inf")); g(sample.int(5, "inf")); g(sample.int(5, "INF"))
g(sample.int(5, "")); g(sample.int(5, " "))
#-- size-strings-coercion-warnings
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(5, "2 ")); g(sample.int(5, "1d1")); g(sample.int(5, "1e3x"))
#-- size-precedence-and-bounds
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(sample.int(5, c(NA, 2), c(FALSE, TRUE))); g(sample.int(5, numeric(0), NA))
g(sample.int(5, 2^52 + 1)); g(sample.int(5, "1e308", TRUE))
#-- large-population-hash-chain
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
set.seed(7); sample.int(1e8, TRUE); sample.int(1e8, FALSE); sample(1e8, "2.9"); sample.int(1e8, -0.5); sample.int(1e8, "-0.5")
g(sample.int(1e8, "9", NA)); g(sample.int(NA, "2")); g(sample.int(1e8, 2i)); g(sample.int(1e8, c(1i, 2i)))
g(sample.int(1e8, list(1, 2))); g(sample.int(1e8, integer(0))); g(sample.int(1e8, NULL))
g(sample.int(1e8, 2, logical(0))); g(sample.int(1e8, NA_character_)); g(sample.int(1e8, 2, list(TRUE)))
g(sample.int(1e8, 3e9)); g(sample.int(1e8, Inf))
set.seed(7); g(sample.int(1e8, runif(1), NULL)); runif(1)
#-- error-large-population-negative-infinite
sample.int(1e8, -Inf)
#-- error-large-population-size-string-range
sample.int(1e8, "1e10")
#-- error-large-population-complex-size
sample(1e8, 2i)
