# Rill corpus: NA names, `$` with strings, names(call) <- value where calls are shown.  Recorded on R 4.5.3.
#-- na-names-shown
z <- list(1, 2, 3); names(z)[3] <- "nn"; call("f", z); as.call(list(as.name("f"), z))
v <- c(5, 6); names(v) <- c(NA, "b"); call("f", v); e <- expression(1, 2); e[[1]] <- v; e
v <- c("x", "y"); names(v) <- c(NA, NA); call("f", v); v <- 5; names(v) <- NA; call("f", v)
v <- c(TRUE, NA); names(v) <- c("", NA); call("f", v); v <- 1:3; names(v) <- c(NA, "b", ""); call("f", v)
call("f", list(`NA` = 1)); v <- c(1, 2); names(v) <- c("", ""); call("f", v)
#-- na-names-deparsed
z <- list(1, 2); names(z) <- c(NA, "b"); structure(1, names = "a"); deparse(call("f", z)); deparse(z)
as.character(call("f", c(a = 1, b = 2)))
#-- na-names-spliced
z <- list(1, 2, 3); names(z)[3] <- "nn"; b <- bquote(f(..(z)), splice = TRUE); b; names(b); is.na(names(b))
v <- c(1, 2); names(v) <- c(NA, "b"); bquote(f(..(v), k = 3), splice = TRUE); bquote(f(.(v)))
v <- c(1, 2); names(v) <- c("", "b"); bquote(f(..(v)), splice = TRUE)
#-- names-assigned-call
q <- quote(f(1, 2)); names(q)[3] <- "k"; q; names(q); names(q) <- c("", NA, "b"); q; names(q)
q <- quote(f(1, 2)); names(q)[2] <- NA; q; names(q); names(q) <- "a"; q; names(q)
q <- quote(f(x = 1, y = 2)); names(q) <- c("", "", ""); q; names(q); names(q) <- character(0); names(q)
names(q) <- 1:3; q; names(q) <- c(TRUE, NA, FALSE); q; names(q); names(q) <- list("", quote(k), "w"); q
names(q) <- factor(c("u", "v", "w")); q; names(q)
tryCatch(names(q) <- letters[1:4], error = function(e) conditionMessage(e))
#-- names-assigned-expression
e <- expression(a, b); names(e) <- c(NA, "k"); e; names(e); call("f", e); names(e) <- "k"; e; names(e)
#-- names-assigned-formals
f <- function(x, y = 2) x; z <- formals(f); names(z)[1] <- NA; names(z); names(z) <- "a"; names(z); z$a <- 3; z$a
#-- dollar-of-strings
D <- function(x) as.call(list(as.name("$"), quote(y), x))
D(c("a", "b")); D(c("a b", "c")); D(c("a", "b c")); D(c("a", NA)); D(c(NA, "a")); D(NA_character_); D(character(0))
D("a b"); D(""); D(c("", "b")); D(c("...", "b")); D(c(x = "a")); D(c(x = "a b")); D(structure("a", class = "k"))
D(1); D(TRUE); D(NULL); D(quote(f(b))); D(factor("a")); as.call(list(as.name("@"), quote(y), c("a", "b")))
as.call(list(as.name("$"), quote(y), k = c("a", "b"))); as.call(list(as.name("$"), quote(-y), c("a", "b")))
deparse(D(c("a", "b"))); deparse(D(structure("a b", class = "k"))); as.call(list(as.name("$"), quote(y), c("a", "b"), 3))
call("::", quote(y), c("a", "b")); D(c("a", "b")) == "y$a"
#-- part-removed-not-there
M <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
z <- formals(function(x, y = 2) x); M(z[["a"]] <- NULL); names(z); z$a <- NULL; names(z); z[["x"]] <- NULL; names(z)
q <- quote(f(x = 1)); M(q[["a"]] <- NULL); q$a <- NULL; q; q[["x"]] <- NULL; q; q <- quote(f(1)); M(q[["a"]] <- NULL)
e <- expression(a, x = b); e[["a"]] <- NULL; e; e[["x"]] <- NULL; e
