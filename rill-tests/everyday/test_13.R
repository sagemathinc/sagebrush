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
#-- captured-list-own-numeric
print.numeric <- function(x, ...) cat("mine\n"); capture.output(list(1, a = 2L))
#-- captured-list-own-factor
print.factor <- function(x, ...) cat("mine\n"); capture.output(list(factor("a")))
#-- captured-list-own-class
print.zz <- function(x, ...) cat("mine\n"); capture.output(list(structure(1, class = "zz"), list(structure(1, class = "zz"))))
#-- captured-list-own-noquote
print.noquote <- function(x, ...) cat("mine\n"); capture.output(list(1, list(noquote("a"))))
#-- captured-list-own-default
print.default <- function(x, ...) cat("mine\n"); capture.output(list(structure(1, class = "zz")))
#-- captured-own-method-ordered
print.ordered <- function(x, ...) cat("mine\n"); capture.output(factor("a", ordered = TRUE))
#-- captured-own-method-simple-error
print.simpleError <- function(x, ...) cat("mine\n"); capture.output(simpleError("a"))
#-- captured-own-method-condition
print.condition <- function(x, ...) cat("mine\n"); capture.output(simpleError("a"))
#-- captured-own-method-next
print.zz <- function(x, ...) {cat("zz "); NextMethod()}; capture.output(structure(1:3, class = c("zz", "yy")), factor(1), 1:2)
#-- captured-own-method-next-default
print.default <- function(x, ...) cat("mine\n"); print.zz <- function(x, ...) NextMethod(); capture.output(structure(1, class = "zz"))
#-- captured-own-method-print
print.zz <- function(x, ...) print(unclass(x)); capture.output(structure(1:3, class = "zz"), 5, list(1))
#-- captured-own-method-print-numeric
print.numeric <- function(x, ...) cat("mine\n"); print.zz <- function(x, ...) print(unclass(x)); capture.output(structure(1, class = "zz"))
#-- captured-own-method-caller-default
print.zz <- function(x, env = parent.frame(), ...) cat(environmentName(env), "|\n"); capture.output(structure(1, class = "zz"))
#-- captured-own-method-caller-helper
h <- function() environmentName(parent.frame(2)); print.zz <- function(x, ...) cat(h(), "|\n"); capture.output(structure(1, class = "zz"))
#-- captured-own-method-recursive-helper
print.zz <- function(x, ...) h(x); h <- function(x) if (length(x) > 1) h(x[-1]) else cat("ok\n"); capture.output(structure(1:3, class = "zz"))
#-- rapply-expression-inside
rapply(list(expression(a), 1), function(x) "k", how = "list")
#-- rapply-extra-partial
rapply(list(1), function(x, yy) x + yy, y = 5)
#-- captured-own-method-lapply-print
print.numeric <- function(x, ...) cat("num\n"); print.zz <- function(x, ...) invisible(lapply(unclass(x), print)); capture.output(structure(list(1, 2), class = "zz"))
#-- captured-own-method-next-noquote
print.noquote <- function(x, ...) cat("mine\n"); print.zz <- function(x, ...) NextMethod(); capture.output(structure(list(noquote("a")), class = "zz"))
#-- captured-own-method-prints-parts
print.zz <- function(x, ...) invisible(lapply(unclass(x), print)); capture.output(structure(list(1, "a"), class = "zz"))
#-- rapply-extra-exact-begins-another
rapply(list(1), function(n, name) paste(n, name), n = 5)
#-- kronecker-extra-exact-begins-another
kronecker(1:2, 3, function(k, key, y) k + key * y, k = 5)
#-- mended-split-message-length
tryCatch(capture.output(message("x"), type = "message", split = c(FALSE, TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mended-split-message-na
tryCatch(capture.output(message("x"), type = "message", split = NA), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(capture.output(message("x"), type = "message", split = logical(0)), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(capture.output(message("x"), type = "message", split = "a"), error = function(e) cat(conditionMessage(e), "\n"))
#-- mended-split-output
tryCatch(capture.output(1, split = NA), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(capture.output(1, split = NULL), error = function(e) cat(conditionMessage(e), "\n")); tryCatch(capture.output(1, split = c(FALSE, TRUE)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mended-type-named
tryCatch(capture.output(1, type = c(a = "output", b = "message")), error = function(e) cat(conditionMessage(e), "\n")); capture.output(1, type = c(a = "output"))
#-- mended-own-print-factor-called
print.factor <- function(x, ...) cat("F"); print.zz <- function(x, ...) print(factor(1)); capture.output(structure(1, class = "zz"))
#-- mended-own-print-posixct-called
print.POSIXct <- function(x, ...) cat("P"); print.zz <- function(x, ...) print(1); capture.output(structure(1, class = "zz"))
#-- mended-caller-by-another-name
p <- parent.frame; print.zz <- function(x, ...) cat(identical(p(), globalenv())); capture.output(structure(1, class = "zz"))
#-- mended-own-print-other-class-called
print.yy <- function(x, ...) cat("P"); print.zz <- function(x, ...) print(1); capture.output(structure(1, class = "zz"))
