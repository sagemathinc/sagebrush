# Rill corpus: arrays of one dimension and of three and more, as R 4.5.3 gives them (arrays.py): array(), dim<-, is.array, printing, and the builtins checked on them.
#-- arr-intro-dim-assign
z <- 1:1500; dim(z) <- c(3, 5, 100); dim(z)
#-- arr-intro-matrix
data_vector <- 1:6; dim_vector <- c(2, 3); Z <- array(data_vector, dim_vector); Z
#-- arr-intro-recycled
h <- 1:12; Z <- array(h, dim = c(3, 4, 2)); Z
#-- arr-intro-dim-assign-print
h <- 1:24; Z <- h; dim(Z) <- c(3, 4, 2); Z
#-- arr-intro-constant
Z <- array(0, c(3, 4, 2)); Z
#-- arr-print-doubles
array(c(1, 2000, 3.5, 4, 5, 6, 7, 8), c(2, 2, 2))
#-- arr-print-one-dim
array(1:3); array(1:3, 3, list(c("a", "b", "c"))); array(1:4, 4, list(c("a", "b", "c", "d")))
#-- arr-print-dimnames
array(1:8, c(2, 2, 2), list(c("r1", "r2"), c("c1", "c2"), c("k1", "k2")))
#-- arr-print-four-dims
array(1:16, c(2, 2, 2, 2))
#-- arr-print-one-slice
array(1:4, c(2, 2, 1))
#-- arr-print-empty-columns
array(numeric(0), c(2, 0, 2))
#-- arr-print-empty-rows
array(numeric(0), c(0, 2, 2))
#-- arr-print-strings
array(c("a", "bb"), c(1, 1, 2))
#-- arr-print-logical
array(c(TRUE, NA), c(1, 2, 2))
#-- arr-print-column-names
array(1:6, c(1, 2, 3), list(NULL, c("x", "y"), NULL))
#-- arr-print-many-slices
array(1:24, 2:4)
#-- arr-print-na-name
array(1:2, c(2, 1, 1), list(c("a", NA), NULL, "z"))
#-- arr-print-na-double
a <- array(c(1.5, NA), c(1, 1, 2)); a
#-- arr-data-recycled-and-cut
array(numeric(0), 3); array(1:3, 2.7); array(1:10, c(2, 2)); array(); array(1:3, TRUE)
#-- arr-data-attributes-dropped
array(c(a = 1, b = 2), 2); array(matrix(1:4, 2), c(4, 1, 1))
#-- arr-dimnames-short-list
array(1:4, c(2, 2), list(c("a", "b"))); array(1:4, c(2, 2), list(1:2, NULL))
#-- arr-error-dims-empty
array(1:3, numeric(0))
#-- arr-error-dims-negative
array(1:3, -1)
#-- arr-error-dims-na
array(1:3, c(2, NA))
#-- arr-error-dims-string
array(1:3, "a")
#-- arr-error-dimnames-extent
array(1:4, c(2, 2), list(c("a", "b", "c"), NULL))
#-- arr-error-dimnames-not-list
array(1:4, c(2, 2), "x")
#-- arr-dim-assign-forms
x <- 1:6; dim(x) <- c(2, 3); x; x <- 1:6; dim(x) <- 6; x; dim(x)
#-- arr-dim-assign-drops-names
x <- c(a = 1, b = 2); dim(x) <- 2; x; names(x)
#-- arr-dim-assign-null
x <- 1:6; dim(x) <- c(2, 3, 1); dim(x) <- NULL; x
#-- arr-dim-assign-truncates
x <- 1:6; dim(x) <- c(2.9, 3); dim(x)
#-- arr-dim-assign-reshape
x <- 1:6; dim(x) <- c(1, 2, 3); dim(x); x; dim(x) <- c(3, 2); x
#-- arr-dim-assign-error-product
x <- 1:6; dim(x) <- c(2, 4)
#-- arr-dim-assign-error-negative
x <- 1:6; dim(x) <- c(-2, -3)
#-- arr-dim-assign-error-na
x <- 1:6; dim(x) <- c(NA, 3)
#-- arr-dim-assign-error-string
x <- 1:6; dim(x) <- "a"
#-- arr-dim-assign-error-empty
x <- 1:6; dim(x) <- numeric(0)
#-- arr-queries
a <- array(1:24, 2:4); length(a); dim(a); typeof(a); sum(a); max(a); mean(a); is.array(a); class(a); prod(array(1:8, c(2, 2, 2))); min(a)
#-- arr-is-array
is.array(1:3); is.array(matrix(1)); is.array(array(1:3)); class(array(1:3)); names(array(1:3))
#-- arr-arithmetic
a <- array(1:8, c(2, 2, 2)); a * 2; a + a; -a; a / 2; a ^ 2; 10 - a
#-- arr-arithmetic-recycling
array(1:8, c(2, 2, 2)) + 1:2; a <- array(1:8, c(2, 2, 2)); a + 1:3
#-- arr-arithmetic-non-conformable
array(1:8, c(2, 2, 2)) + array(1:8, c(2, 4))
#-- arr-arithmetic-matrix
a <- array(1:8, c(2, 2, 2)); a + matrix(1:4, 2)
#-- arr-comparisons
a <- array(1:8, c(2, 2, 2)); a == 1; a != 2; a < 3; a >= 7; !(a > 4)
#-- arr-na-arithmetic
a <- array(c(1.5, NA, 3, 4), c(1, 2, 2)); a > 2; a * a; a - 1; a / 0; 2 ^ a
#-- arr-one-dim-names
a <- array(1:3, 3, list(c("x", "y", "z"))); names(a); a + 1; a == 2; -a
#-- arr-one-dim-mixed
array(1:3) == 1:3; array(1:3) + c(a = 1, b = 2, c = 3)
#-- arr-strings-compare
a <- array(c("a", "b", "cc", "d"), c(1, 2, 2)); a; a == "a"
#-- arr-nrow-ncol
a <- array(1:24, 2:4); nrow(a); ncol(a); b <- array(1:3); nrow(b); ncol(b)
#-- arr-dim-assign-null-drops-names
x <- c(a = 1, b = 2); dim(x) <- NULL; x; names(x); x["a"]
#-- arr-dimnames-empty-entry
array(1:4, c(2, 2), dimnames = list(character(0), NULL)); array(1:4, c(2, 2), dimnames = list(c("a", "b"), character(0)))
#-- arr-print-na-heading
array(1:2, c(1, 1, 2), list(NULL, NULL, c("k", NA)))
#-- arr-dim-assign-warns-once
x <- 1:4; dim(x) <- c("bad", "worse")
#-- arr-dims-one-bad
array(1:4, c("2", "bad"))
#-- arr-force-data-first
x <- 1; array(dim = {x <- 2; 2}, data = x)
#-- arr-force-order-effects
array(dim = {cat("D"); 2}, data = {cat("A"); 1})
#-- arr-force-dimnames-after-data
x <- 1; array(dimnames = {x <- 2; NULL}, data = x, dim = 2)
#-- mat-force-data-first
x <- 1; matrix(ncol = {x <- 2; 2}, data = x)
#-- mat-force-order-effects
matrix(ncol = {cat("C"); 2}, nrow = {cat("R"); 1}, data = {cat("A"); 1})
#-- arr-max-print-one-dim
options(max.print = 3); print(array(1:8, 8)); array(c(2.5, 1, 7, 4, 3), 5); array(1:4, 4); array(1:3, 3)
#-- arr-max-print-one-dim-names
options(max.print = 3); array(1:8, 8, list(letters[1:8])); array(c("x", "y", "z", "w", "v"), 5)
#-- arr-max-print-zero
options(max.print = 1); array(1:3, 3); array(1:2, 2, list(c("a", "b")))
#-- arr-max-print-slices-fit
options(max.print = 3); array(1:3, c(1, 1, 3)); options(max.print = 8); array(1:8, c(2, 2, 2))
#-- arr-classed-dim-not-gated
d <- as.Date(0) + table(c("a", "b", "b")); as.character(d); inherits(d, "Date"); class(d)
#-- arr-aggregate-shadowed-is-array
`is.array` <- sum; aggregate(1:2, list(g = 1:2), FUN = "is.array"); aggregate(y ~ g, data.frame(y = 1:2, g = 1:2), FUN = "is.array"); aggregate(data.frame(y = 1:2), list(g = 1:2), FUN = "is.array")
#-- arr-date-table-compare-ops
d <- as.Date(0) + table(c("a", "b", "b")); t <- table(c("a", "b", "b")); sum(d == d, t); d + (d == d); any(d == d); all(d == d, t); l <- d == d; if (all(l)) 1 else 2; which.max(l); as.integer(l); paste(l); median(l); order(l)
#-- arr-plain-array-coercions
a <- array(c(3, 1, 2, 5, 4, 6, 8, 7), c(2, 2, 2), list(c("p", "q"), c("r", "s"), c("u", "v"))); any(a > 3); as.character(a); which.min(a); seq_along(a); isTRUE(a); toupper(a); order(a, decreasing = TRUE); median(a); b <- array(c(TRUE, FALSE, TRUE), 3, list(c("x", "y", "z"))); which.max(b); as.numeric(b); invisible(b); is.null(dim(paste(b)))
#-- arr-date-dim-label-lookup
d <- as.Date(0) + table(c("a", "b", "b")); d["b"]; d[c("b", "a")]; (d - d)["b"]; x <- d + array(c(1, 2), 2, list(c("x", "y"))); x["b"]; x[c("a", "zz")]; x <- d + (d == d); x["b"]; x <- d + 1:2; x["b"]
#-- arr-date-table-factor-na-rm
d <- as.Date(0) + table(c("a", "b", "b")); t <- table(c("a", "b", "b")); sum(d == d, na.rm = factor("a")); max(d == d, t, na.rm = factor("a"))
#-- arr-date-one-extent-names
d <- as.Date(0) + table(c("a", "b", "b")); format(d); weekdays(d); months(d); rev(d); rep(d, 2); rep(d, each = 2); rep(d - d, 2); e <- d + array(1:2, 2L); e["b"]; rep(e, 2L); rep(as.Date("2020-01-01"), 2); names(d) <- c("u", "v"); d["v"]; d[1]; d["b"]; d[2:1]; format(d); names(d) <- NULL; d["b"]; d; names(d)
#-- arr-names-assign-one-extent
x <- array(1:2, 2, list(c("p", "q"))); names(x) <- c("u", "v"); x; names(x); names(x) <- "z"; x; names(x) <- NULL; x; y <- array(1:8, c(2, 2, 2)); names(y) <- letters[1:8]; names(y); dim(y)
#-- arr-date-one-extent-kept
d <- as.Date(0) + table(c("a", "b", "b")); n <- d - d; n; rev(n); n[2:1]; n["b"]; d[2:1] - d; dim(d[2:1]); dim(d[2]); d[c("a", "zz")]; d2 <- as.Date(0) + table(g = c("a", "b", "b")); d2[2:1]; (d2 - d2)[2:1]; d2 - d2
#-- arr-date-plus-array
d <- as.Date(0) + array(c(1L, 2L), 2L, list(c("a", "b"))); d["b"]; d; rep(d, 2L); x <- as.Date(0) + array(c(1L, 2L), 2L); rep(x, 2L); x[2]; format(x); weekdays(x); dim(x); paste(as.Date(0) + array(c(1L, 2L), c(1L, 1L, 2L), list("a", "b", c("c", "d")))); as.Date(0) + array(1:8, c(2, 2, 2)); as.Date(0) - array(1:2, 2); as.Date(0) > array(1:2, 2)
#-- arr-date-table-paste
d <- as.Date(0) + table(c("a", "b", "b")); paste(d, d == d); paste(d - d, d == d); paste(as.Date(0), array(1:2, 2)); paste(day = as.Date(0), array(1:2, 2L)); x <- as.Date(0) + (d == d); x; x["b"]; rep(x, 2); (d == d) + as.Date(0)
#-- arr-names-assign-classed
x <- 1:2; names(x) <- factor(c("a", "b")); x; names(x) <- as.Date(0:1); names(x); y <- array(1:2, 2); names(y) <- factor(c("a", "b")); y; names(y) <- as.Date(c(0, NA)); names(y); z <- array(1:8, c(2, 2, 2)); names(z) <- factor(letters[1:8]); names(z); w <- 1:2; names(w) <- as.Date(0:1) - as.Date(0); names(w)
#-- arr-as-vector-and-controls
d <- as.Date(0) + table(c("a", "b", "b")); as.vector(rev(d > as.Date(1L))); as.vector(d == d); as.vector(array(1:8, c(2, 2, 2))); as.vector(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))); min(d == d, na.rm = as.Date(1)); max(d == d, na.rm = as.Date(1) - as.Date(0)); a <- array(integer(0), 0L); names(a) <- character(0); is.null(names(rev(a))); is.null(names(a))
#-- arr-date-text-far-days
x <- as.Date(c(1e6, 2932897, 1e12, -1e12, 1e15, NA, NaN, Inf)); as.character(x); paste(x); a <- 1; names(a) <- as.Date(1e12); names(a); b <- array(1:2, 2); names(b) <- as.Date(c(1e12, 0)); names(b)
#-- arr-date-extremes-unique-sort
d <- as.Date(0) + table(c("a", "b", "b")); e <- as.Date(0) + array(1:2, 2L, list(c("a", "b"))); max(d); min(d); max(e, na.rm = TRUE); max(as.Date(0:2)); min(as.Date(c(0, NA)), na.rm = TRUE); max(as.Date(0), 5); max(1, as.Date(5)); typeof(max(as.Date(0L:2L))); max(d == d, d); unique(e); unique(as.Date(c(0, 0, 1))); rep_len(e, 3L); rep_len(as.Date(c(a = 0, b = 1)), 3); sort(d); names(sort(e)); sort(d, decreasing = TRUE); rev(sort(d)); class(rep(as.Date(0) + array(integer(0), 0L), length.out = 2L)); unique(d - d); sort(d - d)
#-- arr-date-extremes-mixed
d <- as.Date(0) + table(c("a", "b", "b")); max(as.Date(0), matrix(1:4, 2)); max(d, d == d); max(as.Date(0), array(1:2, 2)); min(day = as.Date(5), array(1:2, 2L)); as.numeric(max(as.Date(1), na.rm = 1i)); typeof(max(as.Date(0L:1L), NA)); max(as.Date(numeric(0)), NULL); min(as.Date(numeric(0)), na.rm = TRUE); x <- 1; names(x) <- as.Date(0) + NA_complex_; names(x); e <- as.Date(0) + array(integer(0), 0L); dim(rep_len(e, 0L)); names(e) <- character(0); attr(e, "dimnames"); is.null(names(e))
#-- arr-date-extremes-names-and-empty
max(a = as.Date(numeric(0)), b = integer(0)); d <- as.Date(0) + array(integer(0), 0L); names(d) <- character(0); names(d) <- NULL; is.null(attr(d, "dimnames")); x <- as.Date(0) + rep(NA_complex_, 3); as.character(x)
#-- arr-print-zero-later-extent
x <- array(integer(0), c(2L, 2L, 0L)); x; rev(x); print(array(numeric(0), c(2L, 3L, 0L, 2L))); array(character(0), c(0L, 2L, 0L)); array(complex(0), c(0L, 0L, 0L)); array(logical(0), c(2L, 0L, 0L))
#-- arr-print-zero-later-extent-dimnames
array(integer(0), c(2L, 2L, 0L), list(c("a", "b"), c("x", NA), NULL)); array(character(0), c(2L, 2L, 0L), list(c(NA, "b\n"), NULL, character(0))); array(integer(0), c(0L, 2L, 0L), list(character(0), c("x", "y"), NULL)); array(numeric(0), c(1L, 1L, 1L, 0L), list("r", "c", "s", NULL))
#-- arr-print-zero-later-extent-wide
options(width = 79); array(integer(0), c(2L, 30L, 0L)); array(character(0), c(2L, 30L, 0L), list(c("a", "bb"), NULL, NULL)); options(width = 80); array(integer(0), c(2L, 30L, 0L))
#-- arr-print-zero-later-extent-row-width
options(width = 15L); array(integer(), c(9L, 2L, 0L)); options(width = 80L); array(integer(), c(8L, 2L, 0L)); array(integer(), c(10L, 1L, 0L)); array(integer(), c(99L, 1L, 0L)); array(integer(), c(9L, 0L, 0L))
#-- subassign-keeps-matrix
m <- matrix(1:4, 2); m[1] <- 9L; m
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", "y"))); m[2] <- 0L; m
m <- matrix(1:6, 2); m[m > 3] <- 0L; m
m <- matrix(1:4, 2); m[1] <- "a"; m
m <- matrix(1:4, 2); m[[3]] <- 99L; m
m <- matrix(1:4, 2); m[-1] <- 0L; m
m <- matrix(1:4, 2); m[] <- 0L; m
m <- matrix(1:4, 2); m[6] <- 1L; m
#-- subassign-empty-keeps-matrix
m <- matrix(1:4, 2); m[0L] <- numeric(0); dim(m); m
m <- matrix(1:4, 2); m[matrix(c(TRUE, FALSE, TRUE, FALSE), 2)] <- 0L; m
#-- subassign-matrix-coordinates-refused
m <- matrix(1:4, 2); m[matrix(c(1L, 2L), nrow = 1L)] <- 9L; m
