#-- A1-empty-types
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(character(0)))), error = e)
tryCatch(suppressWarnings(see(factor(integer(0)))), error = e)
tryCatch(suppressWarnings(see(factor(logical(0)))), error = e)
tryCatch(suppressWarnings(see(factor(list()))), error = e)
tryCatch(suppressWarnings(see(factor(factor(character(0))))), error = e)
tryCatch(suppressWarnings(see(factor(factor("a")[0]))), error = e)
tryCatch(suppressWarnings(see(factor(as.Date(character(0))))), error = e)
#-- A1-missing
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor())), error = e)
tryCatch(suppressWarnings(see(ordered())), error = e)
#-- A1-null
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(NULL))), error = e)
tryCatch(suppressWarnings(see(ordered(NULL))), error = e)
#-- A2-encoding
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
x <- c("caf\u00e9", "cafe", "caf\u00e9", "\u00e9t\u00e9")
y <- c("caf\u00e9", "cafe\u0301", "\u4e2d")
go(as.integer(factor(x)))
go(nlevels(factor(x)))
go(as.integer(factor(y, levels = y[2:1])))
go(nlevels(factor(y, levels = y)))
#-- A2-na-strings
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("b", NA, "NA", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("b", NA, "NA", "a"), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(NA_character_))), error = e)
tryCatch(suppressWarnings(see(factor("NA"))), error = e)
#-- A2-strings
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("b", "a", "b", "c")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "B", "A", "b", "10", "9", "_", "", " ", "a b", "ab", "é", "z")))), error = e)
#-- A3-complex
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(2+1i, 1-1i, 1+0i, NA, 1-2i)))), error = e)
#-- A3-integers
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(10L, 9L, -1L, 0L, NA, 9L)))), error = e)
tryCatch(suppressWarnings(see(factor(c(100000L, 1000000L, 123456L)))), error = e)
#-- A3-logical
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE, NA, TRUE)))), error = e)
tryCatch(suppressWarnings(see(factor(NA))), error = e)
tryCatch(suppressWarnings(see(factor(TRUE))), error = e)
#-- A4-big
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(2^53, 2^53 + 2, 2^53 - 1, 123456789012345, 1234567890123456)))), error = e)
#-- A4-big-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(levels(factor(c(1234567890123456, 1234567890123457, 1e15 + 1, 1e16 + 2, 1e17, 123456789012345678, 1.5e15, 2^70, 2^53 + 4, 1e15 + 0.25, 999999999999999.5))))), error = e)
#-- A4-doubles
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(2.5, -1, 10, 9, 0.1, 1/3)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1e5, 100000, 1e15, 1e16, 123456.789, 1e-5, 1e-4, 1e300)))), error = e)
#-- A4-limit
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(1, 1 + 2^-52)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 1 + 4e-15)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 1 + 5e-15)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 1 + 6e-15)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 1 + 1e-14)))), error = e)
#-- A4-limit-between
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(1 + 6e-15, 5, 1, 1 + 4e-15, 1 + 1e-14, 0)))), error = e)
#-- A4-nonfinite
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(NaN, NA, Inf, -Inf, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(c(NaN, NA, Inf, -Inf, 1), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c(NA, NaN, 1), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c(NA, NaN, 1), exclude = NaN))), error = e)
tryCatch(suppressWarnings(see(factor(c(NA, NaN, 1), exclude = NA))), error = e)
#-- A4-options
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(options(scipen = 100)), error = e)
tryCatch(suppressWarnings(see(factor(c(1e5, 1e-10)))), error = e)
tryCatch(suppressWarnings(options(scipen = 0, digits = 3)), error = e)
tryCatch(suppressWarnings(see(factor(c(1/3, 123.456789)))), error = e)
tryCatch(suppressWarnings(see(factor(1.5))), error = e)
#-- A4-sum
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(0.1 + 0.2, 0.3)))), error = e)
tryCatch(suppressWarnings(see(factor(c(0.3, 0.1 + 0.2)))), error = e)
#-- A4-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(levels(factor(c(0.1234567890123456, 1e15 + 0.5, 123456789012345.6, 2^60, 1e22, 1e10/3, 1e5 + 0.1, 1e-300, 4.9406564584124654e-324, 1.7976931348623157e308))))), error = e)
tryCatch(suppressWarnings(see(levels(factor(c(100000, 200000, 123456, 1200000, 1e6, 0.0001, 0.00012, 0.00001234, 1e-15, 3e9))))), error = e)
tryCatch(suppressWarnings(see(levels(factor(c(1/3+1i, 1e5+0i, 0.1+0.2+0i))))), error = e)
tryCatch(suppressWarnings(see(as.integer(factor(c(1 + 22 * 2^-52, 1, 1 + 23 * 2^-52))))), error = e)
tryCatch(suppressWarnings(see(as.integer(factor(c(1 - 45 * 2^-53, 1, 1 - 46 * 2^-53, 1 - 4 * 2^-53, 1 - 5 * 2^-53))))), error = e)
tryCatch(suppressWarnings(see(levels(factor(c(1 - 45 * 2^-53, 1, 1 - 46 * 2^-53, 1 - 4 * 2^-53, 1 - 5 * 2^-53))))), error = e)
#-- A4-zero
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(0, -0)))), error = e)
tryCatch(suppressWarnings(see(factor(-0))), error = e)
#-- A5-date
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(as.Date(c("2024-03-01", "2023-12-31", NA, "2024-03-01"))))), error = e)
tryCatch(suppressWarnings(see(factor(as.Date(c(0.5, 0.2, 1.1), origin = "1970-01-01")))), error = e)
#-- A5-difftime
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(as.difftime(c(10, 9, 10), units = "mins")))), error = e)
#-- A5-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(as.difftime(c(1.5, 1/3), units = "hours")))), error = e)
tryCatch(suppressWarnings(see(factor(as.Date(c(1, NA)), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(as.Date(c(1, Inf, -Inf, NaN)), exclude = NULL))), error = e)
#-- A5-other-classes
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(I(c("b", "a"))))), error = e)
tryCatch(suppressWarnings(see(factor(I(100000L), levels = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(noquote(c("b", "a"))))), error = e)
#-- A6-codes-double
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- suppressWarnings(factor(c("a", "b")) / ordered("a"))
go(typeof(f))
go(factor(f))
go(factor(f, levels = "a"))
f <- suppressWarnings(factor(c("a", "b")) + ordered("a"))
go(factor(f))
#-- A6-codes-not-integer
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- c(1.5, 2)), error = e)
tryCatch(suppressWarnings(see(f)), error = e)
tryCatch(suppressWarnings(f <- factor(c("a", "b"))), error = e)
tryCatch(suppressWarnings(see(typeof(f))), error = e)
tryCatch(suppressWarnings(see(f)), error = e)
tryCatch(suppressWarnings(f <- factor(c("a", "b"))), error = e)
tryCatch(suppressWarnings(see(f)), error = e)
tryCatch(suppressWarnings(f <- factor(c("a", "b"))), error = e)
tryCatch(suppressWarnings(see(typeof(f + 0))), error = e)
tryCatch(suppressWarnings(f <- factor(c("a", "b"))), error = e)
tryCatch(suppressWarnings(see({f <- unclass(f); f[1] <- 1.5; f})), error = e)
#-- A6-codes-outside
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- tryCatch(structure(c(1L, 3L), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(c(1L, 0L), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(c(3L, 1L, NA), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f, exclude = NULL))
#-- A6-codes-outside-more
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- tryCatch(structure(c(-1L, 1L), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(c(5L, 4L), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(c(2L, 0L, 1L), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(c(3L, 3L), levels = c("a", "b"), class = "factor"), error = e)
go(factor(f))
go(factor(f, levels = "a"))
go(factor(f, levels = c("b", "a")))
go(as.character(f))
go(factor(f, exclude = NULL))
#-- A6-dup-levels
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- tryCatch(structure(1:3, levels = c("a", "b", "a"), class = "factor"), error = e)
go(factor(f))
#-- A6-factor-unused
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("b", "a", "b"), levels = c("z", "b", "a"))), error = e)
tryCatch(suppressWarnings(see(factor(f))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(ordered(f))), error = e)
#-- A6-levels-kinds
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- tryCatch(structure(1:2, levels = c(10, 5), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(1:2, levels = list("b", "a"), class = "factor"), error = e)
go(factor(f))
f <- tryCatch(structure(1:2, levels = NULL, class = "factor"), error = e)
go(factor(f))
#-- A6-na-code
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("a", NA, "b"))), error = e)
tryCatch(suppressWarnings(see(factor(f))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = NULL))), error = e)
#-- A6-na-level
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("a", NA, "b"), exclude = NULL)), error = e)
tryCatch(suppressWarnings(see(f)), error = e)
tryCatch(suppressWarnings(see(factor(f))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = character(0)))), error = e)
#-- A6-na-level-and-code
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- factor(c("a", "zz", NA), levels = c("a", NA), exclude = NULL)
go(f)
go(factor(f))
go(factor(f, exclude = NULL))
#-- A6-na-level-first
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("a", NA, "b"), levels = c(NA, "b", "a"), exclude = NULL)), error = e)
tryCatch(suppressWarnings(see(f)), error = e)
tryCatch(suppressWarnings(see(factor(f))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = NULL))), error = e)
#-- A6-na-level-unused
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- factor(c("a", "a"), levels = c("a", NA), exclude = NULL)
go(factor(f))
go(factor(f, exclude = NULL))
f <- factor(c("a", "zz"), levels = c("a", "b", NA), exclude = NULL)
go(factor(f, exclude = NULL))
#-- A6-ordered
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(o <- ordered(c("lo", "hi"), levels = c("lo", "mid", "hi"))), error = e)
tryCatch(suppressWarnings(see(factor(o))), error = e)
tryCatch(suppressWarnings(see(ordered(o))), error = e)
tryCatch(suppressWarnings(see(factor(o, ordered = FALSE))), error = e)
#-- A6-own-class
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
o <- structure(c(2L, 1L), levels = c("a", "b", "c"), class = c("own", "factor"))
go(factor(o))
go(ordered(o))
#-- A7-data-frame
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(data.frame(a = c(2, 1))))), error = e)
tryCatch(suppressWarnings(see(factor(data.frame(a = c(2, 1), b = 3:4)))), error = e)
#-- A7-list
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(list("b", "a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(list(2, 1L, "a")))), error = e)
tryCatch(suppressWarnings(see(factor(list(1:2, 3)))), error = e)
#-- A7-list-levels
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(list("b", "a", "b"), levels = c("a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(list(1:2, 3), levels = c("3", "1:2")))), error = e)
#-- A7-list-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(list("a", c("b", "c")), levels = c("a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(list(NA, NULL, 1.5), levels = c("NA", "NULL", "1.5")))), error = e)
tryCatch(suppressWarnings(see(factor(list(0.1 + 0.2, 1e5), levels = c(0.3, 1e5)))), error = e)
tryCatch(suppressWarnings(see(factor(list("b"), exclude = "b"))), error = e)
#-- A7-matrix
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(matrix(c("b", "a", "c", "a"), 2)))), error = e)
tryCatch(suppressWarnings(see(factor(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))))), error = e)
#-- A7-single
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(list("a")))), error = e)
tryCatch(suppressWarnings(see(factor(list(1:2)))), error = e)
tryCatch(suppressWarnings(see(factor(list("a", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(list()))), error = e)
tryCatch(suppressWarnings(see(factor(data.frame(a = 1)))), error = e)
tryCatch(suppressWarnings(see(factor(data.frame(a = c("q", "p")), levels = "q"))), error = e)
tryCatch(suppressWarnings(see(factor(data.frame(a = "q", b = "p"), levels = c("p", "q")))), error = e)
tryCatch(suppressWarnings(see(factor(data.frame()))), error = e)
tryCatch(suppressWarnings(see(factor(list(a = "q", b = "p"), levels = c("p", "q")))), error = e)
#-- A8-attribute-order
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(names(attributes(factor(c(u = "b", v = "a")))))), error = e)
tryCatch(suppressWarnings(see(typeof(factor("a")))), error = e)
tryCatch(suppressWarnings(see(typeof(factor(c(1.5))))), error = e)
tryCatch(suppressWarnings(see(oldClass(ordered("a")))), error = e)
#-- A8-factor-attributes
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- factor(c("b", "a"))
go(factor(f))
go(names(attributes(f)))
go(names(attributes(factor(f))))
#-- A8-names
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(u = "b", v = "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c(u = 2, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(factor(c(u = "b", v = "a"))))), error = e)
tryCatch(suppressWarnings(see(names(factor(structure(1:2, names = c("a", NA)))))), error = e)
#-- A8-names-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(structure(1:2, names = c("", ""))))), error = e)
tryCatch(suppressWarnings(see(factor(structure(c("a", "b"), names = c("n", "n"))))), error = e)
tryCatch(suppressWarnings(see(factor(as.Date(c(k = 1, l = 0))))), error = e)
tryCatch(suppressWarnings(see(factor(c(k = TRUE)))), error = e)
tryCatch(suppressWarnings(see(factor(c(k = 1+1i)))), error = e)
tryCatch(suppressWarnings(see(factor(c(a = "x"), levels = "q"))), error = e)
tryCatch(suppressWarnings(see(factor(array(1:8, c(2, 2, 2))))), error = e)
#-- A9-as-character
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
as.character.zz <- function(x, ...) paste0("t", unclass(x) %% 2)
z <- structure(c(3, 1, 2), class = "zz")
go(factor(z))
go(factor(1:3, levels = z))
go(factor(c("t1", "t0"), levels = z[2:3]))
go(factor(1:3, labels = z))
#-- A9-levels-method
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
levels.zz <- function(x, ...) c("q", "p")
z <- structure(c(2, 1), class = "zz")
go(factor(z))
go(factor(c("p", "q"), levels = z))
#-- A9-methods
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
as.character.zz <- function(x, ...) { cat("as.character\n"); paste0("t", unclass(x)) }
unique.zz <- function(x, ...) { cat("unique\n"); structure(unique(unclass(x)), class = "zz") }
xtfrm.zz <- function(x, ...) { cat("xtfrm\n"); -unclass(x) }
`[.zz` <- function(x, ...) { cat("subset\n"); structure(unclass(x)[...], class = "zz") }
levels.zz <- function(x, ...) { cat("levels\n"); NULL }
length.zz <- function(x, ...) { cat("length\n"); length(unclass(x)) }
names.zz <- function(x, ...) { cat("names\n"); NULL }
is.na.zz <- function(x, ...) { cat("is.na\n"); is.na(unclass(x)) }
z <- structure(c(1, 3, 2, 3), class = "zz")
r <- tryCatch(factor(z), error = e)
go(r)
#-- B-date
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(d <- as.Date(c("2024-01-02", "2024-01-01"))), error = e)
tryCatch(suppressWarnings(see(factor(d, levels = d))), error = e)
tryCatch(suppressWarnings(see(factor(d, levels = "2024-01-02"))), error = e)
tryCatch(suppressWarnings(see(factor("2024-01-02", levels = d))), error = e)
tryCatch(suppressWarnings(see(factor(d, levels = 19724))), error = e)
tryCatch(suppressWarnings(see(factor(19724, levels = d))), error = e)
#-- B-duplicated
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "b", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "b", "a", "b", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2), levels = c(1, 2, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "a"), labels = c("x", "y")))), error = e)
#-- B-duplicated-after-exclude
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor("a", levels = c("z", "a", "b", "a"), exclude = "z"))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = c("z", "a", "b", "a")))), error = e)
#-- B-empty-string
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("", "a"), levels = c("", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("", NA), levels = ""))), error = e)
#-- B-equal-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(0.3, 0.1 + 0.2), levels = 0.3))), error = e)
tryCatch(suppressWarnings(see(factor(c(0.3, 0.1 + 0.2), levels = c(0.3, 0.1 + 0.2)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1e5, 100000L), levels = c("1e+05", "100000")))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, levels = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(1e5, levels = 100000L))), error = e)
tryCatch(suppressWarnings(see(factor(c("0.3", "0.30"), levels = 0.3))), error = e)
#-- B-factor
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(l <- factor(c("b", "a"), levels = c("b", "a", "z"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = l))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2), levels = l))), error = e)
tryCatch(suppressWarnings(see(factor(factor(c("a", "b")), levels = l))), error = e)
#-- B-factor-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(l <- factor(c("b", "a", "b"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = l))), error = e)
tryCatch(suppressWarnings(l <- factor(c("b", NA, "a"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), levels = l))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), levels = l, exclude = NULL))), error = e)
tryCatch(suppressWarnings(l <- factor(c("b", NA, "a"), exclude = NULL)), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), levels = l, exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), levels = l))), error = e)
tryCatch(suppressWarnings(see(factor(c(10, 20), levels = factor(c(20, 10))))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = ordered(c("b", "a"))))), error = e)
#-- B-function
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(g <- function(...) 1), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = g))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = quote(a)))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = new.env()))), error = e)
#-- B-grid-types
X <- list(int = 1:2, dbl = c(1, 2.5), str = c("1", "TRUE"), lgl = c(TRUE, NA), cpl = c(1i, 1), big = 100000L, nan = c(NaN, 1), fac = factor(c("2", "1")), date = as.Date(1), asis = I(1:2), tab = table(c("a", "b", "b")), lst = list(1, "a"), null = NULL)
E <- c(X, list(one = 1, text = "1970-01-02", one5 = "1e+05", d1 = as.Date(2), t1 = table("x"), empty = character(0), na = NA))
for (i in names(X)) for (j in names(E)) cat(i, j, tryCatch(suppressWarnings(as.integer(factor(X[[i]], levels = E[[j]], exclude = NULL))), error = function(e, ...) conditionMessage(e)), "\n")
#-- B-integer-against-double
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(100000L, exclude = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(1e5, exclude = 100000L))), error = e)
tryCatch(suppressWarnings(see(factor(1e5, exclude = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, exclude = "1e+05"))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, exclude = "100000"))), error = e)
tryCatch(suppressWarnings(see(factor(100000L, levels = "1e+05"))), error = e)
tryCatch(suppressWarnings(see(factor(structure(100000L, names = "a"), levels = 1e5))), error = e)
tryCatch(suppressWarnings(see(factor(1L, levels = 1.0000000000000002))), error = e)
tryCatch(suppressWarnings(see(factor(1L, levels = 1.0000000000000002, exclude = 1))), error = e)
tryCatch(suppressWarnings(see(factor(1, levels = 1.0000000000000002))), error = e)
tryCatch(suppressWarnings(see(factor(0.1+0.2, levels = 0.3, exclude = 0.1+0.2))), error = e)
tryCatch(suppressWarnings(see(factor(1e5, levels = 1e5, exclude = 100000L))), error = e)
tryCatch(suppressWarnings(see(factor("1e+05", levels = 1e5, exclude = 100000L))), error = e)
tryCatch(suppressWarnings(see(factor("1", levels = c(1, 2), exclude = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(c(1,2), exclude = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(c(1,2), exclude = 1L))), error = e)
tryCatch(suppressWarnings(see(factor(0.1+0.2, exclude = 0.3))), error = e)
tryCatch(suppressWarnings(see(factor(0.1+0.2, levels = 0.1+0.2, exclude = 0.3))), error = e)
#-- B-integer-plain
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(TRUE, NA), levels = c(1.0000000000000002, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(2L, levels = c("2", "2.0")))), error = e)
tryCatch(suppressWarnings(see(factor(2, levels = 2+0i))), error = e)
tryCatch(suppressWarnings(see(factor(2L, levels = 2+0i))), error = e)
tryCatch(suppressWarnings(see(factor("2", levels = 2+0i))), error = e)
tryCatch(suppressWarnings(see(factor(3000000000, levels = 3e9))), error = e)
tryCatch(suppressWarnings(see(factor(3000000000, levels = "3000000000"))), error = e)
#-- B-list
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = list("b", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = list("b", c("a", "c"))))), error = e)
#-- B-long-levels
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(3, levels = 1:12))), error = e)
#-- B-match-date-time
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
p <- structure(c(0, 3600), class = c("POSIXct", "POSIXt"), tzone = "UTC")
go(match("1970-01-01", p))
go(match("1970-01-01 00:00:00", p))
go(match("1970-01-01 01:00:00", p))
go(match(as.character(p), p))
go(match("1970-01-01", p[1]))
go(match("1970-01-01 00:00:00", p[1]))
go(match("0", p))
go(match("1970-01-02", as.Date(1)))
go(as.character(p))
#-- B-match-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(as.character(100000L))), error = e)
tryCatch(suppressWarnings(see(as.character(1e5))), error = e)
tryCatch(suppressWarnings(see(match("100000", 1e5))), error = e)
tryCatch(suppressWarnings(see(match("1e+05", 1e5))), error = e)
tryCatch(suppressWarnings(see(match("1e5", 1e5))), error = e)
tryCatch(suppressWarnings(see(match("1e+05", 100000L))), error = e)
tryCatch(suppressWarnings(see(match(100000L, 1e5))), error = e)
tryCatch(suppressWarnings(see(match("0.3", 0.1+0.2))), error = e)
tryCatch(suppressWarnings(see(match(1, 1+0i))), error = e)
tryCatch(suppressWarnings(see(match(1L, 1+0i))), error = e)
tryCatch(suppressWarnings(see(match("1", 1+0i))), error = e)
#-- B-na
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c("a", NA)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c("a", NA), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c(NA, "a"), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", NA), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = NA))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), levels = NA, exclude = NULL))), error = e)
#-- B-na-twice
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c("a", NA, NA)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c("a", NA, NA), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, NA), levels = c(1, NA, NaN)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, NA, NaN), levels = c(1, NA, NaN), exclude = NULL))), error = e)
#-- B-names-dim
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c(X = "b", Y = "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = matrix(c("b", "a"), 1)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2), levels = c(X = 2, Y = 1)))), error = e)
#-- B-null
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = character(0)))), error = e)
tryCatch(suppressWarnings(see(factor(NULL, levels = c("a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(levels = c("a", "b")))), error = e)
#-- B-on-factor
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("a", "b", "c"))), error = e)
tryCatch(suppressWarnings(see(factor(f, levels = c("c", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(f, levels = 1:3))), error = e)
tryCatch(suppressWarnings(see(factor(f, levels = rev(levels(f))))), error = e)
tryCatch(suppressWarnings(see(factor(ordered(f), levels = c("c", "b", "a")))), error = e)
#-- B-order
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = c("c", "a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = c("c", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("c", "b", "a", "d")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), c("b", "a")))), error = e)
#-- B-other-class-levels
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(as.difftime(c(1, 2), units = "mins"), levels = as.difftime(c(2, 1), units = "mins")))), error = e)
tryCatch(suppressWarnings(see(factor(as.difftime(c(1, 2), units = "mins"), exclude = as.difftime(1, units = "mins")))), error = e)
tryCatch(suppressWarnings(see(factor(c("b", "a"), levels = I(c("b", "a"))))), error = e)
tryCatch(suppressWarnings(see(factor(1:2, levels = I(2:1)))), error = e)
tryCatch(suppressWarnings(see(factor(c("b", "a"), exclude = I("a")))), error = e)
#-- B-other-type
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("1", "2", "1.0"), levels = 1:2))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2, 3), levels = c("2", "1")))), error = e)
tryCatch(suppressWarnings(see(factor(c(1L, 2L), levels = c(1, 2)))), error = e)
tryCatch(suppressWarnings(see(factor(c(1.5, 2), levels = 1:2))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), levels = c("TRUE", "FALSE")))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), levels = c(1, 0)))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), levels = c("T", "F")))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 0), levels = c(TRUE, FALSE)))), error = e)
#-- B-posixct
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
p <- structure(c(0, 3600), class = c("POSIXct", "POSIXt"), tzone = "UTC")
q <- p + 3600
go(factor(p, levels = p))
go(factor(p, levels = as.character(p)))
go(factor(p, levels = as.POSIXlt(p)))
go(factor(c("1970-01-01", "1970-01-01 01:00:00"), levels = c(p[1], q[1])))
go(factor(c("1970-01-01 00:00:00", "1970-01-01 01:00:00"), levels = c(p[1], q[1])))
go(factor(c("1970-01-01 00:00:00", "0", "3600"), levels = p[1]))
go(factor(c("1970-01-01", "0", "3600"), levels = p[1]))
go(factor(p, exclude = as.POSIXlt(p[1])))
#-- B-posixct-number
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
p <- structure(c(0, 3600), class = c("POSIXct", "POSIXt"), tzone = "UTC")
go(factor(c("0", "3600", "0.5"), levels = p))
go(factor(c(0, 3600, 0.5), levels = p))
go(factor(c(0L, 3600L), levels = p))
go(factor("a", levels = p, exclude = 0))
go(factor("a", levels = p, exclude = "1970-01-01"))
go(factor("a", levels = p, exclude = p[1]))
go(factor(c("0", "3600"), exclude = p[1]))
#-- C-as-many
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("b", "a"), labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), c("a", "b"), c("x", "y")))), error = e)
#-- C-class-method
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
as.character.zz <- function(x, ...) paste0("t", unclass(x))
`[.zz` <- function(x, ...) structure(unclass(x)[...], class = "zz")
z <- structure(c(5, 6), class = "zz")
go(factor(c("a", "b"), labels = z))
go(factor("a", labels = z[2]))
go(factor(c("a", "b"), labels = z[1]))
#-- C-default-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(1e5, 0.1), levels = c(0.1, 1e5)))), error = e)
tryCatch(suppressWarnings(see(factor(c(2, 1), levels = list(1, 2)))), error = e)
#-- C-duplicated
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("x", "y", "x")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("y", "x", "x")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = c("c", "b", "a"), labels = c("x", "x", "x")))), error = e)
tryCatch(suppressWarnings(see(ordered(c("a", "b", "c"), labels = c("x", "y", "x")))), error = e)
#-- C-duplicated-levels
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "b", "a"), labels = c("a", "b", "a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "b", "a"), labels = "L"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = c("a", "b", "a", "c"), labels = c("x", "y", "z", "x")))), error = e)
tryCatch(suppressWarnings(l <- c("a", "b", "a")), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = l, labels = l))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = l, exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c("a", NA, NA), labels = c("x", "y", "z"), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c(0.3, 5), levels = c(0.3, 0.1+0.2, 5), labels = c("p", "q", "r")))), error = e)
#-- C-function
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(g <- function(...) 1), error = e)
tryCatch(suppressWarnings(see(factor("a", labels = g))), error = e)
tryCatch(suppressWarnings(see(factor("a", labels = quote(z)))), error = e)
#-- C-many-one
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:11, labels = "L"))), error = e)
#-- C-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = character(0), labels = "L"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("NA", NA, "NA")))), error = e)
tryCatch(suppressWarnings(see(factor("a", labels = c(5)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a","b"), labels = 0.1 + 0.2))), error = e)
tryCatch(suppressWarnings(see(factor(c("a","b"), labels = NULL, levels = character(0)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = factor(c("q", NA))))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = factor(c("q", "p"), levels = c("z", "q", "p"))))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = "\u00e9"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = 1e5))), error = e)
#-- C-na
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c("x", NA)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = NA))), error = e)
tryCatch(suppressWarnings(see(factor("a", labels = NA))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("x", NA, NA)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), labels = c("x", NA)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c("x", NA), exclude = NULL))), error = e)
#-- C-names
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(X = "x", Y = "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(X = "x")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = matrix(c("x", "y"), 1)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(X = "x", Y = "x")))), error = e)
#-- C-one
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b", "a"), labels = "L"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "a"), labels = "L"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = ""))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = 5))), error = e)
tryCatch(suppressWarnings(see(factor(character(0), labels = "L"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "b"), labels = "L"))), error = e)
#-- C-one-with-na-level
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", NA), labels = "L", exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(NA, labels = "L", exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(NA, labels = "L"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c("L", "L")))), error = e)
#-- C-types
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(2.5, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(0.3, 0.1 + 0.2)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = factor(c("q", "p"))))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = factor("q")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = list("q", "p")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = list("q", c("p", "r"))))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = as.Date(c("2024-01-02", "2024-01-01"))))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(TRUE, FALSE)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c(1i, 2i)))), error = e)
#-- C-with-exclude
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("x", "y"), exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("x", "y", "z"), exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = c("a", "b", "c"), labels = c("x", "y"), exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = "L", exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA), labels = c("x", "y"), exclude = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA), levels = c("a", NA), labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c("x", "y"), exclude = "x"))), error = e)
#-- C-wrong-length
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = c("x", "y", "z")))), error = e)
tryCatch(suppressWarnings(see(factor("a", labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = character(0), labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = character(0)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), labels = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(character(0), labels = character(0)))), error = e)
tryCatch(suppressWarnings(see(factor(character(0), labels = NULL))), error = e)
#-- D-complex-raw
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(1, 2), exclude = 1+0i))), error = e)
tryCatch(suppressWarnings(see(factor(c("1+0i", "a"), exclude = 1+0i))), error = e)
#-- D-date
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(d <- as.Date(c("2024-01-02", "2024-01-01"))), error = e)
tryCatch(suppressWarnings(see(factor(d, exclude = d[1]))), error = e)
tryCatch(suppressWarnings(see(factor(d, exclude = "2024-01-02"))), error = e)
tryCatch(suppressWarnings(see(factor(d, exclude = 19724))), error = e)
#-- D-equal-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(0.3, 0.1 + 0.2), exclude = 0.3))), error = e)
tryCatch(suppressWarnings(see(factor(c(0.1 + 0.2, 5), exclude = 0.3))), error = e)
tryCatch(suppressWarnings(see(factor(c(0.1 + 0.2, 5), exclude = "0.3"))), error = e)
tryCatch(suppressWarnings(see(factor(c(1e5, 5), exclude = "100000"))), error = e)
tryCatch(suppressWarnings(see(factor(c(1e5, 5), exclude = "1e5"))), error = e)
tryCatch(suppressWarnings(see(factor(c(1e5, 5), exclude = "1e+05"))), error = e)
#-- D-factor-for-strings
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), exclude = factor("b")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "1"), exclude = factor("b")))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, exclude = factor("2")))), error = e)
tryCatch(suppressWarnings(see(factor(c(5, 2, 1), exclude = factor("5")))), error = e)
#-- D-function
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(g <- function(...) 1), error = e)
tryCatch(suppressWarnings(see(factor("a", exclude = g))), error = e)
tryCatch(suppressWarnings(see(factor("a", exclude = quote(a)))), error = e)
tryCatch(suppressWarnings(see(factor("a", exclude = new.env()))), error = e)
#-- D-grid-default-levels
X <- list(int = 1:2, dbl = c(1, 2.5), str = c("1", "TRUE"), lgl = c(TRUE, NA), cpl = c(1i, 1), big = 100000L, nan = c(NaN, 1), fac = factor(c("2", "1")), date = as.Date(1), asis = I(1:2), tab = table(c("a", "b", "b")), lst = list(1, "a"), null = NULL)
E <- c(X, list(one = 1, text = "1970-01-02", one5 = "1e+05", d1 = as.Date(2), t1 = table("x"), empty = character(0), na = NA))
for (i in names(X)) for (j in names(E)) cat(i, j, tryCatch(suppressWarnings(paste0("[", levels(factor(X[[i]], exclude = E[[j]])), "]")), error = function(e, ...) conditionMessage(e)), "\n")
#-- D-grid-given-levels
X <- list(int = 1:2, dbl = c(1, 2.5), str = c("1", "TRUE"), lgl = c(TRUE, NA), cpl = c(1i, 1), big = 100000L, nan = c(NaN, 1), fac = factor(c("2", "1")), date = as.Date(1), asis = I(1:2), tab = table(c("a", "b", "b")), lst = list(1, "a"), null = NULL)
E <- c(X, list(one = 1, text = "1970-01-02", one5 = "1e+05", d1 = as.Date(2), t1 = table("x"), empty = character(0), na = NA))
for (i in names(X)) for (j in names(E)) cat(i, j, tryCatch(suppressWarnings(levels(factor("q", levels = X[[i]], exclude = E[[j]]))), error = function(e, ...) conditionMessage(e)), "\n")
#-- D-levels-factor
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(l <- factor(c("a", "b", "c"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = l, exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), levels = l, exclude = factor("b")))), error = e)
#-- D-list
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), exclude = list("a")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), exclude = list("a", c("b", "c"))))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2), exclude = list(1)))), error = e)
#-- D-logical
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), exclude = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), exclude = "TRUE"))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), exclude = "T"))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), exclude = 1))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), exclude = 5))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), exclude = "1"))), error = e)
#-- D-na-on-factor
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
f <- factor(c("a", NA, "b"))
g <- factor(c("a", NA, "b"), exclude = NULL)
go(factor(f, exclude = "a"))
go(factor(f, exclude = character(0)))
go(factor(f, exclude = c("a", NA)))
go(factor(f, exclude = factor("a")))
go(factor(g, exclude = "a"))
go(factor(g, exclude = "zz"))
go(factor(g, levels = c("a", NA)))
go(factor(g, levels = c("a", NA), exclude = NULL))
#-- D-na-text
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("NA", NA, "a"), exclude = "NA"))), error = e)
tryCatch(suppressWarnings(see(factor(c("NA", NA, "a"), exclude = NA))), error = e)
#-- D-nan
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(1, NaN, NA), exclude = NaN))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, NaN, NA), exclude = 1))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", NA, "NaN"), exclude = NaN))), error = e)
#-- D-numbers
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(1, 2, NA), exclude = 2))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2, 3), exclude = "2"))), error = e)
tryCatch(suppressWarnings(see(factor(c(1, 2, 3), exclude = 2L))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, exclude = 2))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, exclude = 2.5))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, exclude = "x"))), error = e)
tryCatch(suppressWarnings(see(factor(c(1.5, 2.5), exclude = 1.5))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, exclude = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(c(1.5, 2), exclude = 2L))), error = e)
#-- D-posixct
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
p <- structure(c(0, 3600), class = c("POSIXct", "POSIXt"), tzone = "UTC")
go(factor(p, exclude = p[1]))
go(factor(p, exclude = as.Date(0)))
go(factor(p, exclude = 0))
go(factor(p, levels = p[1]))
go(factor(p, levels = p[1], exclude = 0))
#-- D-posixct-text
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
p <- structure(c(0, 3600), class = c("POSIXct", "POSIXt"), tzone = "UTC")
go(factor(p, exclude = "1970-01-01"))
go(factor(p, exclude = "1970-01-01 00:00:00"))
go(factor(p, exclude = "1970-01-01 01:00:00"))
go(factor(p, exclude = as.Date(1)))
go(factor(p, levels = as.Date(0)))
#-- D-strings
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), exclude = c("b", "z")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", "c"), exclude = c("a", "b", "c")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), exclude = c("b", NA)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), exclude = character(0)))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b", NA), exclude = "z"))), error = e)
#-- D-strings-other
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("1", "2"), exclude = 1))), error = e)
tryCatch(suppressWarnings(see(factor(c("1", "1.0", "2"), exclude = 1))), error = e)
tryCatch(suppressWarnings(see(factor(c("TRUE", "a"), exclude = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(c("0.3", "a"), exclude = 0.1 + 0.2))), error = e)
#-- D-with-levels
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("b", "a"), exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(c("1", "2"), levels = 1:2, exclude = 1))), error = e)
tryCatch(suppressWarnings(see(factor(c("1", "2"), levels = 1:2, exclude = "1"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), levels = c("a", "b", "a"), exclude = "a"))), error = e)
#-- D-x-factor
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("a", "b", "c"))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = 2))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = NA))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = "z"))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = factor("b", levels = c("a", "b", "c"))))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = factor("b")))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = factor(c("b", "z"))))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = f))), error = e)
#-- D-x-factor-na
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(c("a", "b", NA), levels = c("a", "b", NA), exclude = NULL)), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = "b"))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = c("b", NA)))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = factor("b", levels = c("a", "b"))))), error = e)
tryCatch(suppressWarnings(see(factor(f, exclude = f[3]))), error = e)
#-- E-bad
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor("a", ordered = NA))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = NULL))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = logical(0)))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = c(TRUE, FALSE)))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = c(FALSE, TRUE)))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = NaN))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = list(TRUE)))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = factor("TRUE")))), error = e)
tryCatch(suppressWarnings(see(factor("a", ordered = 1i))), error = e)
#-- E-more
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(class(factor("a", ordered = "True")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "tRUE")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "false")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = NA_character_)))), error = e)
tryCatch(suppressWarnings(see(ordered(levels = c("b", "a")))), error = e)
tryCatch(suppressWarnings(see(ordered(NULL, levels = c("b", "a")))), error = e)
tryCatch(suppressWarnings(see(ordered(x = c("b", "a"), exclude = NULL))), error = e)
#-- E-ordered-fun
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(ordered(c("a", "b"), levels = c("b", "a")))), error = e)
tryCatch(suppressWarnings(see(ordered(c("a", "b"), c("b", "a"), c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(ordered(c("a", "b"), labels = "L"))), error = e)
tryCatch(suppressWarnings(see(ordered(c("a", "b"), exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(ordered("a", ordered = TRUE))), error = e)
tryCatch(suppressWarnings(see(ordered("a", ordered = FALSE))), error = e)
tryCatch(suppressWarnings(see(ordered("a", ord = FALSE))), error = e)
tryCatch(suppressWarnings(see(ordered(c(3, 1, 2)))), error = e)
tryCatch(suppressWarnings(see(ordered("a", foo = 1))), error = e)
#-- E-ordered-x
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(o <- ordered(c("a", "b"), levels = c("b", "a"))), error = e)
tryCatch(suppressWarnings(see(factor(o, levels = c("a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(o, labels = c("x", "y")))), error = e)
tryCatch(suppressWarnings(see(factor(o, exclude = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(o[1], ordered = FALSE))), error = e)
#-- E-values
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(class(factor("a", ordered = TRUE)))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = FALSE)))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = 1)))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = 0)))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = -0.5)))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "TRUE")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "true")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "T")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "F")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "yes")))), error = e)
tryCatch(suppressWarnings(see(class(factor("a", ordered = "1")))), error = e)
#-- F-before-ordered
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:9, nmax = 2, ordered = stop("ordered")))), error = e)
tryCatch(suppressWarnings(see(factor(1:9, nmax = 2, levels = 1:9))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(factor(1:9), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(list(1L, 2L, 3L, 4L), nmax = 2)))), error = e)
#-- F-kinds-unsorted
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(x <- c(5L, 4L, 3L, 1L, 2L)), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = list(2))))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = list(2, 9))))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = factor(c("a", "b"))[2])))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = c(NA, 2))))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = TRUE)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = NaN)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = Inf)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = "a")))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = NULL)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(x, nmax = quote(a))))), error = e)
#-- F-known-sorted
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(nlevels(factor(sort(c("d", "a", "c", "b")), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(as.character(1:4), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(a = 1L, b = 2L, c = 3L, d = 4L), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(structure(1:4, names = letters[1:4]), nmax = 2)))), error = e)
#-- F-known-sorted-long
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
s <- function(x, ...) tryCatch(nlevels(factor(x, nmax = 2)), error = function(e, ...) conditionMessage(e))
for (v in list(c(4, 1, 3, 2), rep(c(5, 1, 3, 2), 20), rep(1:3, 30), rep(c(2, 1), 40), rep(c("d", "a", "c", "b"), 20), c(a = 4, b = 1, c = 3, d = 2))) print(s(v))
#-- F-levels-given
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:3, levels = 1:3, nmax = 1))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, levels = 1:3, nmax = "a"))), error = e)
#-- F-limit-both-sides
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(nlevels(factor(c(3L, 1L, 2L), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(4L, 3L, 1L, 2L), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(4L, 3L, 1L, 2L), nmax = 1)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(4L, 3L, 1L, 2L), nmax = 3)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(5L, 4L, 3L, 1L, 2L), nmax = 3)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(5L, 4L, 3L, 1L, 2L), nmax = 3.99)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(5L, 4L, 3L, 1L, 2L), nmax = 4)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(5L, 4L, 3L, 1L, 2L), nmax = "3")))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(5L, 4L, 3L, 1L, 2L), nmax = c(3, 10))))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(5L, 4L, 3L, 1L, 2L), nmax = c(10, 3))))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(3L, 1L, 2L, 2L, 1L), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c(3L, 1L, 2L, NA), nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(c("d", "a", "b", "c"), nmax = 2)))), error = e)
#-- F-limit-large
ok <- function(x, m, ...) tryCatch({factor(x, nmax = m); TRUE}, error = function(e, ...) if (conditionMessage(e) == "hash table is full") FALSE else NA)
g <- function(k, ...) c(2, 1, if (k > 2) 3:k)
for (m in c(2, 3, 5, 17, 100, 1000)) cat(m, ok(g(m), m), ok(g(m + 1), m), ok(g(m + 2), m), ok(g(2 * m + 3), m), "\n")
#-- F-limit-length
ok <- function(x, m, ...) tryCatch({factor(x, nmax = m); TRUE}, error = function(e, ...) if (conditionMessage(e) == "hash table is full") FALSE else NA)
for (k in c(1, 10, 1000)) for (m in 2:4) cat(k, m, ok(rep(c(3, 1, 2), k), m), ok(rep(c(3, 1, 2, 4), k), m), ok(rep(c(3, 1, 2, 5, 4), k), m), "\n")
#-- F-limit-small
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(ok <- function(x, m, ...) tryCatch({factor(x, nmax = m); TRUE}, error = function(e) if (conditionMessage(e) == "hash table is full") FALSE else NA)), error = e)
tryCatch(suppressWarnings(for (m in 2:40) { r <- sapply(1:80, function(n, ...) ok(c(n, seq_len(n - 1)), m)); cat(m, "first fail", which(!r)[1], "pass after fail", which(r & seq_along(r) > which(!r)[1]), "\n") }), error = e)
#-- F-limit-types
ok <- function(x, m, ...) tryCatch({factor(x, nmax = m); TRUE}, error = function(e, ...) if (conditionMessage(e) == "hash table is full") FALSE else NA)
G <- list(chr = function(n, ...) paste0("k", c(2, 1, 3:9)[seq_len(n)]), int = function(n, ...) c(2L, 1L, 3:9)[seq_len(n)], dbl = function(n, ...) c(2, 1, 3:9)[seq_len(n)] / 2, cpl = function(n, ...) complex(real = c(2, 1, 3:9)[seq_len(n)], imaginary = 1), lgl = function(n, ...) rep(c(TRUE, FALSE, NA), 3)[seq_len(n)], lst = function(n, ...) as.list(c(2, 1, 3:9)[seq_len(n)]))
for (k in names(G)) for (m in 1:3) cat(k, m, sapply(1:7, function(n, ...) ok(G[[k]](n), m)), "\n")
#-- F-logical
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE, NA), nmax = 1))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE, NA), nmax = 2))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE, NA), nmax = 0))), error = e)
#-- F-more-values
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:3, nmax = 0.5))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 0.999))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = -0.5))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = c(0, 3)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = "0"))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = function(...) 1))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = quote(a)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = list("a")))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = list(0)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = list(1:2)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = factor("z")))), error = e)
tryCatch(suppressWarnings(see(factor(c(TRUE, FALSE), nmax = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(as.Date(1:2), nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor(as.difftime(1:2, units = "mins"), nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor(1, nmax = -Inf))), error = e)
tryCatch(suppressWarnings(see(factor(1, nmax = 2147483647))), error = e)
tryCatch(suppressWarnings(see(factor(1, nmax = 2147483648))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 1073741824))), error = e)
#-- F-na
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:3, nmax = NA))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 3))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 2))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 1))), error = e)
#-- F-odd-values
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(1:3, nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = -1))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 1.9))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 2.9))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = Inf))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = NaN))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = 1e10))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = NULL))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = integer(0)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = "3"))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = TRUE))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = FALSE))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = c(3, 1)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = c(1, 3)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = list(3)))), error = e)
tryCatch(suppressWarnings(see(factor(1:3, nmax = NA_character_))), error = e)
#-- F-odd-values-empty
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(character(0), nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor(character(0), nmax = -1))), error = e)
tryCatch(suppressWarnings(see(factor(character(0), nmax = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(NULL, nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor("a", nmax = 0))), error = e)
tryCatch(suppressWarnings(see(factor("a", nmax = 1))), error = e)
tryCatch(suppressWarnings(see(factor(NULL, nmax = "a"))), error = e)
#-- F-ordered
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(ordered(1:3, nmax = 1))), error = e)
tryCatch(suppressWarnings(see(ordered(1:3, nmax = 3))), error = e)
#-- F-shuffled
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(s <- {set.seed(1); sample(rep(1:3000, 3))}), error = e)
tryCatch(suppressWarnings(for (m in c(1, 5, 100, 2999, 3000)) cat(m, tryCatch(nlevels(factor(s, nmax = m)), error = function(e) conditionMessage(e)), tryCatch(nlevels(factor(s + 0.5, nmax = m)), error = function(e) conditionMessage(e)), tryCatch(nlevels(factor(as.character(s), nmax = m)), error = function(e) conditionMessage(e)), "\n")), error = e)
#-- F-x-factor
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(f <- factor(letters[1:10])), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(f, nmax = 1)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(f, nmax = 2)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(f, nmax = 0)))), error = e)
tryCatch(suppressWarnings(see(nlevels(factor(f, nmax = "a")))), error = e)
#-- G-conversion-of-x
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(g <- function(...) 1), error = e)
tryCatch(suppressWarnings(see(factor(g, levels = stop("levels")))), error = e)
tryCatch(suppressWarnings(see(factor(g, levels = "a", ordered = stop("ordered")))), error = e)
tryCatch(suppressWarnings(as.character.zz <- function(x, ...) { cat("as.character\n"); rep("a", length(x)) }), error = e)
#-- G-evaluation
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(z <- factor({cat("x\n"); c("a", "b")}, levels = {cat("levels\n"); c("a", "b")}, labels = {cat("labels\n"); c("p", "q")}, exclude = {cat("exclude\n"); NA}, ordered = {cat("ordered\n"); TRUE}, nmax = {cat("nmax\n"); NA})), error = e)
tryCatch(suppressWarnings(z <- factor({cat("x\n"); c("a", "b")}, labels = {cat("labels\n"); c("p", "q")}, exclude = {cat("exclude\n"); NA}, ordered = {cat("ordered\n"); TRUE}, nmax = {cat("nmax\n"); 5})), error = e)
tryCatch(suppressWarnings(z <- factor({cat("x\n"); factor(c("a", "b"))}, labels = {cat("labels\n"); c("p", "q")}, exclude = {cat("exclude\n"); "a"}, ordered = {cat("ordered\n"); TRUE}, nmax = {cat("nmax\n"); 5})), error = e)
tryCatch(suppressWarnings(z <- factor({cat("x\n"); NULL}, labels = {cat("labels\n"); character(0)}, exclude = {cat("exclude\n"); NA}, ordered = {cat("ordered\n"); TRUE}, nmax = {cat("nmax\n"); 5})), error = e)
tryCatch(suppressWarnings(z <- ordered({cat("x\n"); c("a", "b")}, levels = {cat("levels\n"); c("a", "b")}, labels = {cat("labels\n"); c("p", "q")}, exclude = {cat("exclude\n"); NA}, nmax = {cat("nmax\n"); NA})), error = e)
#-- G-stop-each
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor(stop("x"), levels = stop("levels"), labels = stop("labels"), exclude = stop("exclude"), ordered = stop("ordered"), nmax = stop("nmax")))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = stop("levels"), labels = stop("labels"), exclude = stop("exclude"), ordered = stop("ordered"), nmax = stop("nmax")))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = "a", labels = stop("labels"), exclude = stop("exclude"), ordered = stop("ordered"), nmax = stop("nmax")))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = "a", labels = stop("labels"), exclude = NA, ordered = stop("ordered"), nmax = stop("nmax")))), error = e)
tryCatch(suppressWarnings(see(factor("a", levels = "a", labels = stop("labels"), exclude = NA, ordered = TRUE, nmax = stop("nmax")))), error = e)
tryCatch(suppressWarnings(see(factor("a", labels = stop("labels"), exclude = stop("exclude"), ordered = stop("ordered"), nmax = stop("nmax")))), error = e)
#-- G-unknown
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(see(factor("a", foo = 1))), error = e)
tryCatch(suppressWarnings(see(factor("a", "a", "a", NA, FALSE, NA, 1))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), lev = c("b", "a"), lab = c("x", "y"), ord = TRUE, ex = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), l = "a"))), error = e)
tryCatch(suppressWarnings(see(factor(levels = c("b", "a"), c("a", "b")))), error = e)
tryCatch(suppressWarnings(see(factor(c("a", "b"), c("a", "b"), c("x", "y"), "a", TRUE))), error = e)
#-- H-print
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(print(factor(character(0)))), error = e)
tryCatch(suppressWarnings(print(ordered(character(0)))), error = e)
tryCatch(suppressWarnings(print(factor(c("b", "a", NA)))), error = e)
tryCatch(suppressWarnings(print(factor(c("b", "a", NA), exclude = NULL))), error = e)
tryCatch(suppressWarnings(print(ordered(c("lo", "hi"), levels = c("lo", "hi")))), error = e)
tryCatch(suppressWarnings(print(factor(c(u = "b", v = "a")))), error = e)
tryCatch(suppressWarnings(print(factor(c("a b", "", "q\"r")))), error = e)
tryCatch(suppressWarnings(print(factor(c("NA", NA)))), error = e)
tryCatch(suppressWarnings(print(factor(1:3, labels = c("x", "y", "x")))), error = e)
tryCatch(suppressWarnings(print(factor(c("a", "b"), levels = character(0)))), error = e)
#-- H-print-many
e <- function(e) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(suppressWarnings(print(factor(1:60))), error = e)
tryCatch(suppressWarnings(print(ordered(1:60))), error = e)
tryCatch(suppressWarnings(print(factor(1:3, levels = 1:200))), error = e)
#-- A8-factor-attributes-own
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
see <- function(x, ...) { print(typeof(x)); print(class(x)); print(levels(x)); print(names(x)); print(dim(x)); print(if (is.factor(x)) as.integer(x) else x) }
go <- function(x, ...) tryCatch(suppressWarnings(see(x)), error = e)
g <- structure(c(q = 2L, r = 1L), levels = c("a", "b", "c"), class = c("own", "factor"), note = "n", contrasts = "contr.sum")
go(class(factor(g)))
go(names(attributes(factor(g))))
go(names(factor(g)))
