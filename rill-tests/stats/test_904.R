#-- p-na-date
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- as.Date("2024-01-01") + 0:3
show(quantile(x, c(NA, 0.5), type = 1))
x <- factor(c("a", "b"), ordered = TRUE)
show(quantile(x, c(NA, 0.5), type = 1))
show(quantile(x, c(NA, 0.5), type = 1, names = FALSE))
#-- p-na-storage
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
say <- function(...) tryCatch(cat(..., "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (ty in 1:9) say(typeof(quantile(1:4, c(NA, 0.5), type = ty)))
cat("\n")
bits(quantile(1:4, c(NA, NaN)))
show(is.nan(quantile(1:4, c(NA, NaN, 0.5), names = FALSE)))
#-- p-empty-structure
look <- function(expr, ...) tryCatch(str(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
look(quantile(1:4, numeric(0)))
look(quantile(1:4, numeric(0), names = FALSE))
look(quantile(1:4, numeric(0), type = 2))
look(quantile(1:4, NULL))
#-- p-dim
look <- function(expr, ...) tryCatch(str(expr), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
look(quantile(c(1, 2, 4), matrix(c(0.1, 0.5), 1), names = FALSE))
look(quantile(c(1, 2, 4), c(a = 0.5), names = FALSE))
#-- p-many
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(length(names(quantile(1:10, seq(0, 1, length.out = 101)))))
show(names(quantile(1:10, seq(0, 1, length.out = 101)))[c(1:12, 100, 101)])
show(names(quantile(1:10, seq(0, 1, length.out = 201)))[1:12])
#-- r-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = NA))
show(quantile(c(1, 2, 3), 0.5, na.rm = NA))
#-- r-null
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = NULL))
show(quantile(c(1, 2, 3), 0.5, na.rm = NULL))
#-- r-zero
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = 0))
show(quantile(c(1, 2, 3), 0.5, na.rm = 0))
#-- r-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = 1))
show(quantile(c(1, 2, 3), 0.5, na.rm = 1))
#-- r-two
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = 2))
show(quantile(c(1, 2, 3), 0.5, na.rm = 2))
#-- r-strT
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = "TRUE"))
show(quantile(c(1, 2, 3), 0.5, na.rm = "TRUE"))
#-- r-strword
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = "yes"))
show(quantile(c(1, 2, 3), 0.5, na.rm = "yes"))
#-- r-vec
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = c(TRUE, FALSE)))
show(quantile(c(1, 2, 3), 0.5, na.rm = c(TRUE, FALSE)))
#-- r-vecF
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = c(FALSE, TRUE)))
show(quantile(c(1, 2, 3), 0.5, na.rm = c(FALSE, TRUE)))
#-- r-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = logical(0)))
show(quantile(c(1, 2, 3), 0.5, na.rm = logical(0)))
#-- r-list
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, NA, 3), 0.5, na.rm = list(TRUE)))
show(quantile(c(1, 2, 3), 0.5, na.rm = list(TRUE)))
#-- r-all-removed
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(NA, NaN), na.rm = TRUE))
show(quantile(NA, na.rm = TRUE, type = 1))
show(quantile(NA_integer_, na.rm = TRUE))
show(quantile(c(NA, NaN), na.rm = TRUE, type = 2))
#-- r-count
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 1))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 2))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 3))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 4))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 5))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 6))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 7))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 8))
bits(quantile(c(5, NA, 1, NaN, 9, 2), c(0.1, 0.5), na.rm = TRUE, type = 9))
#-- r-attr
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(a = 1, b = NA, c = 5), na.rm = TRUE))
show(quantile(factor(c("a", NA, "b"), ordered = TRUE), 0.5, na.rm = TRUE, type = 1))
show(quantile(factor(c("a", NA, "b"), ordered = TRUE), 0.5, type = 1))
#-- n-digits-1
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 1)))
#-- n-digits-2
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 2)))
#-- n-digits-3
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 3)))
#-- n-digits-7
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 7)))
#-- n-digits-8
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 8)))
#-- n-digits-15
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 15)))
#-- n-digits-16
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 16)))
#-- n-digits-17
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 17)))
#-- n-digits-22
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 22)))
#-- n-digits-23
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 23)))
#-- n-digits-60
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 60)))
#-- n-digits-100
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.975, 0.99999, 2/3, 1e-5), digits = 100)))
#-- n-digits-zero
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = 0))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = 0))
#-- n-digits-half
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = 0.5))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = 0.5))
#-- n-digits-below
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = 0x1.fffffffffffffp-1))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = 0x1.fffffffffffffp-1))
#-- n-digits-neg
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = -1))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = -1))
#-- n-digits-vec
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = c(3, 5)))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = c(3, 5)))
#-- n-digits-vecbad
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = c(3, 0)))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = c(3, 0)))
#-- n-digits-frac
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = 3.9))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = 3.9))
#-- n-digits-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = numeric(0)))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = numeric(0)))
#-- n-digits-inf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = Inf))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = Inf))
#-- n-digits-huge
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(1:5, c(1/3, 0.5), digits = 1e10))
show(quantile(1:5, c(1/3, 0.5), names = FALSE, digits = 1e10))
#-- n-option-digits3
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
options(digits = 3)
show(names(quantile(1:5, c(1/3, 0.5, 0.125, 1e-7, 1))))
#-- n-option-digits15
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
options(digits = 15)
show(names(quantile(1:5, c(1/3, 0.5, 0.125, 1e-7, 1))))
#-- n-option-scipenpos
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
options(scipen = 20)
show(names(quantile(1:5, c(1/3, 0.5, 0.125, 1e-7, 1))))
#-- n-option-scipenneg
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
options(scipen = -20)
show(names(quantile(1:5, c(1/3, 0.5, 0.125, 1e-7, 1))))
#-- n-option-outdec
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1/3, 0.5, 0.125, 1e-7, 1))))
#-- n-together
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(0.1, 0.25, 1/3))))
show(names(quantile(1:5, c(0.1, 0.25))))
show(names(quantile(1:5, 0.1)))
show(names(quantile(1:5, c(1e-10, 1))))
#-- n-small
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(1e-3, 1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-15, 1e-300, 0))))
#-- n-near-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, 1 - 10^-(2:12))))
show(names(quantile(1:5, 1 - 10^-(2:12), digits = 15)))
#-- n-product
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(0.07, 0.14, 0.28, 0.29, 0.55, 0.56, 0.57, 0.58), digits = 15)))
show(names(quantile(1:5, c(0.07, 0.14, 0.28, 0.29, 0.55, 0.56, 0.57, 0.58), digits = 16)))
show(names(quantile(1:5, c(0.07, 0.14, 0.28, 0.29, 0.55, 0.56, 0.57, 0.58), digits = 17)))
#-- n-half-digit
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(names(quantile(1:5, c(0.12345665, 0.12345675, 0.123456749, 0.0000123456789))))
#-- n-names-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = NA))
show(quantile(c(1, 2, 4), type = 1, names = NA))
#-- n-names-zero
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = 0))
show(quantile(c(1, 2, 4), type = 1, names = 0))
#-- n-names-one
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = 1))
show(quantile(c(1, 2, 4), type = 1, names = 1))
#-- n-names-null
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = NULL))
show(quantile(c(1, 2, 4), type = 1, names = NULL))
#-- n-names-string
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = "a"))
show(quantile(c(1, 2, 4), type = 1, names = "a"))
#-- n-names-strT
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = "TRUE"))
show(quantile(c(1, 2, 4), type = 1, names = "TRUE"))
#-- n-names-vec
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = c(TRUE, FALSE)))
show(quantile(c(1, 2, 4), type = 1, names = c(TRUE, FALSE)))
#-- n-names-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = logical(0)))
show(quantile(c(1, 2, 4), type = 1, names = logical(0)))
#-- n-names-false
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = FALSE))
show(quantile(c(1, 2, 4), type = 1, names = FALSE))
#-- n-names-list
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1, 2, 4), names = list(TRUE)))
show(quantile(c(1, 2, 4), type = 1, names = list(TRUE)))
#-- n-print
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
show(quantile(c(1.123456789, 2, 300), c(0.1, 0.5, 0.999)))
show(quantile(c(a = 1), 0.5))
show(quantile(1:3, c(0.12345678, 1), digits = 3))
#-- t-values-1
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 1))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 1))
#-- t-short-1
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 1))
#-- t-values-2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 2))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 2))
#-- t-short-2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 2))
#-- t-values-3
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 3))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 3))
#-- t-short-3
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 3))
#-- t-values-4
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 4))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 4))
#-- t-short-4
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 4))
#-- t-values-5
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 5))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 5))
#-- t-short-5
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 5))
#-- t-values-6
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 6))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 6))
#-- t-short-6
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 6))
#-- t-values-7
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 7))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 7))
#-- t-short-7
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 7))
#-- t-values-8
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 8))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 8))
#-- t-short-8
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 8))
#-- t-values-9
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, seq(0, 1, by = 0.05), type = 9))
bits(quantile(x[1:3], seq(0, 1, length.out = 13), type = 9))
#-- t-short-9
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
for (n in 1:4) bits(quantile(2^(1:n), c(0, 0.01, 0.1, 0.2, 0.5, 0.8, 0.9, 0.99, 1), type = 9))
#-- f-limit-1
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.3333333333333p-2, 0x1.3333333333334p-2)
bits(quantile(x, p, type = 1))
bits(quantile(x, p, type = 1, fuzz = 0))
#-- f-limit-2
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.333333333332dp-2, 0x1.333333333332ep-2, 0x1.3333333333333p-2, 0x1.3333333333334p-2)
bits(quantile(x, p, type = 2))
bits(quantile(x, p, type = 2, fuzz = 0))
#-- f-limit-3
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.6666666666661p-2, 0x1.6666666666662p-2, 0x1.6666666666666p-2, 0x1.6666666666667p-2)
bits(quantile(x, p, type = 3))
bits(quantile(x, p, type = 3, fuzz = 0))
#-- f-limit-4
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.333333333332dp-2, 0x1.333333333332ep-2, 0x1.3333333333334p-2, 0x1.3333333333335p-2)
bits(quantile(x, p, type = 4))
bits(quantile(x, p, type = 4, fuzz = 0))
#-- f-limit-5
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.ffffffffffff5p-3, 0x1.ffffffffffff6p-3, 0x1.0000000000001p-2, 0x1.0000000000002p-2)
bits(quantile(x, p, type = 5))
bits(quantile(x, p, type = 5, fuzz = 0))
#-- f-limit-6
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.1745d1745d16fp-2, 0x1.1745d1745d17p-2, 0x1.1745d1745d175p-2, 0x1.1745d1745d176p-2)
bits(quantile(x, p, type = 6))
bits(quantile(x, p, type = 6, fuzz = 0))
#-- f-limit-8
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.084210842107fp-2, 0x1.084210842108p-2, 0x1.0842108421085p-2, 0x1.0842108421086p-2)
bits(quantile(x, p, type = 8))
bits(quantile(x, p, type = 8, fuzz = 0))
#-- f-limit-9
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
p <- c(0x1.063e7063e705ep-2, 0x1.063e7063e705fp-2, 0x1.063e7063e7065p-2, 0x1.063e7063e7066p-2)
bits(quantile(x, p, type = 9))
bits(quantile(x, p, type = 9, fuzz = 0))
#-- t-3-even-odd
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
bits(quantile(x, c(0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95), type = 3))
bits(quantile(x, c(0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95), type = 3, fuzz = 0))
bits(quantile(c(1, 2), c(0.24, 0.25, 0.26, 0.74, 0.75, 0.76), type = 3))
#-- t-1-2-jumps
bits <- function(expr, ...) tryCatch(cat(sprintf("%a", as.vector(expr)), "\n"), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- 2^(0:3)
p <- c(0.24, 0.25, 0.26, 0.5, 0.75, 0.76, 1)
for (ty in 1:3) bits(quantile(x, p, type = ty))
#-- t-is-zero
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 0))
#-- t-is-ten
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 10))
#-- t-is-neg
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = -1))
#-- t-is-below
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 0x1.fffffffffffffp-1))
#-- t-is-abovenine
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = 0x1.2000000000001p+3))
#-- t-is-na
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = NA))
#-- t-is-naint
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = NA_integer_))
#-- t-is-nan
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = NaN))
#-- t-is-null
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = NULL))
#-- t-is-string
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = "7"))
#-- t-is-string1
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = "1"))
#-- t-is-word
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = "a"))
#-- t-is-vec
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = c(7, 8)))
#-- t-is-vec1
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = c(1, 2)))
#-- t-is-true
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = TRUE))
#-- t-is-false
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = FALSE))
#-- t-is-inf
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = Inf))
#-- t-is-empty
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = integer(0)))
#-- t-is-factor
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = factor(7)))
#-- t-is-list
show <- function(expr, ...) tryCatch(suppressWarnings(print(expr)), error = function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = ""))
x <- c(1, 2, 4, 8, 16)
show(quantile(x, c(0.3, 0.5), type = list(7)))
