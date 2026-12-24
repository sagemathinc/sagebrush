#-- weighted-mean-reads-in-aggregate
p <- function(k, v) { cat(k, ""); v }; w <- 1:2; aggregate(1:2, list(c(1, 1)), weighted.mean, na.rm = { w <- 2:1; TRUE }, w = w)$x; aggregate(1:2, list(c(1, 1)), weighted.mean, w = 2:1, foo = stop("read"))$x
aggregate(1:4, list(c(1, 1, 2, 2)), weighted.mean, na.rm = p("na.rm", TRUE), w = p("w", 2:1)); aggregate(1:4, list(c(1, 1, 2, 2)), weighted.mean, 2:1, 3); aggregate(1:4, list(c(1, 1, 2, 2)), weighted.mean)
#-- an-infinite-na-rm-with-a-name
o <- ordered("a"); min(o, na.rm = c(k = Inf)); max(o, na.rm = c(k = Inf)); range(o, na.rm = c(k = Inf)); min(ordered(c("a", NA)), na.rm = c(k = Inf))
#-- range-finite-first-and-a-named-flag-refused
range(finite = FALSE, ordered(c("a", NA)), na.rm = c(k = TRUE))
#-- range-finite-first-of-a-time-difference-and-a-named-flag-refused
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
#-- data-of-an-array-of-names-refused
names(data(list = array("iris", 1, dimnames = list("x"))))
#-- data-of-a-negative-number-refused
suppressWarnings(print(data(-1L)))
