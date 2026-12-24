#-- C5-table
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(table(c("a", "a", "b"))))), error = e)
tryCatch(suppressWarnings(see(factor(2L, levels = table(c("a", "a"))))), error = e)
#-- C5-class-by-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(100000L, levels = I(1e5)))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, levels = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, exclude = I(1e5)))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, exclude = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, levels = as.difftime(1e5, units = "mins")))), error = e)
#-- C5-malformed-empty
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(structure(NA_integer_, levels = character(0), class = "factor")))), error = e)
#-- C5-nmax-first
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(5, 1, 7, 8), nmax = c("2", "x")))), error = e)
tryCatch(suppressWarnings(see(factor(c(5, 1, 7, 8), nmax = c(NA, 2)))), error = e)
tryCatch(suppressWarnings(see(factor(c(5, 1, 7, 8), nmax = c("x", "2")))), error = e)
tryCatch(suppressWarnings(see(factor(c(5, 1, 7, 8), nmax = c(3.9, 1)))), error = e)
#-- C5-collate-alike
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a\001b", "ab", "aB", "a\001b")))), error = e)
tryCatch(suppressWarnings(see(factor(c("ab", "a\001b")))), error = e)
#-- C5-list-equal
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(list(1, 1L)))), error = e)
tryCatch(suppressWarnings(see(factor(list(1, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(list(1:2, 1:2)))), error = e)
tryCatch(suppressWarnings(see(factor(list(NaN, NaN)))), error = e)
#-- C5-index-types
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor("a")[quote(a + b)])), error = e)
tryCatch(suppressWarnings(see(factor("a")[~a])), error = e)
tryCatch(suppressWarnings(see(factor(c(q = "a"))[as.difftime(1, units = "mins")])), error = e)
#-- C5-nan-complex
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(complex(real = NaN, imaginary = 1), complex(real = 1, imaginary = NaN), complex(real = NaN, imaginary = 1))))), error = e)
tryCatch(suppressWarnings(see(factor(c(complex(real = NA, imaginary = 1), 2i, NA, 1i)))), error = e)
#-- C5-labels-count-texts
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(0.3, 0.1 + 0.2, 1), labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c(0.3, 0.1 + 0.2, 1), labels = c("x", "y", "z")))), error = e)
tryCatch(suppressWarnings(see(factor(factor(c("a", "q", NA), levels = c(NA, "a"), exclude = NULL), labels = "L", exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(1:2, levels = NULL, labels = NA))), error = e)
#-- C5-errors-first
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:2, levels = quote(a), labels = 1:9))), error = e)
tryCatch(suppressWarnings(see(factor(1:2, levels = c(1, 1), labels = 1:9))), error = e)
tryCatch(suppressWarnings(see(factor(1:2, levels = c(1, 1), ordered = NA))), error = e)
tryCatch(suppressWarnings(see(factor("a")[c(-1, 2), drop = NA])), error = e)
#-- gl-n-wrong-k-missing
f <- function(expr, ...) tryCatch(expr, error = function(e, ...) cat(conditionMessage(e), "\n"))
f(gl(-1)); f(gl(NA)); f(gl(NULL)); f(gl(2))
#-- gl-n-wrong-k-missing-several
f <- function(expr, ...) tryCatch(expr, error = function(e, ...) cat(conditionMessage(e), "\n"))
f(gl(2:3)); f(gl("a"))
#-- gl-codes-wrap
as.integer(gl(3, 2, 14)); as.integer(gl(2, 3, 13)); as.integer(gl(4, 1, 3))
#-- gl-length-limits
f <- function(expr, ...) tryCatch(length(expr), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(gl(2, 1, -0.9999999)); f(gl(2, 1, -1.0000001)); f(gl(2, 1, 1e300)); f(gl(2, 1, "4.9")); f(gl(2, 1, " 3 "))
