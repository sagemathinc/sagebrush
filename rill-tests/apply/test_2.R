# Rill corpus: wrong answers once given silently: a factor's shortened levels line, apply()'s simplification, the labels
# of Reduce()'s and do.call()'s calls, and print()'s right and quote.
#-- levels-shortened
factor(1:26); factor(1:17); factor(1:23); factor(1:24); factor(month.name); factor(state.name)[1:3]
#-- levels-shortened-ordered
factor(month.abb, levels = month.abb, ordered = TRUE); factor(1:12, ordered = TRUE); factor(1:15, ordered = TRUE)
#-- levels-shortened-widths
f <- factor(1:26)
options(width = 60); f; options(width = 40); f; options(width = 20); f; options(width = 120); f
#-- levels-shortened-last-left-out
options(width = 20)
factor(1:3, ordered = TRUE); factor(c("a long level", "b")); factor("one level wider than the line")
#-- levels-shortened-width-argument
print(factor(1:30), width = 40); print(factor(letters, ordered = TRUE), width = 120)
#-- levels-shortened-escapes
options(width = 40); x <- c("a\nb", "q\"x", "\u4e2d\u6587", "\u00e9", "dddd", "eeeeee", "fffff", "g"); factor(x, levels = x)
#-- levels-shortened-empty-named-matrix
factor(character(0), levels = 1:60); setNames(factor(letters), LETTERS); options(width = 30); outer(1, 1:12, "factor")
#-- apply-list-results
apply(matrix(1:2, 2), 1, function(r) list(s = sum(r)))
#-- apply-list-results-named
m <- matrix(1:4, 2, dimnames = list(c("x", "y"), NULL))
apply(m, 1, function(r) list(a = r[1], b = "q")); apply(m, 2, function(r) list(sum(r))); sapply(1:2, function(i) list(s = i))
#-- apply-list-results-mixed
m <- matrix(1:4, 2)
apply(m, 1, function(r) if (r[1] == 1) list(1) else 5); apply(m, 1, function(r) if (r[1] == 1) 5 else list(s = 1))
apply(m, 1, function(r) if (r[1] == 1) list() else NULL)
#-- apply-list-results-both-margins
x <- apply(matrix(1:4, 2), 1:2, function(e) list(s = e)); dim(x); length(x)
#-- apply-null-results
apply(matrix(1:2, 2), 1, function(r) NULL); apply(matrix(1:4, 2), 1:2, function(e) NULL)
apply(matrix(1:4, 2), 1, function(r) cat(r, "\n"))
#-- apply-empty-results
m <- matrix(1:4, 2, dimnames = list(c("x", "y"), NULL))
apply(m, 1, function(r) which(r > 9)); apply(m, 1, function(r) character(0))
apply(m, 1, function(r) if (r[1] == 1) NULL else numeric(0)); apply(m, 1, function(r) if (r[1] == 1) NULL else list())
#-- reduce-bind-labels
Reduce(rbind, list(1:2, 3:4)); Reduce(cbind, list(1:2, 3:4, 5:6)); Reduce(rbind, 1:3)
#-- reduce-bind-labels-accumulate
Reduce(rbind, list(1:2, 3:4, 5:6), accumulate = TRUE); Reduce(cbind, list(1:2, 3:4), accumulate = TRUE, right = TRUE)
#-- reduce-bind-labels-right-init
Reduce(rbind, list(1:2, 3:4), right = TRUE); Reduce(rbind, list(1:2, 3:4), 9:10); Reduce(rbind, list(1:2, 3:4), NULL)
Reduce(cbind, list(1:2, 3:4), 9:10, right = TRUE)
#-- reduce-bind-labels-own-names
Reduce(rbind, list(c(x = 1, y = 2), c(x = 3, y = 4))); Reduce(rbind, list(matrix(1:4, 2), 5:6))
Reduce(function(a, b) rbind(a, b), list(1:2, 3:4, 5:6)); Reduce(function(...) rbind(...), list(1:2, 3:4))
#-- reduce-table-labels
Reduce(table, list(1:2, 2:3))
#-- forwarded-dots-labels
f <- function(...) cbind(...); g <- function(...) f(...); a <- 1; g(a, 2, a + 1, b = 3)
h <- function(...) table(...); u <- c("x", "y", "y"); h(u); h(u, a = c(1, 2, 2))
#-- do-call-lapply-bind-labels
do.call(rbind, list(1:2, b = 3:4)); lapply(list(1:2), rbind, 9:10); Map(cbind, list(1:2), list(3:4))
#-- reduce-call-warning
Reduce(rbind, list(1:2, 1:3))
#-- error-reduce-call
Reduce(function(a, b) stop("x"), 1:3)
#-- error-reduce-call-right
h <- function() Reduce(function(a, b) stop("x"), 1:3, right = TRUE); h()
#-- do-call-data-frame-names
do.call(data.frame, list(1:2, 3:4)); do.call("data.frame", list(x = 1:2, c(2.5, 3), c("a", "b"), 1:2))
#-- do-call-data-frame-names-values
n <- function(...) names(do.call(data.frame, list(..., check.names = FALSE)))
n(c(TRUE, NA), c(3L, 5L), 2:1, c(NA_real_, NA), c("a\"b", NA), 1e5, -1L, NA, "x", c(0.1, 1/3))
n(c(a = 1.5, b = 2)); n(letters); n((1:200)^2); n(integer(0)); n(numeric(0))
n(c(aaaaaaaaaaaaaaaaaaaa = 1, bbbbbbbbbbbbbbbbbbbbbb = 2, cccccccccc = 3))
#-- apply-family-data-frame-names
names(lapply(1:2, data.frame, 5)[[1]]); names(Map(data.frame, 1:2, 3:4)[[2]]); names(Reduce(data.frame, list(1:2, 3:4)))
names(mapply(data.frame, 1:2, 3:4, MoreArgs = list(5, 1:2), SIMPLIFY = FALSE)[[2]])
names(apply(matrix(1:4, 2), 1, data.frame, simplify = FALSE)[[1]])
#-- forwarded-dots-data-frame-names
f <- function(...) data.frame(...); a <- 1:2; f(a, b = 3, a * 2, c("x", "y")); do.call(f, list(1:2, 3:4))
#-- print-right-data-frame
print(data.frame(n = c("a", "bbb")), right = FALSE)
d <- data.frame(n = c("a", "bbb"), x = c(1.5, 22), longname = c("q", NA), f = factor(c("u", NA)), l = c(TRUE, NA), s = c(NA, 1.5))
print(d, right = FALSE); print(d, right = TRUE); print(d, right = 0, digits = 1)
#-- print-right-data-frame-wide-empty
print(head(iris, 3), right = FALSE); print(iris[0, ], right = FALSE); print(data.frame(), right = FALSE)
options(width = 30); print(head(iris, 2), right = FALSE)
#-- print-right-data-frame-escapes
print(data.frame(e = c("\u00e9\u4e2d", "a\nb"), row.names = c("r1", "long row")), right = FALSE)
#-- print-right-matrix
print(matrix(c("a", "bb"), 2), right = TRUE); print(matrix(c("abcdefgh", NA), 1), right = TRUE)
print(matrix(c("a", "bb", NA, "d"), 2, dimnames = list(c("r", "row2"), c("A", "columnB"))), right = TRUE)
print(matrix(c("a", "bbb"), 2, dimnames = list(R = c("r", "s"), C = "x")), right = TRUE)
#-- print-right-matrix-wraps
print(matrix(rep(c("abcdefgh", "z"), 14), 2), right = TRUE); print(matrix(1:4, 2), right = TRUE)
#-- print-right-vector
print(c("a", "bbb"), right = TRUE); print(month.name, right = TRUE); print(c(x = "a", y = NA), right = TRUE)
#-- print-quote-data-frame
print(data.frame(n = c("a", "bbb")), quote = TRUE)
d <- data.frame(n = c("a", "bbb"), x = c(1.5, 22), longname = c("q", NA), f = factor(c("u", NA)), l = c(TRUE, NA), s = c(NA, 1.5))
print(d, quote = TRUE); print(d, quote = TRUE, right = FALSE); print(d, quote = FALSE); print(d, quote = 1, digits = 1)
#-- print-quote-data-frame-escapes
print(data.frame(e = c("a\nb", "q\"x", ""), f = factor(c("u\"v", "\u00e9", NA)), i = c(1L, NA, -30L)), quote = TRUE)
#-- print-quote-data-frame-wide-empty
options(width = 40); print(head(iris, 2), quote = TRUE); print(iris[0, 1:2], quote = TRUE)
#-- print-data-frame-abbreviated-arguments
d <- data.frame(n = c("a", "bbb"), x = c(1.23456, 22))
print(d, qu = TRUE); print(d, q = NA); print(d, dig = 3); print(d, 3); print(d, digits = 3, quo = TRUE, right = FALSE)
f <- function(...) print(...); f(d, dig = 3); invisible(lapply(list(d), print, qu = TRUE)); print(c(1.23456, 2), dig = 3)
#-- print-right-changes-nothing
print(table(c("a", "b", "b")), right = TRUE); print(table(a = c("aa", "bbbbb"), b = c("ccccccc", "d")), right = TRUE)
print(prop.table(table(c("a", "b"), c("x", "y"))), right = TRUE); print(summary(c(1, 2, 3)), right = TRUE); print(summary("a"), right = TRUE)
print(quote(a + b), right = TRUE); print(globalenv(), right = TRUE); print(NULL, right = TRUE); print(list(a = 1, b = 2), right = TRUE)
print(I(1:3), right = TRUE); print(as.Date("2020-01-03") - as.Date("2020-01-01"), right = TRUE); print(julian(as.Date("2020-01-01")), right = TRUE)
print(table(c("a long name", "b")), right = FALSE); print(table(character(0)), quote = TRUE)
#-- print-right-quote-lm
print(lm(mpg ~ wt, mtcars), quote = TRUE); print(lm(mpg ~ wt, mtcars), right = TRUE); print(summary(lm(mpg ~ wt, mtcars)), right = TRUE)
#-- print-right-list-strings
print(list("a", c("a", "bbb"), list(z = c("q", "longer"), m = matrix(c("a", "bb"), 2)), c(a = "x", bb = NA), 1:3), right = TRUE)
#-- print-right-factor
print(factor(1:3), right = TRUE); print(factor(c("a", "bbb", NA)), right = TRUE); print(setNames(factor(c("a", "bbb")), c("x", "yyyyy")), right = TRUE)
#-- filter-labels
Filter(function(...) all(rbind(...) > 1), 1:3); Filter(cbind, 0:2)
Filter(function(...) { print(rbind(...)); print(names(data.frame(...))); print(table(...)); TRUE }, 1:2)
#-- eapply-labels
e <- new.env(); assign("a", 1:2, e)
eapply(e, rbind); eapply(e, cbind, 3:4); names(eapply(e, data.frame, 5)[[1]])
#-- curve-labels
r <- curve(cbind, 0, 1, n = 2); r; r <- curve(function(...) { print(names(data.frame(...))); c(...) }, 0, 1, n = 2)
#-- data-frame-backtick-names
`my var` <- 1:2; f <- function(...) data.frame(...)
f(`my var`); data.frame(`my var`); f(`my var`, check.names = FALSE); data.frame(`my var`, `my var` + 1, check.names = FALSE)
do.call(data.frame, list(quote(`my var`)))
#-- error-reduce-bind-frames
Reduce(rbind, list(matrix(1:4, 2), matrix(1:6, 2)))
#-- error-forwarded-bind-frames
f <- function(...) cbind(...); f(matrix(1:4, 2), matrix(1:6, 3))
#-- list-tag-backtick
l <- list(1, list(2)); names(l) <- c("a`b", "`q`"); l; l <- list(k = l, `c\\d e` = 3); l
#-- not-of-arrays
x <- array(1:3, 3, list(c("a", "b", "c"))); !(x > 1); !matrix(c(0, 2), 1, dimnames = list("r", c("a", "b"))); !array(0:1, 2)
#-- not-of-a-numeric-array-with-dimnames
!array(c(0, 2.5), 2, list(c("a", "b")))
#-- with-as-a-callback
l <- list(a = data.frame(v = 1:2), b = data.frame(v = 3:5)); sapply(l, with, 7); do.call(with, list(l$a, quote(v)))
#-- with-as-a-callback-of-an-expression
l <- list(a = data.frame(v = 1:2), b = data.frame(v = 3:5)); sapply(l, with, sum(v))
#-- transform-as-a-callback
l <- list(a = data.frame(v = 1:2), b = data.frame(v = 3:4)); Map(transform, l, w = 5:6)[[2]]$w
#-- transform-as-a-callback-of-an-expression
l <- list(a = data.frame(v = 1:2), b = data.frame(v = 3:4)); lapply(l, transform, w = v * 2)[[2]]$w
#-- with-callback-1
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
sapply(list(d, e), with, sum(v)); v <- 100; sapply(list(d, data.frame(w=3:4)), with, sum(v)); vapply(list(d, e), with, 0, sum(v))
#-- with-callback-2
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
r <- lapply(list(d, e), with, v * 2); r; k <- 0; sapply(list(d, e), with, {k <<- k + 1; sum(v) + k}); k; sapply(list(d, e), with, expr = max(v))
#-- with-callback-3
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
r <- lapply(list(d, e), transform, z = v * 2, w = 1); r[[1]]; r[[2]]; lapply(list(d), transform, z = 1:2)[[1]]
#-- with-callback-4
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
sapply(list(d, e), with, sum(as.integer("a"), v))
#-- with-callback-5
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
sapply(list(d, e), with, 5); sapply(list(d,e), with, v[1])
#-- with-callback-6
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
Map(with, list(d, e), 3); mapply(with, list(d, e), 3:4)
#-- with-callback-7
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
x <- 5; sapply(list(d), with, sum(v) + x)
#-- with-callback-8
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
sapply(list(list(a=1,b=2), list(a=3,b=4)), with, a + b); sapply(list(list(x=1), list(x=3)), with, x)
#-- with-callback-9
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
sapply(c(1,2), function(i) i); do.call(with, list(d, quote(sum(v))))
#-- with-callback-10
d <- data.frame(v=1:2); e <- data.frame(v=3:4)
lapply(list(d), transform, v = v + 1, v2 = v)[[1]]
#-- review-1
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
do.call(table, list(1:2, deparse.level=2), quote=TRUE); do.call(table, list(1L, deparse.level=2), quote=TRUE)
#-- review-2
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
names(do.call(data.frame, list(100000:100001))); options(scipen=-10); names(do.call(data.frame, list(1:2))); names(do.call(data.frame, list(c(1,3))))
#-- review-3
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
names(do.call(data.frame, list(99999:100001))); names(do.call(data.frame, list(-1:1))); names(do.call(data.frame, list(1000000:999999))); names(do.call(data.frame, list(c(100000L,100002L))))
#-- review-4
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
f <- factor(1:5); print(f, width=9); print(f, width=1); print(f, width=30); print(f, width=10); print(f, width=0); print(f, width=-5)
#-- review-5
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
Reduce(data.frame, list(1:2, 1:3))
#-- review-6
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
Reduce(table, list(1:2, 1:3))
#-- review-7
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
Reduce(sum, list(1, "a"))
#-- review-8
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
lapply(list(1:2), table, 1:3)
#-- review-9
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
g <- function() Reduce(data.frame, list(1:2, 1:3)); g()
#-- review-10
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
Reduce(function(a, b) data.frame(a, b), list(1:2, 1:3))
#-- review-11
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
sapply(list(1:2), data.frame, 1:3)
#-- review-14
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
sapply(list(d, data.frame(v=3:4)), with, sum(v))
#-- review-15
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
v <- 100; sapply(list(d, data.frame(w=3:4)), with, sum(v))
#-- review-16
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
t2 <- table(x=c(1,2),yyyy=c(1,1)); print(t2, right=FALSE); print(t2, right=TRUE); print(table(c(100,2,3),c("a","bbbbbb","a")), right=FALSE)
#-- review-17
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
print(array(c("a","bbb"), 2), right=TRUE); print(array(c("a","bbb"), 2, list(c("x","y"))), right=TRUE); print(I(c("a","bbb")), right=TRUE); print(I(c("a","bbb"))); print(I(c(x="a",y="bbb")), right=TRUE)
#-- review-18
show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n")); d <- data.frame(v=1:2)
print(table(c("a","b","b")), right=FALSE); print(table(c("a","b","b")), right=TRUE)
#-- with-callback-of-the-callers-name
i <- 5; sapply(list(data.frame(v = 1:2)), with, sum(v) + i)
#-- error-frames-of-closures-in-r
f <- function() data.frame(1:2, 1:3); f()
#-- error-frames-of-closures-in-r-2
f <- function(g) g(1:3, labels = 1:2); f(factor)
#-- error-frames-of-closures-in-r-3
lapply(list(1:2), matrix, nrow = -1)
#-- not-of-a-numeric-array
x <- !array(c(0, 2.5, NA), 3, list(c("a", "b", "c"))); x; dim(x); names(x); length(x); sum(x, na.rm = TRUE); x & TRUE; !x; as.vector(x); paste(x); x == FALSE; ifelse(x, 1, 2)
!array(0:1, 2, list(NULL)); !array(integer(), 0, list(character())); dim(!array(0:1, 2, list(NULL))); !array(c(0i, 1), 2, list(c("a", "b"))); !matrix(0:3, 2, dimnames = list(c("a", "b"), NULL))
#-- not-of-a-numeric-array-times-two
y <- !array(c(0L, 3L), 2, list(c("p", "q"))); y * 2
#-- apply-of-two-margins-with-empty-results
apply(matrix(1:4, 2), 1:2, function(v) v[v > 5]); apply(matrix(1:4, 2), 1:2, function(v) NULL)
#-- apply-error-header
apply(matrix(1:4, 2), 1, function(r) stop("z"))
#-- apply-error-header-in-a-function
g <- function() apply(matrix(1:4, 2), 1:2, function(r) stop("z")); g()
#-- apply-error-header-alias
a <- apply; g <- function() a(matrix(1:4, 2), 1, function(r) stop("z")); g()
#-- apply-error-header-do-call
do.call("apply", list(matrix(1:4, 2), 1, function(r) stop("z")))
#-- apply-error-builtin
g <- function() apply(matrix(1:4, 2), 2, function(r) log("a")); g()
#-- apply-error-primitive-callback
apply(matrix(1:4, 2), 1, sum, "a")
#-- apply-error-missing-argument
apply(matrix(1:4, 2), 1, function(r, k) r + k)
#-- apply-error-nested
lapply(1:2, function(i) apply(matrix(1:4, 2), 1, function(r) stop("z")))
#-- apply-error-own-argument
g <- function() apply(1:3, 1, sum); g()
#-- apply-warning-header
g <- function() apply(matrix(1:4, 2), 1, function(r) { warning("z"); r }); g()
#-- apply-data-frame-names
x <- apply(matrix(1:4, 2), 1, data.frame); names(x[[1]])
#-- apply-data-frame-error
apply(matrix(1:4, 2), 1, data.frame, 1:3)
#-- with-callback-inside-with
cutoff <- 5; batch <- list(cutoff = 8, d = data.frame(x = 1:10), samples = list(data.frame(x = 1:10, cutoff = 5), data.frame(x = 1:10)))
with(batch, sapply(samples, with, sum(x > cutoff)))
#-- with-callback-inside-with-vapply
cutoff <- 5; batch <- list(cutoff = 8, d = data.frame(x = 1:10), samples = list(data.frame(x = 1:10, cutoff = 5), data.frame(x = 1:10)))
with(batch, vapply(samples, with, 0, sum(x > cutoff)))
#-- transform-callback-inside-with
cutoff <- 5; batch <- list(cutoff = 8, d = data.frame(x = 1:10), samples = list(data.frame(x = 1:10, cutoff = 5), data.frame(x = 1:10)))
with(batch, lapply(samples, transform, above = x > cutoff))[[2]]$above
#-- with-inside-with-keeps-the-outer-data
cutoff <- 5; batch <- list(cutoff = 8, d = data.frame(x = 1:10), samples = list(data.frame(x = 1:10, cutoff = 5), data.frame(x = 1:10)))
with(batch, with(d, sum(x > cutoff))); with(batch, do.call(with, list(d, quote(sum(x > cutoff)))))
#-- with-callback-restores-the-outer-data
cutoff <- 5; batch <- list(cutoff = 8, d = data.frame(x = 1:10), samples = list(data.frame(x = 1:10, cutoff = 5), data.frame(x = 1:10)))
with(batch, sapply(samples, with, sum(x > cutoff)) + cutoff); r <- with(batch, lapply(samples, transform, x = x + cutoff, y = cutoff)); r[[2]]; cutoff
#-- with-callback-inside-with-twice
cutoff <- 5; batch <- list(cutoff = 8, d = data.frame(x = 1:10), samples = list(data.frame(x = 1:10, cutoff = 5), data.frame(x = 1:10)))
with(batch, sapply(samples, with, sapply(list(data.frame(q = 1), data.frame(q = 2)), with, q + cutoff)))
#-- with-callback-inside-subset
l <- list(data.frame(v = 1:2), data.frame(w = 1)); v <- 10; subset(data.frame(v = c(5, 200)), v > sum(sapply(l, with, sum(v))))
#-- print-table-left
print(table(x = rep(1:2, 10), y = rep(1:2, 10)), right = FALSE)
print(table(x = rep(1:3, c(100, 10, 1)), yy = rep(c("a", "b", "cccccc"), c(100, 10, 1))), right = FALSE)
#-- print-array-right-empty-dimnames
print(array(c("a", "long"), 2, list(NULL)), right = TRUE)
