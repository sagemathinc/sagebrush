# Rill corpus: the order in which functions written in R evaluate their arguments, however the call is written.
# Recorded on R 4.5.3.
#-- order-append
N <- function(n, v) { cat(n, ""); v }
append(x = N("x", c(1, 2)), values = N("values", 3), after = N("after", 1))
append(after = N("after", 1), values = N("values", 3), x = N("x", c(1, 2)))
append(values = N("values", 3), N("x", c(1, 2)))
#-- order-append-error
N <- function(n, v) { cat(n, ""); v }
tryCatch(append(N("x", 1), stop("values"), stop("after")), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-sweep
N <- function(n, v) { cat(n, ""); v }
sweep(x = N("x", matrix(1:4, 2)), MARGIN = N("MARGIN", 1), STATS = N("STATS", 1:2), FUN = N("FUN", "+"), check.margin = N("check.margin", FALSE))
sweep(STATS = N("STATS", 1:2), MARGIN = N("MARGIN", 1), x = N("x", matrix(1:4, 2)))
#-- order-sweep-error
N <- function(n, v) { cat(n, ""); v }
tryCatch(sweep(N("x", matrix(1:4, 2)), 1, stop("stats"), stop("fun")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(sweep(N("x", matrix(1:4, 2)), 1, stop("stats"), "+", stop("check")), error = function(e) cat(conditionMessage(e), "\n"))
#-- order-aperm
N <- function(n, v) { cat(n, ""); v }
aperm(perm = N("perm", 2:1), a = N("a", matrix(1:4, 2)))
#-- order-scale-diag
N <- function(n, v) { cat(n, ""); v }
x <- scale(scale = N("s", FALSE), x = N("x", matrix(1:4, 2)), center = N("c", FALSE))
x <- diag(ncol = N("ncol", 2), nrow = N("nrow", 2), x = N("x", 1))
#-- order-vectors
N <- function(n, v) { cat(n, ""); v }
x <- rep_len(length.out = N("l", 2), x = N("x", 1))
x <- diff(lag = N("l", 1), x = N("x", 1:3))
x <- tabulate(nbins = N("n", 3), bin = N("b", 1:3))
x <- duplicated(fromLast = N("f", TRUE), x = N("x", 1:2))
x <- match(nomatch = N("n", 0L), table = N("t", 1:2), x = N("x", 1))
cat("\n")
#-- order-text
N <- function(n, v) { cat(n, ""); v }
x <- substr(stop = N("p", 1), start = N("s", 1), x = N("x", "ab"))
x <- substring(last = N("l", 1), first = N("f", 1), text = N("t", "ab"))
x <- paste(sep = N("sep", ""), N("a", 1), collapse = N("collapse", ""))
x <- startsWith(prefix = N("p", "a"), x = N("x", "a"))
cat("\n")
#-- order-statistics
N <- function(n, v) { cat(n, ""); v }
x <- mean(trim = N("trim", 0.1), na.rm = N("na.rm", TRUE), x = N("x", 1:2))
x <- median(na.rm = N("na.rm", TRUE), x = N("x", 1:2))
x <- quantile(names = N("names", TRUE), na.rm = N("na.rm", FALSE), probs = N("probs", 0.5), type = N("type", 7), x = N("x", 1:3))
x <- var(y = N("y", 1:2), na.rm = N("na.rm", FALSE), x = N("x", 1:2))
x <- dnorm(log = N("log", TRUE), sd = N("sd", 1), mean = N("mean", 0), x = N("x", 1))
x <- pbinom(lower.tail = N("lower", FALSE), prob = N("prob", 0.5), size = N("size", 2), q = N("q", 1))
x <- choose(k = N("k", 2), n = N("n", 4))
cat("\n")
#-- order-factor-cut-merge
N <- function(n, v) { cat(n, ""); v }
x <- factor(levels = N("levels", 1:2), labels = N("labels", c("a", "b")), exclude = N("exclude", NA), ordered = N("ordered", TRUE), x = N("x", 1:2))
x <- cut(ordered_result = N("ordered", TRUE), include.lowest = N("lowest", TRUE), right = N("right", FALSE), labels = N("labels", c("a", "b")), breaks = N("breaks", c(0, 2, 4)), x = N("x", 1:3))
x <- merge(sort = N("sort", TRUE), all = N("all", TRUE), by = N("by", "a"), y = N("y", data.frame(a = 1)), x = N("x", data.frame(a = 1)))
x <- as.Date(format = N("format", "%Y-%m-%d"), x = N("x", "2020-01-02"))
cat("\n")
#-- order-unique
N <- function(n, v) { cat(n, ""); v }
x <- unique(incomparables = N("i", FALSE), x = N("x", 1:2))
x <- duplicated(fromLast = N("f", TRUE), incomparables = N("i", FALSE), x = N("x", 1:2))
x <- diff(differences = N("d", 2), lag = N("l", 1), x = N("x", 1:4))
cat("\n")
#-- order-var-use
N <- function(n, v) { cat(n, ""); v }
var(y = N("y", 1:3), na.rm = N("na.rm", FALSE), x = N("x", 1:3), use = N("use", "everything"))
var(1:3, na.rm = stop("a"), use = "everything")
var(c(1, NA, 3), na.rm = stop("a"), use = "complete.obs")
tryCatch(var(stop("x"), use = stop("u")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(var(stop("x"), na.rm = stop("n")), error = function(e) cat(conditionMessage(e), "\n"))
