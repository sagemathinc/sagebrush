# Rill corpus: environment edge cases from #16133 (delayedAssign functions, mget modes, arguments R leaves
# unevaluated, ls() pattern and order, topenv(), exists(NA), get0's warning).  Recorded on R 4.5.3.
#-- delayed-functions
delayedAssign("sum", function(x) 99); sum(1:3)
delayedAssign("f", function(x) x * 2); f(3)
delayedAssign("g", 5); g <- function() "fn"; g()
h <- function() { delayedAssign("k", function() "inner"); k() }; h()
#-- delayed-non-function-passed-over
delayedAssign("mean", 3); mean(c(1, 5))
#-- mget-modes
x <- 1; y <- "z"
unlist(mget(c("x", "y"), mode = c("numeric", "character")))
unlist(mget(c("x", "y"), mode = c("character", "character"), ifnotfound = list(0)))
#-- mget-mode-length-error
x <- 1
mget(c("x", "y"), mode = c("numeric", "character", "list"))
#-- unused-arguments-not-run
x <- 0; e <- new.env(); invisible(list2env(list(), e, parent = {x <- 1; globalenv()})); x
x <- 0; e <- new.env(); invisible(list2env(list(a = 1), envir = e, hash = {x <- 1; TRUE})); x
x <- 0; e <- new.env(); invisible(list2env(list(), e, size = {x <- 1; 29L})); x
x <- 0; e <- new.env(); invisible(ls(pos = {x <- 1; 1}, envir = e)); x
x <- 0; e <- new.env(); e$z <- 1; rm(z, pos = {x <- 1; 1}, envir = e); x; exists("z", envir = e)
x <- 0; e <- list2env(list(a = 1), parent = {x <- 1; globalenv()}); x
#-- ls-pattern
x <- 1; y <- 2; ls(pattern = {z <- 3; "z"}); ls()
x <- 2; xy <- 3; ax <- 4; ls(pattern = "\\<x"); ls(pattern = "x\\>"); ls(pattern = "\\<x\\>")
#-- ls-unsorted-order
f <- function(a, b) { rm(b); b <- 3; ls(sorted = FALSE) }; f(1, 2)
f <- function(a, b, c) { rm(b); z <- 1; b <- 2; ls(sorted = FALSE) }; f(1, 2, 3)
f <- function(a, b) { rm(a); a <- 1; z <- 2; ls(sorted = FALSE) }; f(1, 2)
f <- function(a, b) { z <- 1; y <- 2; ls(sorted = FALSE) }; f(1, 2)
#-- topenv-package-name
e <- new.env(); e$.packageName <- "pkg"; topenv(e)$.packageName
e2 <- new.env(parent = e); topenv(e2)$.packageName
environmentName(topenv(new.env()))
#-- exists-na-name
e <- new.env(); e[["NA"]] <- 2; exists(NA_character_, envir = e)
exists(NA_character_); exists(NA_character_, envir = new.env(), inherits = FALSE)
#-- get0-warning-context
f <- function() get0("x", ifnotfound = as.integer("a")); f()
#-- get0-error-context
f <- function() get0("x", ifnotfound = stop("bad")); f()
#-- delayed-value-not-forced-in-with-data
a <- 1; delayedAssign("sum", a); with(list(a = 2), sum(1:4)); a <- 3; sum
#-- delayed-function-forced-in-with-data
delayedAssign("sum", prod); with(list(x = 1:4), sum(x)); sum(1:4)
#-- mget-modes-checked-per-name
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
x <- 1; y <- 2
g(length(mget(c("x", "y"), mode = c("any", "call"), ifnotfound = 0)))
g(mget("x", mode = "call", ifnotfound = 0)); g(mget(c("x", "y"), mode = c("numeric", "bogus"), ifnotfound = 0))
mget(character(), mode = character())
y <- function() 9; mget(c("x", "y"), mode = c("numeric", "closure"))[[2]]()
mget("sum", mode = "closure", inherits = TRUE)[[1]](1:3); mget("y", mode = "builtin")[[1]](); mget("y", mode = "special")[[1]]()
a <- quote(u + v); s <- quote(z); m <- mget(c("a", "s"), mode = c("language", "symbol")); m[[1]]; m[[2]]
unlist(mget(rep("x", 6), mode = c("S4", "expression", "raw", "pairlist", "NULL", "object"), ifnotfound = 0))
#-- mget-mode-na-after-missing-name
mget(c("x", "y"), mode = c("any", NA_character_))
#-- list2env-break-and-warning
e <- new.env(); invisible(list2env(list(x = as.integer("a")), e))
f <- function() invisible(list2env(list(x = as.integer("a")), new.env())); f()
g <- function() invisible(list2env(list(x = as.integer("a")))); g()
for (i in 1:3) for (j in list2env(break, new.env())) 1
#-- list2env-next-in-loop
for (row in list(list(x = 1), NULL, list(x = 3))) { e <- list2env(if (is.null(row)) next else row); print(e$x) }
for (row in list(list(x = 1), NULL, list(x = 3))) { e <- list2env(if (is.null(row)) next else row, envir = NULL); print(e$x) }
for (i in 1:3) { list2env(break); print(i) }; i
#-- list2env-forcing-order
x <- 1; e <- list2env(list(v = x), envir = {x <- 3; new.env()}); e$v
p <- function(s, v) {cat(s, ""); v}
e <- list2env(p("x", list(a = 1)), envir = p("e", NULL), parent = p("p", globalenv()), hash = p("h", TRUE), size = p("s", 29L)); cat("\n")
e <- list2env(p("x", list(a = 1)), parent = p("p", globalenv()), hash = p("h", TRUE), size = p("s", 29L)); cat("\n")
e <- list2env(p("x", list(a = 1)), envir = p("e", new.env()), parent = p("p", 1), hash = p("h", 2)); cat("\n"); e$a
e <- list2env(p("x", list(a = 1)), envir = NULL, parent = p("p", globalenv())); cat("\n")
e <- list2env(p("x", list(a = 1)), parent = p("p", globalenv()), size = p("s", 29L)); cat("\n")
e <- list2env(p("x", list(a = 1)), hash = p("h", TRUE), parent = p("p", globalenv())); cat("\n")
x <- list(v = 1); e <- list2env(x, envir = NULL, parent = {x <- list(v = 5); globalenv()}); e$v
x <- 1; e <- list2env(list(v = x), parent = {x <- 2; globalenv()}); e$v
x <- 1; e <- list2env(list(v = x), hash = TRUE, parent = {x <- 2; globalenv()}); e$v
x <- 1; e <- list2env(list(v = x), size = {x <- 2; 29L}); e$v
x <- 1; e <- list2env(list(v = x), hash = TRUE, size = {x <- 2; 29L}); e$v
#-- ls-word-boundaries-unicode
assign("\u00b2", 1); assign("\u00e9", 2); ls(pattern = "\\<", sorted = FALSE); ls(pattern = "\\>", sorted = FALSE)
