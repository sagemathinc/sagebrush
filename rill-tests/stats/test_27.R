# Rill corpus: arguments of cor(), cov(), var() and sd() at the edges: use = passed on without a value, method = and use =
# of other forms, and sd() of a data frame, against R 4.5.3.  Each case runs in a fresh R session; its recorded output is
# test_27.out.json (run.py --regen).
#-- use-forwarded-missing
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3); A <- function(tag, v) { cat("<", tag, "> ", sep = ""); v }
f <- function(use) var(1:3, na.rm = stop("rm"), use = use); R(f())
f <- function(use) var(x, na.rm = TRUE, use = use); R(f()); g <- function(u) f(u); R(g()); g <- function(...) f(...); R(g())
f <- function(use) var(x, use = use); R(f()); f <- function(use) var(stop("x"), na.rm = NA, use = use); R(f())
f <- function(use, y) var(A("x", 1:3), y, A("na.rm", TRUE), use); R(f()); R(f(y = 3:1))
f <- function(use) var(use = use, na.rm = stop("rm")); R(f()); f <- function(use) var(use = use); R(f())
f <- function(use) sapply(list(x), var, na.rm = TRUE, use = use); R(f())
f <- function(...) var(x, na.rm = TRUE, use = ..1); R(f())
#-- use-forwarded-given
R <- function(e) cat(tryCatch(format(e, digits = 4), error = function(e) conditionMessage(e)), "\n")
x <- c(1, NA, 3); A <- function(tag, v) { cat("<", tag, "> ", sep = ""); v }
f <- function(use) var(x, na.rm = stop("rm"), use = use); R(f("e")); R(f("complete")); R(f("foo")); R(f(NULL)); R(f(stop("use")))
f <- function(use = "everything") var(x, na.rm = TRUE, use = use); R(f()); f <- function(use = stop("default")) var(x, na.rm = TRUE, use = use); R(f())
f <- function(use) var(x, na.rm = stop("rm"), use = (use)); R(f()); f <- function(use) (function() var(x, na.rm = stop("rm"), use = use))(); R(f())
f <- function(use) var(A("x", 1:3), A("y", 3:1), A("na.rm", TRUE), use); R(f("e"))
f <- function(use) cor(1:3, 3:1, use = use); R(f()); f <- function(use) cov(1:3, 3:1, use = use); R(f())
f <- function(na.rm) sd(stop("x"), na.rm = na.rm); R(f()); f <- function(method) cor(stop("x"), 1:3, method = method); R(f())
