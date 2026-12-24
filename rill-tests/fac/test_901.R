#-- basic-print
tryCatch(gl(2, 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 3, labels = c("Control", "Treat")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, 6, ordered = TRUE), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(1, 1), error = function(e) paste("error:", conditionMessage(e)))
#-- basic-structure
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
x <- gl(2, 2)
typeof(x); class(x); names(attributes(x)); typeof(levels(x)); names(x); dim(x)
look(x)
identical(x, factor(c(1, 1, 2, 2)))
#-- n-zero
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(gl(0, 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(0, 3)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, 0), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, 3, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, 3, 0), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, 3, labels = "a"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, 3, labels = character(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, 3, labels = NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0L, 1L, 1L), error = function(e) paste("error:", conditionMessage(e)))
#-- n-fraction
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2.5, 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2.5, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2.5, 3)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2.9, 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2.5, 2, 6)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(0.5, 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(0.5, 3)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(1.5, 1, 3)), error = function(e) paste("error:", conditionMessage(e)))
#-- n-near-integer
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(3 - 1e-6, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3 - 1e-9, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3 - 1e-12, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3 - 2^-51, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3 + 1e-9, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3 + 2^-51, 1)), error = function(e) paste("error:", conditionMessage(e)))
#-- n-negative
tryCatch(gl(-1, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-1, -2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-1, 2, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-1, 2, 2, labels = "a"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-0.5, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-0.5, 2, 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-1, 2, 0), error = function(e) paste("error:", conditionMessage(e)))
#-- n-na
tryCatch(gl(NA, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NA_integer_, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NA_real_, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NaN, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NA, 2, 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NA, 2, 3, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NaN, 2, 3, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
#-- n-infinite
tryCatch(gl(Inf, 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(Inf, 1, 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(Inf, 1, 3, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-Inf, 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-Inf, 1, 3, labels = "a"), error = function(e) paste("error:", conditionMessage(e)))
#-- n-types
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2L, 2L)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(TRUE, 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(FALSE, 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl("2", 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl("2", 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl("2", 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl("a", 2, 4), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl("a", 2, 4), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl("a", 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl("a", 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(factor("2"), 2), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(factor("2"), 2), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(factor("5"), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(factor("5"), 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NULL, 2), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(NULL, 2), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(NULL, 2, 4), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(NULL, 2, 4), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(NULL, 2, 4, labels = "a"), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(NULL, 2, 4, labels = "a"), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(list(2), 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(list(2), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(list(2), 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2+0i, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2+0i, 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
#-- n-types-more
tryCatch(gl(as.Date("1970-01-03"), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(as.difftime(2, units = "days"), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(quote(a), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(function(...) 1, 2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(new.env(), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(new.env(), 2, 4), error = function(e) paste("error:", conditionMessage(e))))
#-- n-long
tryCatch(gl(c(2, 3), 2), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(c(2, 3), 2), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(c(2, 3), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(c(2, 3), 2, 4), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(c(2, 3), 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(c(2, 3), 2, 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(2:3, 2, 4, labels = c("a", "b", "c")), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(2:3, 2, 4, labels = c("a", "b", "c")), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(numeric(0), 2), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(numeric(0), 2), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(numeric(0), 2, 4), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(numeric(0), 2, 4), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(numeric(0), 2, 4, labels = "a"), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(numeric(0), 2, 4, labels = "a"), error = function(e) paste("error:", conditionMessage(e))))
#-- n-named-dim
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(c(a = 2), 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, c(b = 2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 2, c(d = 4))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(matrix(2), 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, matrix(2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 2, matrix(4))), error = function(e) paste("error:", conditionMessage(e)))
#-- k-zero
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 0, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 0, 0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(1, 0, 1), error = function(e) paste("error:", conditionMessage(e)))
#-- k-fraction
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 2.5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 2.9)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1.5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3, 1.5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3, 1.5, 6)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 0.5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 0.5, 4)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(4, 0.4)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(4, 0.1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 2 - 1e-9)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 2 + 1e-9)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(10, 1.1)), error = function(e) paste("error:", conditionMessage(e)))
#-- k-negative
tryCatch(gl(2, -1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -1, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -1, 0), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -0.5), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -0.5, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, -1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, -1, 0), error = function(e) paste("error:", conditionMessage(e)))
#-- k-na
tryCatch(gl(2, NA), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, NaN), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, NA, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, NaN, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, Inf), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, Inf, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -Inf, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, NA), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(0, NA, 0), error = function(e) paste("error:", conditionMessage(e)))
#-- k-types
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, FALSE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, "2"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, "2", 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, "a", 4), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(2, "a", 4), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(2, factor("2")), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(2, factor("2")), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(2, factor("5"), 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, NULL, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, list(2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, list(2), 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2+0i), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2+0i, 4), error = function(e) paste("error:", conditionMessage(e)))
#-- k-long
tryCatch(gl(2, c(1, 2)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, c(1, 2), 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, c(1, 2), 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, c(2, 2), 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1:2, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, c(1, 2, 3), 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, numeric(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, numeric(0), 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, c(1, 2, 3)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, c(1, 2, 3), 6), error = function(e) paste("error:", conditionMessage(e)))
#-- length-shorter-longer
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(gl(2, 3, 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 3, 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 3, 5), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 3, 6), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 3, 7), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 3, 20), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, 2, 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3, 2, 0)), error = function(e) paste("error:", conditionMessage(e)))
#-- length-fraction
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 1, 3.5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, 3.999)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, 4 - 1e-9)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, 4 - 1e-15)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, 0.5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, 4 + 1e-9)), error = function(e) paste("error:", conditionMessage(e)))
#-- length-negative-na
tryCatch(gl(2, 1, -1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, -0.5), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, NA), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, NaN), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, Inf), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, -Inf), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, 1e300), error = function(e) paste("error:", conditionMessage(e)))
#-- length-types
tryCatch(gl(2, 1, 4L), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, TRUE), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, FALSE), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, "4"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, "a"), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(2, 1, "a"), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(2, 1, factor("4")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, list(4)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, 4+0i), error = function(e) paste("error:", conditionMessage(e)))
#-- length-long
tryCatch(gl(2, 1, c(3, 5)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, c(1, 1, 1, 1, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, numeric(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, c(NA, 3)), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-count
tryCatch(print(gl(3, 2, 4, labels = c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(1, 2, labels = "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 2, labels = c("a", "b", "c"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 2, 0, labels = c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 0, labels = c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 2, 0, labels = "a")), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-count-too-few
tryCatch(print(gl(3, 2, labels = c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 2, labels = "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 2, labels = "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 2, labels = character(0))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 2, labels = NULL)), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-structure
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 2, labels = c("a", "b", "c"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(1, 2, labels = "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3, 2, 4, labels = c("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-structure-too-few
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 2, labels = "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(attributes(gl(2, 1, labels = NULL)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(attributes(gl(2, 1, labels = character(0))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-duplicated
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(print(gl(2, 2, labels = c("a", "a"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(3, 1, labels = c("a", "b", "a"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 1, labels = c("a", "a"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 1, labels = c("", ""))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c("", "a"))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-na
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(print(gl(2, 2, labels = c("a", NA))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 2, labels = c(NA, NA))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(NaN, 1))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(is.na(gl(2, 1, labels = c("a", NA)))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(levels(gl(2, 1, labels = c("a", NA)))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-na-too-few
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(print(gl(2, 1, labels = NA)), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-types
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 1, labels = c(10, 20))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(0.1 + 0.2, 0.3))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(1/3, 1e15))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(1e5, 100000L))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(1e5, 1))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(100000L, 1L))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(TRUE, FALSE))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(1i, 2+0i))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = factor(c("z", "y")))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = as.Date(c("2020-01-01", "2020-01-02")))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = list("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = list("a", 2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = list("a", 1:2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = quote(f(x)))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 1, labels = function(...) 1)), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-types-too-few
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(print(gl(2, 1, labels = quote(a))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-attributes
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 1, labels = c(x = "a", y = "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(1, 2, labels = c(x = "a"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(4, 1, labels = matrix(c("a", "b", "c", "d"), 2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = c(x = 1, y = 2))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = list(x = "a", y = "b"))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(levels(gl(2, 1, labels = c(x = "a", y = "b"))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-attributes-too-few
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(3, 1, labels = c(x = "a"))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-list-as-levels-too-few
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(3, 1, labels = list(A = 1:2, B = 3))), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, labels = list(A = "a"))), error = function(e) paste("error:", conditionMessage(e)))
#-- labels-own-class
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
as.character.recA <- function(x, ...) paste0("<", unclass(x), ">")
#-- labels-default
tryCatch(levels(gl(12, 1)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(tail(levels(gl(100000, 1)), 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(levels(gl(3, 1, 2)), error = function(e) paste("error:", conditionMessage(e)))
#-- ordered-values
look <- function(x, ...) { print(as.integer(x)); print(levels(x)); print(names(attributes(x))) }
tryCatch(look(gl(2, 1, ordered = FALSE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = NA), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(look(gl(2, 1, ordered = 0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = NaN), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = "TRUE"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = "T"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = "false"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = "yes"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = "1"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = logical(0)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = c(TRUE, FALSE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = c(FALSE, TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = list(TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = 1i), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = factor("TRUE")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = quote(a)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, ordered = c(a = TRUE)), error = function(e) paste("error:", conditionMessage(e)))
#-- ordered-odd-labels
tryCatch(print(gl(0, 1, ordered = TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 1, labels = c("a", "a"), ordered = TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(2, 1, labels = c("a", NA), ordered = TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 1, 2, ordered = TRUE) < "2"), error = function(e) paste("error:", conditionMessage(e)))
#-- ordered-odd-labels-too-few
tryCatch(print(gl(3, 1, labels = "a", ordered = TRUE)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(print(gl(3, 1, labels = c("a", "b"), ordered = TRUE)), error = function(e) paste("error:", conditionMessage(e)))
#-- missing
tryCatch(gl(), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(k = 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, length = 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(k = 2, length = 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(k = 2, length = 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, length = 4, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, , 4), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, , c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
#-- argument-names
tryCatch(gl(2, 2, len = 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, l = 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, la = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, o = TRUE), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(k = 1, n = 2), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, 4, c("a", "b"), TRUE), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, 4, c("a", "b"), TRUE, 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, foo = 1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 2, Length = 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(N = 2, k = 2), error = function(e) paste("error:", conditionMessage(e)))
#-- two-wrong
tryCatch(gl(-1, 1, -1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(-1, 1, -1, labels = "a"), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -1, -1), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, -1, NA), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(NA, NA, 3), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl("a", "b"), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl("a", "b"), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl("a", 1, 3, ordered = NA), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl("a", 1, 3, ordered = NA), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(2, "a", 3, ordered = NA), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(2, "a", 3, ordered = NA), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(2, 1, "a", ordered = NA), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl(2, 1, "a", ordered = NA), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl(3, 1, labels = c("a", "b"), ordered = NA), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, 1, labels = c("a", "a"), ordered = NULL), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(2, 1, -1, labels = c("a", "a")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, -1, 3, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl(3, 1, -1, labels = c("a", "b")), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-all
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-ordered-true
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); TRUE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-default-length
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, labels = {cat("labels\n"); c("a", "b")}, ordered = {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-default-labels
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, ordered = {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-n-zero
tryCatch(gl({cat("n\n"); 0}, {cat("k\n"); 2}, {cat("length\n"); 0}, {cat("labels\n"); character(0)}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-wrong-n
tryCatch(gl({cat("n\n"); -1}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); "a"}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl({cat("n\n"); "a"}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl({cat("n\n"); NULL}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl({cat("n\n"); NULL}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl({cat("n\n"); stop("bad n")}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-wrong-k
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); -1}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); "a"}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); "a"}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 0}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); stop("bad k")}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-wrong-length
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); -1}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); "a"}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
suppressWarnings(tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); "a"}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e))))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); stop("bad length")}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-wrong-labels
tryCatch(gl({cat("n\n"); 3}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "a")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); stop("bad labels")}, {cat("ordered\n"); FALSE}), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-wrong-ordered
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); NA}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, {cat("k\n"); 2}, {cat("length\n"); 4}, {cat("labels\n"); c("a", "b")}, {cat("ordered\n"); stop("bad ordered")}), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(gl({cat("n\n"); 2}, stop("k"), {cat("length\n"); 4}, stop("labels"), stop("ordered")), error = function(e) paste("error:", conditionMessage(e)))
#-- lazy-changes-n
n <- 2
tryCatch(gl(n, {n <- 3; 1}, 6), error = function(e) paste("error:", conditionMessage(e)))
n
#-- use-in-interaction
tryCatch(table(gl(2, 3, 6), gl(3, 1, 6)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(as.integer(gl(3, 2, 12)), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(nlevels(gl(4, 1, 2)), error = function(e) paste("error:", conditionMessage(e)))
#-- print-code-without-level
x <- gl(2, 2, labels = "a")
tryCatch(print(x), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(is.na(x), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(as.integer(x), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(as.character(x), error = function(e) paste("error:", conditionMessage(e)))
tryCatch(levels(x), error = function(e) paste("error:", conditionMessage(e)))
#-- gl-element-formula
as.integer(gl(3, 2, 14)); as.integer(gl(5, 3, 7)); as.integer(gl(1, 4, 6)); as.integer(gl(7, 1, 10))
#-- gl-no-group
as.integer(gl(3, 0, 2)); as.integer(gl(0, 3, 2)); as.integer(gl(3, 0.9)); length(gl(9, 0.1))
#-- gl-cut-before-and-after
length(gl(2.5, 2.5)); levels(gl(2.5, 2.5)); as.integer(gl(2.5, 2.5)); length(gl(1.9, 1.9))
#-- gl-first-error
tryCatch(gl(-1, stop("k")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(gl(2, -1, stop("length")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(gl(2, 1, -1, stop("labels")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(gl(2, 1, 2, c("a", "a"), stop("ordered")), error = function(e) cat(conditionMessage(e), "\n"))
#-- gl-k-missing-n-wrong
tryCatch(gl(-1), error = function(e) cat(conditionMessage(e), "\n"))
#-- gl-labels-of-a-call
levels(gl(2, 1, labels = quote(f(x)))); levels(gl(3, 1, labels = quote(g(1, "b"))))
#-- setnames-order
x <- 1:2; names(setNames(object = x, nm = {x <- 3:4; c("a", "b")})); setNames(x, c("a", "b"))
setNames({cat("object "); 1}, {cat("nm "); "a"})
#-- setnames-empty
setNames(, 1:2); setNames(object = , nm = "a")
#-- setnames-formula-names
setNames(1:3, y ~ x)
