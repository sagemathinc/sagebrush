# errors in the expressions of subset(), within() and transform() (R 4.5.3)
#-- data-error-subset
g <- function(x) stop("bad")
subset(data.frame(a = 1), g(a))
#-- data-error-subset-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) subset(data.frame(a = 1), g(a))
f(h(1))
#-- data-error-subset-argument
subset(data.frame(a = 1), mean(stop("no")))
#-- data-error-subset-arith
subset(data.frame(a = 1), sum("a"))
#-- data-error-subset-nofun
subset(data.frame(a = 1), nofun(a))
#-- data-error-subset-closure
g <- function(x) stop("bad")
subset(data.frame(a = 1), (function(z) g(z))(a))
#-- data-error-subset-select
g <- function(x) stop("bad")
subset(data.frame(a = 1), select = g(a))
#-- data-error-subset-select-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) subset(data.frame(a = 1), select = g(a))
f(h(1))
#-- data-error-subset-select-argument
subset(data.frame(a = 1), select = mean(stop("no")))
#-- data-error-subset-select-arith
subset(data.frame(a = 1), select = sum("a"))
#-- data-error-subset-select-nofun
subset(data.frame(a = 1), select = nofun(a))
#-- data-error-subset-select-closure
g <- function(x) stop("bad")
subset(data.frame(a = 1), select = (function(z) g(z))(a))
#-- data-error-subset-drop
g <- function(x) stop("bad")
subset(data.frame(a = 1), TRUE, drop = g(1))
#-- data-error-subset-drop-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) subset(data.frame(a = 1), TRUE, drop = g(1))
f(h(1))
#-- data-error-subset-drop-argument
subset(data.frame(a = 1), TRUE, drop = mean(stop("no")))
#-- data-error-subset-drop-arith
subset(data.frame(a = 1), TRUE, drop = sum("a"))
#-- data-error-subset-drop-nofun
subset(data.frame(a = 1), TRUE, drop = nofun(1))
#-- data-error-subset-drop-closure
g <- function(x) stop("bad")
subset(data.frame(a = 1), TRUE, drop = (function(z) g(z))(1))
#-- data-error-subset-vector
g <- function(x) stop("bad")
subset(1:3, g(1))
#-- data-error-subset-vector-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) subset(1:3, g(1))
f(h(1))
#-- data-error-subset-vector-argument
subset(1:3, mean(stop("no")))
#-- data-error-subset-vector-arith
subset(1:3, sum("a"))
#-- data-error-subset-vector-nofun
subset(1:3, nofun(1))
#-- data-error-subset-vector-closure
g <- function(x) stop("bad")
subset(1:3, (function(z) g(z))(1))
#-- data-error-within
g <- function(x) stop("bad")
within(data.frame(a = 1), b <- g(a))
#-- data-error-within-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) within(data.frame(a = 1), b <- g(a))
f(h(1))
#-- data-error-within-argument
within(data.frame(a = 1), b <- mean(stop("no")))
#-- data-error-within-arith
within(data.frame(a = 1), b <- sum("a"))
#-- data-error-within-nofun
within(data.frame(a = 1), b <- nofun(a))
#-- data-error-within-closure
g <- function(x) stop("bad")
within(data.frame(a = 1), b <- (function(z) g(z))(a))
#-- data-error-within-list
g <- function(x) stop("bad")
within(list(a = 1), b <- g(a))
#-- data-error-within-list-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) within(list(a = 1), b <- g(a))
f(h(1))
#-- data-error-within-list-argument
within(list(a = 1), b <- mean(stop("no")))
#-- data-error-within-list-arith
within(list(a = 1), b <- sum("a"))
#-- data-error-within-list-nofun
within(list(a = 1), b <- nofun(a))
#-- data-error-within-list-closure
g <- function(x) stop("bad")
within(list(a = 1), b <- (function(z) g(z))(a))
#-- data-error-transform
g <- function(x) stop("bad")
transform(data.frame(a = 1), b = g(a))
#-- data-error-transform-function
g <- function(x) stop("bad")
f <- function(d) d
h <- function(q) transform(data.frame(a = 1), b = g(a))
f(h(1))
#-- data-error-transform-argument
transform(data.frame(a = 1), b = mean(stop("no")))
#-- data-error-transform-arith
transform(data.frame(a = 1), b = sum("a"))
#-- data-error-transform-nofun
transform(data.frame(a = 1), b = nofun(a))
#-- data-error-transform-closure
g <- function(x) stop("bad")
transform(data.frame(a = 1), b = (function(z) g(z))(a))
#-- data-error-caught-stop
f <- function(d) c(tryCatch(with(d, stop("a")), error = conditionMessage), tryCatch(subset(d, stop("b")), error = conditionMessage),
  tryCatch(within(d, stop("c")), error = conditionMessage), tryCatch(transform(d, b = stop("d")), error = conditionMessage))
print(f(data.frame(a = 1)))
#-- data-error-caught-object
f <- function(d) c(tryCatch(with(d, zz), error = conditionMessage), tryCatch(subset(d, zz), error = conditionMessage),
  tryCatch(within(d, zz), error = conditionMessage), tryCatch(transform(d, b = zz), error = conditionMessage))
print(f(data.frame(a = 1)))
#-- data-error-caught-nested
f <- function(d) f2(d$a)
f2 <- function(q) with(list(b = q), stop("deep"))
print(tryCatch(with(list(d = list(a = 1)), f(d)), error = conditionMessage))
#-- data-error-caught-in-closure
print(tryCatch(with(data.frame(a = 1:3), sapply(a, function(e) if (e > 1) stop("big") else e)), error = conditionMessage))
#-- data-error-with-function
g <- function(x) stop("bad")
f <- function(d) with(d, g(a))
h <- function(d) f(d)
h(list(a = 1))
#-- data-error-with-with
g <- function(x) stop("bad")
k <- function(z) with(list(q = z), g(q))
h <- function(d) with(d, k(a))
h(list(a = 1))
#-- data-error-goes-on
r <- lapply(list(1, "x", 3), function(v) tryCatch(with(list(a = v), a + 1), error = function(e) NA))
str(r)
