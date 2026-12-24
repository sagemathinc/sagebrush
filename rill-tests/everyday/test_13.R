# Rill corpus: capture.output(): a program's print methods, and captures of stderr inside each other; the function given to rapply() and kronecker().
#-- captured-own-method-integer-double
print.integer <- function(x, ...) cat("mine\n"); capture.output(5)
#-- captured-own-method-double-integer
print.double <- function(x, ...) cat("mine\n"); capture.output(5L)
#-- captured-own-method-list-frame
print.list <- function(x, ...) cat("mine\n"); capture.output(data.frame(a = 1))
#-- captured-own-method-matrix-array
print.matrix <- function(x, ...) cat("mine\n"); capture.output(array(1, c(1, 1, 1)))
#-- captured-own-method-numeric
print.numeric <- function(x, ...) cat("mine\n"); capture.output(5)
#-- captured-own-method-matrix
print.matrix <- function(x, ...) cat("mine\n"); capture.output(matrix(1))
#-- captured-own-method-null
print.NULL <- function(x, ...) cat("mine\n"); capture.output(NULL)
#-- captured-own-method-noquote
print.noquote <- function(x, ...) cat("mine\n"); capture.output(noquote("a"))
#-- captured-own-method-rle
print.rle <- function(x, ...) cat("mine\n"); capture.output(rle(1))
#-- captured-own-method-factor
print.factor <- function(x, ...) cat("mine\n"); capture.output(factor("a"))
#-- captured-own-method-frame
print.data.frame <- function(x, ...) cat("mine\n"); capture.output(data.frame(a = 1))
#-- captured-own-method-default
print.default <- function(x, ...) cat("mine\n"); capture.output(5)
#-- captured-own-method-default-classed
print.default <- function(x, ...) cat("mine\n"); capture.output(structure(5, class = "yy"))
#-- captured-own-method-local
f <- function() { print.numeric <- function(x, ...) cat("local\n"); capture.output(5) }; f()
#-- captured-own-method-class
print.zz <- function(x, ...) cat("mine\n"); capture.output(structure(5, class = "zz"))
#-- captured-own-method-caller
print.zz <- function(x, ...) print(identical(parent.frame(), globalenv())); x <- structure(1, class = "zz"); capture.output(x)
#-- captured-own-print
print <- function(x, ...) cat("mine\n"); capture.output(5)
#-- captured-message-inside
x <- capture.output({message("0"); y <- capture.output(message("a"), type = "message"); message("b")}, type = "message"); y; x; message("c")
#-- captured-message-inside-twice
x <- capture.output({message("0"); y <- capture.output({message("1"); z <- capture.output(message("2"), type = "message"); message("3")}, type = "message"); message("b"); w <- capture.output(message("4"), type = "message"); message("5")}, type = "message"); w; z; y; x; message("c")
#-- captured-message-inside-error
x <- capture.output({try(capture.output(stop("no"), type = "message"), silent = TRUE); message("b")}, type = "message"); x
#-- captured-output-inside-message
x <- capture.output({y <- capture.output(cat("a\n")); message("b"); cat("c\n")}, type = "message"); y; x
#-- captured-message-deepest
f <- function(n) if (n == 0) 1 else {capture.output(invisible(f(n - 1)), type = "message"); 1}; f(125)
#-- captured-message-too-deep
f <- function(n) if (n == 0) 1 else {capture.output(invisible(f(n - 1)), type = "message"); 1}; tryCatch(f(126), error = function(e, ...) conditionMessage(e))
#-- captured-both-too-deep
f <- function(n) if (n == 0) 1 else {capture.output(invisible(f(n - 1)), type = "message"); 1}; tryCatch(capture.output(f(125)), error = function(e, ...) conditionMessage(e))
#-- rapply-expression
rapply(expression(a, 1), function(x) "k", how = "replace")
#-- rapply-extra-unused
tryCatch(rapply(list(1), function(x) 1, foo = 2), error = function(e, ...) conditionMessage(e))
#-- kronecker-function-extra
kronecker(1:2, 3, function(a, b, k) a + b + k, k = 1)
#-- kronecker-function-dots
kronecker(1:2, 3, function(...) ..1 + ..2)
#-- strtrim-list-formula
strtrim(list("x", y ~ x), 5)
