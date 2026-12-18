# Rill corpus: the call stop() names when its error is raised while a promise is forced (#16776): R names the
# innermost function running, as sys.call(-1), not the frame the promise is evaluated in.  Each case runs in a fresh
# R session; its recorded output is test_6.out.json (run.py --regen).
#-- stopcall-promise-forced-by-closure
g <- function(x) x
g(stop("boom"))
#-- stopcall-promise-forced-in-arithmetic
g2 <- function(x) { y <- 1; x + y }
g2(stop("boom"))
#-- stopcall-promise-passed-on
g <- function(x) x
outer <- function(y) g(y)
outer(stop("boom"))
#-- stopcall-promise-forced-by-builtin
m <- function(x) sum(x)
m(stop("boom"))
#-- stopcall-promise-of-r-closure-builtin
mean(stop("boom"))
#-- stopcall-promise-of-builtin-at-top-level
sum(stop("boom"))
#-- stopcall-promise-in-function-lookup
h <- function(c) c(1, 2)
h(stop("boom"))
#-- stopcall-direct
f0 <- function() stop("boom")
f0()
#-- stopcall-pasted-message
f <- function(x) { stop("inner ", x) }
f("a")
#-- stopcall-promise-caught
g <- function(x) x
r <- tryCatch(g(stop("boom")), error = function(e) conditionMessage(e))
print(r)
