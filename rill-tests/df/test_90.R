#-- df90-var-own-format
# (a column of numbers beside strings is formatted on its way to a matrix, with the program's method)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); var(d)[1, 1]
#-- df90-var-own-format-y
d <- data.frame(x = c(1.5, 2, 4), y = c("2", "4", "6")); format.double <- function(x, ...) rep("5", length(x)); var(1:3, d)
#-- df90-var-own-format-factor
d <- data.frame(x = 1:3, y = factor(c("2", "4", "6"))); format.integer <- function(x, ...) rep("5", length(x)); var(d)
#-- df90-as-matrix-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); as.matrix(d)
#-- df90-t-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); t(d)
#-- df90-apply-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); apply(d, 1, function(r) r[1])
#-- df90-index-own-format
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x)); d[cbind(1:2, 1:2)]
#-- df90-own-format-other-type
# (a method for the other type of number, for strings or for any value isn't one the columns get)
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.double <- format.character <- format.default <- format.logical <- function(x, ...) rep("5", length(x))
var(d)[1, 1]; as.matrix(d)
#-- df90-own-format-local
d <- data.frame(x = 1:3, y = c("2", "4", "6"))
f <- function() { format.numeric <- function(x, ...) rep("5", length(x)); list(var(d), as.matrix(d)) }; f()
#-- df90-own-format-numbers-only
# (no strings, so nothing is formatted)
d <- data.frame(x = 1:3, y = c(2, 4, 7)); format.numeric <- function(x, ...) rep("5", length(x)); var(d); cor(d)[1, 2]; cov(d)[2, 2]; t(d); sd(d$x); sd(c("1", "2", "4"))
#-- df90-own-format-not
d <- data.frame(x = 1:3, y = c("2", "4", "6")); format.numeric <- function(x, ...) rep("5", length(x))
tryCatch(!d, error = conditionMessage)
#-- own-function-1
aggregate(mpg ~ cyl, data = mtcars, FUN = function(x) mean(x))
#-- own-function-2
aggregate(mtcars$mpg, by = list(cyl = mtcars$cyl), FUN = function(x) max(x) - min(x))
#-- own-function-3
aggregate(mpg ~ cyl, data = mtcars, FUN = function(x) c(m = mean(x), s = sd(x)))
#-- own-function-4
aggregate(x = 1:4, by = list(c(1, 1, 2, 2)), FUN = function(v) sum(v))
#-- own-function-5
aggregate(cbind(mpg, hp) ~ cyl + am, data = mtcars, FUN = function(x) round(mean(x), 1))
#-- own-function-6
f <- function(x) length(unique(x)); aggregate(gear ~ cyl, mtcars, f)
#-- own-function-7
aggregate(. ~ Species, data = iris, FUN = function(x) median(x))
#-- what-a-function-sees-of-its-frames
d <- data.frame(g = c(1, 1, 2), x = c(3, 5, 8))
aggregate(d$x, list(d$g), function(x) sys.nframe()); aggregate(x ~ g, d, function(x) sys.nframe()); aggregate(d["x"], d["g"], function(x) sys.nframe()); aggregate(x ~ g, d, function(x, ...) nargs(), 1, 2)
#-- its-caller-refused
d <- data.frame(g = c(1, 1, 2), x = c(3, 5, 8)); aggregate(x ~ g, d, function(x) length(ls(parent.frame())))
#-- one-row-of-a-matrix-column
d <- data.frame(g = c(1, 1, 2), x = c(3, 5, 8)); r <- aggregate(x ~ g, d, function(x) c(a = min(x), b = max(x)))
names(r); dim(r); r$x[, "a"]; r[1, ]; ncol(r$x); r[order(-r$g), ]; do.call(data.frame, r); r[["x"]]; r[r$g > 1, ]; head(r, 1); names(r)[2] <- "w"; r; str(r)
#-- builtins-of-several-values
d <- data.frame(g = c(1, 1, 2), x = c(3, 5, 8)); aggregate(x ~ g, d, range); aggregate(x ~ g, d, quantile); aggregate(x ~ g, d, summary)
#-- errors-and-warnings-of-its-own
d <- data.frame(g = c(1, 1, 2), x = c(3, 5, 8)); tryCatch(aggregate(x ~ g, d, function(x) stop("bad")), error = function(e) cat(conditionMessage(e), "\n"))
withCallingHandlers(aggregate(x ~ g, d, function(x) { warning("careful"); 1 }), warning = function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
tryCatch(aggregate(x ~ g, d, function(x, p) mean(x) * p), error = function(e) cat(conditionMessage(e), "\n"))
#-- merge-with-a-matrix-column-refused
d <- data.frame(g = c(1, 1, 2), x = c(3, 5, 8)); merge(aggregate(x ~ g, d, function(x) c(a = min(x), b = max(x))), d)
#-- a-shared-class-refused
d <- data.frame(g = c("a", "b", "a"), x = 1:3); aggregate(d$x, d["g"], function(v) noquote(paste(v, collapse = "-")))
#-- a-shared-class-with-a-method-refused
d <- data.frame(g = c("a", "b", "a"), x = 1:3); c.money <- function(...) 1; r <- aggregate(d$x, d["g"], function(v) structure(sum(v), class = "money")); r$x
#-- a-class-without-a-method
d <- data.frame(g = c("a", "b", "a"), x = 1:3); r <- aggregate(d$x, d["g"], function(v) structure(sum(v), class = "money")); class(r$x); r
#-- frames-as-results
d <- data.frame(g = c("a", "b", "a"), x = 1:3); r <- aggregate(d$x, d["g"], function(v) data.frame(k = sum(v))); names(r$x); r$x$k; r; str(r); r[2, ]; s <- aggregate(x ~ g, d, function(v) structure(list(a = sum(v)), class = "foo")); names(s$x); s
#-- a-cbind-of-the-programs-own-refused
d <- data.frame(h = c(1, 1, 2), x = 1:3, y = 4:6); f <- function(d) { cbind <- function(p, q) p + q; aggregate(cbind(x, y) ~ h, d, function(v) mean(v)) }; f(d)
#-- lm-of-a-matrix-column-refused
d <- data.frame(g = c("a", "b", "a", "b", "c", "c"), h = c(1, 1, 2, 2, 1, 3), x = c(1.5, 2, 3, 4, 5, 7)); u <- aggregate(x ~ g + h, d, function(v) c(v[1], v[1]^2 + 1)); round(lm(h ~ x, data = u)$coefficients, 6)
