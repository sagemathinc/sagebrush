# Rill corpus: the call of a builtin's warning that has none of its own (#10214): R names the innermost function call
# running, never the builtin.  Each case runs in a fresh R session; its recorded output is test_3.out.json
# (run.py --regen).
#-- warncall-in-function
f <- function() as.integer("b")
f()
#-- warncall-nested
f <- function() as.integer("b")
g <- function() f()
g()
#-- warncall-argument
h <- function(x) as.numeric(x)
h("z")
#-- warncall-cumsum
k <- function() cumsum(c(.Machine$integer.max, 1L))
k()
#-- warncall-modulus
m <- function() 1e300 %% 3
m()
#-- warncall-two
r <- function() { x <- as.integer("a"); y <- as.integer("b"); 1 }
r()
#-- warncall-promise
f <- function(x) x
f(as.integer("a"))
#-- warncall-top-level
as.integer("top")
#-- warncall-log-base
f <- function() log(-1, 2)
f()
#-- warncall-switch-factor
q <- function() switch(factor("a"), a = 1)
q()
#-- warncall-switch-factor-top
switch(factor("b"), a = 1, b = 2)
#-- warncall-recall
f <- function(n) if (n > 0) Recall(n - 1) else as.integer("z")
f(1)
#-- warncall-closure-builtin-argument
f <- function() mean(as.integer("a"))
f()
g <- function() paste(as.integer("a"))
g()
h <- function() rev(as.integer("a"))
h()
#-- warncall-closure-builtin-print-format
f <- function() format(as.integer("a"))
f()
g <- function() print(as.integer("a"))
g()
#-- warncall-do-call-argument
f2 <- function(x) x
f <- function() do.call("f2", list(as.integer("g")))
f()
#-- warncall-primitive-argument
f <- function() sum(as.integer("a"))
f()
g <- function() c(as.integer("a"))
g()
h <- function() { y <- as.integer("a") + 1; y }
h()
#-- warncall-closure-builtin-top-level
mean(as.integer("a"))
#-- warncall-function-expression
(function() as.integer("a"))()
#-- warncall-list-field
fs <- list(f = function() as.integer("a"))
fs$f()
fs[["f"]]()
#-- warncall-parenthesized-and-returned
h <- function() as.integer("a")
(h)()
mk <- function() function() as.integer("b")
mk()()
#-- warncall-alias
g <- mean
g(as.integer("a"))
k <- function() { g <- mean; g(as.integer("b")) }
k()
#-- warncall-ifelse
f <- function() ifelse(TRUE, as.integer("a"), 0)
f()
ifelse(c(TRUE, FALSE), 1, as.integer("z"))
#-- warncall-ifelse-error
f <- function() ifelse(TRUE, stop("y"), 0)
f()
#-- warncall-outer-under-print
print(outer(1e300, 3, "%%"))
x <- outer(1e300, 3, "%%")
f <- function() print(outer(1e300, 3, "%%"))
f()
