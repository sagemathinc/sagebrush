# Rill corpus: matrix(dimnames =) with names. The list's names are kept (padded with "" to two) and print as
# titles: the columns' title on a line of its own, the rows' title before the column heads, the row labels indented
# by two; t() swaps them with their parts; elementwise operations keep them.
#-- mdn-both-titles
m <- matrix(1:4, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y")))
m
dimnames(m)
names(dimnames(m))
#-- mdn-one-title
matrix(1:6, 2, dimnames = list(rows = c("a", "b"), c("x", "y", "z")))
matrix(1:4, 2, dimnames = list(NULL, cols = c("x", "y")))
matrix(1:4, 2, dimnames = list(rows = c("a", "b")))
#-- mdn-null-parts
m <- matrix(1:4, 2, dimnames = list(rows = NULL, cols = NULL))
m
dimnames(m)
dimnames(matrix(1:4, 2, dimnames = list(a = NULL)))
#-- mdn-types
matrix(c(1.5, 2, 3, 4), 2, dimnames = list(r = c("a", "b"), c = c("x", "y")))
matrix(letters[1:4], 2, dimnames = list(r = c("a", "b"), c = c("x", "y")))
matrix(c(TRUE, NA, FALSE, TRUE), 2, dimnames = list(r = c("a", "b"), c = c("x", "y")))
#-- mdn-label-widths
matrix(1:4, 2, dimnames = list(r = c("alpha", "b"), c = c("x", "yy")))
matrix(1:4, 2, dimnames = list(longrowname = c("a", NA), c = c("x", NA)))
matrix(integer(0), 0, 2, dimnames = list(r = NULL, c = c("x", "y")))
#-- mdn-wrap
matrix(1:40, 2, dimnames = list(rows = c("a", "b"), cols = paste0("col", 1:20)))
#-- mdn-transpose
m <- matrix(1:4, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y")))
t(m)
t(t(m))
n <- matrix(1:4, 2, dimnames = list(rows = NULL, cols = NULL))
t(n)
dimnames(t(n))
#-- mdn-elementwise
m <- matrix(1:4, 2, dimnames = list(r = c("a", "b"), c = c("x", "y")))
m + 1L
m > 2
-m
sqrt(m)
is.na(m)
#-- mdn-wrap-boundary
options(width = 20)
matrix(1:4, 2, dimnames = list(verylongrowtitle = c("a", "b"), c = c("x", "y")))
matrix(integer(0), 0, 2, dimnames = list(verylongrowtitle = NULL, c = c("x", "y")))
options(width = 21)
matrix(1:4, 2, dimnames = list(verylongrowtitle = c("a", "b"), c = c("x", "y")))
matrix(integer(0), 0, 2, dimnames = list(verylongrowtitle = NULL, c = c("x", "y")))
#-- mdn-titles-raw
matrix(1:4, 2, dimnames = list("r\\s" = c("a", "b"), "q\"t" = c("x", "y")))
matrix(1:4, 2, dimnames = list("\\\\\\" = c("aaaaaa", "b"), c = c("x", "y")))
#-- matrix-dimnames-named-empty-list
z <- list(); names(z) <- character(0)
a <- matrix(1:4, 2, dimnames = z)
print(is.null(dimnames(a)))
print(dimnames(a + matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))))
print(dimnames(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)) + a))
b <- matrix(1:4, 2, dimnames = list(r = NULL, c = NULL)); print(dimnames(b)); print(dimnames(b + matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))))
print(dimnames(t(a))); print(dimnames(matrix(1:4, 2, dimnames = list())))
#-- mdn-no-rows-heading-width
# (over no rows an empty heading is as wide as an empty column of its type; NA and other names as they are)
g <- function(v, nm) matrix(v, 0, length(nm), dimnames = list(NULL, nm))
for (nm in list("", NA_character_, "a", "value", c("a", ""), c("", "a"), c("", NA), c(NA, ""), c("", ""), c("a b", "é"))) { print(g(integer(0), nm)); print(g(logical(0), nm)); print(g(double(0), nm)); print(g(character(0), nm)); print(g(complex(0), nm)) }
for (v in list(integer(0), logical(0), double(0), character(0), complex(0))) { print(matrix(v, 0, 2)); print(matrix(v, 0, 2, dimnames = list(R = NULL, C = c("", "x")))); print(matrix(v, 0, 2, dimnames = list(NULL, C = c(NA, "")))) }
#-- mdn-rows-empty-heading-width
for (v in list(1:2, c(TRUE, NA), c(1.5, 2), c("a", "b"), c(1i, 2))) { print(matrix(v, 1, 2, dimnames = list(NULL, c("", "a")))); print(matrix(v, 1, 2, dimnames = list("r", c(NA, "")))) }
