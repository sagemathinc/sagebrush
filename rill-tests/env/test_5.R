# Rill corpus: match.arg() and match.call() in a function (R-80 environments & scoping).
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- match-arg-default-choices
f <- function(type = c("linear", "quadratic", "cubic")) match.arg(type)
f(); f("quad"); f("cubic"); f(NULL)
#-- match-arg-no-match
f <- function(type = c("linear", "quadratic", "cubic")) match.arg(type)
f("z")
#-- match-arg-length
f <- function(type = c("linear", "quadratic", "cubic")) match.arg(type)
f(c("linear", "cubic"))
#-- match-arg-not-character
f <- function(type = c("linear", "quadratic", "cubic")) match.arg(type)
f(1)
#-- match-arg-ambiguous-prefix
f <- function(m = c("ab", "ac", "b")) match.arg(m)
f("a")
#-- match-arg-several-ok
g <- function(m = c("ab", "ac", "b")) match.arg(m, several.ok = TRUE)
g(); g(c("b", "z")); g(c("b", "b")); g(NULL)
g(character(0))
#-- match-arg-explicit-choices
match.arg("a", c("a", "ab")); match.arg(NULL, c("x", "y")); match.arg("med", c("mean", "median"))
match.arg("me", c("mean", "median"))
#-- match-arg-plain-quotes
options(useFancyQuotes = FALSE)
f <- function(m = c("ab", "b")) match.arg(m)
f("zz")
#-- match-call-named-in-formal-order
h <- function(x, y = 2, ...) match.call()
h(1); h(y = 3, 1); h(1, 2, 3, z = 4); h(x = 1 + 2)
n <- function(...) match.call(); n(); n(1, b = 2)
k <- function(x, yy) match.call(); k(y = 1, 2)
#-- match-arg-and-call-together
fit <- function(formula, data, method = c("qr", "chol")) { method <- match.arg(method); print(match.call()); method }
fit(y ~ x, d); fit(y ~ x, d, "ch")
#-- match-arg-order-names-na
x <- "aa"; match.arg({x <- "ab"; "a"}, c(x, "cc"))
f <- function(x = c(a = "aa", b = "bb")) match.arg(x); f(); names(match.arg("b", c(a = "aa", b = "bb")))
match.arg(c("a", NA_character_), c("a", "NA"), TRUE); match.arg("N", c("a", NA_character_))
tryCatch(match.arg(1, stop("oops")), error = function(e) conditionMessage(e))
match.arg("z", c("a", NA_character_))
#-- match-call-empty-arguments-and-do-call
f <- function(x, y = 1) match.call(); f(, 2); g <- function(x, y, z) match.call(); g(1, , )
h <- function(x, ...) match.call(); h(1, , 3)
k <- function(x) match.call(); do.call(k, list(1)); do.call("k", list(2))
is.numeric(do.call("k", list(1))[[2]]); do.call(k, list(x = "a")); do.call("k", list(quote(a)))
