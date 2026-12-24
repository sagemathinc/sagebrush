# Rill corpus: the program's own print(), format() and summary() methods for classes and types of R's own (R 4.5.3):
# at the prompt, called by name, and reached from inside R's functions.
#-- own-factor
print.factor <- function(x, ...) cat("mine\n")
x <- factor("a"); x
print(factor("a"))
format.factor <- function(x, ...) "mine"
format(factor("a"))
summary.factor <- function(object, ...) "mine"
summary(factor("a"))
#-- own-date
print.Date <- function(x, ...) cat("mine\n")
x <- as.Date("2020-01-01"); x
print(as.Date("2020-01-01"))
format.Date <- function(x, ...) "mine"
format(as.Date("2020-01-01"))
summary.Date <- function(object, ...) "mine"
summary(as.Date("2020-01-01"))
#-- own-data-frame
print.data.frame <- function(x, ...) cat("mine\n")
x <- data.frame(a = 1); x
print(data.frame(a = 1))
format.data.frame <- function(x, ...) "mine"
format(data.frame(a = 1))
summary.data.frame <- function(object, ...) "mine"
summary(data.frame(a = 1))
#-- own-difftime
print.difftime <- function(x, ...) cat("mine\n")
x <- as.difftime(1, units = "secs"); x
print(as.difftime(1, units = "secs"))
format.difftime <- function(x, ...) "mine"
format(as.difftime(1, units = "secs"))
summary.difftime <- function(object, ...) "mine"
summary(as.difftime(1, units = "secs"))
#-- own-table
print.table <- function(x, ...) cat("mine\n")
x <- table(1); x
print(table(1))
format.table <- function(x, ...) "mine"
format(table(1))
summary.table <- function(object, ...) "mine"
summary(table(1))
#-- own-ordered
print.ordered <- function(x, ...) cat("mine\n")
x <- factor("a", ordered = TRUE); x
print(factor("a", ordered = TRUE))
format.ordered <- function(x, ...) "mine"
format(factor("a", ordered = TRUE))
summary.ordered <- function(object, ...) "mine"
summary(factor("a", ordered = TRUE))
#-- own-numeric
print.numeric <- function(x, ...) cat("mine\n")
x <- 5; x
print(5)
format.numeric <- function(x, ...) "mine"
format(5)
summary.numeric <- function(object, ...) "mine"
summary(5)
#-- own-integer
print.integer <- function(x, ...) cat("mine\n")
x <- 5L; x
print(5L)
format.integer <- function(x, ...) "mine"
format(5L)
summary.integer <- function(object, ...) "mine"
summary(5L)
#-- own-double
print.double <- function(x, ...) cat("mine\n")
x <- 5; x
print(5)
format.double <- function(x, ...) "mine"
format(5)
summary.double <- function(object, ...) "mine"
summary(5)
#-- own-character
print.character <- function(x, ...) cat("mine\n")
x <- "a"; x
print("a")
format.character <- function(x, ...) "mine"
format("a")
summary.character <- function(object, ...) "mine"
summary("a")
#-- own-logical
print.logical <- function(x, ...) cat("mine\n")
x <- TRUE; x
print(TRUE)
format.logical <- function(x, ...) "mine"
format(TRUE)
summary.logical <- function(object, ...) "mine"
summary(TRUE)
#-- own-list
print.list <- function(x, ...) cat("mine\n")
x <- list(1); x
print(list(1))
format.list <- function(x, ...) "mine"
format(list(1))
summary.list <- function(object, ...) "mine"
summary(list(1))
#-- own-matrix
print.matrix <- function(x, ...) cat("mine\n")
x <- matrix(1); x
print(matrix(1))
format.matrix <- function(x, ...) "mine"
format(matrix(1))
summary.matrix <- function(object, ...) "mine"
summary(matrix(1))
#-- own-array
print.array <- function(x, ...) cat("mine\n")
x <- array(1, c(1, 1, 1)); x
print(array(1, c(1, 1, 1)))
format.array <- function(x, ...) "mine"
format(array(1, c(1, 1, 1)))
summary.array <- function(object, ...) "mine"
summary(array(1, c(1, 1, 1)))
#-- own-complex
print.complex <- function(x, ...) cat("mine\n")
x <- 1i; x
print(1i)
format.complex <- function(x, ...) "mine"
format(1i)
summary.complex <- function(object, ...) "mine"
summary(1i)
#-- own-function
f <- function(a) 1; print.function <- function(x, ...) cat("mine\n")
x <- f; x
print(f)
#-- own-null
print.NULL <- function(x, ...) cat("mine\n")
x <- NULL; x
print(NULL)
#-- own-name
print.name <- function(x, ...) cat("mine\n")
x <- quote(a); x
print(quote(a))
#-- own-call
print.call <- function(x, ...) cat("mine\n")
x <- quote(a(1)); x
print(quote(a(1)))
#-- own-formula
print.formula <- function(x, ...) cat("mine\n")
x <- y ~ x; x
print(y ~ x)
#-- own-lm
print.lm <- function(x, ...) cat("mine\n")
x <- lm(y ~ x, data.frame(x = 1:3, y = c(1, 3, 4))); x
print(lm(y ~ x, data.frame(x = 1:3, y = c(1, 3, 4))))
#-- own-condition
print.condition <- function(x, ...) cat("mine\n")
x <- simpleCondition("a"); x
print(simpleCondition("a"))
#-- own-simpleerror
print.simpleError <- function(x, ...) cat("mine\n")
x <- simpleError("a"); x
print(simpleError("a"))
#-- own-default
print.default <- function(x, ...) cat("mine\n")
x <- 5; x
print(5)
format.default <- function(x, ...) "mine"
format(5)
summary.default <- function(object, ...) "mine"
summary(5)
#-- own-environment
print.environment <- function(x, ...) cat("mine\n")
x <- globalenv(); x
print(globalenv())
#-- own-expression
print.expression <- function(x, ...) cat("mine\n")
x <- expression(a); x
print(expression(a))
#-- own-noquote
print.noquote <- function(x, ...) cat("mine\n")
x <- noquote("a"); x
print(noquote("a"))
#-- own-rle
print.rle <- function(x, ...) cat("mine\n")
x <- rle(1); x
print(rle(1))
#-- own-summarydefault
print.summaryDefault <- function(x, ...) cat("mine\n")
x <- summary(c(1, 2)); x
print(summary(c(1, 2)))
#-- print-factor-1
print.factor <- function(x, ...) cat("mine\n"); list(factor("a"))
#-- print-factor-2
print.factor <- function(x, ...) cat("mine\n"); print(list(factor("a")))
#-- print-function-1
print.function <- function(x, ...) cat("mine\n"); list(function(a) 1)
#-- print-simpleerror-1
print.simpleError <- function(x, ...) cat("mine\n"); list(simpleError("a"))
#-- print-factor-3
print.factor <- function(x, ...) cat("mine\n"); factor("a", ordered = TRUE)
#-- format-factor-1
format.factor <- function(x, ...) "mine"; format(factor("a", ordered = TRUE))
#-- summary-factor-1
summary.factor <- function(object, ...) "mine"; summary(factor("a", ordered = TRUE))
#-- print-condition-1
print.condition <- function(x, ...) cat("mine\n"); simpleError("a")
#-- print-error-1
print.error <- function(x, ...) cat("mine\n"); simpleError("a")
#-- print-default-1
print.default <- function(x, ...) cat("mine\n"); factor("a")
#-- print-default-2
print.default <- function(x, ...) cat("mine\n"); as.Date("2020-01-01")
#-- print-default-3
print.default <- function(x, ...) cat("mine\n"); data.frame(a = 1)
#-- print-default-4
print.default <- function(x, ...) cat("mine\n"); simpleError("a")
#-- print-default-5
print.default <- function(x, ...) cat("mine\n"); f <- function(a) 1; f
#-- print-default-6
print.default <- function(x, ...) cat("mine\n"); print(function(a) 1)
#-- print-default-7
print.default <- function(x, ...) cat("mine\n"); y ~ x
#-- print-default-8
print.default <- function(x, ...) cat("mine\n"); summary(c(1, 2))
#-- print-default-9
print.default <- function(x, ...) cat("mine\n"); table(1)
#-- format-default-1
format.default <- function(x, ...) "mine"; format(factor("a"))
#-- format-default-2
format.default <- function(x, ...) "mine"; format(as.Date("2020-01-01"))
#-- format-numeric-1-refused
format.numeric <- function(x, ...) "mine"; data.frame(a = 1:2, b = c("x", "y"))
#-- format-numeric-2-refused
format.numeric <- function(x, ...) "mine"; data.frame(a = c(1.5, 2))
#-- format-character-1-refused
format.character <- function(x, ...) "mine"; data.frame(a = c("x", "y"))
#-- format-default-3
format.default <- function(x, ...) "mine"; data.frame(a = c("x", "y"))
#-- format-factor-2
format.factor <- function(x, ...) "mine"; data.frame(a = factor(c("x", "y")))
#-- format-date-1
format.Date <- function(x, ...) "mine"; data.frame(a = as.Date("2020-01-01"))
#-- format-date-2
format.Date <- function(x, ...) "mine"; as.Date("2020-01-01")
#-- format-date-3
format.Date <- function(x, ...) "mine"; paste(as.Date("2020-01-01"))
#-- format-numeric-3
format.numeric <- function(x, ...) "mine"; paste(1.5); 1.5; cat(1.5, "\n"); matrix(1.5)
#-- format-numeric-4-refused
format.numeric <- function(x, ...) "mine"; summary(c(1.5, 2))
#-- print-matrix-1-refused
print.matrix <- function(x, ...) cat("mine\n"); data.frame(a = 1:2)
#-- print-matrix-2-refused
print.matrix <- function(x, ...) cat("mine\n"); table(c(1, 1), c(2, 3))
#-- print-table-1
print.table <- function(x, ...) cat("mine\n"); summary(data.frame(a = 1:2))
#-- print-character-1-refused
print.character <- function(x, ...) cat("mine\n"); as.Date("2020-01-01")
#-- print-character-2-refused
print.character <- function(x, ...) cat("mine\n"); noquote("a")
#-- print-character-3-refused
print.character <- function(x, ...) cat("mine\n"); factor("a")
#-- print-integer-1
print.integer <- function(x, ...) cat("mine\n"); table(1)
#-- print-numeric-1
print.numeric <- function(x, ...) cat("mine\n"); summary(c(1, 2))
#-- print-numeric-2
print.numeric <- function(x, ...) cat("mine\n"); rle(c(1, 1))
#-- print-numeric-3
print.numeric <- function(x, ...) cat("mine\n"); str(1); head(1:3); invisible(print(1:2))
#-- summary-numeric-1-refused
summary.numeric <- function(object, ...) "mine"; summary(data.frame(a = 1:2))
#-- summary-default-1
summary.default <- function(object, ...) "mine"; summary(data.frame(a = 1:2))
#-- summary-factor-2
summary.factor <- function(object, ...) "mine"; summary(data.frame(a = factor(1:2)))
#-- summary-numeric-2
summary.numeric <- function(object, ...) "mine"; summary(as.Date("2020-01-01"))
#-- summary-numeric-3
summary.numeric <- function(object, ...) "mine"; sapply(list(1, 2:3), summary)
#-- print-numeric-4
print.numeric <- function(x, ...) cat("mine\n"); x <- sapply(list(1, 2), print)
#-- format-numeric-5
format.numeric <- function(x, ...) "mine"; sapply(list(1, 2), format)
#-- print-numeric-5
print.numeric <- function(x, digits = 3, ...) {cat("n ", digits, "\n"); NextMethod()}; print(pi); print(pi, digits = 5)
#-- print-data-frame-1
print.data.frame <- function(x, ...) {cat("df", nrow(x), "\n"); invisible(x)}; data.frame(a = 1:2); print(data.frame(a = 1:3), row.names = FALSE)
#-- print-data-frame-2-refused
print.data.frame <- function(x, ...) {cat("df\n"); NextMethod()}; data.frame(a = 1:2)
#-- print-factor-4-refused
print.factor <- function(x, ...) {cat("fac\n"); NextMethod("print")}; factor("a")
#-- format-date-4-refused
format.Date <- function(x, ...) paste0("<", NextMethod(), ">"); format(as.Date("2020-01-01"))
#-- summary-data-frame-1-refused
summary.data.frame <- function(object, ...) {cat("sum\n"); NextMethod()}; summary(data.frame(a = 1:2))
#-- print-factor-5
f <- function() {print.factor <- function(x, ...) cat("local\n"); x <- factor("a"); print(x); print(5)}; f(); factor("a")
#-- print-numeric-6
f <- function() {print.numeric <- function(x, ...) cat("local\n"); print(5); 5}; f()
#-- print-numeric-7
print.numeric <- function(x, ...) cat("mine\n"); print(x = 5); print(digits = 3, 5)
#-- print-numeric-8
print.numeric <- function(x, ...) cat("mine\n"); print(5, stop("e")); 
#-- print-numeric-9
print.numeric <- function(x, ...) cat("num\n"); print.double <- function(x, ...) cat("dbl\n"); print(5); print(5L)
#-- print-matrix-3
print.matrix <- function(x, ...) {cat("mat\n"); NextMethod()}; print(matrix(1:2))
#-- print-function-2
print.function <- function(x, ...) cat("mine\n"); print(function(a) 1); f <- function(a) 1; f; (f)
#-- print-factor-6
print.factor <- function(x, ...) cat("mine\n"); invisible(lapply(list(factor("a")), print))
#-- print-factor-7
print.factor <- function(x, ...) cat("mine\n"); invisible(lapply(list(factor("a")), function(e) print(e)))
#-- print-factor-8
print.factor <- function(x, ...) cat("mine\n"); do.call("print", list(factor("a")))
#-- print-factor-9
print.factor <- function(x, ...) cat("mine\n"); do.call(print, list(factor("a")))
#-- print-ordered-1
print.ordered <- function(x, ...) cat("mine\n"); invisible(lapply(list(factor("a", ordered = TRUE)), print))
#-- format-date-5
format.Date <- function(x, ...) "mine"; sapply(list(as.Date("2020-01-01")), format)
#-- format-date-6
format.Date <- function(x, ...) "mine"; do.call(format, list(as.Date("2020-01-01")))
#-- summary-factor-3
summary.factor <- function(object, ...) "mine"; sapply(list(factor("a")), summary)
#-- summary-data-frame-2
summary.data.frame <- function(object, ...) "mine"; sapply(list(data.frame(a = 1)), summary)
#-- print-numeric-10
print.numeric <- function(x, ...) cat("mine\n"); do.call("print", list(5))
#-- print-numeric-11
print.numeric <- function(x, ...) cat("mine\n"); f <- function(g, v) g(v); f(print, 5)
#-- print-factor-10
print.factor <- function(x, ...) cat("mine\n"); f <- function(g, v) g(v); f(print, factor("a"))
#-- print-factor-11
print.factor <- function(x, ...) cat("mine\n"); try(factor("a"))
#-- print-factor-12
print.factor <- function(x, ...) cat("mine\n"); if (TRUE) factor("a")
#-- print-factor-13
print.factor <- function(x, ...) cat("mine\n"); eval(quote(factor("a")))
#-- print-factor-14
print.factor <- function(x, ...) cat("mine\n"); eval(quote(print(factor("a"))))
#-- print-factor-15
print.factor <- function(x, ...) cat("mine\n"); local(print(factor("a")))
#-- print-factor-16
print.factor <- function(x, ...) cat("mine\n"); list(list(a = factor("a")), 2)
#-- print-factor-17
print.factor <- function(x, ...) cat("mine\n"); print(list(list(a = factor("a")), 2))
#-- print-simpleerror-2
print.simpleError <- function(x, ...) cat("mine\n"); print(list(simpleError("a")))
#-- print-ordered-2
print.ordered <- function(x, ...) cat("mine\n"); print(list(factor("a", ordered = TRUE)))
#-- print-formula-1
print.formula <- function(x, ...) cat("mine\n"); list(y ~ x)
#-- print-formula-2
print.formula <- function(x, ...) cat("mine\n"); print(list(y ~ x))
#-- print-data-frame-3
print.data.frame <- function(x, ...) cat("mine\n"); list(data.frame(a = 1))
#-- print-table-2
print.table <- function(x, ...) cat("mine\n"); table(1); print(table(1))
#-- print-summarydefault-1
print.summaryDefault <- function(x, ...) cat("mine\n"); summary(1); print(summary(1))
#-- format-table-1
format.table <- function(x, ...) "mine"; format(table(1))
#-- summary-table-1
summary.table <- function(object, ...) "mine"; summary(table(1))
#-- print-lm-1
print.lm <- function(x, ...) cat("mine\n"); print(list(lm(y ~ x, data.frame(x = 1:3, y = c(1, 3, 4)))))
#-- print-lm-2
print.lm <- function(x, ...) cat("mine\n"); lapply(list(lm(y ~ x, data.frame(x = 1:3, y = c(1, 3, 4)))), print)[0]
#-- summary-lm-1
summary.lm <- function(object, ...) "mine"; summary(lm(y ~ x, data.frame(x = 1:3, y = c(1, 3, 4))))
#-- print-factor-18
print.factor <- function(x, ...) invisible(7); y <- print(factor("a")); y; print(factor("a"))
#-- print-factor-19
print.factor <- function(x, ...) 7; print(factor("a")); factor("a")
#-- print-numeric-12
print.numeric <- function(x, ...) 7; print(5); y <- print(5); y
#-- format-numeric-6
format.numeric <- function(x, ...) "mine"; print(c(1.5, 2)); format(c(a = 1)); format(1:2); format(TRUE)
#-- print-numeric-13
print.numeric <- function(x, ...) cat(substr("mine", 1, 2), names(list(...)), "\n"); print(5, digits = 3); print(5, 3)
#-- print-numeric-14
print.numeric <- function(x, ...) cat("mine\n"); print(structure(5, foo = 1)); structure(5, foo = 1)
#-- print-zz-1
print.zz <- function(x, ...) cat("zz\n"); print.numeric <- function(x, ...) cat("mine\n"); print(structure(5, class = "zz")); print(structure(5, class = "yy"))
#-- print-integer-2
print.integer <- function(x, ...) cat("int\n"); print(factor("a")); print(as.Date("2020-01-01")); 1:2
#-- print-integer-3
print.integer <- function(x, ...) cat("int\n"); data.frame(a = 1:2)
#-- print-character-4-refused
print.character <- function(x, ...) cat("chr\n"); data.frame(a = 1:2)
#-- print-character-5-refused
print.character <- function(x, ...) cat("chr\n"); table(c(1, 1), c(2, 3)); print(y ~ x); summary(c(1, 2))
#-- print-numeric-15-refused
print.numeric <- function(x, ...) cat("num\n"); as.difftime(1, units = "secs"); as.difftime(1:2, units = "secs"); lm(y ~ x, data.frame(x = 1:3, y = c(1, 3, 4)))
#-- print-list-1
print.list <- function(x, ...) cat("lst\n"); list(list(1)); print(list(1)); data.frame(a = 1)
#-- print-factor-20
print.factor <- function(x, ...) cat("mine\n"); invisible(Map(print, list(factor("a"))))
#-- print-factor-21
print.factor <- function(x, ...) cat("mine\n"); invisible(vapply(list(factor("a")), function(e) {print(e); 1}, 1))
#-- summary-factor-4
summary.factor <- function(object, ...) "mine"; vapply(list(factor("a")), summary, 1L)
#-- print-factor-22
print.factor <- function(x, ...) cat("mine\n"); invisible(Filter(function(e) TRUE, list(factor("a")))); invisible(Reduce(function(a, b) print(b), list(factor("a"), factor("b"))))
#-- summary-numeric-4
summary.numeric <- function(object, ...) "mine"; tapply(1:2, c(1, 1), summary)
#-- summary-factor-5
summary.factor <- function(object, ...) "mine"; tapply(factor(c("a", "b")), c(1, 1), summary)
#-- format-date-7
format.Date <- function(x, ...) "mine"; do.call("format", list(as.Date("2020-01-01")))
#-- summary-data-frame-3
summary.data.frame <- function(object, ...) "mine"; by(data.frame(a = 1:2), c(1, 1), summary)
#-- summary-data-frame-4
summary.data.frame <- function(object, ...) "mine"; lapply(split(data.frame(a = 1:2), 1:2), summary)
#-- format-date-8
format.Date <- function(x, ...) "mine"; lapply(list(as.Date("2020-01-01")), FUN = format)
#-- format-date-9
format.Date <- function(x, ...) "mine"; fmt <- format; sapply(list(as.Date("2020-01-01")), fmt)
#-- format-numeric-7
format.numeric <- function(x, ...) "mine"; apply(matrix(1:2, 1), 1, format)
#-- print-noquote-1
print.noquote <- function(x, ...) cat("mine\n"); invisible(lapply(list(noquote("a")), print))
#-- print-data-frame-4
print.data.frame <- function(x, ...) cat("mine\n"); with(data.frame(a = factor("q")), print(a)); data.frame(a = 1)
#-- print-factor-23
print.factor <- function(x, ...) cat("mine\n"); structure(list(factor("a")), foo = 1)
#-- print-factor-24
print.factor <- function(x, ...) cat("mine\n"); structure(list(factor("a")), class = "zz")
#-- print-factor-25
print.factor <- function(x, ...) cat("mine\n"); print(structure(list(factor("a")), foo = 1))
#-- print-factor-26
print.factor <- function(x, ...) cat("mine\n"); on.exit(1); tryCatch(print(factor("a")), error = function(e, ...) 1); suppressWarnings(print(factor("a")))
#-- print-factor-27
print.factor <- function(x, ...) cat("mine\n"); switch("a", a = print(factor("a"))); y <- if (TRUE) print(factor("a")); invisible(print(factor("a")))
#-- inner-print-default-1
print.default <- function(x, ...) cat("own\n"); invisible(lapply(list(c(1.5, 2)), print))
#-- inner-print-default-2
print.default <- function(x, ...) cat("own\n"); invisible(lapply(list(1:3, "a", TRUE, NULL, list(1), matrix(1:2)), print))
#-- inner-print-default-3
print.default <- function(x, ...) cat("own\n"); invisible(lapply(list(structure(1, class = "foo")), print))
#-- inner-print-default-4
print.default <- function(x, ...) cat("own\n"); invisible(lapply(list(factor("a", ordered = TRUE)), print))
#-- inner-print-default-5
print.default <- function(x, ...) cat("own\n"); print(structure(1, class = "foo")); structure(1, class = "foo"); print(1); print(list(1)); 1
#-- inner-print-default-6
print.default <- function(x, ...) cat("own\n"); print(list(structure(1, class = "foo"))); list(structure(1, class = "foo"))
#-- inner-print-default-7
print.default <- function(x, ...) cat("own\n"); list(factor("a", ordered = TRUE)); list(noquote("a"))
#-- inner-print-default-8
print.default <- function(x, ...) cat("own\n"); do.call(print, list(1)); do.call("print", list(1)); f <- function(g, v) g(v); f(print, 1)
#-- inner-format-default-9
format.default <- function(x, ...) "own"; sapply(list(1.5), format); format(1.5); format(structure(1, class = "foo")); format(factor("a", ordered = TRUE)); do.call(format, list(1))
#-- inner-summary-default-10
summary.default <- function(object, ...) "own"; lapply(list(1.5, "a", 1:3, TRUE), summary)
#-- inner-summary-default-11
summary.default <- function(object, ...) "own"; sapply(list(1.5), summary); summary(1.5); summary(structure(1, class = "foo")); do.call(summary, list(1))
#-- inner-print-foo-12
print.foo <- function(x, ...) cat("foo\n"); print.default <- function(x, ...) cat("own\n"); invisible(lapply(list(structure(1, class = "foo"), structure(1, class = "bar")), print))
#-- inner-print-foo-13-refused
print.foo <- function(x, ...) {cat("foo\n"); NextMethod()}; print.default <- function(x, ...) cat("own\n"); x <- structure(1, class = "foo"); x; print(x); invisible(lapply(list(x), print))
#-- inner-format-character-14-refused
format.character <- function(x, ...) "F"; format(factor(c("a", "b", "a")))
#-- inner-format-integer-15
format.integer <- function(x, ...) "F"; format(table(c(1, 1, 2)))
#-- inner-format-numeric-16
format.numeric <- function(x, ...) "F"; format(table(c(1, 1, 2)))
#-- inner-format-character-17
format.character <- function(x, ...) "F"; format(table(c(1, 1, 2)))
#-- inner-format-numeric-18-refused
format.numeric <- function(x, ...) "F"; format(as.difftime(1, units = "secs"))
#-- inner-format-character-19
format.character <- function(x, ...) "F"; format(as.difftime(1, units = "secs"))
#-- inner-format-character-20
format.character <- function(x, ...) "F"; format(as.Date("2020-01-01")); format(noquote("a"))
#-- inner-format-numeric-21
format.numeric <- function(x, ...) "F"; format(as.Date("2020-01-01")); format(summary(c(1, 2)))
#-- inner-format-character-22
format.character <- function(x, ...) "F"; format(summary(c(1, 2))); format(list("a", 1))
#-- inner-format-default-23-refused
format.default <- function(x, ...) "F"; format(table(1)); format(as.difftime(1, units = "secs"))
#-- inner-summary-numeric-24
summary.numeric <- function(object, ...) "F"; summary(as.Date("2020-01-01")); summary(as.difftime(1, units = "secs")); summary(factor("a"))
#-- inner-format-integer-25
format.integer <- function(x, ...) "F"; format(table(c(1, 1, 2)))
#-- inner-format-integer-26
format.integer <- function(x, ...) "F"; format(table(c(1, 1, 2), c(1, 1, 2)))
#-- inner-print-integer-27
print.integer <- function(x, ...) cat("F\n"); print(table(1)); table(1); table(1, 1)
#-- inner-format-array-28
format.array <- function(x, ...) "F"; format(table(1)); format(table(1, 1))
#-- inner-format-matrix-29
format.matrix <- function(x, ...) "F"; format(table(1, 1)); format(noquote(matrix(1)))
#-- inner-format-default-30-refused
format.default <- function(x, ...) "F"; format(table(1))
#-- inner-format-default-31
format.default <- function(x, ...) "F"; format(as.difftime(1, units = "secs"))
#-- inner-format-character-32-refused
format.character <- function(x, ...) "F"; format(factor("a", ordered = TRUE)); format(as.difftime(1, units = "secs"))
#-- inner-format-default-33
format.default <- function(x, ...) "F"; format(factor("a"))
#-- inner-format-default-34
format.default <- function(x, ...) "F"; format(summary(c(1, 2)))
#-- inner-format-default-35
format.default <- function(x, ...) "F"; format(as.Date("2020-01-01")); format(noquote("a"))
#-- inner-format-integer-36-refused
format.integer <- function(x, ...) "F"; format(factor("a")); format(as.difftime(1L, units = "secs"))
#-- inner-format-double-37-refused
format.double <- function(x, ...) "F"; format(as.difftime(1, units = "secs"))
#-- next-print-implicit
print.integer <- function(x, ...) { cat("i\n"); print(.Class); NextMethod() }; print.numeric <- function(x, ...) { cat("n\n"); NextMethod() }; print(1:3)
#-- next-print-matrix
print.matrix <- function(x, ...) { cat("m\n"); NextMethod() }; print.integer <- function(x, ...) { cat("i\n"); NextMethod() }; print(matrix(1:4, 2))
#-- next-print-array-character
print.matrix <- function(x, ...) { cat("m\n"); NextMethod() }; print.array <- function(x, ...) { cat("a\n"); NextMethod() }; print.character <- function(x, ...) cat("c\n"); print(matrix("a"))
#-- next-print-matrix-default
print.matrix <- function(x, ...) { cat("m\n"); NextMethod() }; print.default <- function(x, ...) cat("d\n"); print(matrix(1:4, 2))
#-- next-print-from-lapply
print.integer <- function(x, ...) { cat("i\n"); NextMethod() }; print.numeric <- function(x, ...) cat("n\n"); invisible(lapply(list(1:3), print))
#-- next-format-implicit
format.integer <- function(x, ...) paste("i", NextMethod()); format.numeric <- function(x, ...) paste("n", NextMethod()); format(1:3)
#-- next-format-argument
format.integer <- function(x, ...) paste("i", NextMethod(width = 5)); format.numeric <- function(x, width = 1, ...) paste("n", width); format(1:3)
#-- next-summary-implicit
summary.integer <- function(object, ...) { cat("i\n"); NextMethod() }; summary.numeric <- function(object, ...) { cat("n\n"); NextMethod() }; summary(1:3)
#-- reach-format-numeric-1
f <- function(){format.numeric <- function(x,...) "local"; sapply(list(1),format)}; f()
#-- reach-print-numeric-2
f <- function(){print.numeric <- function(x,...) cat("local\n"); invisible(lapply(list(1),print))}; f()
#-- reach-summary-numeric-3
f <- function(){summary.numeric <- function(object,...) "local"; lapply(list(1),summary)}; f()
#-- reach-format-ordered-4
format.ordered <- function(x,...) NextMethod(); format.factor <- function(x,...) "F"; sapply(list(ordered("a")),format)
#-- reach-print-ordered-5
print.ordered <- function(x,...) NextMethod(); print.factor <- function(x,...) cat("F\n"); invisible(lapply(list(ordered("a")),print))
#-- reach-summary-ordered-6
summary.ordered <- function(object,...) NextMethod(); summary.factor <- function(object,...) "F"; sapply(list(ordered("a")),summary)
#-- reach-print-date-7
print.Date <- function(x,...) cat("D"); print(list(as.Date("2020-01-01"),structure(1,class="foo")))
#-- reach-print-factor-8
print.factor <- function(x,...) cat("F"); attach(list(print.numeric=function(x,...) cat("N"))); print(1)
#-- reach-print-matrix-9
print.matrix <- function(x,...) cat("M"); factor("a")
#-- reach-format-numeric-10
format.numeric <- function(x,...) "N"; data.frame(x="abc")
#-- reach-summary-logical-11
summary.logical <- function(object,...) "L"; nrow(summary(data.frame(x=1)))
#-- reach-format-integer-12
format.integer <- function(x,...) "F"; format(as.difftime(1L,units="secs"))
#-- reach-print-numeric-13
print.numeric <- function(x,...) cat("N"); as.difftime(1,units="secs")
#-- reach-print-numeric-14-refused
print.numeric <- function(x,...) cat("N"); as.difftime(c(1, 2),units="secs")
#-- reach-format-character-15
format.character <- function(x,...) "X"; format(1,width=factor("a"))
#-- reach-summary-numeric-16
summary.numeric <- function(object,...) NextMethod(); sum(summary(1))
#-- reach-print-integer-17
print.integer <- function(x,...) NextMethod(); print.default <- function(x,...) cat("D"); invisible(lapply(1L,print))
#-- reach-print-ordered-18
print.ordered <- function(x,...) NextMethod(); ordered("a")
#-- reach-format-factor-19-refused
format.factor <- function(x,...) NextMethod(); format(trim=TRUE,x=factor("a"))
#-- reach-format-ordered-20-refused
format.ordered <- function(x,...) NextMethod(); format.factor <- function(x,...) NextMethod(); format(ordered("a"))
#-- reach-summary-integer-21
summary.integer <- function(object,...) NextMethod(); summary.numeric <- sum; summary(1:3)
#-- reach-print-ordered-22
print.ordered <- function(x,...) cat("O"); print(list(ordered("a"),factor("b")))
#-- reach-print-factor-23
print.factor <- function(x,...) cat("F"); list(factor("a"), data.frame(a = 1))
#-- reach-format-ordered-24-refused
format.ordered <- function(x,...) "O"; data.frame(x=ordered("a"))
#-- reach-summary-ordered-25-refused
summary.ordered <- function(object,...) {cat("O");7}; invisible(summary(data.frame(x=ordered("a"))))
#-- reach-print-logical-26-refused
print.logical <- function(x,...) cat("L"); noquote(TRUE)
#-- reach-print-complex-27-refused
print.complex <- function(x,...) cat("C"); noquote(1i)
#-- reach-format-numeric-28-refused
format.numeric <- function(x,...) "X"; aggregate(1:2,list(1:2),format)[[2]]
#-- reach-print-function-29
print.function <- function(x,...) cat("F"); sum
#-- reach-format-default-30
format.default <- function(x,...) "D"; format(y~x)
#-- reach-summary-default-31
summary.default <- function(object,...) "D"; summary(y~x)
#-- reach-print-table-32
print.table <- function(x,...) cat("T"); invisible(lapply(list(table(1)),print))
#-- reach-print-summarydefault-33
print.summaryDefault <- function(x,...) cat("T"); invisible(lapply(list(summary(1)),print))
#-- reach-none-34-refused
with(list(print.numeric=function(x,...) cat("P")),print(1))
#-- reach-summary-default-35-refused
summary.default <- function(object,...) 42; summary()
#-- reach-print-factor-36-refused
print.factor <- function(x,...) cat("F"); structure(1,foo=factor("a"))
#-- reach-none-37
print(list(structure(1,class="foo"),factor("a")))
#-- reach-summary-integer-38-refused
summary.integer <- function(object, ...) "S"; summary(matrix(1:2))
#-- reach-format-integer-39-refused
format.integer <- function(x, ...) "F"; summary(list(1))
#-- reach-format-integer-40-refused
format.integer <- function(x, ...) "F"; summary(rle(1))
#-- reach-format-numeric-41-refused
format.numeric <- function(x, ...) "F"; format(data.frame(x = 1))
#-- reach-format-double-42-refused
format.double <- function(x, ...) "F"; rle(c(1.5, 2))
#-- reach-format-character-43
format.character <- function(x, ...) "F"; rle("a")
#-- reach-format-integer-44
format.integer <- function(x, ...) "F"; as.Date("2024-01-02") - as.Date("2024-01-01")
#-- reach-print-factor-45
print.factor <- function(x, ...) { x <- unclass(x); NextMethod() }; factor("a")
#-- reach-print-ordered-46-refused
print.ordered <- function(x, ...) { class(x) <- "factor"; NextMethod() }; factor("a", ordered = TRUE)
#-- reach-print-ordered-47-refused
print.ordered <- function(x, ...) { x <- 1; NextMethod() }; factor("a", ordered = TRUE)
#-- reach-print-numeric-48
print.numeric <- function(x, ...) { x <- "a"; NextMethod() }; print(1)
#-- reach-print-numeric-49-refused
print.numeric <- function(x, ...) { x <- factor("a"); NextMethod() }; print(1)
#-- reach-summary-integer-50-refused
summary.integer <- function(object, ...) NextMethod(); summary(1:3); x <- summary(1:3); class(x); str(unclass(x))
#-- reach-summary-numeric-51
summary.numeric <- function(object, ...) NextMethod(); summary(1:3, digits = 2); summary(c(1.23456, 3)); summary(c(NA, 1))
#-- reach-summary-character-52
summary.character <- function(object, ...) NextMethod(); summary("a")
#-- reach-summary-logical-53
summary.logical <- function(object, ...) NextMethod(); summary(TRUE)
#-- reach-summary-list-54-refused
summary.list <- function(object, ...) NextMethod(); summary(list(1))
#-- reach-summary-matrix-55-refused
summary.matrix <- function(object, ...) NextMethod(); summary(matrix(1:2))
#-- reach-summary-array-56-refused
summary.array <- function(object, ...) NextMethod(); summary(matrix(1:2))
#-- reach-summary-ordered-57
summary.ordered <- function(object, ...) NextMethod(); summary(factor("a", ordered = TRUE))
#-- reach-format-numeric-58
format.numeric <- function(x, ...) NextMethod(nsmall = 2); format(1)
#-- reach-print-function-59
print.function <- function(x, ...) NextMethod(); print(function(x) x)
#-- reach-print-numeric-60
print.numeric <- function(x, ...) NextMethod(digits = 3); print(pi)
#-- reach-format-numeric-61-refused
format.numeric <- function(x, ...) "X"; outer(1:2, 1, format)
#-- reach-format-numeric-62-refused
format.numeric <- function(x, ...) "X"; outer(1:2, 1, "format")
#-- reach-format-numeric-63-refused
format.numeric <- function(x, ...) "X"; aggregate(x ~ g, data.frame(x = 1:2, g = 1:2), format)
#-- reach-print-table-64
print.table <- function(x, ...) cat("T\n"); print(table(1)); table(1); x <- lapply(list(table(1)), print); summary(1)
#-- reach-print-default-65
print.default <- function(x, ...) cat("D\n"); print(table(1)); table(1); print(1); 1; noquote("a"); print(noquote("a")); factor("a")
#-- reach-print-table-66-refused
print.table <- function(x, ...) { cat("T\n"); NextMethod() }; table(1)
#-- reach-print-function-67
print.function <- function(x, ...) cat("F\n"); sum; print(sum); f <- function(x) x; f
#-- reach-print-factor-69
print.factor <- function(x, ...) cat("F\n"); list(factor("a"), as.Date("2024-01-02"), noquote("b")); print(list(factor("a"), as.Date("2024-01-02")))
#-- reach-print-factor-70
print.factor <- function(x, ...) cat("F\n"); list(factor("a"), quote(a + b), y ~ x, list(factor("b"), table(1)))
#-- reach-print-factor-71
print.factor <- function(x, ...) cat("F\n"); print(list(factor("a"), 3.14159), digits = 3)
#-- reach-print-foo-72
print.foo <- function(x, ...) cat("foo\n"); list(structure(1, class = "foo"), factor("a"), list(as.Date("2024-01-02")))
#-- reach-print-foo-73
print.foo <- function(x, ...) cat("foo\n"); print(list(a = structure(1, class = "foo"), b = data.frame(x = 1)), digits = 3)
#-- reach-none-74-refused
list(structure(1, class = "foo"), factor("a"), summary(c(1, 2)), as.difftime(1, units = "secs"), environment(), NULL, quote(x))
#-- reach-none-75
print(list(structure(1, class = "foo"), y ~ x, quote(a + b)))
#-- reach-print-summarydefault-76
print.summaryDefault <- function(x, ...) cat("S\n"); summary(1); print(summary(1)); list(summary(1)); print(list(summary(1)))
#-- reach-format-table-77-refused
format.table <- function(x, ...) "T"; format(table(1)); table(1); summary(data.frame(x = 1))
#-- reach-none-78-refused
print.data.frame <- function(x, ...) { cat("df\n"); NextMethod() }; data.frame(x = 1)
#-- reach-print-matrix-79-refused
print.matrix <- function(x, ...) cat("M\n"); data.frame(x = 1)
#-- reach-print-matrix-80-refused
print.matrix <- function(x, ...) cat("M\n"); data.frame(); summary(1); as.Date("2024-01-02"); table(1); table(1, 2)
#-- reach-print-character-81
print.character <- function(x, ...) cat("C\n"); factor(character()); as.difftime(1:2, units = "secs")
#-- reach-format-character-82
format.character <- function(x, ...) "C"; data.frame(x = 1.5); summary(c(1, 2)); factor("a"); table("a")
#-- reach-format-logical-83
format.logical <- function(x, ...) "L"; data.frame(x = 1.5); summary(data.frame(x = 1.5)); summary(TRUE)
#-- reach-summary-character-84
summary.character <- function(object, ...) "C"; summary(data.frame(x = 1.5)); summary(factor("a"))
#-- reach-summary-numeric-85
summary.numeric <- function(object, ...) "N"; summary(data.frame(x = "a")); summary(as.Date("2024-01-02")); summary(factor("a")); summary(1L)
#-- reach-summary-numeric-86-refused
summary.numeric <- function(object, ...) "N"; summary(data.frame(x = 1))
#-- reach-format-integer-87-refused
format.integer <- function(x, ...) "I"; data.frame(x = 1.5); as.difftime(1L, units = "secs"); table(1.5)
#-- reach-format-numeric-88-refused
format.numeric <- function(x, ...) NextMethod(); data.frame(x = 1.5)
#-- reach-format-date-89
format.Date <- function(x, ...) "D"; as.Date("2024-01-02"); data.frame(d = as.Date("2024-01-02")); print(as.Date("2024-01-02"))
#-- reach-print-foo-90
f <- function() { print.foo <- function(x, ...) cat("local\n"); list(structure(1, class = "foo")) }; f()
#-- reach-print-foo-91
f <- function() { print.foo <- function(x, ...) cat("local\n"); print(list(structure(1, class = "foo"), 2)); print(structure(1, class = "foo")) }; f()
#-- reach-format-foo-92
f <- function() { format.foo <- function(x, ...) "local"; print(structure(1, class = "foo")); format(structure(1, class = "foo")) }; f()
#-- reach-print-numeric-93
f <- function() { print.numeric <- function(x, ...) cat("local\n"); print(1); do.call(print, list(1)); do.call("print", list(1)); (function(y) print(y))(1); 1 }; f()
#-- reach-print-ordered-94
print.ordered <- function(x, ...) { cat("O\n"); NextMethod() }; x <- factor("a", ordered = TRUE); x; print(x); print(list(x)); list(x); invisible(lapply(list(x), print))
#-- reach-summary-ordered-95
summary.ordered <- function(object, ...) { cat("O\n"); NextMethod() }; summary(factor(c("a", "b"), ordered = TRUE), maxsum = 1)
#-- reach-print-default-96-refused
print.default <- function(x,...) cat("D\n"); print()
#-- reach-format-default-97-refused
format.default <- function(x,...) "D"; format()
#-- reach-none-98
summary()
#-- next-dots-factor
print.factor <- function(...) { cat("m "); NextMethod() }; x <- factor("a"); print(digits = 3, x)
#-- next-dots-integer
print.integer <- function(...) { cat("m "); NextMethod() }; print(digits = 3, 1:3)
#-- next-dots-format-numeric
format.numeric <- function(...) NextMethod(); format(digits = 3, 1.23456)
#-- next-dots-format-date
format.Date <- function(...) NextMethod(); format(format = "%Y", as.Date("2020-01-01"))
#-- next-dots-looked-at
format.numeric <- function(...) { list(...); NextMethod() }; format(digits = 3, 1.23456)
#-- next-dots-integer-then-numeric
format.integer <- function(...) { cat("i "); NextMethod() }; format.numeric <- function(...) { cat("n "); NextMethod() }; format(width = 5, 7L)
#-- next-dots-changed
format.integer <- function(x, ...) { cat("i "); x <- x + 0.5; NextMethod() }; format(width = 5, 7L)
#-- next-dots-summary
summary.numeric <- function(...) { cat("m\n"); NextMethod() }; summary(digits = 3, c(1.5, 2.25))
#-- next-dots-summary-factor
summary.factor <- function(x, ...) { cat("m\n"); NextMethod() }; summary(maxsum = 5, factor(c("a", "b")))
#-- next-dots-object-named
summary.integer <- function(...) { cat("m\n"); NextMethod() }; summary(object = 1:4)
#-- next-dots-x-named
print.numeric <- function(...) { cat("m "); NextMethod() }; y <- 2.5; print(x = y)
#-- next-dots-through-dots
print.numeric <- function(...) { cat("m "); NextMethod() }; f <- function(...) print(...); f(digits = 3, 1.23456)
#-- next-dots-digits-first
print.numeric <- function(digits, ...) { cat("d", digits, ""); NextMethod() }; print(digits = 3, 1.23456)
#-- next-dots-own-class
print.foo <- function(...) { cat("foo "); NextMethod() }; print.numeric <- function(...) { cat("num "); NextMethod() }; print(digits = 3, structure(1.23456, class = "foo"))
#-- next-dots-effects
print.numeric <- function(...) { cat("m "); NextMethod() }; n <- 0; print(digits = { n <- n + 1; 3 }, { cat("x "); 1.23456 }); n
#-- next-dots-data-frame
format.data.frame <- function(...) NextMethod(); format(digits = 2, data.frame(a = 1.234))
#-- next-dots-chain
print.integer <- function(x, ...) NextMethod(); print.numeric <- function(...) NextMethod(); print(1L)
summary.integer <- function(object, ...) NextMethod(); summary.numeric <- function(...) NextMethod(); sum(summary(1L))
#-- next-formals-reordered-refused
format.factor <- function(trim = FALSE, x, ...) NextMethod(); format(x = factor("b"))
#-- next-replaced-by-difftime-refused
format.ordered <- function(x, ...) NextMethod(x = as.difftime(2, units = "secs")); format(x = ordered("a"))
#-- next-replaced-by-numbers-refused
print.ordered <- function(x, ...) NextMethod(x = 1:3); print(x = ordered("a"))
#-- next-replaced-by-factor-refused
print.foo <- function(x, ...) NextMethod(x = factor("b")); print(x = structure(1, class = "foo"))
#-- next-replaced-plain
print.numeric <- function(x, ...) NextMethod(x = {cat("e "); 2}); print(x = 1); print(digits = 3, pi)
format.integer <- function(x, ...) NextMethod(x = "b"); format(x = 1L)
print.foo <- function(x, ...) NextMethod(x = unclass(x)); print(x = structure(1, class = "foo"))
#-- summary-difftime-format-numeric-refused
format.numeric <- function(x, ...) rep("X", length(x)); summary(as.difftime(1, units = "secs"))
#-- summary-difftime-format-double-refused
format.double <- function(x, ...) rep("X", length(x)); summary(as.difftime(1:3, units = "mins"))
#-- summary-difftime-other-methods
format.numeric <- function(x, ...) rep("X", length(x)); length(summary(as.difftime(1, units = "secs"))); as.difftime(1:3, units = "mins")
rm(format.numeric); print.numeric <- function(x, ...) cat("N\n"); format.default <- function(x, ...) "D"; summary(as.difftime(1:3, units = "mins"))
#-- outer-method-of-the-second
format.logical <- function(x, ...) "L"; outer(1, TRUE, format); outer(1, c(TRUE, NA), format, nsmall = 1)
#-- outer-method-of-the-first-refused
format.logical <- function(x, ...) "L"; outer(TRUE, 1, format)
#-- data-methods-unseen-inside
d <- list(format.numeric = function(x, ...) "D", print.numeric = function(x, ...) cat("P\n"), summary.numeric = function(object, ...) 7)
with(d, sapply(1:2, format)); with(d, lapply(1:2, format)); with(d, aggregate(1:2, list(1:2), format)[[2]])
with(d, print(data.frame(x = 1:2))); with(d, invisible(lapply(1:2, print))); with(d, print(list(1)))
with(d, sapply(list(1:2), summary)); with(d, summary(data.frame(x = 1:2))); with(d, outer(1:2, 1:2, format))
#-- data-methods-own-class-inside
d <- list(print.foo = function(x, ...) cat("D\n"), print.table = function(x, ...) cat("T\n"), print.factor = function(x, ...) cat("F\n"))
x <- structure(1, class = "foo"); with(d, print(list(x))); with(d, invisible(lapply(list(x, table(1:2), factor("a")), print)))
#-- data-method-called-there-refused
with(list(print.numeric = function(x, ...) cat("P\n")), print(1))
