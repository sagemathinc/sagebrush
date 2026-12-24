#-- r8-matrix-names
m <- matrix(1:4, 2); names(m) <- letters[1:4]; print(dim(summary(m))); print(summary(m))
m <- matrix(1:4, 2, dimnames = list(NULL, c("p", "q"))); names(m) <- letters[1:4]; print(summary(m, digits = 2))
#-- r8-lm-scales
x0 <- 1:5; y0 <- c(1, 3, 2, 4, 6)
A <- c(1e-200, 1e-160, 1e-155, 1e-154, 1e-100, 1e100, 1e155, 1e165, 1e170, 1e300, rep(1, 8), 1e-200, 1e-100, 1e80, 1e200, 1e80)
B <- c(rep(1, 10), 1e-200, 1e-165, 1e-155, 1e-100, 1e153, 1e154, 1e160, 1e300, 1e80, 1e100, 1e-100, 1e80, 1e160)
for (i in seq_along(A)) { x <- x0 * A[i]; y <- y0 * B[i]; print(summary(lm(y ~ x), correlation = TRUE)$correlation) }
#-- r8-lm-scales-two
x <- 1:6; z <- c(2, 7, 1, 8, 2, 8); y <- c(1, 3, 2, 4, 6, 5)
for (a in c(1e-170, 1e-120, 1, 1e170)) for (b in c(1e-120, 1, 1e120)) {
  u <- x * a; v <- z * b; print(summary(lm(y ~ u + v), correlation = TRUE)$correlation) }
#-- r8-lm-scales-print
x <- 1:4 * 1e170; y <- c(2, 1, 4, 3); print(summary(lm(y ~ x), correlation = TRUE))
#-- r8-lm-scales-few-bits
x <- 1:5 * 1e160; y <- c(1, 3, 2, 4, 6); print(summary(lm(y ~ x), correlation = TRUE)$correlation)
#-- r8-lm-scales-few-bits-response
x <- 1:5; y <- c(1, 3, 2, 4, 6) * 1e-160; print(summary(lm(y ~ x), correlation = TRUE)$correlation)
#-- r8-lm-scales-centred
x <- -2:2 * 1e200; y <- c(1, 3, 2, 4, 6); print(summary(lm(y ~ x), correlation = TRUE)$correlation)
#-- r8-lm-scales-both-ends
x <- 1:6 * 1e-170; z <- c(2, 7, 1, 8, 2, 8) * 1e170; y <- c(1, 3, 2, 4, 6, 5)
print(summary(lm(y ~ x + z), correlation = TRUE)$correlation)
#-- r8-maxsum-huge
f <- function(...) tryCatch(print(summary(...)), error = function(e) cat("Error:", conditionMessage(e), "\n"))
x <- factor(1:3)
f(x, maxsum = "1e999"); f(x, maxsum = "1e20"); f(x, maxsum = "-1e20"); f(x, maxsum = -1e20); f(x, maxsum = "1e16"); f(x, maxsum = "-Inf")
f(factor(1:8), maxsum = "4503599627370503"); f(factor(character(0)), maxsum = "-1e20"); f(factor(c(1:3, NA)), maxsum = -1e20)
f(data.frame(a = x), maxsum = "1e999"); f(data.frame(a = x), maxsum = "1e20"); f(x, maxsum = 1e20); f(factor(1), maxsum = "1e999")
#-- r8-maxsum-huge-refused
print(tryCatch(summary(factor(1:3), maxsum = "1e13"), error = function(e) substr(conditionMessage(e), 1, 28)))
#-- r8-maxsum-list
f <- function(...) tryCatch(print(summary(...)), error = function(e) cat("Error:", conditionMessage(e), "\n"))
x <- factor(1:3)
f(x, maxsum = list(2147483647))
f(x, maxsum = list(3.5)); f(x, maxsum = list(2.5)); f(factor(character(0)), maxsum = list(-0.5)); f(factor(character(0)), maxsum = list(-1))
#-- r8-maxsum-list-past
f <- function(...) tryCatch(print(summary(...)), error = function(e) cat("Error:", conditionMessage(e), "\n"))
x <- factor(1:3)
f(x, maxsum = list(Inf)); f(x, maxsum = list(1e20)); f(x, maxsum = list(2147483648))
#-- r8-maxsum-complex
f <- function(...) tryCatch(print(summary(...)), error = function(e) cat("Error:", conditionMessage(e), "\n"))
f(factor(1:3), maxsum = 1:2 + 1i); f(factor(c(1:3, NA)), maxsum = 1:2 + 1i); f(factor(1:3), maxsum = 1 + 0i)
f(data.frame(a = factor(1:3)), maxsum = 1:2 + 1i); f(factor(1:3), maxsum = 1:2); f(factor(1:3), maxsum = complex(0))
#-- r8-time-unnamed
print(unname(summary(as.difftime(c(NA_real_, NA_real_), units = "days")))); print(unname(summary(as.difftime(c(1, NA), units = "mins"))), digits = 3)
s <- summary(as.difftime(c(1, 2.5, NA), units = "hours")); names(s) <- NULL; print(s); print(unname(summary(as.difftime(1:2, units = "days"))))
#-- r8-time-format
x <- as.difftime(c(1, 2.567, NA), units = "hours"); s <- summary(x)
print(format(s)); print(format(s, digits = 2)); print(format(s, nsmall = 2)); print(format(s, width = 20)); print(format(unname(s)))
print(format(summary(as.difftime(c(1, NA), units = "days")))); print(format(summary(as.difftime(c(NA_real_, NA), units = "hours"))))
print(format(summary(as.difftime(c(1e-10, 2.567, NA), units = "hours")))); print(format(summary(as.difftime(1:2, units = "days"))))
#-- r8-attr-nas
x <- 1:3; attr(x, "NAs") <- 1; print(attr(x, "NAs")); print(x); print(x[2]); print(attributes(x)); print(summary(x))
print(attributes(structure(1:3, NAs = 2L))); x <- list(1); attr(x, "NAs") <- "a"; print(x)
x <- matrix(1:4, 2); attr(x, "NAs") <- 1; print(x); x <- c(1, NA); attributes(x) <- list(NAs = 2); print(x)
#-- r8-attr-nas-refused
x <- as.difftime(1:3, units = "days"); attr(x, "NAs") <- 1; print(x)
#-- r8-own-attribute
m <- matrix(1:4, 2); attr(m, "foo") <- "tag"; print(dim(summary(m))); print(summary(m))
print(summary(structure(1:3, foo = 2L))); print(summary(structure(c(TRUE, FALSE), foo = 2L))); print(summary(structure(c(a = 1, b = 2), foo = 1)))
print(summary(structure(c("a", "b"), foo = 2L)))
#-- r8-rev-text
for (x in list(TRUE, NA_real_, c("a", "b"), c(1, NA))) { r <- rev(summary(x)); print(names(r)); print(length(r)); print(r) }
r <- rev(summary(TRUE)); print(class(r)); print(attributes(r)); print(rev(r)); print(r[1]); print(list(r))
#-- r8-rev-uses
for (r in list(rev(summary(TRUE)), rev(summary(NA_real_)))) {
  print(as.vector(r)); print(is.na(r)); print(format(r)); print(paste(r)); print(r[[1]]); print(nchar(r)); print(mode(r))
  print(data.frame(n = names(r), v = as.vector(r))); print(r == 1); print(unique(r)); print(duplicated(r)); print(r[0]); print(c(r, "a")) }
#-- r8-digits-asis
print(summary(1:4, digits = I(2))); print(summary(as.Date(1:3), digits = I(2))); print(summary(1:4, digits = I(c(2, 3))))
print(summary(as.difftime(1:4, units = "days"), digits = I(2L))); print(summary(1:4, digits = I(NA))); print(summary(1:4, digits = I(TRUE)))
print(summary(data.frame(a = 1:4), digits = I(2))); print(class(summary(1:4, digits = I(2))))
#-- r8-own-length-factor
x <- data.frame(f = factor(1:3), g = ordered(3:1)); length.table <- function(x) stop("called"); print(dim(summary(x)))
length.summaryDefault <- function(x) stop("called"); print(summary(x)); print(summary(factor(1:3)))
rm(length.summaryDefault); print(dim(summary(data.frame(d = as.Date(1:2), t = as.difftime(1:2, units = "days")))))
#-- r8-own-length-numbers
length.table <- function(x) stop("called"); print(tryCatch(dim(summary(data.frame(f = 1:3))), error = conditionMessage))
#-- r8-own-factor
length.factor <- function(x) stop("called"); print(tryCatch(summary(factor(1:3)), error = conditionMessage))
#-- r8-own-factor-levels
levels.ordered <- function(x) c("a", "b", "c"); print(names(summary(ordered(1:3))))
#-- r8-own-factor-is-na
is.na.factor <- function(x) stop("called"); print(tryCatch(summary(factor(1:3)), error = conditionMessage))
#-- r8-own-factor-as-integer
as.integer.factor <- function(x, ...) stop("called"); print(tryCatch(summary(factor(1:3)), error = conditionMessage))
#-- r8-own-logical
is.na.factor <- function(x) stop("called"); print(tryCatch(summary(c(TRUE, NA)), error = conditionMessage))
#-- r8-own-array
mean.array <- function(x, ...) stop("called"); print(tryCatch(summary(array(1:4)), error = conditionMessage))
#-- r8-own-names
names.table <- function(x) stop("called"); print(tryCatch(dim(summary(data.frame(a = 1:3))), error = conditionMessage))
#-- r8-own-passed-over
f <- function(x, ...) stop("called")
length.integer <- length.numeric <- length.array <- levels.default <- levels.integer <- is.na.integer <- mean.matrix <- f
names.factor <- as.character.factor <- mean.Date <- quantile.Date <- sort.factor <- median.integer <- signif.integer <- f
print(summary(1:4)); print(names(summary(factor(1:3)))); print(dim(summary(matrix(1:4, 2)))); print(class(summary(as.Date(1:2))))
#-- r8-own-rev
s <- summary(c(1, 2)); length.table <- function(x) stop("called"); print(tryCatch(names(rev(s)), error = conditionMessage))
#-- r8-own-lm-mean
x <- 1:4; y <- c(1, 4, 2, 3); m <- lm(y ~ x); mean.numeric <- function(x, ...) 42; print(summary(m, correlation = TRUE)$r.squared)
#-- r8-own-lm-quartiles
x <- 1:8; y <- c(1, 4, 2, 3, 2, 1, 2, 5); s <- summary(lm(y ~ x)); quantile.numeric <- function(x, ...) 1:5; print(s)
#-- r8-own-lm-quartiles-sort
x <- 1:8; y <- c(1, 4, 2, 3, 2, 1, 2, 5); s <- summary(lm(y ~ x)); sort.numeric <- function(x, ...) 1:5; print(s)
#-- r8-own-lm-few
x <- 1:4; y <- c(1, 4, 2, 3); m <- lm(y ~ x); quantile.numeric <- sort.numeric <- mean.default <- function(x, ...) stop("called"); print(summary(m, correlation = TRUE))
#-- r8-lm-symbolic
x <- 1:4; y <- c(1, 4, 2, 3); m <- lm(y ~ x); s <- summary(m, correlation = TRUE, symbolic.cor = NULL)
print("symbolic.cor" %in% names(s)); print(s)
for (v in list(1, 0, "a", "TRUE", FALSE, I(FALSE), 1:2, list(TRUE), NA_real_, factor(1), character(0))) {
  s <- summary(m, correlation = TRUE, symbolic.cor = v); print("symbolic.cor" %in% names(s)); print(s) }
#-- r8-lm-symbolic-errors
x <- 1:4; y <- c(1, 4, 2, 3); m <- lm(y ~ x)
for (v in list(NA, c(FALSE, TRUE), logical(0))) tryCatch(print(summary(m, correlation = TRUE, symbolic.cor = v)), error = function(e) cat("Error:", conditionMessage(e), "\n"))
#-- r8-type-classes
f <- function(...) tryCatch(print(summary(...)), error = function(e) cat("Error:", conditionMessage(e), "\n"))
for (t in list(factor(1), ordered(1), as.Date(1), as.difftime(1, units = "secs"))) {
  f(matrix(1:4, 2), quantile.type = t); f(1:4, quantile.type = t); f(data.frame(a = 1:3), quantile.type = t); f(as.Date(1:4), quantile.type = t)
  f(factor(1:3), quantile.type = t); f(TRUE, quantile.type = t); tryCatch(quantile(1:4, type = t), error = function(e) cat("Error:", conditionMessage(e), "\n")) }
f(1:4, quantile.type = I(1)); f(matrix(1:4, 2), quantile.type = I(1))
#-- r8-print-gap
print(summary(c(1, 2, 3, NA)), print.gap = 3); print(summary(TRUE), print.gap = 3); print(summary(c(1, 2, 3)), print.gap = 0); print(summary(c("a", "b")), print.gap = 2)
#-- r8-matrix-large
m <- matrix(1:200000, 20000, 10); print(summary(m))
#-- r8-lm-print-correlation
print(summary(lm(mpg ~ wt, mtcars), correlation = TRUE))
summary(lm(mpg ~ wt, mtcars), correlation = TRUE)
#-- r8-frame-twelve
summary(data.frame(p = c(1.234e-15, 3.21e-13, 0.04, 0.5), big = c(6.02214076e35, 1.5e40, 2.25e41, NA)))
summary(data.frame(x = c(1e-300, 1e300, 3.7e-40, 2.2e150)), digits = 7)
#-- r8-frame-twelve-refused
summary(data.frame(x = c(1.23456789e-15, 7.7e-14)), digits = 15)
#-- r8-frame-twelve-tie-refused
summary(data.frame(x = 2.3445e-250))
#-- r9-digits-null
x <- c(1.5e-20, 2.25e-20, 7.125e-20, 3.0625e-19); print(summary(data.frame(a = x, b = c(6.02214e35, 1.5e40, 2.25e41, 3e38)), digits = NULL))
print(summary(data.frame(a = c(1.23456789, 2, 3.5), b = c(1e-3, 20, 3000)), digits = NULL)); options(digits = 5); print(summary(data.frame(a = x), digits = NULL))
#-- r9-digits-null-refused
print(summary(data.frame(b = c(7.80879e-242, -4.82354e-242, -3.60763e-242, 4.83254e-242)), digits = NULL))
#-- r9-digits-null-six-refused
options(digits = 6); print(summary(data.frame(b = 5.00571499993e-302), digits = NULL))
#-- r9-digits-null-vector
print(format(summary(c(1.5e-20, 2.25e-20, 7.125e-20)), digits = NULL)); print(format(summary(c(1.23456789, 2, 3.5)), digits = NULL))
#-- r9-digits-null-vector-refused
print(format(summary(c(5.6772e-167, -1.3843275e-166, -5.14665e-167, -4.770343e-166)), digits = NULL))
