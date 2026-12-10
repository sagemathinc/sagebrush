# Rill corpus: stopifnot(), identical() and try(), as R 4.5.3 runs them (the R-80 plan's #11: R's own examples use
# them as tests).
#-- stopifnot-pass
stopifnot(TRUE, 1 == 1, c(TRUE, TRUE)); cat("ok\n")
#-- stopifnot-empty-logical
stopifnot(logical(0)); cat("ok\n")
#-- stopifnot-no-arguments
stopifnot(); cat("ok\n")
#-- stopifnot-false
stopifnot(1 == 2)
#-- stopifnot-not-all
stopifnot(c(TRUE, FALSE))
#-- stopifnot-na
stopifnot(NA)
#-- stopifnot-null
stopifnot(NULL)
#-- stopifnot-number
stopifnot(1)
#-- stopifnot-string
stopifnot("a")
#-- stopifnot-first-failure-stops
stopifnot(1 == 1, 2 < 1, cat("not reached\n"))
#-- stopifnot-named-message
stopifnot("x must be positive" = -1 > 0)
#-- stopifnot-all-equal-pass
stopifnot(all.equal(1, 1 + 1e-10)); cat("ok\n")
#-- stopifnot-all-equal-fail
stopifnot(all.equal(1, 2))
#-- stopifnot-in-function
f <- function(x) stopifnot(x > 0); f(-1)
#-- stopifnot-in-nested-function
f <- function() { g <- function(y) stopifnot(is.numeric(y)); g("a") }; f()
#-- stopifnot-caught
r <- try(stopifnot(1 > 2), silent = TRUE); cat(r)
#-- stopifnot-invisible
x <- stopifnot(TRUE); print(x)
#-- identical-same-double
identical(1, 1)
#-- identical-integer-double
identical(1L, 1)
#-- identical-nan-na
identical(NaN, NA_real_)
#-- identical-nan-nan
identical(NaN, 0/0)
#-- identical-zero-negative-zero
identical(0, -0)
#-- identical-na-na
identical(NA, NA)
#-- identical-names
identical(c(a = 1), c(1))
#-- identical-names-same
identical(c(a = 1, b = 2), c(a = 1, b = 2))
#-- identical-lists
identical(list(1, "a"), list(1, "a"))
#-- identical-lists-differ
identical(list(1, "a"), list(1, "b"))
#-- identical-null
identical(NULL, NULL)
#-- identical-null-empty
identical(NULL, logical(0))
#-- identical-lengths
identical(1:3, 1:4)
#-- identical-strings
identical(c("a", NA), c("a", NA))
#-- identical-factor
identical(factor(c("a", "b")), factor(c("a", "b")))
#-- identical-factor-levels
identical(factor(c("a", "b")), factor(c("a", "b"), levels = c("b", "a")))
#-- identical-function-itself
f <- function(x) x; identical(f, f)
#-- try-value
try(1 + 1)
#-- try-value-assigned
x <- try(1 + 1); print(x)
#-- try-error-printed
try(stop("boom")); cat("after\n")
#-- try-error-silent
try(stop("boom"), silent = TRUE); cat("after\n")
#-- try-error-positional-silent
try(stop("x"), TRUE); cat("silent\n")
#-- try-error-class
x <- try(stop("boom"), silent = TRUE); print(class(x))
#-- try-error-text
x <- try(stop("boom"), silent = TRUE); cat(x)
#-- try-error-inherits
r <- try(stop("e"), silent = TRUE); inherits(r, "try-error")
#-- try-error-in-function
f <- function() stop("in f"); try(f()); cat("ok\n")
#-- try-error-builtin
try(sqrt("a"))
#-- try-error-long
try(stop("a fairly long error message that will go well past the usual line width limit"))
#-- try-error-long-call
f <- function(aaaaaaaaaaaaaaaaaaaaaaaa, bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb) stop("a message of some length"); try(f(1, 2))
#-- try-error-block
try({cat("a\n"); stop("b"); cat("c\n")}); cat("d\n")
#-- try-error-inside-function
g <- function() try(stop("y"), silent = TRUE); cat(g())
#-- try-warning-passes
try(log(-1)); cat("after\n")
#-- try-nested
try(try(stop("inner"))); cat("after\n")
#-- try-in-loop
for (i in 1:3) try(if (i == 2) stop("two") else cat(i, "\n")); cat("done\n")
#-- try-invisible-value
try(invisible(5))
#-- try-error-condition-class
r <- try(stop("e"), silent = TRUE); class(attr(r, "condition"))
#-- try-error-condition-names
r <- try(stop("e"), silent = TRUE); names(attr(r, "condition"))
#-- stopifnot-logical-matrix
m <- matrix(1:4, 2); stopifnot(m == m); cat("ok\n")
#-- stopifnot-named-logical
stopifnot(c(a = TRUE, b = TRUE)); cat("ok\n")
#-- stopifnot-logical-matrix-false
m <- matrix(1:4, 2); stopifnot(m == t(m))
#-- identical-complex-part-na-nan
identical(complex(real = NA_real_, imaginary = 1), complex(real = NaN, imaginary = 1))
#-- identical-complex-part-na-same
identical(complex(real = NA_real_, imaginary = 1), complex(real = NA_real_, imaginary = 1))
#-- identical-complex-imaginary-na-nan
identical(complex(real = 1, imaginary = NA_real_), complex(real = 1, imaginary = NaN))
#-- identical-complex-values
identical(c(1+2i, 3-1i), c(1+2i, 3-1i)); identical(1+2i, 1+3i)
#-- identical-function-other-value
f <- function(x) x; identical(f, 1); identical(NULL, f)
#-- identical-complex-na-vs-nan-real
identical(complex(real = NA_real_), complex(real = NaN))
#-- identical-deep-lists
x <- 1; y <- 1; for (i in 1:600) {x <- list(x); y <- list(y)}; identical(x, y)
#-- identical-wide-lists
x <- lapply(1:100000, function(i) 1L); y <- lapply(1:100000, function(i) 1L); identical(x, y)
#-- identical-wide-lists-differ-last
x <- lapply(1:100000, function(i) 1L); y <- lapply(1:100000, function(i) if (i == 100000) 2L else 1L); identical(x, y)
#-- identical-deep-lists-differ
x <- 1; y <- 2; for (i in 1:600) {x <- list(x); y <- list(y)}; identical(x, y)
#-- identical-array
identical(array(1:2, 2), array(1:2, 2)); identical(array(1:2, 2), 1:2)
#-- identical-table
a <- table(c(1, 2)); identical(a, a); identical(a, table(c(1, 2))); identical(a, table(c(1, 1)))
#-- identical-argument-order
identical(y = {cat("y\n"); 1}, x = {cat("x\n"); 1})
#-- identical-missing-x
identical(y = {cat("y\n"); 1})
#-- stopifnot-forwarded-dots
f <- function(...) stopifnot(...); f(1 == 2)
#-- stopifnot-forwarded-dots-second
f <- function(...) stopifnot(TRUE, ...); f(TRUE, 1 == 2)
#-- stopifnot-named-function
stopifnot("wanted a logical" = sum)
#-- stopifnot-brace
stopifnot({ cat("before\n"); FALSE })
#-- stopifnot-long-expression
stopifnot(c(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17) == 1)
#-- stopifnot-long-expression-2
stopifnot(c(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19) == 1)
#-- stopifnot-just-short-expression
stopifnot(c(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14) == 1)
#-- stopifnot-all-equal-na
all.equal <- function(x, y) NA_character_; stopifnot(all.equal(1, 2))
#-- stopifnot-all-equal-many
all.equal <- function(x, y) rep("difference", 10); stopifnot(all.equal(1, 2))
#-- stopifnot-all-equal-four
all.equal <- function(x, y) c("a", "b", "c", "d"); stopifnot(all.equal(1, 2))
#-- stopifnot-all-equal-three
all.equal <- function(x, y) c("a", "b", "c"); stopifnot(all.equal(1, 2))
#-- stopifnot-argument-error
stopifnot(sqrt("a"))
#-- stopifnot-stop-in-argument
f <- function() stopifnot(stop("x")); f()
#-- stopifnot-array
stopifnot(array(TRUE, c(2, 1, 2))); cat("ok\n")
#-- try-warning-pending
try({log(-1); stop("boom")})
#-- try-warning-pending-loop
for (i in 1:2) try({log(-1); stop("boom")})
#-- try-warning-pending-silent
r <- try({log(-1); stop("boom")}, silent = TRUE); cat("after\n")
#-- try-return-top-level
r <- try(return(2)); cat("done\n"); class(r)
#-- try-interrupted-promise
f <- function(x) {try(x, TRUE); try(x, TRUE)}; f(stop("boom"))
#-- try-partial-match-warnings
options(warnPartialMatchArgs = TRUE); try(ex = 1, si = TRUE)
