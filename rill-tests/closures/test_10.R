# Rill corpus: identity().
# Each case runs in a fresh R session; its recorded output is test_10.out.json (run.py --regen).
#-- values
identity(3); identity(x = 1:3); identity(NULL); identity(c(a = 1, b = 2)); identity(list(1, "a")); identity(quote(a + b))
identity(factor(c("a", "b"))); identity(data.frame(a = 1:2)); is.function(identity); identity(function(x) x + 1)(2)
#-- visibility
identity(invisible(5))
f <- function() invisible(7); identity(f())
identity({ x <- 3 })
invisible(identity(3)); print(identity(invisible(4)))
#-- as-a-function
sapply(list(a = 1, b = 2), identity); lapply(1:2, identity); vapply(1:3, identity, 1L); Map(identity, c(a = 1))
sapply(c("a", "b"), identity); Filter(identity, c(TRUE, FALSE, TRUE)); mapply(identity, c(a = 1, b = 2))
apply(matrix(1:4, 2), 1, identity); do.call(identity, list(3)); do.call("identity", list(x = 3))
f <- function(x, FUN = identity) FUN(x); f(3); f(4, sqrt)
#-- its-argument
f <- function() { identity(return(4)); 5 }; f()
for (i in 1:3) identity(if (i == 2) break); i
f <- function(...) identity(...); f(3)
f <- function() { on.exit(cat("a\n")); identity(sys.on.exit()) }; f()
f <- function(n) identity(if (n > 0) f(n - 1) else "done"); f(20)
h <- function() sys.nframe(); identity(h()); f <- function() identity(h()); f()
#-- warnings
f <- function() identity(as.integer("a")); f()
f <- function() identity(log(-1)); f()
f <- function() identity(warning("w")); f()
identity(warning("w"))
i <- identity; i(warning("w"))
#-- error
f <- function() identity(stop("boom"))
f()
#-- error-of-a-variable
f <- function() identity(nosuch)
f()
#-- missing
f <- function() identity()
f()
#-- errors
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(identity(1, 2)); g(identity(y = 2)); g(identity()); f <- function(...) identity(...); g(f(3, 4))
#-- unused-through-dots
f <- function(...) toupper(...)
f("a", 4)
#-- unused-through-dots-forced
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f <- function(...) identity(...); g(f(1, sqrt(4)))
f <- function(...) toupper(...); g(f("a", zz)); g(f("a", stop("inner"))); w <- 5; g(f("a", w))
g(f({cat("first\n"); "a"}, {cat("second\n"); 3}, {cat("third\n"); 4}))
f <- function(...) toupper(sqrt(4), ..., sqrt(16)); g(f("a", y = sqrt(9)))
h <- function(x) x; f <- function(...) h(...); g(f(1, sqrt(4))); g(f(1, zz)); g(sapply(1, function(x) x, sqrt(4)))
#-- unused-through-dots-values
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f <- function(...) toupper(...)
g(f("a", 2L, NA_integer_, 1000000L, 1/3, TRUE, NULL)); g(f("a", c(1L, 3L), 1:3, c(5L, 4L, 3L), c(a = 1), matrix(1:4, 2)))
g(f("a", factor("q"), list(p = 1, "b", 2L), quote(h(2L)), quote(q), 1i, integer(0))); g(f("a", rep("abcdefghij", 9)))
#-- unused-through-dots-jumps
f <- function(...) toupper(...); h <- function() { f("a", return(3)); 4 }; h()
for (i in 1:2) f("a", break); i
#-- unused-through-dots-uncaught
f <- function(...) toupper(...)
f("a", sqrt(4))
#-- unused-through-dots-uncaught-variable
f <- function(...) toupper(...)
f("a", zz)
#-- unused-through-dots-empty
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
h <- function(x) x; f <- function(...) h(...); identical(g(f(1, sqrt(4), )), "unused arguments (alist(2, ))"); identical(g(f(1, b = , sqrt(4))), "unused arguments (alist(b = , 2))")
