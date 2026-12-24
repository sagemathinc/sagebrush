# Rill corpus: parse(n =), bquote()'s list and the order of its parts, substitute() of ... from a list, calls and
# expression vectors after an element is taken out, names of a call's function in identical() and as.call().  Recorded on
# R 4.5.3.
#-- parse-n-zero
x <- 0; invisible(eval(parse(text = "x <- 1", n = 0))); x
parse(text = "a; b", n = 0); parse(text = "a + 1\n) b", n = 0); parse(text = character(0), n = 0); eval(parse(text = "1", n = 0L))
#-- parse-n-others
for (n in list(-1, -5L, 1, 2, 3, 9, 0.5, -0.5, 1.5, -1.5, NA, NaN, NULL, TRUE, FALSE, c(2, 0), integer(0))) cat(length(parse(text = "a; b\nc", n = n)), "")
tryCatch(parse(text = "a + 1\n) b", n = 2), error = function(e) cat(conditionMessage(e), "\n")); parse(text = "a + 1\n) b", n = 1)
for (n in list("0", " 1 ", "x", 1e10, Inf, 1i, list(0))) withCallingHandlers(cat(length(parse(text = "a; b\nc", n = n)), ""), warning = function(w) { cat(conditionMessage(w), ""); invokeRestart("muffleWarning") })
#-- parse-n-warning
x <- parse(text = "a; b", n = "q"); length(x)
#-- bquote-list-only
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
x <- 7; m(bquote(.(x), list())); m(bquote(.(x), list(y = 1))); m(bquote(f(.(x), .(y)), list(y = 1))); bquote(.(x))
f <- function() { x <- 8; m(bquote(.(x), list(y = 1))) }; f()
g <- function(...) m(bquote(.(..1), list(x = 1))); g(5); m(bquote(.(pi), list())); bquote(f(.(5), .("a")), list())
#-- bquote-list-functions
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
f <- function(a) a; m(bquote(.(x + 1), list(x = 1))); m(bquote(.(f(x)), list(x = 1))); m(bquote(.(f(x)), list(f = 3, x = 1)))
bquote(.(f(x)), list(f = function(a) a + 1, x = 4)); m(bquote(.((x)), list(x = 1))); m(bquote(.(mean(1:2)), list()))
#-- bquote-list-repeated
bquote(.(x), list(x = 1, x = 2)); bquote(f(.(x), g(.(y))), list(x = 1, y = 2, x = quote(j), y = 4)); bquote(.(x), list(x = 2, x = NULL))
bquote(g(..(x)), list(x = 1:2, x = 3:5), splice = TRUE); bquote(f(.(x)), data.frame(x = 5))
#-- bquote-list-invalid
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(bquote(a, list(1))); m(bquote(.(x), list(x = 1, 2))); m(bquote(a, NULL)); m(bquote(a, "zz")); m(bquote(a, TRUE)); m(bquote(a, quote(b)))
m(bquote(a, function() 1)); m(bquote(a, 0)); m(bquote(a, 100)); m(bquote(.(x), list(2, x = 1)))
#-- bquote-environment
e <- list2env(list(x = 3)); y <- 6; bquote(f(.(x + 1), .(y)), e); bquote(.(y), 1); bquote(.(y), ".GlobalEnv")
e <- as.environment(list(x = 3)); bquote(f(.(x)), e); tryCatch(bquote(f(.(y)), e), error = function(e) conditionMessage(e))
#-- bquote-shared
x <- quote(.(i <- i + 1)); i <- 0; eval(call("bquote", call("list", x, x, call("g", x)))); i
x <- quote(..(c(i <- i + 1, 0))); i <- 0; eval(call("bquote", call("list", x, x), splice = TRUE)); i
#-- bquote-order
t <- function(n, v = n) { cat("t", n, ""); v }
bquote(f(.(t(1)), g(.(t(2)), .(t(3))), .(t(4)))); bquote(f(.(t(1)), g(.(t(2)), .(t(3))), .(t(4))), splice = TRUE)
bquote(f(.(t(1)), ..(t(2, 1:2)), .(t(3))), splice = TRUE); bquote(f(..(t(1, 1:2)), g(.(t(2))), ..(t(3))), splice = TRUE)
bquote(f(..(t(1, 1:2)), g(..(t(2)), .(t(3))), .(t(4))), splice = TRUE)
bquote(.(t(1, quote(q)))(.(t(2)))(.(t(3)), ..(t(4))), splice = TRUE); bquote(f(a = .(t(1)), b = ..(t(2, c(x = 1, y = 2)))), splice = TRUE)
r <- bquote(function(a = .(t(1)), b = .(t(3))) .(t(2)), splice = TRUE); r[[2]]$a; r[[2]]$b; r[[3]]
#-- bquote-splice-checked
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); i <- 0
m(bquote(f(..(NULL), .(stop("bad"))), splice = TRUE)); m(bquote(f(.(stop("bad")), ..(NULL)), splice = TRUE)); m(bquote(f(..(stop("one")), ..(NULL)), splice = TRUE))
m(bquote(f(.(i <- i + 1), ..(quote(a + b)), .(i <- i + 10)), splice = TRUE)); i; m(bquote(f(..(1), ..(factor("u")), ..(stop("bad"))), splice = TRUE))
m(bquote(f(.(i <- i + 1), g(..(NULL))), splice = TRUE)); i; m(bquote(f(..(NULL), .(1, 2)), splice = TRUE))
m(bquote(..(stop("b")), splice = TRUE)); m(bquote(function(a = ..(1)) 1, splice = TRUE)); bquote(f(..(1:2)))
m(bquote(f(1, ..(x)()), list(x = list()), splice = TRUE)); bquote(..(x)(1), list(x = list(quote(g), 2)), splice = TRUE)
#-- bquote-other-arguments
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
bquote(f(.(1, stop("n")))); m(bquote(f(.()))); bquote(f(..(1:2, 3)), splice = TRUE)
#-- substitute-dots-null
substitute(f(...), list(... = NULL)); substitute(f(a, ..., b), list(... = NULL)); substitute(g(f(...), x), list(... = NULL)); substitute(f(k = ...), list(... = NULL))
substitute(f(..., ...), list(... = NULL)); substitute(x[...], list(... = NULL)); substitute(f(... = 1), list(... = NULL)); substitute(f(x, ...), list(x = 1, ... = NULL))
f <- function(...) substitute(f(...), list(... = NULL)); f(1, a = b); f <- function(...) substitute(f(...), list(x = 1)); f(a, b)
#-- substitute-dots-value
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(substitute(f(...), list(... = 1))); m(substitute(f(...), list(... = quote(a)))); m(substitute(g(f(...)), list(... = list(1, 2)))); m(substitute(f(...), list(... = NULL, ... = 1)))
m(substitute(f(...), list(... = 1, ... = NULL))); substitute(f(..1, ... = 2), list(... = 1))
e <- new.env(); assign("...", 1, envir = e); m(substitute(f(...), e)); g <- function(...) { `...` <- 1; m(substitute(f(...))) }; g(a, b)
#-- substitute-dots-value-uncaught
f <- function() substitute(g(...), list(... = 1)); f()
#-- substitute-dots-called
h <- function(...) substitute(...()); h(a, b = c + d); h(); typeof(h(a)); names(h(a, b = 2)); sapply(h(a, b + 1, 3), class)
h <- function(...) typeof(substitute(...(1))); h(a, b); h(); typeof(substitute(...(1), list(... = NULL))); typeof(substitute(...(), list(... = NULL)))
#-- call-head-removed
z <- quote(f(x, y)); z[[1]] <- NULL; typeof(z); class(z); mode(z); is.call(z); is.pairlist(z); z
z <- quote(f(x, a = y)); z[[1]] <- NULL; z; z[[1]] <- NULL; z; z[[1]] <- NULL; z
z <- quote(f(x, a = y)); names(z)[1] <- "h"; z$h <- NULL; typeof(z); names(z); z[[1]] <- quote(g); typeof(z)
z <- quote(f(g(x, 1), y)); z[[2]][[1]] <- NULL; z; typeof(z[[2]]); z <- quote(f()); z[[1]] <- NULL; z
#-- call-argument-removed
z <- quote(f(x, a = y)); z[[2]] <- NULL; z; typeof(z); z$a <- NULL; z; typeof(z); names(z)
z <- quote(f(a = x, y)); z[["a"]] <- NULL; z; names(z); z[[2]] <- 9; z
#-- pairlist-compared
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); z <- quote(f(1, 2)); z[[1]] <- NULL
m(z == 1); m(1 != z); m(z < 1); m(z > quote(a)); m(z + 1)
#-- call-head-name-identical
x <- y <- quote(f(x)); names(x) <- c("a", ""); names(y) <- c("b", ""); identical(x, y); identical(list(x), list(y)); identical(call("k", x), call("k", y))
z <- quote(f(x)); names(z) <- c("a", ""); identical(x, z); identical(x, quote(f(x))); names(z) <- c("", ""); identical(z, quote(f(x)))
#-- as-call-head-name
x <- quote(f(x)); names(x) <- c("a", ""); names(x); names(as.call(x)); identical(as.call(x), quote(f(x)))
x <- quote(f(x)); names(x) <- c("a", "b"); names(as.call(x)); as.list(as.call(x))
#-- as-call-head-name-shared
x <- quote(f(x)); names(x) <- c("a", ""); y <- x; l <- list(x); v <- x[1:2]; k <- as.call(x); names(x); names(y); names(l[[1]]); names(v)
x <- quote(f(x)); names(x) <- c("a", ""); k <- as.call(as.list(x)); names(x); names(k)
#-- expression-element-removed
x <- expression(a = 1, 2); x[[1]] <- NULL; names(x); x <- expression(1, b = 2); x$b <- NULL; names(x); names(c(x, 3)); names(x[1]); names(as.list(x))
x <- expression(a = 1); x[["a"]] <- NULL; names(x); length(x); x <- expression(1, 2); x[[1]] <- NULL; names(x); x <- expression(a = 1, b = 2); x[[1]] <- NULL; names(x)
x <- expression(a = 1, 2); x[[1]] <- NULL; x[[2]] <- 5; names(x); x$z <- 6; names(x); typeof(x)
x <- expression(1, 2); names(x) <- c("", ""); x[[1]] <- 5; names(x)
#-- bquote-minus-one
x <- 1; f <- function() { x <- 2; bquote(.(x), -1) }; f(); g <- function() { x <- 3; f() + 0 * x }; g(); bquote(.(x), -1L)
#-- substitute-dots-function-body
h <- function(...) length(substitute(function(...) ...)); h(a, b)
#-- formula-head-removed
z <- y ~ x; z[[1]] <- NULL; typeof(z); length(z)
