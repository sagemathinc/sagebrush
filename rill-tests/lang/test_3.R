# body(), formals(), args(), and printing functions; R's pairlist of formals (#16812).
#-- body-basic
f <- function(x, y = 2) x + y; body(f); class(body(f)); body(f)[[1]]
#-- body-braces
f <- function(x) { y <- x; y * 2 }; b <- body(f); class(b); length(b); b[[2]]; b[[3]]
#-- body-constant
f <- function() 5; body(f); f <- function() NULL; body(f)
#-- formals-basic
f <- function(x, y = 2, ...) x; a <- formals(f); names(a); length(a); a$y; class(a) == "pairlist"; typeof(a) == "pairlist"; is.pairlist(a)
#-- formals-print
f <- function(x, y = 2, z = a + b) x; formals(f)
#-- formals-none
f <- function() 1; formals(f); length(formals(f)); is.null(formals(f))
#-- formals-length-arity
arity <- function(f) length(formals(f)); arity(function(a, b, c) 1); arity(function() 1); arity(function(...) 1)
#-- formals-name-string
sq <- function(n, p = 2) n^p; formals("sq")$p; names(formals("sq")); body("sq")
#-- formals-empty-default
f <- function(x, y = 1) x; formals(f)$x == ""; sapply(formals(f), is.name); lapply(formals(f), class)
#-- formals-as-list
f <- function(x, y = 1) x; l <- as.list(formals(f)); class(l); names(l); l$y
#-- formals-loop
f <- function(a = 1, b = "s", c = x + y) 1; for (d in formals(f)) print(d)
#-- alist-basic
a <- alist(x = , y = 2, z = p + q); names(a); a$z; class(a); length(a)
#-- args-basic
f <- function(a, b = 2, ...) a; args(f); args("f")
#-- args-not-function
args(1)
#-- print-function
f <- function(x, y = 2) x + y; f; print(f)
#-- print-function-braces
f <- function(x) { y <- x + 1; if (y > 2) "big" else "small" }; f
#-- deparse-function
f <- function(x, y = 2) x + y; identical(deparse(f), c("function (x, y = 2) ", "x + y")); g <- function(x) { x + 1 }; identical(deparse(g), c("function (x) ", "{", "    x + 1", "}"))
#-- body-deparse
f <- function(x, n) { s <- 0; for (i in 1:n) { s <- s + x }; s }; deparse(body(f))
#-- function-shadowed-dots
`function` <- function(...) length(list(...)); function(x) 1
#-- function-shadowed-formals-names
`function` <- function(a, b, c) names(a); function(x, y = 2) x
#-- function-shadowed-body
`function` <- function(a, b, c) b; function(x, y) x + 1
