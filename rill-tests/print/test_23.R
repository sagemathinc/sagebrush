# format(scientific =); matrices and tables: max, print.gap, headings at the width, no rows, no columns.

#-- scientific-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(format(1e5, scientific = c(TRUE, FALSE))); q(format(1e5, scientific = logical(0)))
q(format(1e5, scientific = NULL)); q(format(1e5, scientific = "TRUE")); q(format(1e5, scientific = 1+0i))
q(format(1e5, scientific = list(TRUE))); q(format(1e5, scientific = factor("a")))

#-- scientific-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(format(1e5, scientific = Inf)); q(format(1e5, scientific = -Inf)); q(format(1e5, scientific = NaN))
q(format(1e5, scientific = 2147483648)); q(format(1e5, scientific = -2147483648))
q(format(1e5, scientific = 1.9)); q(format(1e5, scientific = -1.9)); q(format(1e5, scientific = -0.9))

#-- scientific-3
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(format(1L, scientific = "x")); q(format("a", scientific = "x")); q(format(TRUE, scientific = c(1, 2)))
q(format("a", scientific = NULL)); q(format(1L, scientific = Inf)); q(format("a", scientific = Inf))

#-- scientific-4
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
options(scipen = 5); q(format(1e8)); q(format(1e10)); q(format(1e8, scientific = NA))
q(format(1e10, scientific = NA)); q(format(1e8, scientific = Inf)); q(format(1e8, scientific = 0))
options(scipen = -5); q(format(1)); q(format(1, scientific = NA)); q(format(1, scientific = 0))
options(scipen = 0)

#-- scientific-5
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(format(c(1, 1e5), scientific = -100)); q(format(-1e5)); q(format(1e5)); q(format(-1e5, scientific = -1))
q(format(1e100, scientific = 90)); q(format(1e100, scientific = 95)); q(format(1e100, scientific = 96))
q(format(1e10, scientific = 5)); q(format(1e10, scientific = 6)); q(format(1e10, scientific = 7))

#-- scientific-6
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(format(1, scientific = TRUE, nsmall = 21)); q(format(1, scientific = "x", nsmall = 21))
q(format(1, scientific = "x", width = NA)); q(format(1, scientific = "x", digits = 0))
q(nchar(format(1e-320, scientific = 400))); q(nchar(format(1e15, scientific = 100, nsmall = 2)))

#-- scientific-7
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(format(1e5+2i, scientific = TRUE)); q(format(NA_real_, scientific = TRUE))
q(format(c(1, NA, Inf), scientific = TRUE)); q(format(0, scientific = TRUE))
q(format(c(a = 1e5, b = 1), scientific = TRUE))

#-- scientific-trunc-1
print(format(1e5, scientific = 0.9)); print(format(1e5, scientific = -0.9)); print(format(1, scientific = -4.9))
print(format(1, scientific = -5)); print(format(1, scientific = -4))

#-- scientific-trunc-2
print(format(c(1.5, 12345.678), scientific = -3)); print(format(1e-320, scientific = 5))
print(format(c(1, NA), scientific = -5))

#-- matrix-max-1
print(matrix(1:6, 2), max = 2); print(matrix(1:6, 2), max = 4); print(matrix(1:6, 2), max = 5)
print(matrix(1:6, 2), max = 6); print(matrix(1:6, 2), max = 1)

#-- matrix-max-2
print(matrix(1:6, 2, dimnames = list(c("a", "b"), NULL)), max = 3); print(matrix(c("x", "yy"), 1), max = 1)

#-- matrix-max-3
print(array(1:4, 4), max = 4); print(array(1:8, c(2, 2, 2)), max = 8); print(array(1:8, c(2, 2, 2)), max = 100)
print(array(1:4, 4, list(letters[1:4])), max = 5)

#-- matrix-norows-1
m <- matrix(integer(), 0, 15); for (w in c(84, 85, 86)) print(m, width = w)

#-- matrix-norows-2
n <- matrix(1:15, 1); for (w in c(80, 81, 82, 83, 84, 85, 86, 87)) { cat("w", w, "\n"); print(n, width = w) }

#-- matrix-norows-3
d <- matrix(integer(), 0, 4, dimnames = list(NULL, c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in c(46, 47, 48, 49, 50)) { cat("w", w, "\n"); print(d, width = w) }

#-- matrix-norows-4
s <- matrix(character(), 0, 4, dimnames = list(NULL, c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in c(46, 47, 48, 49, 50)) { cat("w", w, "\n"); print(s, width = w) }

#-- matrix-norows-5
t0 <- matrix(integer(), 0, 4,
  dimnames = list(rr = NULL, cc = c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in c(45, 46, 47, 48)) { cat("w", w, "\n"); print(t0, width = w) }

#-- matrix-norows-6
t1 <- matrix(1:4, 1, dimnames = list(rr = "x", cc = c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in c(45, 46, 47, 48)) { cat("w", w, "\n"); print(t1, width = w) }

#-- matrix-coef-1
m <- matrix(c(1, 2, 3, 4), 1, 4, dimnames = list("r", c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd")))
for (w in 45:51) { options(width = w); cat("w", w, "\n"); printCoefmat(m, has.Pvalue = FALSE, P.values = FALSE) }

#-- matrix-gap-1
t1 <- table(c("a", "b", "b", "c", "d")); print(t1, print.gap = 3); print(t1, print.gap = 3, max = 2)
print(t1, print.gap = 3, max = 3); print(t1, max = 3); print(t1, max = 4)

#-- matrix-gap-2
t2 <- table(c("a", "b", "b", "c"), c("x", "y", "x", "y")); print(t2, print.gap = 3)
print(t2, print.gap = 3, max = 4); print(t2, print.gap = 3, max = 3); print(t2, print.gap = 3, max = 1)

#-- matrix-ncol0-1
print(matrix(integer(), 2, 0)); print(matrix(integer(), 2, 0, dimnames = list(c("a", "bb"), NULL)))
print(matrix(integer(), 0, 0)); cat("end\n")

#-- matrix-ncol0-2
t3 <- table(c("a", "b", "b", "c", "d", "e"), c("x", "y", "z", "y", "x", "y"))
for (m in c(1, 2, 3, 5, 6, 7, 17, 18)) print(t3, max = m)
