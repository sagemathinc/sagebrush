# Rill corpus: m[i, j] of a matrix, beyond a single element. Each subscript picks rows or columns as `[` picks
# elements, an empty one all of them; drop = TRUE (the default) drops the extents of exactly 1, a result keeping one
# extent takes that extent's names and a 1 x 1 result none; an extent picked down to nothing loses its names.
#-- mi-rows-columns
m <- matrix(1:6, nrow = 2, dimnames = list(c("a", "b"), LETTERS[1:3]))
m[1, 1]
m["a", "B"]
m[1, ]
m[, 2]
m[, 2:3]
m[1, , drop = FALSE]
m[, 1, drop = FALSE]
#-- mi-negative-logical
m <- matrix(1:6, nrow = 2, dimnames = list(c("a", "b"), LETTERS[1:3]))
m[-1, ]
m[c(TRUE, FALSE), ]
m[, c(TRUE, FALSE)]
m[c(-1, 0), ]
m[1, -4]
#-- mi-na
m <- matrix(1:6, nrow = 2, dimnames = list(c("a", "b"), LETTERS[1:3]))
m[NA, 1]
m[c(1, NA), 2]
m[NA, ]
m[c(NA, TRUE), ]
x <- matrix(c(NA, 2, NaN, 4), 2)
x[1, ]
x[, 2]
#-- mi-empty
m <- matrix(1:6, nrow = 2, dimnames = list(c("a", "b"), LETTERS[1:3]))
m[integer(0), ]
m[0, 1]
m[, integer(0)]
m[integer(0), integer(0)]
m[, NULL]
m[NULL, 2]
x <- matrix(1:6, 2)
x[-(1:2), ]
x[c(0, 0), 1]
#-- mi-repeat-order-names
m <- matrix(1:6, nrow = 2, dimnames = list(c("a", "b"), LETTERS[1:3]))
m[2.9, 1]
m[c(2, 2, 1), ]
m[2, "C"]
m["b", c("A", "C")]
m[c("b", "a"), 2:3]
d <- matrix(1:6, 2, dimnames = list(NULL, c("p", "q", "r")))
d[, "q"]
d[2, ]
d[, c("r", "p")]
d[integer(0), integer(0)]
dup <- matrix(1:6, 2, dimnames = list(c("a", "a"), NULL))
dup["a", ]
#-- mi-no-dimnames
x <- matrix(1:12, 3)
x[1, ]
x[, 1:2]
x[2, 3]
x[, ]
x[c(3, 1), -2]
x[c(TRUE, NA, FALSE), 2]
x[-1, -1]
x[drop = FALSE, 1, ]
#-- mi-types
matrix(c(1.5, 2, 3, 4), 2)[2, ]
matrix(letters[1:4], 2)[, 2]
matrix(c(TRUE, NA, FALSE, TRUE), 2)[1, ]
matrix(c(1+2i, 3i, 2, 1), 2)[, 1]
y <- matrix(c(2.5, NA, -1, 0), 2, dimnames = list(c("r1", "r2"), c("c1", "c2")))
y[, "c1"]
y["r2", ]
#-- mi-uses
a <- matrix(1:30, 5, 6)
ta <- t(a)
for (j in seq(ncol(a))) if (!all(a[, j] == ta[j, ])) stop("wrong transpose")
cat("ok\n")
m <- cbind(1, 1:7)
m <- cbind(m, 8:14)[, c(1, 3, 2)]
m
ii <- order(x <- c(1, 1, 3:1, 1:4, 3), y <- c(9, 9:1), z <- c(2, 1:9))
rbind(x, y, z)[, ii]
x <- matrix(c(1:5, (1:5)^2), 5, 2)
cbind(x, x[, 1] + 3 * x[, 2])
#-- mi-error-row-bounds
m <- matrix(1:6, 2)
m[3, 1]
#-- mi-error-col-bounds
m <- matrix(1:6, 2)
m[1, 4]
#-- mi-error-name-missing
m <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
m["z", 1]
#-- mi-error-name-na
m <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
m[NA_character_, 1]
#-- mi-error-name-empty
m <- matrix(1:6, 2, dimnames = list(c("a", ""), NULL))
m["", 1]
#-- mi-error-no-dimnames
m <- matrix(1:6, 2)
m["a", 1]
#-- mi-error-logical-long
m <- matrix(1:6, 2)
m[c(TRUE, FALSE, TRUE), 1]
#-- mi-error-mixed-signs
m <- matrix(1:6, 2)
m[c(-1, 1), 1]
#-- mi-error-negative-na
m <- matrix(1:6, 2)
m[c(-1, NA), 1]
#-- mi-error-three-subscripts
m <- matrix(1:6, 2)
m[1, 2, 3]
#-- mi-negative-past-extent
m <- matrix(1:6, 2)
m[-(10000:59999), 1]
m[c(0, -7, -1), ]
m[1, -(4:9)]
#-- mi-error-bounds-before-signs
m <- matrix(1:6, 2)
m[c(-1, 5), 1]
#-- mi-error-bounds-after-na
m <- matrix(1:6, 2)
m[c(-1, NA, 9), 1]
#-- mi-fractional
m <- matrix(1:6, 2)
m[c(-0.9, 2, 0.5), 1]
m[c(-0.1, rep(1, 5)), 2]
m[-1.7, ]
m[c(-1.2, 0.3), ]
#-- mi-one-by-one-names
m <- matrix(1:6, 2, dimnames = list(NULL, c("A", "B", "C")))
m[1, 2]
names(m[1, 2, drop = TRUE])
m[1, 2:2, drop = FALSE]
r <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
r[2, 3]
#-- mi-character-unnamed-extent
m <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
dim(m[, character(0)])
m[, character(0)]
#-- mi-error-character-unnamed-extent
m <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
m[1, "B"]
#-- mi-error-character-empty-no-dimnames
m <- matrix(1:6, 2)
m[, character(0)]
#-- mi-tags-positional
m <- matrix(1:6, 2)
m[j = 2, i = 1]
m[c(a = 2, b = 1), 1]
#-- mi-error-tag-extra
m <- matrix(1:6, 2)
m[1, 2, k = 1]
#-- mi-error-second-drop
m <- matrix(1:6, 2)
m[1, 2, drop = TRUE, drop = FALSE]
#-- mi-shaped-subscripts
m <- matrix(1:6, 2, dimnames = list(c("a", "b"), NULL))
m[matrix(c(2, 1), 1), ]
m[matrix(c(TRUE, FALSE), 1), ]
m[matrix(c("b", "a"), 1), 1]
#-- mi-truncate-before-range
m <- matrix(1:6, 2)
m[-2147483647.5, 1]
#-- mi-error-truncated-past-extent
m <- matrix(1:6, 2)
m[2147483647.5, 1]
#-- mi-named-scalar
m <- matrix(1:4, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y")))
m[1, 2]
m["b", "x"]
m[1, 2, drop = FALSE]
names(dimnames(m[1, 2, drop = FALSE]))
#-- mi-named-bounds
m <- matrix(1:4, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y")))
m[3, 1]
#-- mi-named-parts
m <- matrix(1:6, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y", "z")))
m[1, ]
m[, 2]
m[-1, c(3, 1)]
m[c(TRUE, NA), ]
m[integer(0), ]
h <- matrix(1:6, 2, dimnames = list(rows = c("a", "b"), NULL))
h[2, , drop = FALSE]
h[, 1]
#-- matprod-integers-near-the-limit
# ([1, 1] is exactly 0: M * M + M * -M)
m <- matrix(c(2147483647L, -2147483647L, 2147483647L, -2L), 2L)
print(m %*% m)
print((m %*% m)[1, 1])
