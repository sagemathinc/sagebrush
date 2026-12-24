# Calls and expressions given to Filter(), lengths() and as.name(), a function's formals changed by [<-, and the classes of
# the errors of `[` on a function, of a missing argument and of stop().
#-- lang-filter-expression
Filter(is.call, expression(a, b(c), 3)); Filter(is.name, expression(p = a, q = b(c), r = z))
class(Filter(is.numeric, expression(a, b))); Filter(function(z) c(TRUE, FALSE), expression(a, b))
#-- lang-filter-call
Filter(is.name, quote(f(x, 1))); Filter(is.name, quote(g(a = x, b = 1, c = y))); Filter(is.character, quote(f(x)))
#-- lang-lengths
lengths(expression(a, f(x, y), 3)); lengths(expression(p = f(x), q = "k")); lengths(expression(p = f(x)), use.names = FALSE)
lengths(expression()); lengths(list(quote(f(x, y)), quote(b)))
lengths(expression(a, b + c, function(x) x)); lengths(list(quote(function(x) x), 1))
#-- lang-as-name-of-call
m <- function(x) tryCatch(as.name(x), error = function(e) conditionMessage(e))
m(quote(f(x))); m(expression(a)); m(expression()); m(quote(a + 1)); m(quote(x)); m("a b"); m(3); m(numeric(0))
tryCatch(as.call(c("a", "b")), error = function(e) conditionMessage(e))
#-- lang-as-name-of-call-uncaught
as.symbol(quote(f(x)))
#-- lang-formals-changed
v <- formals(function(a = 1, b = 2) 1); v[1] <- 3; is.pairlist(v); is.list(v); v
v <- formals(function(a = 1, b = 2) 1); v[["a"]] <- 3; is.pairlist(v); v$b <- 4; is.pairlist(v); names(v) <- c("p", "q"); is.pairlist(v)
#-- lang-not-subsettable
f <- function() 1; k <- function(x) tryCatch(x, error = function(e) class(e))
k(f[1]); k(f[[1]]); k(f$a); k(quote(x)[1]); k(quote(x)[[1]]); k(new.env()[1])
tryCatch(f[1], notSubsettableError = function(e) conditionMessage(e))
#-- lang-function-subset
k <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
f <- function() 1; k(f[1]); k(f[["a"]]); k(f$a); k(f[1, 2]); k(sum[1]); k(mean$a); k(rep[1]); k(c[[1]]); k(data$a); k(`[`[1])
f[print("i")]
#-- lang-function-subset-uncaught
df$height
#-- lang-stop-texts
k <- function(x) tryCatch(x, error = function(e) class(e))
k(stop("subscript out of bounds")); k(stop("object of type 'closure' is not subsettable")); k(stop("there is no package called x"))
k(stopifnot("subscript out of bounds" = FALSE)); k(list(1)[[3]])
f <- function(x) stop('argument "x" is missing, with no default'); k(f())
tryCatch(stop("subscript out of bounds"), subscriptOutOfBoundsError = function(e) "wrong", error = function(e) "right")
#-- lang-get-missing
k <- function(x) tryCatch(x, error = function(e) class(e))
f <- function(x) get("x"); k(f()); f <- function(x) x(); k(f()); f <- function(x) x(1); k(f())
f <- function(x) x; k(f())
#-- lang-missing-function-uncaught
f <- function(fun, v) fun(v)
f(v = 2)
#-- lang-error-field-refused
e <- tryCatch(sum[1], error = identity)
is.function(e$object)
#-- lang-missing-function-loop
f <- function(sum) { sum(1); while (FALSE) 1 }
f()
#-- lang-missing-function-loop-closure
f <- function(paste) for (i in 1) paste(i)
f()
#-- lang-missing-function-nested
f <- function(sum) { h <- function() for (i in 1) 1; sum(1) }
f()
#-- lang-function-no-subscript
f <- function() 1
f[[]]
#-- lang-missing-function-eval
f <- function(sum) { for (i in 1) 1; eval(quote(sum(1))) }
f()
#-- lang-missing-function-eval-loop
f <- function(sum) { eval(quote(for (i in 1) sum(1))) }
f()
#-- lang-missing-function-eval-outside
f <- function(sum) { for (i in 1) 1; environment() }
e <- f()
eval(quote(sum(1)), e)
#-- lang-missing-function-eval-made
f <- function(sum) { for (i in 1) 1; eval(quote({ g <- function() sum(1); g() })) }
f()
#-- lang-missing-function-exit
f <- function(sum) { on.exit(sum(1)); for (i in 1) 1 }
f()
#-- lang-missing-function-default
f <- function(sum, y = sum(1)) { for (i in 1) 1; y }
f()
#-- lang-missing-function-delayed
f <- function(sum) { for (i in 1) 1; delayedAssign("z", sum(1)); z }
f()
#-- lang-missing-function-argument
f <- function(sum) { for (i in 1) 1; g <- function(x) x; g(sum(1)) }
f()
#-- lang-missing-function-made
f <- function(sum) { for (i in 1) 1; g <- function() sum(1); g() }
f()
#-- lang-no-index
k <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
k(`[[`(sum)); k(`[[`(function() 1)); k(`[[`(list(1))); k(`[[`(1:3)); k(`[[`()); k(`[[`(NULL)); k(`[[`(quote(a)))
k(`[[`(1:3, exact = TRUE)); k(do.call("[[", list(sum))); k(list(1)[[]]); k(sum[[]])
#-- lang-empty-argument
length(quote(x[])); length(quote(x[[]])); length(quote(x[1, ])); length(quote(f()))
as.list(quote(x[]))
identical(quote(x[]), quote(`[`(x)))
quote(x[]); quote(`[`(x)); quote(x[[]] <- 1)
#-- lang-empty-argument-method
`[` <- function(x, ...) nargs()
x <- 1
x[]; x[, ]; x[1, ]
#-- lang-empty-argument-values
x <- 1:3; x[]; x[] <- 0L; x
d <- data.frame(a = 1:2, b = 3:4); d[]; d[] <- 0; d
m <- matrix(1:4, 2); m[]; x <- factor(c("a", "b")); x[]
#-- lang-if-expression-long
if (expression(a, b, 3)) 1
#-- lang-dots-of-no-function
f(1, ...)
#-- lang-no-index-more
k <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
`[[`(1:3, 2, exact = TRUE); k(`[[`(y ~ x)); k(`[`()); k(if (expression()) 1)
#-- lang-everyday-functions
deparse(quote(union(a, b)[]))
do.call(union, list(1:2, 2:4))
x <- noquote(c(a = "b")); x[]; eval(quote(x))
f <- function(union) { for (i in 1) 1; union(1) }; tryCatch(f(), error = function(e) conditionMessage(e))
#-- lang-everyday-refused
f <- formals(function(a, b = 1) 1)
r <- tryCatch(dim(lower.tri(f)), error = function(e) conditionMessage(e)); r
r <- tryCatch(rle(expression(a, b)), error = function(e) conditionMessage(e)); r
#-- lang-no-index-exact
k <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
k(`[[`(quote(a + b), exact = TRUE)); k(`[[`(y ~ x, exact = TRUE)); k(`[[`(quote(a), exact = TRUE))
x <- quote(a + b); x[[2, exact = TRUE]]; k(x[[exact = TRUE]])
