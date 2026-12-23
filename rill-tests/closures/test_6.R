# Rill corpus: empty arguments, named and not: which formal each takes, and what then reads as missing.
# Each case runs in a fresh R session; its recorded output is test_6.out.json (run.py --regen).
#-- empty-named-then-position
f <- function(x = 10, y = 20) c(x, y); f(x = , 2); f(2, x = ); f(y = , 2); f(2, y = ); f(x = , 2, 3)
#-- empty-named-missing
f <- function(x, y) c(missing(x), missing(y)); f(x = , 2); f(2, x = ); f(x = ); f(x = , y = 1); f(x = , , 1); f(1, 2, x = )
#-- empty-named-body-reads-the-other
f <- function(x, y) y; f(1, y = 3); f(x = , 2)
#-- empty-named-several
f <- function(x, y, z) c(missing(x), missing(y), missing(z))
f(x = , y = , 1); f(z = , 1, y = ); f(y = , 1, 2); f(y = , , 2); f(z = , 7, 8, 9)
#-- empty-named-partial
f <- function(value, other) c(missing(value), missing(other)); f(val = , 2); f(2, val = ); f(oth = , 2)
#-- empty-named-partial-warning
options(warnPartialMatchArgs = TRUE); f <- function(value, other) c(missing(value), missing(other)); f(val = , 2)
#-- empty-unnamed
f <- function(x = 10, y = 20) c(x, y); f(, 2); f(1, ); f(, ); f()
#-- empty-named-nargs
f <- function(x, y, z) nargs(); f(x = , 2); f(x = , y = , 1); f(, , ); f(1, )
#-- empty-named-twice
f <- function(x, y) 1; f(x = , x = 1)
#-- empty-named-partial-twice
f <- function(value, other) 1; f(val = , va = 3)
#-- empty-named-ambiguous
f <- function(value, vector) 1; f(v = , 2)
#-- empty-named-exact-and-partial
f <- function(value, other) 1; f(val = , value = 3)
#-- empty-named-before-dots
f <- function(x, ...) list(missing(x), ...); f(x = , 2); f(x = , 2, 3); f(1, x = ); f(x = )
#-- empty-named-after-dots
f <- function(..., x = 5) list(x, ...); f(x = , 1); f(1, x = )
#-- empty-named-into-dots
f <- function(x, ...) { cat(missing(x), nargs(), "\n"); list(...) }; f(z = , 1)
#-- empty-named-forwarded
g <- function(x, y) c(missing(x), missing(y)); f <- function(...) g(...); f(x = , 2); f(2, x = ); f(, 2)
f <- function(...) g(..., 2); f(x = )
#-- empty-named-missing-formal-forwarded
g <- function(x = 10, y = 20) c(x, y); f <- function(p) g(x = p, 2); f()
#-- empty-named-recall
f <- function(x = 10, y = 20) if (y > 0) Recall(x = , 5, 0) else c(x, y); f(1, 2)
#-- empty-named-anonymous
(function(x = 10, y = 20) c(x, y))(x = , 2); (\(n = 3, ...) c(n, ...))(n = , 4, 5)
#-- empty-named-unused
f <- function(x, y) 1; f(z = , 2)
#-- empty-unnamed-unused
f <- function(x, y) 1; f(1, 2, )
#-- empty-unused-several
f <- function(x, y) 1; f(1, 2, a + b, , z = )
#-- empty-unused-forwarded
f <- function(x) 1; g <- function(...) f(...); g(1, z = , 3)
#-- empty-named-one-unused
f <- function(x, y) 1; f(x = , 1, 2, 3)
#-- empty-named-match-call
f <- function(x, y) match.call(); f(x = , 2); f(2, x = ); f(y = , 2); f(x = ); f(x = , y = 1); f(, y = )
#-- empty-named-match-call-partial
f <- function(value, other) match.call(); f(val = , 2); f(2, val = )
#-- empty-named-match-call-dots
f <- function(x, ...) match.call(); f(x = , 2); f(1, z = , 3); f(z = , 1, x = )
f <- function(..., x) match.call(); f(x = , 1); f(1, x = , a = ); length(f(1, x = , a = ))
#-- empty-named-builtin-subset
d <- data.frame(a = 1:2, b = 3:4); subset(d, subset = , a > 1); subset(d, subset = , , b); subset(d, sub = , a > 1, b)
#-- empty-named-builtins
setNames(object = , 1:2, c("a", "b")); setNames(1:2, nm = , c("a", "b")); outer(X = , 1:2, 1:3); outer(1:2, 1:3, FUN = , "+")
array(1:4, dim = , c(2, 2)); array(dim = 2, data = ); pt(q = , 1, 5); ifelse(yes = , TRUE, 1, 2)
#-- empty-named-builtins-forwarded
f <- function(...) matrix(...); f(1:4, nrow = , 2)
f <- function(...) sort(...); f(c(2, 3, 1), decreasing = , TRUE)
f <- function(...) setNames(...); f(object = , 1:2, c("a", "b"))
f <- function(...) rep(...); f(x = , 1:2, 2)
#-- empty-named-first-setnames
setNames(object = , factor(c("b", "a")), c("x", "y")); setNames(object = , as.Date(1:2), c("x", "y"))
setNames(object = , list(1, 2), c("x", "y")); setNames(object = , data.frame(a = 1:2), "z")
#-- empty-named-first-outer-array
outer(X = , c(a = 1, b = 2), 1:2); outer(1:2, X = , 1:3, "-")
array(data = , 1:4, c(2, 2)); array(data = , c(a = 1, b = 2), 2); array(data = , "a", 2)
#-- empty-named-first-distributions
pt(q = , c(a = 1), 5); qt(p = , 0.9, 5); dt(x = , 1, 5); pf(q = , 1, 5, 6); qf(p = , 0.5, 2, 3); df(x = , 1, 5, 6)
#-- empty-named-first-library
library(package = , stats); library(package = , "stats", character.only = TRUE)
suppressWarnings(require(package = , stats)); 1
#-- empty-named-first-ifelse
ifelse(test = , c(a = TRUE, b = FALSE), 1, 2); ifelse(test = , matrix(TRUE), 1, 2)
#-- empty-named-on-exit
f <- function(x) { on.exit(cat("a\n")); on.exit(add = , cat("b\n"), TRUE); on.exit(cat("c\n"), add = ); 1 }; f(1)
f <- function(x) { on.exit(cat("a\n")); on.exit(add = , cat("b\n"), TRUE); 1 }; f(1)
#-- empty-named-match-arg
f <- function(a = c("u", "v")) match.arg(arg = , a); f()
f <- function(a) match.arg(a, several.ok = , c("u", "w")); f("w")
