# Rill corpus: how sapply(), vapply(), eapply(), Reduce(), Filter(), do.call(), apply() and outer() read their flags, the order they read their arguments in, and which error comes first.
#-- vapply-use-names-true
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = 2L)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = "TRUE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = "true")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = "T")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = factor("FALSE"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-use-names-false
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = 0)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = "FALSE")), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-use-names-several
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = c(TRUE, FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = c(FALSE, TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-use-names-invalid
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = NaN)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = "yes")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = "")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = logical(0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = list(TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 0L, USE.NAMES = c(NA, TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-use-names-no-names-needed
tryCatch(print(vapply(1:2, length, 0L, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(character(0), nchar, 0L, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-template-before-use-names
tryCatch(print(vapply("a", nchar, sum, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply("a", nchar, NULL, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply("a", nchar, NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply("a", nchar, list(1), USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-order
tryCatch(print(vapply("a", nchar, {cat("V\n"); 0L}, USE.NAMES = {cat("U\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-use-names-before-calls
tryCatch(print(vapply("a", function(s) {cat("call\n"); 1L}, 0L, USE.NAMES = "yes")), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-accepted
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = 2L)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = 0)), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-na
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = NaN)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = logical(0))), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-na-not-needed
tryCatch(print(sapply(1:2, function(i) i, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c(x = "a"), nchar, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(list("a"), nchar, USE.NAMES = logical(0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(NULL, nchar, USE.NAMES = NaN)), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-na-empty
tryCatch(print(sapply(character(0), nchar, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-type
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = "TRUE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = "yes")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = list(TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = factor("a"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = c("a", "b"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-length
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = c(TRUE, FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = c(NA, NA, NA))), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-checked-for-numbers
tryCatch(print(sapply(1:2, length, USE.NAMES = "TRUE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(1:2, length, USE.NAMES = 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-flag-order
tryCatch(print(sapply("a", nchar, simplify = {cat("S\n"); TRUE}, USE.NAMES = {cat("U\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-after-calls
tryCatch(print(sapply("a", function(s) {cat("call\n"); 1}, simplify = {cat("S\n"); TRUE}, USE.NAMES = {cat("U\n"); NA})), error = function(e) cat(conditionMessage(e), "\n"))
#-- names-win
tryCatch(print(sapply(c(x = "a", y = "b"), nchar)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c(x = "a", y = "b"), nchar, 0L)), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-skips-nonfunction
f <- function() { sum <- function(x) 100 + x; h <- function() { sum <- "a"; sapply(1:2, "sum") }; h() }
tryCatch(print(f()), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-order
tryCatch(print(do.call({cat("W\n"); "sum"}, {cat("A\n"); list(1)}, quote = {cat("Q\n"); FALSE}, envir = {cat("E\n"); globalenv()})), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-order-tagged
tryCatch(print(do.call(quote = {cat("Q\n"); FALSE}, what = {cat("W\n"); "sum"}, args = {cat("A\n"); list(1)})), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-order-bad-args
tryCatch(print(do.call({cat("W\n"); 3}, {cat("A\n"); 5}, quote = {cat("Q\n"); NA}, envir = {cat("E\n"); 7})), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-order-bad-quote
tryCatch(print(do.call({cat("W\n"); 3}, {cat("A\n"); list(5)}, quote = {cat("Q\n"); NA}, envir = {cat("E\n"); 7})), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-order-bad-what
tryCatch(print(do.call({cat("W\n"); 3}, {cat("A\n"); list(5)}, quote = {cat("Q\n"); TRUE}, envir = {cat("E\n"); 7})), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-both-wrong
tryCatch(print(do.call(3, 5)), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-args-before-envir
tryCatch(print(do.call(3, 5, envir = 7)), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-what-before-envir
tryCatch(print(do.call(3, list(5), envir = 7)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(quote(sum), list(1), envir = 7)), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-bad-envir
tryCatch(print(do.call("sum", list(5), envir = 7)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(sum, list(5), envir = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-empty-name
tryCatch(print(do.call("", list(1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call("", list())), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call("", 5)), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-empty-name-envir
tryCatch(print(do.call("", list(1), envir = 7)), error = function(e) cat(conditionMessage(e), "\n"))
#-- flag-environment
e <- new.env()
tryCatch(print(do.call(sum, list(1), quote = e)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, right = e)), error = function(e) cat(conditionMessage(e), "\n"))
assign("a", 1, envir = e)
tryCatch(print(do.call(sum, list(1), quote = e)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, right = e)), error = function(e) cat(conditionMessage(e), "\n"))
assign("b", 1, envir = e)
tryCatch(print(do.call(sum, list(1), quote = e)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, right = e)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-accepted
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = 2L)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = 0)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-type
tryCatch(print(Reduce(`+`, 1:3, accumulate = c("a", "b"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = "TRUE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = list(TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = list(TRUE, 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = quote(a))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-na
tryCatch(print(Reduce(`+`, 1:3, accumulate = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = NaN)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-length
tryCatch(print(Reduce(`+`, 1:3, accumulate = logical(0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = character(0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = list())), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = c(TRUE, FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-factor
tryCatch(withCallingHandlers(print(Reduce(`+`, 1:3, accumulate = factor("a"))), warning = function(w) {cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning")}), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(withCallingHandlers(print(Reduce(`+`, 1:3, accumulate = ordered("a"))), warning = function(w) {cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning")}), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(withCallingHandlers(print(Reduce(`+`, 1:3, accumulate = factor(c("a", "b")))), warning = function(w) {cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning")}), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(withCallingHandlers(print(Reduce(`+`, 1:3, accumulate = factor(character(0)))), warning = function(w) {cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning")}), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-date
tryCatch(print(Reduce(`+`, 1:3, accumulate = as.Date("2020-01-01"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = as.difftime(1, units = "secs"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-true
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = 2L)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-false
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = 0)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-na
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = NaN)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = logical(0))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-type
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = "TRUE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = list(TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = factor("a"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = sum)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-length
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simplify = c(TRUE, FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-by-position
tryCatch(print(Reduce(`+`, 1:3, 0, FALSE, TRUE, FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, accumulate = TRUE, simp = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, 1:3, right = TRUE, accumulate = TRUE, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-not-read
tryCatch(print(Reduce(`+`, 1:2, accumulate = FALSE, simplify = stop("s"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(c, 1:3, accumulate = TRUE, simplify = stop("s"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(`+`, list(), accumulate = TRUE, simplify = stop("s"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-no-results
tryCatch(print(Reduce(c, list(NULL), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(c, list(NULL), accumulate = TRUE, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-language-results
tryCatch(print(Reduce(function(a, b) quote(x), 1:2, accumulate = TRUE, simplify = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(function(a, b) quote(f(x)), 1:2, accumulate = TRUE, simplify = NA)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-order
tryCatch(print(Reduce({cat("F\n"); function(a, b) {cat("call\n"); a + b}}, {cat("X\n"); 1:2}, right = {cat("R\n"); FALSE}, accumulate = {cat("A\n"); TRUE}, simplify = {cat("S\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-order-init
tryCatch(print(Reduce({cat("F\n"); function(a, b) {cat("call\n"); a + b}}, {cat("X\n"); 1:2}, {cat("I\n"); 5}, right = {cat("R\n"); FALSE}, accumulate = {cat("A\n"); TRUE}, simplify = {cat("S\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-tagged-f
sum <- 5; b <- 1:3
tryCatch(print(Reduce(b, f = sum)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-factor
tryCatch(print(Reduce(paste, factor(c("a", "b", "c")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(function(a, b) b, factor(c("b", "a")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(paste, factor(character(0)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(paste, factor(character(0)), "z")), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-factor-accumulate
tryCatch(print(Reduce(function(a, b) b, factor(c("b", "a")), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(function(a, b) factor("z"), factor(c("a", "b")), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-ordered-accumulate
tryCatch(print(Reduce(function(a, b) b, ordered(c("a", "b")), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-factor-paste-accumulate
tryCatch(print(Reduce(paste, factor(c("a", "b", "c")), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-date
tryCatch(print(Reduce(max, as.Date(c("2020-01-01", "2021-01-01")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(c, as.Date(c("2020-01-01", "2021-01-01")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(max, as.Date(c("2020-01-01", "2021-01-01")), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- filter-null
tryCatch(print(Filter(is.null, NULL)), error = function(e) cat(conditionMessage(e), "\n"))
#-- filter-past-end-names
tryCatch(print(Filter(function(i) c(FALSE, TRUE), c(a = 1, b = 2, c = 3))), error = function(e) cat(conditionMessage(e), "\n"))
#-- filter-factor
tryCatch(print(Filter(function(v) v == "a", factor(c(x = "a", y = "b", z = "a")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) FALSE, factor(c("a", "b")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) c(FALSE, TRUE), factor(c("a", "b")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) {print(v); TRUE}, factor(c(x = "a", y = "b")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(is.na, factor(character(0)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- filter-date
tryCatch(print(Filter(function(v) v > as.Date("2020-06-01"), as.Date(c(p = "2020-01-01", q = "2021-01-01")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) FALSE, as.Date("2020-01-01"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) c(FALSE, TRUE), as.Date(c("2020-01-01", "2021-01-01")))), error = function(e) cat(conditionMessage(e), "\n"))
#-- filter-matrix
tryCatch(print(Filter(function(v) v > 1, matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) FALSE, matrix(c("a", "b"), 1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(function(v) c(FALSE, TRUE), matrix(1:4, 2))), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-no-dim-before-margin
want <- "dim(X) must have a positive length"
tryCatch(print(apply(1:2, {cat("M\n"); 1}, sum)), error = function(e) cat(conditionMessage(e) == want, "\n"))
tryCatch(print(apply(NULL, stop("m"), sum)), error = function(e) cat(conditionMessage(e) == want, "\n"))
tryCatch(print(apply(sum, {cat("M\n"); 1}, sum)), error = function(e) cat(conditionMessage(e) == want, "\n"))
tryCatch(print(apply(1:2, 1, sum, simplify = stop("s"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-fun-before-simplify
tryCatch(print(apply(matrix(1:4, 2), 1, {cat("F\n"); sum}, simplify = {cat("S\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-x-before-margin
tryCatch(print(apply({cat("X\n"); matrix(1:4, 2)}, {cat("M\n"); 1}, sum)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-null-dimnames
tryCatch(print(attributes(apply(matrix(1:4, 2, dimnames = list(NULL)), c(1, 2), function(e) e))), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-list-dimnames
tryCatch(print(dimnames(apply(matrix(1:2, 2, dimnames = list(c("a", "b"), NULL)), c(1, 2), function(e) e, simplify = FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-no-rows-called-once
tryCatch(print(apply(matrix(numeric(0), 0, 2, dimnames = list(NULL, c("a", "b"))), 1, function(r) {print(r); cat("call\n"); 1})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(character(0), 0, 2), 1, function(r) {print(r); cat("call\n"); 1L})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(logical(0), 0, 2), 1, function(r) {print(r); cat("call\n"); "s"})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), c(1, 2), function(r) {print(r); cat("call\n"); 1})), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-no-rows-value
tryCatch(print(apply(matrix(numeric(0), 0, 2), 1, function(r) NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), 1, function(r) list(1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), 1, function(r) c(a = 1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), 1, function(r) factor("a"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), 1, function(r) as.Date("2020-01-01"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 3), 1, sum, simplify = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-no-rows-both-margins
tryCatch(print(attributes(apply(matrix(numeric(0), 0, 2, dimnames = list(NULL, c("a", "b"))), c(1, 2), sum))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(matrix(numeric(0), 0, 2, dimnames = list(NULL, c("a", "b"))), c(2, 1), sum))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(matrix(numeric(0), 0, 2), c(1, 2), function(r) c(a = 1, b = 2)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), c(1, 2), function(r) NULL)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-no-rows-columns
tryCatch(print(apply(matrix(numeric(0), 0, 2, dimnames = list(NULL, c("a", "b"))), 2, sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 0, 2), 2, function(r) {print(r); cat("call\n"); 1})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(numeric(0), 2, 0), 1, sum)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-no-rows-data-frame
tryCatch(print(apply(data.frame(a = numeric(0), b = numeric(0)), 1, sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(data.frame(a = numeric(0), b = numeric(0)), 2, sum)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-cells-vector
tryCatch(print(apply(matrix(1:6, 2), c(1, 2), function(e) c(e, e * 10))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(matrix(1:6, 2), c(2, 1), function(e) c(e, e * 10))), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-cells-names
tryCatch(print(apply(matrix(1:4, 2, dimnames = list(c("p", "q"), c("r", "s"))), c(2, 1), function(e) c(a = e, b = 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(matrix(1:4, 2, dimnames = list(c("p", "q"), NULL)), c(1, 2), function(e) c(e, e)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(matrix(1:4, 2, dimnames = list(NULL)), c(1, 2), function(e) c(e, e)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(matrix(1:2, 1), c(1, 2), function(e) if (e > 1) c(a = 1, b = 2) else 1:2))), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-partial-fun
paste <- 7
tryCatch(print(outer(1:2, 1:2, F = paste)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(F = paste, 1:2, 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, FU = paste, sep = "-")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, F = (paste))), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(...) outer(1:2, 1:2, ...)
tryCatch(print(g(F = paste)), error = function(e) cat(conditionMessage(e), "\n"))
nofun <- 7
tryCatch(print(outer(1:2, 1:2, F = nofun)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-tagged-y
paste <- 7
tryCatch(print(outer(1:2, paste, Y = 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-in-with
tryCatch(print(with(list(paste = max), outer(1, 2, "paste"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-promise
f <- function(h = paste) outer(1:2, 1:2, "h")
tryCatch(print(f()), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-skips-nonfunction
f <- function() { prod <- paste; g <- function() { prod <- "z"; outer(1:2, 1:2, "prod") }; g() }
tryCatch(print(f()), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-name
sq <- function(a, b, k = 0) a^2 + b + k
tryCatch(print(outer(1:2, 1:2, "sq")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(c(x = 1, y = 2), 1:2, "sq", k = 5)), error = function(e) cat(conditionMessage(e), "\n"))
paste <- function(a, b) a * b
tryCatch(print(outer(1:2, 1:2, "paste")), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-found
sq <- function(a, b) a
f <- function() { sq <- 3; outer(1:2, 1:2, "sq") }
tryCatch(print(f()), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(h = function(a, b) a + b) outer(1:2, 1:2, "h")
tryCatch(print(g()), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-arguments
sq <- function(a, b, k) {print(a); print(b); a}
tryCatch(print(outer(c(x = 1, z = 3), c(y = 2, w = 5), "sq", k = stop("k"))), error = function(e) cat(conditionMessage(e), "\n"))
sq <- function(a, b, k) {cat("in\n"); a * k}
tryCatch(print(outer(1:2, 1:2, "sq", k = {cat("K\n"); 5})), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-errors
sq <- function(a, b) 1
tryCatch(print(outer(1:2, 1:2, "sq")), error = function(e) cat(conditionMessage(e), "\n"))
sq <- function(a, b) stop("no")
tryCatch(print(outer(1:2, 1:2, "sq")), error = function(e) cat(conditionMessage(e), "\n"))
sq <- function(a) a
tryCatch(print(outer(1:2, 1:2, "sq")), error = function(e) cat(conditionMessage(e), "\n"))
sq <- function(a, b) NULL
tryCatch(print(outer(1:2, 1:2, "sq")), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-value
f <- function(a, b) a - b
tryCatch(print(outer(1:2, 1:3, f)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:3, function(a, b) a + b)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(FUN = f, 1:2, Y = 1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:3, F = f)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, quote(f))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(outer, list(1:2, 1:2, f))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(1:2 %o% 1:2), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-passed-on
f <- function(a, b) a - b
g <- function(h) outer(1:2, 1:2, h)
tryCatch(print(g(f)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(g(function(a, b) b)), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(...) outer(1:2, 1:2, ...)
tryCatch(print(g(f)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(g(FUN = f)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(g(function(a, b) b)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-masks-times
`*` <- function(a, b) a - b
tryCatch(print(outer(1:2, 1:2, `*`)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "*")), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-extra-arguments
f <- function(a, b, k = 1, ...) {print(names(list(...))); a * b * k}
tryCatch(print(outer(1:2, 1:2, f, z = 3, k = 2)), error = function(e) cat(conditionMessage(e), "\n"))
f <- function(b, a, d) {print(a); print(b); print(d); 1:4}
tryCatch(print(outer(1:2, 3:4, f, b = 9)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(X, Y, k) X * Y + k, k = 3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b, k) a, k = stop("k"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-unused-arguments
tryCatch(print(outer(1:2, 1:2, function(a, b) a, k = 3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) a, 3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a) a)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function() 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-result-length
tryCatch(print(outer(1:2, 1:2, function(a, b) 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) c(a, b))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) integer(0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) list(1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1, 1, function(a, b) 7)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(matrix(1:4, 2), 1:2, function(a, b) 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-result-attributes
tryCatch(print(outer(1:2, 1:3, function(a, b) matrix(a + b, 3, dimnames = list(c("p", "q", "r"), NULL)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) c(p = 1, q = 2, r = 3, s = 4))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(outer(1:2, 1:2, function(a, b) factor(a)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(outer(1:2, 1:2, function(a, b) structure(a, class = "k", foo = 1)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(outer(matrix(1:4, 2), 1:2, function(a, b) structure(a, foo = 1, dim = c(8L, 1L))))), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-result-not-a-vector
tryCatch(print(outer(1:2, 1:2, function(a, b) NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) quote(z))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1, 1, function(a, b) sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1, 1, function(a, b) globalenv())), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-no-elements
tryCatch(print(outer(integer(0), 1:2, function(a, b) {cat("called\n"); print(a); print(b); a + b})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, integer(0), function(a, b) {cat("called\n"); print(a); print(b); a + b})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(NULL, 1:2, function(a, b) {cat("called\n"); print(a); print(b); 1})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, NULL, function(a, b) {cat("called\n"); print(a); print(b); a})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(c(x = 1)[0], 1:2, function(a, b) {cat("called\n"); print(a); print(b); a + b})), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-classed-operands
tryCatch(print(outer(factor(c(x = "u", y = "v")), 1:2, function(a, b) {print(a); paste(a, b)})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(0:1, as.Date(c("2020-01-01", "2020-02-01")), function(a, b) {print(b); as.numeric(a + b)})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(as.difftime(1:2, units = "hours"), 1:2, function(a, b) {print(a); as.numeric(a) * b})), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-matrix-operands
tryCatch(print(outer(matrix(1:4, 2), 1:2, function(a, b) a * b)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, matrix(1:4, 2), function(a, b) a * b)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(matrix(1:4, 2), matrix(1:2, 1), function(a, b) {print(attributes(a)); a * b})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)), c(x = 1, y = 2), function(a, b) {print(a); print(b); a * b})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(outer(matrix(1:4, 2), 1:2, function(a, b) factor(a)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(matrix(1:4, 2), 1:2, function(a, b) NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(matrix(1:2, 1), 1:2, function(a, b, k) a * b + k, k = 5)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-matrix-dimnames
tryCatch(print(attributes(outer(matrix(1:4, 2, dimnames = list(r = c("a", "b"), s = c("c", "d"))), 1:2, function(a, b) a))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(outer(1:2, matrix(1:4, 2, dimnames = list(r = NULL, s = c("c", "d"))), function(a, b) a))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(outer(matrix(1:4, 2, dimnames = list(NULL)), 1:2, function(a, b) a))), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-one-extent-operands
tryCatch(print(outer(table(c(1, 1, 2)), table(c("u", "v")), function(a, b) {print(a); print(b); a + b})), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-order
tryCatch(print(outer({cat("X\n"); 1:2}, {cat("Y\n"); 1:2}, {cat("F\n"); function(a, b) {cat("call\n"); a}})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(stop("x"), stop("y"), function(a, b) a)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, stop("y"), 3)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-not-a-vector
tryCatch(print(outer(function(z) z, quote(a), function(a, b) a)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, quote(a), function(a, b) a)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(quote(a + b), 1, function(a, b) a)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(quote(a), 1:2, "nofun")), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-own-function-fails
tryCatch(print(outer(1:2, 1:2, function(a, b) stop("no"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) undefined_x)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, function(a, b) if (a > b) a else b)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({withCallingHandlers(print(outer(1:2, 1:2, function(a, b) {warning("w"); invisible(a)})), warning = function(w) {cat("W", conditionMessage(w), "\n"); invokeRestart("muffleWarning")})}, error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-use-names-true
e <- new.env(); assign("b", 1, envir = e); assign(".c", 2, envir = e)
tryCatch(print(eapply(e, sum, USE.NAMES = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = 2L)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = "TRUE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = "true")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = "T")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = factor("FALSE"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = c(TRUE, FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-use-names-false
e <- new.env(); assign("b", 1, envir = e); assign(".c", 2, envir = e)
tryCatch(print(eapply(e, sum, USE.NAMES = FALSE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = 0)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = "FALSE")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = NaN)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = "yes")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = "")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = logical(0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = list(TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = c(NA, TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(e, sum, USE.NAMES = c(FALSE, TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-all-names-true
e <- new.env(); assign("b", 1, envir = e); assign(".c", 2, envir = e)
tryCatch(print(length(eapply(e, sum, all.names = TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = 1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = 2L))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "TRUE"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "true"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "T"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = factor("FALSE")))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = c(TRUE, FALSE)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-all-names-false
e <- new.env(); assign("b", 1, envir = e); assign(".c", 2, envir = e)
tryCatch(print(length(eapply(e, sum, all.names = FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = 0))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "FALSE"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = NA))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = NaN))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "yes"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = ""))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = NULL))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = logical(0)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = list(TRUE)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = sum))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = c(NA, TRUE)))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = c(FALSE, TRUE)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-order
e <- new.env(); assign("b", 1, envir = e); assign(".c", 2, envir = e)
tryCatch(print(eapply({cat("E\n"); e}, {cat("F\n"); sum}, all.names = {cat("A\n"); NA}, USE.NAMES = {cat("U\n"); NA})), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-env-before-flags
tryCatch(print(eapply(1, sum, all.names = {cat("A\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-null
tryCatch(print(eapply(NULL, sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(NULL, 3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(eapply(NULL, sum, all.names = {cat("A\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-use-names-text
tryCatch(print(names(vapply(c("a", "b"), nchar, 1L, USE.NAMES = "True"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 1L, USE.NAMES = "F")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 1L, USE.NAMES = "false")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(c("a", "b"), nchar, 1L, USE.NAMES = "False")), error = function(e) cat(conditionMessage(e), "\n"))
#-- vapply-fun-value-not-a-vector
tryCatch(print(vapply(1:2, sum, sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(1:2, sum, function(x) 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(1:2, sum, quote(a))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(1:2, sum, quote(a + b))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(vapply(1:2, sum, globalenv())), error = function(e) cat(conditionMessage(e), "\n"))
#-- eapply-flags-text
e <- new.env(); assign("b", 1, envir = e); assign(".c", 2, envir = e)
tryCatch(print(length(eapply(e, sum, all.names = "True"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "F"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "false"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(eapply(e, sum, all.names = "False"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(names(eapply(e, sum, USE.NAMES = "True"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(names(eapply(e, sum, USE.NAMES = "F"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(names(eapply(e, sum, USE.NAMES = "false"))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(names(eapply(e, sum, USE.NAMES = "False"))), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-use-names-complex
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = 1i)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = 0i)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(c("a", "b"), nchar, USE.NAMES = NA_complex_)), error = function(e) cat(conditionMessage(e), "\n"))
#-- sapply-simplify-date
d <- as.Date("2020-01-01")
tryCatch(print(sapply(1:2, function(i) seq_len(i), simplify = d)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(1:2, function(i) i, simplify = d)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(1:2, function(i) if (i == 1) 1:3 else quote(f(x)), simplify = d)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(1:2, function(i) NULL, simplify = d)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(sapply(integer(0), sum, simplify = d)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-complex
tryCatch(print(Reduce("+", 1:3, accumulate = TRUE, simplify = 1i)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce("+", 1:3, accumulate = TRUE, simplify = 0i)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce("+", 1:3, accumulate = TRUE, simplify = NA_complex_)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-accumulate-na-types
tryCatch(print(Reduce("+", 1:3, accumulate = NA_integer_)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce("+", 1:3, accumulate = NA_real_)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce("+", 1:3, accumulate = NA_complex_)), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-call-alone
tryCatch(print(Reduce(function(a, b) quote(f()), list(quote(f()), 2), accumulate = TRUE, simplify = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(Reduce(function(a, b) quote(f(1)), list(quote(f()), 2), accumulate = TRUE, simplify = NA))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-simplify-environment-results
one <- new.env(); assign("a", 1, envir = one); none <- new.env()
two <- new.env(); assign("a", 1, envir = two); assign("b", 1, envir = two)
tryCatch(print(Reduce(function(a, b) one, 1:2, accumulate = TRUE, simplify = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(Reduce(function(a, b) none, 1:2, accumulate = TRUE, simplify = NA))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(length(Reduce(function(a, b) two, 1:2, accumulate = TRUE, simplify = NA))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-expression-accumulate
last <- function(a, b) b
tryCatch(print(Reduce(last, list(expression(a), 5, quote(b), "u"), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(function(a, b) a, list(quote(b), 5, expression(a)), accumulate = TRUE, right = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(last, list(1L, expression(k = a), c(m = 2)), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(last, list(expression(a), factor("u"), as.Date("2020-01-01")), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(last, list(expression(a), quote(f()), list(3)), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(last, list(x = expression(a), y = 5), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(class(Reduce(last, list(expression(a), 5), accumulate = TRUE, simplify = FALSE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(class(Reduce(last, list(expression(a), 1:2), accumulate = TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(class(Reduce(last, list(expression(a, b), 5), accumulate = TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(class(Reduce(last, list(1, list(expression(a))), accumulate = TRUE))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-factor-level-order
a <- factor("b", levels = c("b", "a")); b <- factor("a", levels = c("c", "a"))
tryCatch(print(Reduce(function(x, y) y, list(a, b), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(function(x, y) y, list(b, a), accumulate = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(function(x, y) y, list(a, b), accumulate = TRUE, right = TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- filter-missing
tryCatch(print(Filter({cat("F\n"); sum})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter("nofun")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter()), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Filter(x = {cat("X\n"); 1:3})), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-missing
tryCatch(print(do.call()), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(sum)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call({cat("W\n"); sum})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(args = 5)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(args = list(1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(args = list(1), quote = NA)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(do.call(args = {cat("A\n"); list(1)}, quote = {cat("Q\n"); FALSE}, envir = {cat("E\n"); globalenv()})), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-titles
m <- matrix(1:6, 3, dimnames = list(R = c("a", "b", "c"), C = c("x", "y")))
tryCatch(print(apply(m, 2, function(v) v[1:2])), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 2, function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 2, function(v) c(p = 1, q = 2, r = 3))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 1, function(v) c(v, z = 1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 1, rev)), error = function(e) cat(conditionMessage(e), "\n"))
a <- array(1:8, c(2, 2, 2), dimnames = list(A = c("a", "b"), B = c("c", "d"), C = c("e", "f")))
tryCatch(print(apply(a, c(1, 3), function(v) c(v, z = 1))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(a, c(1, 3), function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-classed-operator-extra
d <- as.Date("2024-01-30")
tryCatch(print(outer(d, 1:2, "+", 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(factor("a"), 1:2, "==", c(1, 2), k = "u")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(d - d, 1:2, "-", {cat("K\n"); 1:3}, NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, d, "+", 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "+", 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-environment
e <- new.env(); assign("v", 1, envir = e)
tryCatch(print(outer(e, 1:2, function(x, y) x)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, e, function(x, y) x)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-empty-environment
k <- new.env(); assign("a", 1, envir = k); e <- new.env()
tryCatch(print(outer(k, e, function(x, y) 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(e, k, function(x, y) 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(quote(a), e, function(x, y) 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(quote(f(a)), e, function(x, y) 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(e, quote(a), function(x, y) 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- outer-in-extra
tryCatch(print(outer(1:2, 1:2, "%in%", 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "%in%", {cat("K\n"); 1 + 1})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "%in%", c(1, 2), k = "u")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "%in%", x = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 2:3, "%in%")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "%in%", table = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "%in%", tab = 1)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(outer(1:2, 1:2, "%in%", x = 1, table = 2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-titles-no-labels
m <- matrix(1:6, 2, dimnames = list(A = NULL, B = c("p", "q", "r")))
tryCatch(print(apply(m, 2, function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 2, function(v) 1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 2, function(v) c(g = 1, h = 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 1, function(v) 1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 1, function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(m, c(1, 2), function(v) 1:2))), error = function(e) cat(conditionMessage(e), "\n"))
n <- matrix(1:4, 2, dimnames = list(A = NULL, B = NULL))
tryCatch(print(apply(n, 2, function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-titles-three-extents
x <- array(1:12, c(2, 3, 2), list(A = NULL, B = c("p", "q", "r"), D = c("s", "t")))
tryCatch(print(apply(x, 3, function(v) 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, 3, function(v) 1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, 3, function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, 3, function(v) c(g = 1, h = 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, 1, function(v) 1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, 1, function(v) c(g = 1, h = 2, i = 3))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, 1, function(v) c(g = 1, h = 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, c(2, 3), function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(x, c(1, 3), function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(attributes(apply(x, c(1, 3), function(v) 1:3))), error = function(e) cat(conditionMessage(e), "\n"))
y <- array(1:8, c(2, 2, 2), list(A = NULL, B = c("p", "q"), D = c("s", "t")))
tryCatch(print(apply(y, 2, function(v) 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(y, 2, function(v) 1:3)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(y, 2, function(v) v)), error = function(e) cat(conditionMessage(e), "\n"))
z <- array(1:8, c(2, 2, 2), list(A = c("a", "b"), B = NULL, D = NULL))
tryCatch(print(apply(z, 3, function(v) 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(z, 3, function(v) c(g = 1, h = 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(z, 1, function(v) 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- apply-titles-names-differ
m <- matrix(1:4, 2, dimnames = list(A = NULL, B = c("p", "q")))
tryCatch(print(apply(m, 2, function(v) if (v[1] == 1) c(g = 1, h = 2) else c(i = 1, j = 2))), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 2, function(v) if (v[1] == 1) c(g = 1, h = 2) else 1:2)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(apply(m, 2, function(v) if (v[1] == 1) 1:2 else c(g = 1, h = 2))), error = function(e) cat(conditionMessage(e), "\n"))
m <- matrix(1:4, 2, dimnames = list(A = c("a", "b"), B = c("p", "q")))
tryCatch(print(apply(m, 2, function(v) if (v[1] == 1) c(g = 1, h = 2) else c(i = 1, j = 2))), error = function(e) cat(conditionMessage(e), "\n"))
#-- reduce-missing
tryCatch(print(Reduce()), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce({cat("F\n"); sum})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(init = {cat("I\n"); 1})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(x = NULL)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(x = NULL, init = 4)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(x = list(), init = {cat("I\n"); 1:2}, accumulate = {cat("A\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(x = {cat("X\n"); 1:3})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(x = {cat("X\n"); 5}, init = {cat("I\n"); 1}, right = {cat("R\n"); TRUE}, accumulate = {cat("A\n"); TRUE})), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(print(Reduce(x = quote(a))), error = function(e) cat(conditionMessage(e), "\n"))
