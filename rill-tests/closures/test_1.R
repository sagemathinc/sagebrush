# A1.3 closure examples and edge cases. The function, Recall, do.call and sapply
# examples use small, self-contained user functions and ordinary base vectors.
#-- inline-call
(function(x) x + 1)(4)
#-- shorthand-function
f <- \(x, y = 4) x + y
f(2)
#-- print-simple
function(x) x + 1
#-- print-formals
print(function(x, y = 4L, ...) x + y)
#-- print-block
f <- function(x = 2) {
  y <- 3
  x + y
}
f
#-- closure-type
f <- function(x) x
is.function(f)
typeof(f)
#-- higher-order-value
use <- function(g, x) g(x)
use(function(v) v^2, 5)
#-- closure-select
f <- function(x) x + 1
g <- function(x) x - 1
(if (TRUE) f else g)(7)
#-- closure-list
f <- list(function(x) x + 1)
f[[1]](4)
#-- missing-unused
f <- function(x) 42
f()
#-- missing-body
f <- function(x) x
f()
#-- missing-nested-body
inner <- function(y) y
outer <- function(x) inner(x)
outer()
#-- unused-argument-lazy
f <- function(x) x
f(1, bad = {cat("never"); 2})
#-- unused-arguments
f <- function(x) x
f(1, a = 2, 3)
#-- exact-before-partial
f <- function(alpha, alpine, beta) c(alpha, alpine, beta)
f(al = 7, alpine = 8, 9)
#-- partial-ambiguous
f <- function(alpha, alpine) 9
f(al = 1)
#-- partial-warning
options(warnPartialMatchArgs = TRUE)
f <- function(alpha) alpha
f(al = 4)
#-- exact-duplicate
f <- function(alpha) alpha
f(alpha = 1, alpha = 2)
#-- partial-duplicate
f <- function(alpha) alpha
f(al = 1, alp = 2)
#-- after-dots-exact
f <- function(a, ..., ending = 0) list(a, list(...), ending)
f(1, en = 4, ending = 6)
#-- after-dots-named
f <- function(..., a) a
f(1, a = 8)
#-- positional-with-named-first
f <- function(x, y, z) c(x, y, z)
f(z = 9, 4, 6)
#-- explicit-empty-default
f <- function(a = 3, b = 4) c(a, b)
f(, 6)
f(a = , b = 8)
#-- missing-default-flag
f <- function(x = 2) c(missing(x), x, missing(x))
f()
f(5)
#-- missing-after-assignment
f <- function(x) { x <- 3; missing(x) }
f()
#-- missing-local-name
f <- function() { x <- 3; missing(x) }
f()
#-- missing-at-top
missing(x)
#-- missing-bad-expression
f <- function(x) missing(x + 1)
f(2)
#-- missing-string
f <- function(x) missing("x")
f()
f(1)
#-- missing-forwarded
f <- function(x) { g <- function(y) missing(y); g(x) }
f()
f(3)
#-- missing-forwarded-default
f <- function(x = 7) { g <- function(y = 8) c(missing(y), y); g(x) }
f()
#-- missing-dots
f <- function(...) c(missing(...), missing(..1), missing(..2))
f()
f(1)
f(, 2)
#-- arguments-lazy
f <- function(x, y) x
f(7, {cat("never"); unknownArgument})
#-- arguments-memoized
f <- function(x) x + x
f({cat("once\n"); 3})
#-- arguments-force-in-order
f <- function(a, b) { b; a }
f(a = {cat("a\n"); 3}, b = {cat("b\n"); 4})
#-- default-lazy
f <- function(a = {cat("never"); badDefault}) 4
f()
#-- default-in-callee
x <- 100
f <- function(a = x) { x <- 9; a }
f()
f(x)
#-- default-looks-forward
f <- function(a = b + 1, b = 8) a
f()
#-- default-cycle
f <- function(a = b, b = a) a
f()
#-- lexical-not-dynamic
x <- 4
f <- function() x
g <- function() { x <- 21; f() }
g()
#-- lexical-delayed-argument
make <- function(x) function() x
x <- 3
f <- make(x)
x <- 9
f()
#-- lexical-counter
make <- function() {
  x <- 0
  function() {x <<- x + 1; x}
}
a <- make(); b <- make()
a(); a(); b(); a()
#-- lexical-shared-frame
make <- function() {
  x <- 0
  list(inc = function() x <<- x + 1, read = function() x)
}
a <- make()
a$inc(); a$read()
#-- assignment-local
x <- 2
f <- function() { x <- 7; x }
f(); x
#-- assignment-global
x <- 2
f <- function() { x <- 7; x <<- 9; x }
f(); x
#-- assignment-creates-global
f <- function() x <<- 13
f(); x
#-- assignment-local-replacement
x <- c(1, 2)
f <- function() { x[1] <- 9; x }
f(); x
#-- loop-local
x <- 20
f <- function() { for (x in 1:3) NULL; x }
f(); x
#-- dots-list
f <- function(a, ...) list(...)
f(1, red = 2, 3, blue = 4)
#-- dots-order
f <- function(...) list(..3, ..1, ..2)
f(1, 2, 3)
#-- dots-empty
f <- function(...) list(...)
f()
#-- dots-lexical
f <- function(...) { g <- function() list(...); g() }
f(a = 2, b = 4)
#-- dots-forward
f <- function(...) { g <- function(a, b) c(a, b); g(...) }
f(b = 4, 1)
#-- dots-memoized
f <- function(...) { ..1; list(...) }
f({cat("once\n"); 3})
#-- dots-missing-position
f <- function(...) ..2
f(1)
#-- dots-outside
..1
#-- dots-function
f <- function(...) ..1(6)
f(function(x) x + 1)
#-- return-early
f <- function(x) { if (x < 0) return(-x); x + 1 }
f(-3); f(9)
#-- return-null
f <- function() return()
f()
#-- return-invisible
f <- function() return(invisible(4))
f(); print(f())
#-- invisible-last
f <- function() invisible(4)
f(); (f())
#-- return-named
f <- function() return(value = 5)
f()
#-- return-promise-frame
id <- function(x) x
f <- function() { id(return(8)); 99 }
f()
#-- factorial
fact <- function(n) if (n < 2) 1 else n * fact(n - 1)
fact(0); fact(7)
#-- fibonacci
fib <- function(n) if (n < 2) n else fib(n - 1) + fib(n - 2)
fib(10)
#-- recall-anonymous
local_f <- function(n) if (n < 2) 1 else n * Recall(n - 1)
f <- local_f
local_f <- 10
f(5)
#-- recall-with-default
f <- function(x = 1) { x <- x + 1; if (x == 2) Recall(x) else x }
f()
#-- recursion-guard
options(expressions = 30)
f <- function() f()
f()
#-- on-exit-normal
f <- function() { on.exit(cat("exit\n")); cat("body\n"); 2 }
f()
#-- on-exit-return
f <- function() { on.exit(cat("exit\n")); return(invisible(5)) }
f()
#-- on-exit-add
f <- function() {
  on.exit(cat("first\n"))
  on.exit(cat("second\n"), add = TRUE)
  on.exit(cat("before\n"), add = TRUE, after = FALSE)
  7
}
f()
#-- on-exit-remove
f <- function() { on.exit(cat("never")); on.exit(); 8 }
f()
#-- on-exit-replace
f <- function() { on.exit(cat("never")); on.exit(cat("last\n")); 8 }
f()
#-- on-exit-explicit-null-add
f <- function() { on.exit(cat("first\n")); on.exit(NULL, add = TRUE); 8 }
f()
#-- on-exit-lazy-env
f <- function() { x <- 1; on.exit(print(x)); x <- 2; invisible(3) }
f()
#-- on-exit-error
f <- function() { on.exit(cat("cleanup\n")); unknownLocal }
f()
#-- lapply-basic
lapply(list(a = 1:2, b = 3:5), function(x) x * 2)
#-- lapply-empty
lapply(integer(0), function(x) unknownCallback)
#-- lapply-forward
lapply(1:3, function(i, scale) i * scale, scale = 10)
#-- lapply-unused-dots
lapply(1:2, function(i, ...) i + 1, unused = unknownExtra)
#-- lapply-shared-dots
lapply(1:3, function(i, extra) i + extra, extra = {cat("once\n"); 10})
#-- sapply-basic
sapply(1:5, function(x) x * x)
#-- sapply-character-names
sapply(c("a", "bb"), function(s) nchar(s))
#-- sapply-no-names
sapply(c("a", "bb"), function(s) nchar(s), USE.NAMES = FALSE)
#-- sapply-unsimplified
sapply(1:2, function(x) x + 1, simplify = FALSE)
#-- sapply-varying-length
sapply(1:3, function(x) 1:x)
#-- sapply-matrix
sapply(1:3, function(x) c(low = x, high = x + 1))
#-- sapply-compound-names
sapply(c(a = 1, b = 2), function(x) c(z = x))
#-- vapply-promotion
vapply(1:3, function(x) x, numeric(1))
#-- vapply-fixed-shape
vapply(c(a = 1, b = 2), function(x) c(x, -x), c(pos = 0, neg = 0))
#-- vapply-wrong-type
vapply(1:2, function(x) x + 1, integer(1))
#-- vapply-wrong-length
vapply(1:2, function(x) 1:3, integer(1))
#-- mapply-recycling
mapply(function(x, y) x + y, 1:4, 1:2)
#-- mapply-fixed-args
mapply(function(x, y, z) x + y * z, y = 1:2, x = 4:5, MoreArgs = list(z = 2))
#-- mapply-recycle-warning
mapply(function(x, y) x + y, 1:3, 1:2)
#-- mapply-empty
mapply(function(x, y) x + y, 1:2, numeric())
#-- map-keeps-list
Map(function(a, b) a + b, 1:2, 3:4)
#-- map-names
Map(function(a, b) paste(a, b), c("a", "b"), 1:4)
#-- do-call-closure
f <- function(x, y = 0) x + y
args <- list(y = 2, x = 4)
do.call(f, args)
#-- do-call-name
f <- function(x, y = 0) x + y
do.call("f", list(4))
#-- do-call-builtin
do.call("paste", list("a", "b", sep = ":"))
#-- do-call-quote-false
x <- 8
do.call(function(x) x + 1, list(quote(x)))
#-- do-call-quote-true
x <- 8
do.call(function(x) x, list(quote(x)), quote = TRUE)
#-- do-call-invisible
do.call(function() invisible(3), list())
#-- do-call-invalid-list
do.call(function(x) x, 1:2)
#-- reduce-left
Reduce(function(a, b) a - b, 1:4)
#-- reduce-right
Reduce(function(a, b) a - b, 1:3, right = TRUE)
#-- reduce-accumulate
Reduce(function(a, b) a + b, 1:3, init = 10, accumulate = TRUE)
#-- reduce-right-accumulate
Reduce(function(a, b) a + b, 1:3, init = 10, right = TRUE, accumulate = TRUE)
#-- reduce-empty
Reduce(function(a, b) a + b, list())
Reduce(function(a, b) a + b, list(), init = 9)
#-- filter-basic
Filter(function(x) x %% 2 == 1, c(a = 1, b = 2, c = 3))
#-- filter-missing
Filter(function(x) if (x == 2) NA else x > 1, 1:4)
#-- apply-columns
apply(matrix(1:6, nrow = 2), 2, function(x) sum(x))
#-- apply-rows
apply(matrix(1:6, nrow = 2), 1, function(x, scale) sum(x) * scale, scale = 10)
#-- apply-dimnames
x <- matrix(1:6, nrow = 2, dimnames = list(c("a", "b"), c("x", "y", "z")))
apply(x, 2, function(x) sum(x))
#-- apply-matrix-result
apply(matrix(1:6, nrow = 2), 2, function(x) c(total = sum(x), min = min(x)))
#-- apply-both-margins
apply(matrix(1:6, nrow = 2), c(2, 1), function(x) x^2)
#-- apply-zero-extent
apply(matrix(numeric(0), 0, 2), 2, function(x) sum(x))
#-- ifelse-lazy
ifelse(c(TRUE, NA, TRUE), 4, unknownBranch)
#-- ifelse-names-and-recycling
ifelse(c(a = TRUE, b = FALSE, c = NA, d = TRUE), 1:2, 0)
#-- dots-parenthesized-function
f <- function(...) (..1)(6)
f(function(x) x + 1)
#-- on-exit-return-replaces-value
f <- function() { on.exit(return(5)); return(3) }
f()
#-- on-exit-error-continues
f <- function() { on.exit(stop("exit")); on.exit(cat("second\n"), add = TRUE); 3 }
f()
#-- on-exit-handler-replaces-error
f <- function() {
  on.exit(cat("first\n"))
  on.exit(stop("second"), add = TRUE)
  on.exit(cat("third\n"), add = TRUE)
  unknownLocal
}
tryCatch(f(), error = function(e) conditionMessage(e))
#-- on-exit-invalid-after
f <- function() { on.exit(cat("A")); on.exit(cat("B"), after = NA); 3 }
f()
#-- sapply-preserves-existing-names
sapply(c(x = 1, y = 2), function(x) x, USE.NAMES = FALSE)
#-- vapply-no-names
vapply(c(x = 1, y = 2), function(x) x, numeric(1), USE.NAMES = FALSE)

# First-hour examples also exercised in the closure corpus.
#-- fh-043-apply
m <- matrix(1:6, nrow = 2)
apply(m, 1, sum)
apply(m, 2, mean)
rowSums(m)
colMeans(m)
#-- fh-054-if-else
x <- 7
if (x > 5) {
  print("big")
} else {
  print("small")
}
#-- fh-055-ifelse
ifelse(c(1, 6, 3) > 2, "yes", "no")
#-- fh-056-for
for (i in 1:3) {
  print(i^2)
}
#-- fh-057-for-accumulate
total <- 0
for (v in c(2, 4, 6)) total <- total + v
total
#-- fh-058-while
i <- 1
while (i < 20) i <- i * 2
i
#-- fh-059-function
square <- function(x) x^2
square(4)
square(1:3)
#-- fh-060-function-defaults
greet <- function(name, greeting = "Hello") paste(greeting, name)
greet("Ann")
greet("Bob", greeting = "Hi")
#-- fh-061-function-return
f <- function(x) {
  if (x < 0) return("negative")
  "non-negative"
}
f(-1)
f(2)
#-- fh-062-sapply-lapply
sapply(1:4, function(i) i * 10)
lapply(1:2, function(i) i + 0.5)
#-- fh-063-vapply-map
vapply(c(1, 4, 9), sqrt, numeric(1))
Map(function(a, b) a + b, 1:2, 3:4)
#-- fh-064-switch
f <- function(x) switch(x, a = "apple", b = "banana", "other")
f("a")
f("z")
#-- fh-065-seq-along
v <- c("x", "y", "z")
for (i in seq_along(v)) cat(i, v[i], "\n")
#-- fh-066-repeat-break
i <- 0
repeat {
  i <- i + 1
  if (i >= 3) break
}
i
#-- fh-067-stop-trycatch
r <- tryCatch(stop("boom"), error = function(e) conditionMessage(e))
r
#-- fh-092-do-call
do.call(sum, list(1, 2, 3))
#-- fh-093-mapply
mapply(rep, 1:3, 3:1)
#-- docs-function-anonymous
(function(x, y) { z <- x^2 + y^2; x + y + z })(0:7, 1)
#-- docs-function-norm
norm <- function(x) sqrt(x %*% x)
norm(1:4)
#-- docs-recall-fibonacci
fib <- function(n) if (n <= 2) 1 else Recall(n - 1) + Recall(n - 2)
fibonacci <- fib
fib <- NULL
fibonacci(10)
#-- recall-empty-actuals
count <- 0
f <- function(x) { count <<- count + 1; if (count < 2) Recall() else x + x }
f({cat("once\n"); 4})
#-- docs-do-call-complex
do.call("complex", list(imaginary = 1:3))
#-- docs-sapply-fivenum
seqs <- sapply(3:6, function(n) seq(n))
sapply(seqs, function(x) fivenum(x))
#-- docs-sapply-array
sapply(1:2, function(x) matrix(x, 2, 2), simplify = "array")
#-- do-call-explicit-environment
f <- function(x) x + 1
do.call("f", list(3), envir = environment())
#-- closure-list-print
f <- function(x) x + 1
list(f = f, x = 3)
#-- print-nested-control
function(x) { if (x) { 1 } else { 2 }; x }
#-- promise-preserves-first-visibility
f <- function(x) x
f(invisible(1))
f(y <- 3)
y
#-- invisible-empty
invisible()
print(invisible())
#-- dots-list-explicitly-empty
f <- function(...) list(...)
f({cat("before\n"); 1}, , 2)
#-- list-direct-explicitly-empty
list({cat("before\n"); 1}, , 2)
#-- superassign-replacement
x <- c(1, 2)
f <- function() { x <- c(3, 4); x[2] <<- 23; x }
f(); x
#-- recursion-through-apply
options(expressions = 30)
f <- function() sapply(1, function(x) f())
f()
#-- trycatch-finally-handler
tryCatch(1, finally = cat("done\n"))
#-- fh-043-apply-only
m <- matrix(1:6, nrow = 2)
apply(m, 1, sum)
apply(m, 2, mean)
#-- do-call-env-callee-and-arg
x <- 8
f <- function(a) a + 1
root <- environment()
g <- function() {
  x <- 20
  f <- function(a) a * 2
  c(do.call("f", list(quote(x))), do.call("f", list(quote(x)), envir = root),
    do.call(f, list(quote(x)), envir = root))
}
g()
#-- do-call-null-arguments
do.call(function() 1, NULL)
#-- apply-scalar-uses-margin-names
apply(matrix(1:4, 2, dimnames = list(NULL, c("a", "b"))), 2, function(x) c(z = sum(x)))
#-- break-through-caller-promise
f <- function(x) { on.exit(cat("exit\n")); x }
i <- 0
repeat { i <- i + 1; if (i == 2) f(break); if (i > 3) break }
i
#-- dots-explicitly-empty-index
f <- function(...) ..1
f(, 2)
