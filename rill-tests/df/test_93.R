#-- weighted-mean-reads-in-aggregate
p <- function(k, v) { cat(k, ""); v }; w <- 1:2; aggregate(1:2, list(c(1, 1)), weighted.mean, na.rm = { w <- 2:1; TRUE }, w = w)$x; aggregate(1:2, list(c(1, 1)), weighted.mean, w = 2:1, foo = stop("read"))$x
aggregate(1:4, list(c(1, 1, 2, 2)), weighted.mean, na.rm = p("na.rm", TRUE), w = p("w", 2:1)); aggregate(1:4, list(c(1, 1, 2, 2)), weighted.mean, 2:1, 3); aggregate(1:4, list(c(1, 1, 2, 2)), weighted.mean)
#-- an-infinite-na-rm-with-a-name
o <- ordered("a"); min(o, na.rm = c(k = Inf)); max(o, na.rm = c(k = Inf)); range(o, na.rm = c(k = Inf)); min(ordered(c("a", NA)), na.rm = c(k = Inf))
#-- range-finite-first-and-a-named-flag
range(finite = FALSE, ordered(c("a", NA)), na.rm = c(k = TRUE))
#-- range-finite-first-of-a-time-difference-and-a-named-flag
range(finite = FALSE, as.difftime(3, units = "hours"), na.rm = c(k = TRUE))
#-- range-finite-first
range(finite = TRUE, ordered(c("a", NA)), na.rm = c(k = TRUE)); range(finite = FALSE, ordered(c("a", NA)), na.rm = TRUE); range(finite = FALSE, c(1, NA), na.rm = c(k = TRUE))
#-- droplevels-except-just-past
d <- data.frame(q = factor(1, levels = 1:2)); levels(droplevels(d, except = 2)$q); levels(droplevels(d, except = c(1, 2))$q); levels(droplevels(d, except = 2.5)$q); droplevels(data.frame(q = 1:2, r = 3:4), except = 3); str(droplevels(d, except = 2))
#-- droplevels-except-infinite-refused
droplevels(data.frame(q = 1:2), except = Inf)
#-- zapsmall-of-a-frame-of-text
tryCatch(zapsmall(data.frame(q = "a")), error = function(e) 123); m <- function(e) tryCatch(e, error = conditionMessage); m(zapsmall(data.frame(q = 1, r = "a"))); m(zapsmall(data.frame(q = factor("a"))))
#-- range-use-names-null
m <- function(e) tryCatch(e, error = conditionMessage); m(range(3:4, recursive = 1, use.names = NULL, use.names = TRUE)); m(range(3:4, use.names = NULL, use.names = TRUE)); m(range(3:4, use.names = TRUE, use.names = TRUE)); m(range(use.names = NULL, 3:4, use.names = TRUE)); m(range(3:4, recursive = 1))
#-- cut-by-a-factor-as-a-count-refused
suppressWarnings(cut(1:3, factor("b", levels = c("a", "b")), labels = FALSE))
#-- cut-reads-dig-lab-for-its-labels
p <- function(k, v) { cat(k, ""); v }; cut(1:3, 2, labels = FALSE, dig.lab = stop("read")); cut(1:3, 2, dig.lab = p("dig.lab", 3)); cut(1:3, 2, labels = NULL, dig.lab = p("dig.lab", 3)); f <- function(x, ...) cut(x, ...); f(1:3, 2, labels = c("low", "high"), dig.lab = stop("read"))
#-- as-vector-of-a-quotient
suppressWarnings(as.vector(ordered("a") / factor("a"))); suppressWarnings(as.vector(matrix(ordered("a") / factor("a")))); suppressWarnings(matrix(ordered(c("a", "b")) / factor(c("a", "b"))))
#-- as-vector-of-a-quotient-between-levels-refused
suppressWarnings(as.vector(ordered(c("a", "b", "c")) / factor(c("c", "b", "a"))))
#-- aggregate-by-a-quotient-refused
suppressWarnings(aggregate(1, list(ordered("a") / factor("b")), sum))
#-- diff-past-the-integers-refused
suppressWarnings(diff(1:4, 50000L, 50000L))
#-- data-of-an-array-of-names
names(data(list = array("iris", 1, dimnames = list("x"))))
#-- data-of-a-negative-number
suppressWarnings(print(data(-1L)))
#-- cut-reads-its-arguments
p <- function(k, v) { cat(k, ""); v }; cut(ordered_result = p("ordered", FALSE), dig.lab = p("dig", 3), right = p("right", TRUE), include.lowest = p("lowest", FALSE), labels = p("labels", NULL), breaks = p("breaks", 2), x = p("x", 1:3)); cut(1:3, p("breaks", 2), p("labels", FALSE), p("lowest", FALSE), p("right", TRUE), p("dig", 3), p("ordered", FALSE)); cut(1:3, p("breaks", 2), p("labels", c("u", "v")), p("lowest", FALSE), p("right", TRUE), p("dig", 3), p("ordered", TRUE))
r <- TRUE; as.integer(cut(1:3, 2, dig.lab = { r <- FALSE; 3 }, right = r)); l <- FALSE; as.integer(cut(1:3, 1:3, dig.lab = { l <- TRUE; 3 }, include.lowest = l)); o <- FALSE; is.ordered(cut(1:3, 1:3, dig.lab = { o <- TRUE; 3 }, ordered_result = o))
#-- cut-errors-before-its-arguments
m <- function(e) tryCatch(e, error = conditionMessage); s <- function() stop("read"); m(cut(1:3, c(1, 1, 2), dig.lab = s())); m(cut(1:3, 2, labels = c("a", "b", "c"), right = s())); m(cut(1:3, 1, right = s())); m(cut("a", s())); m(cut(1:3, 2, labels = FALSE, ordered_result = s())); m(cut(1:3, 2, right = s(), labels = stop("labels"))); m(cut(1:3, 0:3, labels = TRUE)); m(cut(1:3, 2, zz = s())); f <- function(d) cut(1:3, 2, dig.lab = d); m(f()); f <- function(d) cut(1:3, 2, labels = FALSE, dig.lab = d); m(f())
#-- cut-shows-its-value
cut(1:3, 2, dig.lab = invisible(3)); cut(1:3, 2, labels = FALSE, right = invisible(TRUE)); cut(1:3, invisible(2)); f <- function() cut(1:3, 2, dig.lab = invisible(3)); f()
#-- weighted-mean-and-merge-show-their-values
weighted.mean(1:2, na.rm = invisible(FALSE)); weighted.mean(1:2, w = invisible(1:2)); merge(data.frame(a = 1), data.frame(a = 1), sort = invisible(FALSE))
#-- cut-a-missing-count
m <- function(e) tryCatch(e, error = conditionMessage); m(cut(1:3, factor(NA), labels = FALSE)); m(cut(1:3, ordered(NA))); m(cut(1:3, factor(NA, levels = 1:3), right = stop("read")))
#-- cut-reads-in-aggregate
s <- function() stop("read"); aggregate(1:2, list(1:2), cut, breaks = 2, labels = FALSE, dig.lab = s())$x; aggregate(1:2, list(1:2), cut, breaks = 2, labels = FALSE, ordered_result = s(), foo = s()); sapply(list(1:3), cut, breaks = 2, labels = FALSE, dig.lab = s())
p <- function(k, v) { cat(k, ""); v }; aggregate(1:2, list(1:2), cut, dig.lab = p("dig", 3), right = p("right", TRUE), breaks = p("breaks", 2), labels = p("labels", FALSE))
#-- quotient-of-no-elements
s <- suppressWarnings; a <- ordered(character()); b <- factor(character()); u <- factor("a"); q <- s(a / b); typeof(as.vector(q)); typeof(matrix(q)); class(q); q; str(q); typeof(s(b / a)); s(u / a); s(a + b); typeof(s(a * u)); s(ordered(character()) / factor(character())); names(a) <- character(); names(s(a / b)); names(s(b / a))
#-- sum-of-factors-of-no-elements
s <- suppressWarnings; o <- ordered(c("a", "b")); f <- factor("a"); class(s(ordered(character()) + factor(character()))); class(s(factor(character()) * ordered(character()))); s(o[0] + f); s(factor("a") * o[0]); s(f[0] - o); d <- o[0]; class(s(d + f)); class(s(d + f[0]))
#-- sum-of-factors-of-no-elements-refused
f <- function() factor(character()); suppressWarnings(ordered(character()) + f())
#-- zapsmall-of-missing-text
f <- function(...) { d <- data.frame(...); identical(zapsmall(d), d) }; f(q = NA_character_); f(q = character()); f(q = factor(NA)); f(q = ordered(NA)); f(q = NA_character_, w = NaN); f(q = factor(c(NA, NA)), w = c(NA, NA)); zapsmall(c(a = NA_character_)); zapsmall(character()); zapsmall(factor(NA)); zapsmall(list(NA_character_, NaN))
m <- function(e) tryCatch(e, error = conditionMessage); m(zapsmall(data.frame(q = NA_character_, w = 1))); m(zapsmall(data.frame(q = c(NA, "a")))); m(zapsmall(data.frame(q = NA_character_, w = Inf))); m(zapsmall("a")); m(zapsmall(list(NA_character_, 1)))
#-- weighted-mean-errors-in-aggregate
m <- function(e) tryCatch(e, error = conditionMessage); p <- function(k, v) { cat(k, ""); v }; g <- list(c(1, 1)); m(aggregate(1:2, g, weighted.mean, w = 1, na.rm = stop("read"))); m(aggregate(1:2, g, weighted.mean, w = 1:2, na.rm = stop("read"))); m(aggregate(1:2, g, weighted.mean, na.rm = p("na.rm", TRUE), w = p("w", NULL)))
#-- weighted-omitted-passed-on-in-aggregate
f <- function(w) aggregate(1:2, list(c(1, 1)), weighted.mean, w = w)$x; f(); f(c(1, 3)); h <- function(w) f(w); h(); f <- function(w) aggregate(1:2, list(c(1, 1)), weighted.mean, w)$x; f(); f <- function(w, n) aggregate(1:2, list(c(1, 1)), weighted.mean, w = w, na.rm = n)$x; f(n = TRUE); tryCatch(f(), error = conditionMessage)
#-- argument-X-for-fun
m <- function(e) tryCatch(e, error = conditionMessage); g <- list(c(1, 1)); m(aggregate(1:2, g, weighted.mean, X = stop("bad"))$x); m(aggregate(1:2, g, sum, X = 1)); m(aggregate(data.frame(y = 1:2), g, mean, X = 1)); m(aggregate(y ~ g, data.frame(y = 1:2, g = 1), sum, X = 1)); m(aggregate(1:2, list(1), sum, X = 1)); m(aggregate(1:2, g, sum, X = 1, drop = stop("drop"))); m(aggregate(1:2, g, sum, X = 1, simplify = stop("simplify"))); m(aggregate(1:2, g, weighted.mean, Xy = stop("bad"))$x)
#-- argument-X-for-fun-uncaught
aggregate(1:2, list(c(1, 1)), sum, X = 1)
#-- range-finite-first-of-a-factor
m <- function(e) tryCatch(e, error = conditionMessage); m(range(finite = FALSE, factor("a"), na.rm = c(k = TRUE))); m(range(finite = FALSE, na.rm = c(k = TRUE), factor("a"), factor("b"))); m(range(finite = NULL, factor("a"), na.rm = c(k = TRUE))); m(range(finite = NA, ordered("a"), na.rm = c(k = TRUE)))
#-- range-finite-first-and-empty-names
e <- structure(TRUE, names = ""); o <- ordered(c("a", NA)); h <- as.difftime(c(3, NA), units = "hours"); range(finite = FALSE, o, na.rm = e); range(finite = FALSE, h, na.rm = e); range(finite = 0, h, na.rm = structure(TRUE, names = NA)); range(finite = "FALSE", o, na.rm = e); f <- function(...) range(...); f(finite = FALSE, o, na.rm = e)
#-- range-finite-first-and-flags-among-the-values
o <- ordered(c("a", "b")); h <- as.difftime(3:4, units = "hours"); range(finite = FALSE, o, na.rm = c(k = TRUE)); range(finite = FALSE, o, na.rm = c(k = NA)); range(finite = FALSE, o, na.rm = structure(c(TRUE, FALSE), names = c("", ""))); range(finite = FALSE, o, na.rm = NULL); range(finite = "FALSE", ordered(c("a", NA)), na.rm = c(k = TRUE)); range(finite = FALSE, h, na.rm = c(k = TRUE)); range(finite = FALSE, h, na.rm = NULL); range(finite = FALSE, h, na.rm = c(TRUE, FALSE)); range(o, na.rm = c(k = -Inf)); max(o, na.rm = c(k = -Inf))
#-- droplevels-except-repeated
d <- data.frame(q = factor(1, levels = 1:2)); levels(droplevels(d, except = c(2, 2))$q); levels(droplevels(d, except = c(1, 2, 2))$q)
#-- data-list-array
print(data(list = matrix("iris", dimnames = list("a", "b")))); exists("iris", inherits = FALSE); names(data(list = matrix(c("iris", "cars"), 1, dimnames = list("a", c("x", "y"))))); data(list = array(c("iris", "cars"), 2, dimnames = list(c("x", "y")))) -> r; r; names(data(mtcars, list = array("iris", 1, dimnames = list("x")))); names(data(list = array("iris", 1)))
#-- data-of-a-whole-number
w <- function(e) print(suppressWarnings(e)); w(data((-1L))); w(data((1L))); w(data(c(1L, 2L))); w(data(1:2)); w(data(-(1L))); w(data(f(g(1L)))); w(data(x[1L])); w(data((NA_integer_))); w(data(f(a = 2L))); w(data(f("a", 1L + 2))); w(data((123456L))); w(data((1e5))); w(data(-1)); w(data((-1.5)))
#-- data-of-a-hundred-thousand-refused
suppressWarnings(print(data((100000L))))
