# expression(), parse(text =), as.name(), call(), as.call(), bquote(), and calls and expressions as vectors.
#-- expression-basic
x <- expression(a + b, sin(pi)); x; length(x); x[[1]]; class(x); typeof(x); is.expression(x)
#-- expression-names
x <- expression(a = 1, b = y); x; names(x); x$b; x[["a"]]; x["b"]
#-- expression-empty
expression(); length(expression())
#-- expression-subset
x <- expression(a, b + 1, c); x[2:3]; x[-1]; x[c(TRUE, FALSE, TRUE)]
#-- expression-assign
x <- expression(a, b); x[[1]] <- quote(z + 1); x; x[3] <- expression(w); x
#-- expression-loop
for (e in expression(a + b, f(x))) print(e)
#-- expression-apply
sapply(expression(a + b, f(x), 3), class); lapply(expression(a, b(1)), deparse)
#-- expression-as-list
as.list(expression(a, b(1))); as.character(expression(a + b, "s", `x y`))
#-- expression-combine
c(expression(a), quote(b + 1), 2); as.expression(quote(a + b)); as.expression(1:2)
#-- parse-text
r <- parse(text = "x + 1"); class(r); length(r); r[[1]]; r[[1]][[1]]
#-- parse-text-several
r <- parse(text = c("a + b", "f(x); g(y)", "# a comment", "", "h()")); length(r); sapply(r, deparse)
#-- parse-text-multiline
r <- parse(text = c("f(a,", "  b)")); length(r); r[[1]]
#-- parse-text-empty
length(parse(text = "")); length(parse(text = character(0))); length(parse(text = "# only a comment"))
#-- parse-text-error-symbol
parse(text = "a b")
#-- parse-text-error-line
r <- tryCatch(parse(text = c("a + 1", "b c")), error = function(e) conditionMessage(e)); cat(r, "\n")
#-- parse-text-error-bracket
r <- tryCatch(parse(text = "f(x))"), error = function(e) conditionMessage(e)); cat(r, "\n")
#-- parse-text-error-end
r <- tryCatch(parse(text = "f(x"), error = function(e) conditionMessage(e)); cat(r, "\n")
#-- parse-text-error-string
parse(text = "'abc")
#-- parse-text-error-caught
f <- function(s) tryCatch({ parse(text = s); "good" }, error = function(e) "bad"); f("x + 1"); f("x +"); f("x y"); f(")")
#-- parse-text-error-in-function
f <- function() parse(text = "a b"); f()
#-- parse-limits-brackets
r <- tryCatch(parse(text = paste(rep("(", 60), collapse = "")), error = function(e) conditionMessage(e)); cat(r, "\n")
#-- parse-limits-depth
r <- tryCatch(length(parse(text = paste(c(rep("-", 11000), "1"), collapse = ""))), error = function(e) conditionMessage(e)); r
#-- parse-limits-long
r <- parse(text = paste(rep("a", 20000), collapse = "+")); length(r); length(all.names(r[[1]]))
#-- parse-limits-recursion
f <- function(n) { x <- parse(text = "a"); f(n + 1) }; r <- tryCatch(f(1), error = function(e) conditionMessage(e)); grepl("infinite recursion", r, fixed = TRUE)
#-- str2lang-basic
str2lang("a + b * c"); identical(str2expression(c("a", "f(x)")), expression(a, f(x))); str2expression(c("a", "f(x)")); class(str2lang("x")); str2lang("3")
#-- as-name
as.name("x"); as.symbol("a b"); class(as.name("x")); is.name(as.name("x")); is.symbol(quote(y)); as.character(as.name("a b")); identical(as.name("x"), quote(x))
#-- as-name-errors
f <- function() as.name(""); f()
#-- call-basic
call("sum", 1, 2); call("f", quote(x), a = 1 + 2); cl <- call("round", 10.5); class(cl); is.call(cl); cl[[1]]; call("a b", 1); call("+", 1, quote(x))
#-- call-errors
call(1)
#-- as-call
as.call(list(as.name("sum"), quote(x), na.rm = TRUE)); as.call(list(quote(f)))
#-- call-index
cl <- quote(f(x, y = 2, z + 1)); length(cl); cl[[1]]; cl[[2]]; cl[["y"]]; cl$y; cl[-1]; cl[c(1, 3)]; names(cl); as.list(cl)
#-- call-index-out-of-bounds
cl <- quote(f(x)); cl[[5]]
#-- call-assign
cl <- quote(f(x, y)); cl[[1]] <- as.name("g"); cl; cl[[3]] <- quote(a + b); cl; cl$k <- 5; cl; cl[[2]] <- NULL; cl
#-- call-names-assign
cl <- quote(f(x, y)); names(cl) <- c("", "a", ""); cl; cl[["a"]] <- 1:3; cl
#-- call-nested-assign
cl <- quote(a + b * c); cl[[3]][[1]] <- as.name("/"); cl; cl[[3]][[2]]
#-- call-tagged-function-part
h <- quote(f(x = a, b))[-1]; names(h); as.list(h)
#-- call-loop
cl <- quote(f(x, 2)); for (i in seq_along(cl)) print(cl[[i]]); lapply(cl, class)
#-- call-as-character
as.character(quote(f(x, 1, "a"))); as.character(quote(a + b)); as.character(quote(`a b`(`+`)))
#-- string-function-name
"sum"(1, 2); quote("f"(x)); quote("f"(x))[[1]]
#-- bquote-basic
a <- 2; bquote(x + .(a)); bquote(f(.(a), b = .(a + 1))); bquote(.(as.name("y")) ~ x); bquote(x)
#-- bquote-in-function
f <- function(v) bquote(x == .(v)); f(3); f("s"); f(1:3)
#-- bquote-where
bquote(.(z) + 1, list(z = 9)); e <- new.env(); assign("z", quote(q), envir = e); bquote(.(z) + 1, where = e)
#-- bquote-splice
a <- list(1, quote(b), k = "s"); bquote(f(x, ..(a)), splice = TRUE); bquote(f(..(expression(p, q)), y), splice = TRUE)
#-- kinds
mode(quote(x)); mode(quote(f(x))); mode(quote((x))); mode(expression(a)); mode(1L); storage.mode(1L); storage.mode(quote(f(x))); typeof(quote(x)); typeof(quote(f(x))); class(quote(x <- 1)); class(quote(if (a) b)); class(quote({ a })); class(quote((a)))
#-- tests
is.call(quote(f())); is.call(quote(x)); is.name(quote(f())); is.language(1); is.language(quote(x)); is.language(expression(a)); is.expression(quote(x)); is.pairlist(NULL); is.function(quote(f)); is.vector(expression(a)); is.list(quote(f(x)))
#-- compare
quote(a + b) == "a + b"; quote(x) == "x"; identical(quote(f(x)), quote(f(x))); identical(quote(f(x)), quote(f(y))); identical(quote(f(a = 1)), quote(f(b = 1)))
#-- arithmetic-refused
quote(a) + 1
#-- arithmetic-caught
m <- function(e) conditionMessage(e); tryCatch(quote(f(x)) * 2, error = m); tryCatch(-quote(a), error = m); tryCatch(quote(f(x)) < 2, error = m)
#-- cat-of-language
cat(quote(x), "\n"); cat("x", quote(f(y)))
#-- all-names
all.names(quote(a + b * sin(a))); all.names(quote(a + b * sin(a)), functions = FALSE); all.names(quote(a + a), unique = TRUE); all.vars(quote(x + y * f(z, x)))
#-- list-of-language
x <- list(a = quote(x), quote(f(y))); x; x$b <- quote(q); names(x); str(quote(a)); str(quote(f(a)))
#-- substitute-of-shared-parts
cl <- quote(x); for (i in 1:60) cl <- call("f", cl, cl); d <- substitute(g(a), list(a = cl)); length(d); length(bquote(h(.(cl), 1)))
#-- do-call-header-quoted
g <- function(x) stop("x"); h <- function(c) { cat(conditionMessage(c), "\n"); if (identical(conditionCall(c), quote(g(base::quote(1))))) print(conditionCall(c)) }; tryCatch(do.call("g", list(1), quote = TRUE), error = h)
#-- do-call-header-named-vector
g <- function(x) stop("x"); h <- function(c) { cat(conditionMessage(c), "\n"); print(conditionCall(c)) }; tryCatch(do.call("g", list(c(a = 1))), error = h)
#-- do-call-header-run
g <- function(x) stop("x"); h <- function(c) { cat(conditionMessage(c), "\n"); print(conditionCall(c)) }; tryCatch(do.call("g", list(1:3)), error = h)
#-- do-call-header-list
g <- function(x) stop("x"); h <- function(c) { cat(conditionMessage(c), "\n"); print(conditionCall(c)) }; tryCatch(do.call("g", list(list(1, b = "a"))), error = h)
#-- do-call-header-factor
g <- function(x) stop("x"); h <- function(c) { cat(conditionMessage(c), "\n"); print(conditionCall(c)) }; tryCatch(do.call("g", list(factor("a"))), error = h)
#-- do-call-header-long
g <- function(x) stop("x"); tryCatch(do.call("g", list(letters)), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-warning-header
g <- function(x) warning("x"); h <- function(c) { cat(conditionMessage(c), "\n"); print(conditionCall(c)) }; tryCatch(do.call("g", list(1:3)), warning = h)
#-- do-call-unused-quoted
g <- function(x) stop("x"); tryCatch(do.call("g", list(quote(a), "b"), quote = TRUE), error = function(e) cat(conditionMessage(e), "\n"))
#-- do-call-match-call-quoted
f <- function(x) match.call(); identical(do.call("f", list(1), quote = TRUE), quote(f(x = base::quote(1))))
#-- do-call-match-call-vectors
f <- function(x, y) match.call(); do.call("f", list(1:3, list(a = 1)))
#-- do-call-match-call-named
f <- function(x) match.call(); do.call("f", list(c(a = 1)))
#-- do-call-error-frame-matrix
tryCatch(matrix(1:6, nrow = -1), error = function(e) cat(conditionMessage(e), "\n")); do.call("matrix", list(1:6, nrow = -1))
#-- do-call-error-frame-data-frame
tryCatch(data.frame(1:2, 1:3), error = function(e) cat(conditionMessage(e), "\n")); do.call("data.frame", list(1:2, 1:3))
#-- do-call-error-frame-primitive
tryCatch(log("a"), error = function(e) cat(conditionMessage(e), "\n")); do.call("log", list("a"))
#-- do-call-function-error-caught
tryCatch(do.call(data.frame, list(1:2, 1:3)), error = function(e) conditionMessage(e)); tryCatch(do.call(matrix, list(1:6, nrow = -1)), error = function(e) conditionMessage(e))
#-- do-call-hist-xname
h <- do.call(hist, list(c(1, 2, 3), plot = FALSE)); h$xname; h$counts
#-- do-call-warnings-call
f <- function(x) { warning("w"); invisible(x) }; do.call("f", list(1:2))
warnings()[[1]]
#-- do-call-warnings-message
f <- function(x) { warning("w"); x }; do.call("f", list(1:2))
names(warnings())
