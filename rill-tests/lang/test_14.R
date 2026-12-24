# Rill corpus: bquote()'s where = and splicing beside their neighbours, the number of arguments of %*%, names<- and
# $<-, && and || with an empty argument, $ with a number, where the text of a call breaks its lines, and pairlists
# beside lists.  Recorded on R 4.5.3.
#-- matmul-count
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`%*%`(1:2)); m(`%*%`()); m(`%*%`(1:2, 3:4, stop("third"))); m(`%*%`(quote(a))); f <- function(...) `%*%`(...); m(f(1))
#-- matmul-more-arguments
w <- function(x) tryCatch(withCallingHandlers(x, warning = function(w) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }), error = function(e) cat("E:", conditionMessage(e), "\n"))
w(`%*%`("a", 3:4, 5)); w(`%*%`("a", 3:4)); f <- function(...) `%*%`(...); w(f("a", 3:4, "b", NULL)); w(`%*%`(quote(a), 1, 2))
#-- matmul-more-arguments-value
f <- function(...) suppressWarnings(sum(`%*%`(...))); f(1:2, 3:4); f(1:2, 3:4, 5); f(1:2, 3:4, "a", NULL); f(2, 3, 4)
#-- names-value-missing-text
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
identical(m(`names<-`(1:3)), "1 argument passed to 'names<-' which requires 2"); identical(m(`names<-`()), "0 arguments passed to 'names<-' which requires 2")
identical(m(`names<-`(quote(f(a)))), "1 argument passed to 'names<-' which requires 2"); identical(m(`names<-`(1, "a", 3)), "3 arguments passed to 'names<-' which requires 2")
identical(m(`$<-`(list(1))), "1 argument passed to '$<-' which requires 3"); identical(m(`$<-`(quote(f(a)))), "1 argument passed to '$<-' which requires 3")
#-- text-line-width
for (n in 480:504) { z <- call("f", as.name(strrep("a", n)), quote(b), quote(d), quote(h)); r <- as.character(call("g", z))[2]; cat(n, nchar(strsplit(r, "\n")[[1]]), "\n") }
#-- text-line-width-list
for (n in 490:504) { z <- call("f", as.name(strrep("a", n)), quote(b), quote(d), quote(h)); r <- as.character(list(z)); cat(n, nchar(strsplit(r, "\n")[[1]]), "\n") }
#-- pairlist-compared-with-list
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); z <- quote(f(1, 2)); z[[1]] <- NULL
m(as.list(z) == 1); m(z == z); m(z <= 1); m(z >= 1); m(z != "a"); m(list(1) < z); m(as.list(z) < 2); m(z == quote(f(a)))
#-- and-or-empty-argument
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`||`(, TRUE)); m(`&&`(, stop("second"))); m(`||`(TRUE, )); m(`&&`(FALSE, )); m(`||`(stop("first"), ))
#-- dollar-number-first
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`$`(stop("first"), 1)); m(`$`(stop("first"), 1L)); m(`$`(stop("first"), TRUE)); m(`$`(stop("first"), "a")); m(`$`(stop("first"), a)); `$`(list(a = 5), "a")
#-- attribute-of-symbol-and-call
x <- y ~ a; attr(x, "class"); is.null(attr(x, "u")); is.null(attr(quote(f(a)), "x")); is.null(attr(quote(expr = ), "names")); is.null(attr(quote(f(a, )), "x"))
#-- pairlist-pasted
h <- function(...) substitute(...()); z <- h(`a b`, c, `+`, "s", 2L, NA, x + y)
paste(z); paste(as.list(z)); as.character(z); paste("p", z, sep = "-"); mapply(function(p, q) paste(class(p), q), z, 1:7); mapply(function(p) is.name(p), as.list(z))
#-- list-in-pairlist-printed
z <- quote(list(a = 1, 2)); z[[1]] <- NULL; z$a <- list(5, list(k = "u")); z
z <- quote(list(1, 2)); z[[1]] <- NULL; z[[1]] <- list(); z[[2]] <- list(k = NULL); z
#-- bquote-where-number
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); x <- 1
f <- function(w) { x <- 2; m(bquote(.(x), w)) }; f(1); f(1.5); f(-1); f(-1.5); f(-1L)
#-- bquote-list-attached
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); x <- 7; g <- function(a) a
e <- as.environment(list(y = 1)); m(bquote(.(x), e)); m(bquote(.(y), e)); e <- list2env(list(y = 1)); bquote(.(x), e); bquote(.(g(y)), e); m(bquote(.(y), list(y = 1, x = NULL)))
#-- bquote-empty-argument
m <- function(x) tryCatch({ x; "value" }, error = function(e) conditionMessage(e))
m(bquote(.(), splice = TRUE)); m(bquote(f(..()), splice = TRUE)); m(bquote(f(a, .()), list())); m(bquote(..()))
#-- bquote-left-empty
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
bquote(f(..(list())), splice = TRUE); bquote(f(..(character(0)), a), splice = TRUE); m(bquote(..(list())(), splice = TRUE)); m(bquote(g(..(list())()), splice = TRUE)); bquote(..(list())(g, 1), splice = TRUE)
#-- bquote-splice-kinds
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
bquote(f(..(c(a = 1, b = 2)), ..(list(3, k = "s")), ..(expression(u, v + w))), splice = TRUE); m(bquote(f(..(quote(a))), splice = TRUE)); m(bquote(f(..(as.Date("2020-01-01"))), splice = TRUE))
m(bquote(f(..(function(x) 1)), splice = TRUE)); m(bquote(f(..(matrix(1:2))), splice = TRUE)); m(bquote(f(..(globalenv())), splice = TRUE)); m(bquote(f(..(structure(1:2, u = 3))), splice = TRUE))
#-- bquote-nested-order
t <- function(n, v = n) { cat("t", n, ""); v }
bquote(f(g(..(t(1))), ..(t(2)), .(t(3)), h(.(t(4)), ..(t(5)))), splice = TRUE)
bquote(f(.(t(1)), g(.(t(2)))), splice = TRUE)
