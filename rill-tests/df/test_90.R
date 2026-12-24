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
