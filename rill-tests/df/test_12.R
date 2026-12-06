# merge() of two data frames (R 4.5.3): keys by name, position or flag; all, all.x and all.y; sort; suffixes; the
# rows' order and the key columns' types; a cross join; R's errors.
#-- merge-basic
a <- data.frame(id = c(3, 1, 2, 4), x = c("c", "a", "b", "d"))
b <- data.frame(id = c(1, 3, 3, 5), y = c(10, 30, 31, 50))
merge(a, b)
merge(a, b, all.x = TRUE)
merge(a, b, all.y = TRUE)
merge(a, b, all = TRUE)
#-- merge-unsorted
a <- data.frame(id = c(3, 1, 2, 4), x = c("c", "a", "b", "d"))
b <- data.frame(id = c(1, 3, 3, 5), y = c(10, 30, 31, 50))
merge(a, b, sort = FALSE)
merge(a, b, all = TRUE, sort = FALSE)
merge(data.frame(k = c(2, 1, 2), v = 1:3), data.frame(k = c(2, 3), w = 4:5), all = TRUE, sort = FALSE)
#-- merge-str
a <- data.frame(id = c(3, 1, 2, 4), x = c("c", "a", "b", "d"))
b <- data.frame(id = c(1, 3, 3, 5), y = c(10, 30, 31, 50))
str(merge(a, b, all = TRUE))
#-- merge-by-xy
a <- data.frame(id = c(3, 1, 2, 4), x = c("c", "a", "b", "d"))
b2 <- data.frame(key = c(1, 3), x = c("p", "q"))
merge(a, b2, by.x = "id", by.y = "key")
merge(a, b2, by.x = "id", by.y = "key", suffixes = c("_a", "_b"))
merge(a, b2, by.x = 1, by.y = 1, all.x = TRUE)
merge(data.frame(id = 1:3, v = 1:3), data.frame(key = c(1, 3), id = c(7, 8)), by.x = "id", by.y = "key")
#-- merge-two-keys
c1 <- data.frame(k1 = c(1, 1, 2, 2), k2 = c("u", "v", "u", "v"), p = 1:4)
c2 <- data.frame(k2 = c("v", "u", "v"), k1 = c(2, 1, 1), q = c(9, 8, 7))
merge(c1, c2)
merge(c1, c2, by = "k1")
merge(c1, c2, by = c("k2", "k1"), all = TRUE)
a <- data.frame(k1 = c(2, 1, 2, 1), k2 = c("a", "b", "b", "a"), p = 1:4)
b <- data.frame(k1 = c(1, 2, 1, 2), k2 = c("a", "a", "b", "b"), q = 5:8)
merge(a, b)
merge(a, b, sort = FALSE)
#-- merge-suffixes
merge(data.frame(id = 1:3, nm = c("a", "b", "c")), data.frame(id = c(1, 3), id2 = 1:2, nm = c("x", "y")), by = "id")
x <- data.frame(id = 1:3, v = c(10, 20, 30)); y <- data.frame(id = c(3, 1), v = c("c", "a"))
merge(x, y, by = "id")
merge(x, y, by = "id", suffixes = c("", ".new"))
#-- merge-cross
merge(data.frame(a = 1:2), data.frame(b = c("x", "y", "z")))
merge(data.frame(k = 1:2, v = 3:4), data.frame(k = 5:6, w = 7:8), by = NULL)
merge(data.frame(k = 1:2, v = 3:4), data.frame(k = 5:6, w = 7:8), by = character(0))
#-- merge-keys-na
d1 <- data.frame(id = c(NA, 1, 2), v = 1:3)
d2 <- data.frame(id = c(2, NA), w = c("t", "n"))
merge(d1, d2)
merge(d1, d2, all = TRUE)
merge(data.frame(k = c(2, NaN, NA), a = 1:3), data.frame(k = c(NA, NaN, 2), b = 4:6))
merge(data.frame(k = c(1, NA, 2, NA), j = c("a", "b", NA, NA), v = 1:4),
      data.frame(k = c(NA, 1, NA, 2), j = c(NA, "a", "b", NA), w = 5:8), all = TRUE)
#-- merge-key-values
merge(data.frame(k = 0.1 + 0.2, a = 1), data.frame(k = 0.3, b = 2))
merge(data.frame(k = c(10, 9, 100), v = 1:3), data.frame(k = c(9, 100, 10), w = 4:6))
merge(data.frame(k = c("b", "B", "a"), a = 1:3), data.frame(k = c("a", "B", "b", "A"), b = 4:7), all = TRUE)
merge(data.frame(k = c(TRUE, FALSE), a = 1:2), data.frame(k = c(FALSE, TRUE, NA), b = 4:6), all = TRUE)
merge(data.frame(k = c(TRUE, FALSE), v = 1:2), data.frame(k = c(1, 0), w = 3:4))
#-- merge-key-types
str(merge(data.frame(k = 1L, a = 1), data.frame(k = 1, b = 2)))
str(merge(data.frame(k = 1L, a = 1), data.frame(k = 1, b = 2), all = TRUE))
str(merge(data.frame(k = 1L, a = 1), data.frame(k = 1.5, b = 2), all = TRUE))
str(merge(data.frame(k = c(TRUE, FALSE), v = 1:2), data.frame(k = c(1L, 5L), w = 3:4), all = TRUE))
str(merge(data.frame(k = c(1L, 2L), v = factor(c("p", "q"))), data.frame(k = c(1L, 5L), w = c("s", "t")), all = TRUE))
#-- merge-many
merge(data.frame(k = c(1, 1), v = 1:2), data.frame(k = c(1, 1), w = 3:4))
merge(data.frame(k = c(3, 1)), data.frame(k = c(1, 3, 3)))
#-- merge-empty
merge(data.frame(k = 1:3, v = 1:3), data.frame(k = 5:6, w = 1:2))
str(merge(data.frame(k = 1:3, v = 1:3), data.frame(k = 5:6, w = 1:2)))
#-- merge-mtcars
cars <- data.frame(cyl = c(4, 6, 8), kind = c("small", "medium", "large"))
m <- merge(mtcars[1:6, c("mpg", "cyl")], cars)
m
nrow(m)
#-- merge-error-by
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = "nope")
#-- merge-error-by-y
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by.x = "id", by.y = "nope")
#-- merge-error-by-lengths
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by.x = "id", by.y = c("id", "y"))
#-- merge-error-by-number
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = 5)
#-- merge-error-by-flag
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = TRUE)
#-- merge-by-flags
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = c(TRUE, FALSE))
#-- merge-more
merge(data.frame(k = numeric(0), v = character(0)), data.frame(k = c(1, 2), w = 3:4), all = TRUE)
merge(data.frame(a = c(1, 2), b = c("x", "y"), v = 1:2), data.frame(bb = c("y", "x"), aa = c(2, 1), w = 3:4),
      by.x = c("b", "a"), by.y = c("bb", "aa"))
merge(data.frame(k = c("b", NA, "a"), v = 1:3), data.frame(k = c(NA, "a", "c"), w = 4:6), all = TRUE)
merge(data.frame(k = c(-0, Inf, -Inf), v = 1:3), data.frame(k = c(0, -Inf, Inf), w = 4:6))
merge(data.frame(k = c(1, 2), v = factor(c("p", "q"))), data.frame(k = c(3, 2), w = factor(c("s", "t"))), all = TRUE)
merge(data.frame(k = c(1, 2, 2, 3), v = 1:4), data.frame(k = c(2, 2, 3, 4), w = 5:8), all.x = TRUE, sort = FALSE)
merge(data.frame(k = c(1, 2)), data.frame(k = c(2, 1)), all = TRUE)
#-- merge-row-names
x <- data.frame(id = 1:3, v = c(10, 20, 30), row.names = c("p1", "p2", "p3"))
merge(x, data.frame(id = c(3, 1), w = c("c", "a")))
merge(mtcars[1:3, 1:3], mtcars[2:4, c(1, 4)])
#-- merge-common-columns
merge(data.frame(k = 1:2, v = 1:2), data.frame(k = 1:2, v = 3:4))
merge(data.frame(k = 1:2, v = 1:2), data.frame(k = 1:2, v = 3:4), by = "k")
#-- merge-composite-exact
merge(data.frame(k = c(1, 2), j = c("a", "b"), v = 1:2), data.frame(k = c(2, 1), j = c("b", "a"), w = 3:4))
merge(data.frame(k = c(TRUE, FALSE), j = 1, v = 1:2), data.frame(k = c(1, 0), j = 1, w = 3:4))
merge(data.frame(k = c(1L, 2L), j = 1, v = 1:2), data.frame(k = c(1, 2), j = 1, w = 3:4))
#-- merge-composite-print-alike
merge(data.frame(k = 0.1 + 0.2, j = 1, v = 10), data.frame(k = 0.3, j = 1, w = 20))
#-- merge-composite-na-text
merge(data.frame(k = c(NA, "a"), j = 1, v = 1:2), data.frame(k = c("NA", "a"), j = 1, w = 3:4))
#-- merge-composite-cr
merge(data.frame(k = c("a\rb", "a"), j = c("c", "b\rc"), v = 1:2), data.frame(k = "a", j = "b\rc", w = 3))
#-- merge-one-key-print-alike
merge(data.frame(k = 0.1 + 0.2, v = 10), data.frame(k = 0.3, w = 20))
#-- merge-error-by-inf
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = Inf)
#-- merge-error-by-negative
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = -1)
#-- merge-zero-columns
dim(merge(data.frame(k = 1:5)[FALSE], data.frame(k = 1)[FALSE]))
#-- merge-by-row-names
a <- data.frame(id = c(3, 1), x = c("c", "a")); b <- data.frame(id = c(1, 3), y = c(10, 30))
merge(a, b, by = 0)
#-- merge-long-suffix
sf <- paste(rep("s", 100000), collapse = "")
z <- merge(data.frame(k = 1, v = 10), data.frame(k = 1, v = 20), by = "k", suffixes = c(sf, ".y"))
c(dim(z), nchar(names(z)))
#-- merge-na-nan-order
merge(data.frame(k = c(NA, NaN, 1), v = 1:3), data.frame(k = c(1, NaN, NA), w = 4:6))
#-- merge-repeated-string-keys
k <- paste(rep("q", 1000), collapse = "")
x <- data.frame(k = rep(k, 100), v = 1:100)
dim(merge(x, x))
#-- merge-empty-right-keys
dim(merge(data.frame(k = numeric(0)), data.frame(k = (1:20000) + 0.5)))
#-- merge-composite-int-double
merge(data.frame(k = 1000000L, j = 1L, v = 1), data.frame(k = 1000000 + 2^(-32), j = 1L, w = 2))
#-- merge-cross-empty
class(merge(data.frame(a = integer(0)), data.frame(b = 1:2)))
#-- merge-composite-order
merge(data.frame(k = c(10, 9, 2), j = 1, v = 1:3), data.frame(k = c(9, 10, 2), j = 1, w = 4:6))
merge(data.frame(k = c(1, 1, 1), j = c(10, 9, 2), v = 1:3), data.frame(k = 1, j = c(9, 10, 2), w = 4:6))
merge(data.frame(k = c("b", "a", "B"), j = 1, v = 1:3), data.frame(k = c("a", "B", "b"), j = 1, w = 4:6))
merge(data.frame(k = c(-1, 2), j = 1, v = 1:2), data.frame(k = c(2, -1), j = 1, w = 3:4))
#-- merge-composite-na-nan-order
merge(data.frame(k = c(NA, NaN, 1), j = c(2, 1, 3), v = 1:3), data.frame(k = c(1, NaN, NA), j = c(3, 1, 2), w = 4:6))
#-- merge-composite-logical-number
merge(data.frame(k = c(TRUE, FALSE), j = 1, v = 1:2), data.frame(k = c(1, 0, 2), j = 1, w = 3:5), all = TRUE)
#-- merge-composite-outer-order
x <- data.frame(k = c(10, 9, 2), j = 1, v = 1:3)
y <- data.frame(k = c(9, 10), j = 1, w = 4:5)
merge(x, y, all.x = TRUE)
merge(y, x, all.y = TRUE)
merge(x, y, all = TRUE)
x2 <- data.frame(k = c(10, 9, 2, 1), j = c(1, 1, 2, 3), v = 1:4)
y2 <- data.frame(k = c(9, 10, 2, 5), j = c(1, 1, 2, 3), w = 5:8)
merge(x2, y2)
merge(x2, y2, all = TRUE)
merge(data.frame(k = c(1, 1, 1), j = c(10, 9, 2), v = 1:3), data.frame(k = 1, j = c(9, 10), w = 4:5), all.x = TRUE)
merge(data.frame(k = c(NA, NaN, 1), j = c(2, 1, 3), v = 1:3), data.frame(k = c(1, NaN, NA), j = c(3, 1, 2), w = 4:6), all = TRUE)
merge(data.frame(k = c("b", "a", "B"), j = 1, v = 1:3), data.frame(k = c("a", "b"), j = 1, w = 4:5), all.x = TRUE)
#-- merge-na-nan-joins
a <- data.frame(k = c(2, NaN, NA), v = 1:3)
b <- data.frame(k = c(NA, NaN, 2), w = 4:6)
merge(a, b, all = TRUE)
merge(b, a, all = TRUE)
a2 <- data.frame(k = c(NaN, NA, 2), j = c(2, 1, 3), v = 1:3)
b2 <- data.frame(k = c(2, NA, NaN), j = c(3, 1, 2), w = 4:6)
merge(a2, b2)
merge(a2, b2, all = TRUE)
a3 <- data.frame(k = c(NaN, NA, 2), v = 1:3)
b3 <- data.frame(k = c(2, NA, NaN, 7), w = 4:7)
merge(a3, b3, all = TRUE)
merge(a3, b3, all.x = TRUE)
#-- merge-composite-outer-unmatched-order
x <- data.frame(k = c(2, 10), j = 1)
y <- data.frame(k = c(2, 10, 3), j = 1)
merge(x, y, all = TRUE)$k
merge(x, y)$k
#-- merge-composite-outer-all-matched-order
x <- data.frame(k = c(2, 10), j = 1)
y <- x
merge(x, y, all = TRUE)$k
merge(x, y, all.x = TRUE)$k
merge(x, y, all.y = TRUE)$k
y3 <- data.frame(k = c(2, 10, 3), j = 1)
merge(x, y3, all.x = TRUE)$k
merge(x, y3, all.y = TRUE)$k
merge(y3, x, all.x = TRUE)$k
merge(y3, x, all.y = TRUE)$k
x4 <- data.frame(k = c(2, 10, 9, NA), j = 1)
merge(x4, x, all.x = TRUE)$k
#-- merge-composite-na-nan-next-key
y <- data.frame(k = c(1, 2), j = c(0, 1))
merge(data.frame(k = c(NA_real_, NaN, 2, NA_real_), j = c(10, 0, 1, 9)), y, all = TRUE)
merge(data.frame(k = c(NaN, NA), j = c(9, 0)), y, all = TRUE)
merge(data.frame(k = c(NaN, NA), j = c(5, 5)), y, all = TRUE)
merge(data.frame(k = c(3, 3, 3), j = c(NaN, NA, 2)), y, all = TRUE)
merge(data.frame(k = c(NaN, NA, 2), j = c(1, 1, 1)), data.frame(k = c(2, NA, NaN, 4), j = c(1, 2, 2, 1)), all.y = TRUE)
#-- merge-composite-scipen-no-order
options(scipen = 20)
merge(data.frame(k = numeric(0), j = integer(0)), data.frame(k = c(10, 2, 3), j = 1), all.x = TRUE)$k
merge(data.frame(k = 2, j = 1), data.frame(k = c(10, 2, 3), j = 1))$k
options(scipen = 0)
