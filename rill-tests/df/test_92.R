#-- the-order-of-the-summaries-arguments
p <- function(k, v) { cat(k, ""); v }; x <- c(1, 2, 4, 8)
quantile(x, probs = p("probs", .5), na.rm = p("na.rm", TRUE), names = p("names", FALSE), type = p("type", 7)); quantile(p("x", x), names = p("names", TRUE), digits = p("digits", 7), probs = p("probs", .5), type = p("type", 6))
mean(x, trim = p("trim", 0), na.rm = p("na.rm", TRUE)); mean(trim = p("trim", .25), p("x", x)); median(na.rm = p("na.rm", TRUE), p("x", x)); quantile(type = p("type", 7), probs = p("probs", .5), x = p("x", x))
#-- the-summaries-never-read-their-dots
x <- c(1, 2, 4, 8); mean(x, foo = stop("read")); median(x, na.rm = TRUE, foo = stop("read")); quantile(x, foo = stop("read")); mean(x, foo = nosuch); quantile(x, .5, foo = 1); do.call(mean, list(x, trim = 0.25, foo = 1))
#-- the-order-through-the-apply-family
p <- function(k, v) { cat(k, ""); v }; x <- c(1, 2, 4, 8); g <- c(1, 1, 2, 2)
sapply(list(x), quantile, probs = p("probs", .5), type = p("type", 7), na.rm = p("na.rm", FALSE)); vapply(list(x), mean, 1, trim = p("trim", 0), na.rm = p("na.rm", TRUE), foo = stop("read")); tapply(x, g, mean, trim = p("trim", 0), na.rm = p("na.rm", TRUE), foo = stop("read")); apply(matrix(x, 2), 1, mean, trim = p("trim", 0), na.rm = p("na.rm", TRUE), foo = stop("read"))
f <- function(x, ...) quantile(x, ...); f(x, probs = p("probs", .5), type = p("type", 7), na.rm = p("na.rm", FALSE), foo = stop("read"))
#-- the-order-in-aggregate
p <- function(k, v) { cat(k, ""); v }; x <- c(1, 2, 4, 8); g <- list(c(1, 1, 2, 2))
aggregate(x, g, mean, trim = p("trim", 0), na.rm = p("na.rm", TRUE)); aggregate(x, g, quantile, probs = p("probs", .5), na.rm = p("na.rm", TRUE), names = p("names", FALSE), type = p("type", 7)); aggregate(x, g, median, na.rm = p("na.rm", TRUE), foo = stop("read")); aggregate(x, g, mean, foo = stop("read")); aggregate(x, g, quantile, foo = stop("read"))
q <- c(0, 1); aggregate(1:4, g, quantile, probs = q, na.rm = { q <- c(.5, 1); TRUE })$x; q <- c(0, 1); aggregate(1:4, g, function(x, ...) quantile(x, ...), probs = q, na.rm = { q <- c(.5, 1); TRUE })$x
#-- a-method-of-mean-reads-its-own-dots
mean.foo <- function(x, ...) list(...)[[1]]; mean(structure(1, class = "foo"), zz = 5); mean.foo <- function(x, ...) 1; mean(structure(1, class = "foo"), zz = stop("read"))
#-- simplify-missing
g <- list(c(1, 1, 2)); aggregate(1:3, g, identity, simplify = NA)$x; aggregate(1:3, g, function(v) v, simplify = logical(0))$x; aggregate(1:3, g, identity, simplify = NaN)$x
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); m(aggregate(1:3, g, sum, simplify = NA)); m(aggregate(1:4, list(c(1, 1, 2, 2)), identity, simplify = NA)); m(aggregate(1:3, g, function(v) NULL, simplify = NA))
#-- a-cbind-seen-by-the-formula-refused
d <- data.frame(x = 1:2, y = 3:4, g = 1:2); h <- function() { cbind <- function(x, y) x + y; cbind(x, y) ~ g }; f <- h(); aggregate(f, d, sum)
#-- a-cbind-of-the-programs-own-and-a-dot-refused
d <- data.frame(x = 1:2, y = 3:4, g = 1:2); cbind <- function(x, y) x + y; aggregate(. ~ g, d, function(v) sum(v))
#-- several-variables-in-a-function
d <- data.frame(x = 1:2, y = 3:4, g = 1:2); f <- function(d) aggregate(cbind(x, y) ~ g, d, sum); f(d); f <- function(d) aggregate(. ~ g, d, sum); f(d); f <- function(F, d) aggregate(F, d, sum); f(cbind(x, y) ~ g, d)
#-- a-length-method-refused
length.foo <- function(x) 0L; r <- aggregate(1:2, list(1:2), function(v) structure(v, class = "foo")); is.list(r$x)
#-- a-names-method-refused
names.foo <- function(x) c("lo", "hi"); r <- aggregate(1:2, list(1:2), function(v) structure(range(v), class = "foo")); colnames(r$x)
#-- long-values-of-its-own
r <- aggregate(1:32, list(1:32), function(v) rep(v, 20000), simplify = FALSE); length(r$x); sum(lengths(r$x))
#-- lm-of-a-matrix-of-one-column
y <- c(3, 5, 7, 9); x <- matrix(1:4, ncol = 1); round(lm(y ~ x)$coefficients, 6); lm(y ~ x); x <- matrix(1:4, ncol = 1, dimnames = list(NULL, "a")); round(lm(y ~ x)$coefficients, 6)
x <- array(1:4, 4); round(lm(y ~ x)$coefficients, 6); x <- scale(1:4); round(lm(y ~ x)$coefficients, 6); y <- matrix(c(3, 5, 7, 10), ncol = 1); x <- 1:4; round(lm(y ~ x)$coefficients, 6)
#-- lm-of-a-response-with-dimnames
x <- 1:3; v <- c(2, 4, 7); y <- matrix(v, ncol = 1, dimnames = list(NULL, "y")); f <- lm(y ~ x); f; f$residuals; f$fitted.values; summary(f); y <- as.matrix(data.frame(q = v)); round(lm(y ~ x)$coefficients, 4)
y <- matrix(v, ncol = 1, dimnames = list(c("a", "b", "c"), "y")); f <- lm(y ~ x); f$residuals; f$fitted.values; f$model; y <- matrix(c(2, NA, 7), ncol = 1, dimnames = list(c("a", "b", "c"), NULL)); lm(y ~ x)$residuals; y <- array(v, 3, dimnames = list(c("a", "b", "c"))); lm(y ~ x)$residuals
#-- quantile-reads-fuzz-before-names
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); m(quantile(1:3, fuzz = stop("fuzz"), names = stop("names"))); m(quantile(1:3, digits = stop("digits"), names = stop("names"))); m(quantile(1:3, type = 6, digits = stop("digits"), fuzz = stop("fuzz")))
m(sapply(list(1:3), quantile, names = stop("names"), fuzz = stop("fuzz"))); m(aggregate(1:3, list(c(1, 1, 1)), quantile, names = stop("names"), fuzz = stop("fuzz")))
