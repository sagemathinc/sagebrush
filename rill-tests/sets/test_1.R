#-- union-numbers
r <- union(c(3, 1, 2, 3), c(2, 4, 4))
r
typeof(r)
names(r)
#-- setdiff-numbers
r <- setdiff(c(3, 1, 2, 3), c(2, 4, 4))
r
typeof(r)
names(r)
#-- intersect-numbers
r <- intersect(c(3, 1, 2, 3), c(2, 4, 4))
r
typeof(r)
names(r)
#-- element-numbers
r <- is.element(c(3, 1, 2, 3), c(2, 4, 4))
r
typeof(r)
names(r)
#-- union-int-double
r <- union(1:3, c(2.5, 1))
r
typeof(r)
names(r)
#-- setdiff-int-double
r <- setdiff(1:3, c(2.5, 1))
r
typeof(r)
names(r)
#-- intersect-int-double
r <- intersect(1:3, c(2.5, 1))
r
typeof(r)
names(r)
#-- element-int-double
r <- is.element(1:3, c(2.5, 1))
r
typeof(r)
names(r)
#-- union-int-int
r <- union(c(5L, 2L), 2:4)
r
typeof(r)
names(r)
#-- setdiff-int-int
r <- setdiff(c(5L, 2L), 2:4)
r
typeof(r)
names(r)
#-- intersect-int-int
r <- intersect(c(5L, 2L), 2:4)
r
typeof(r)
names(r)
#-- element-int-int
r <- is.element(c(5L, 2L), 2:4)
r
typeof(r)
names(r)
#-- union-strings
r <- union(c("b", "a", "b"), c("a", "c"))
r
typeof(r)
names(r)
#-- setdiff-strings
r <- setdiff(c("b", "a", "b"), c("a", "c"))
r
typeof(r)
names(r)
#-- intersect-strings
r <- intersect(c("b", "a", "b"), c("a", "c"))
r
typeof(r)
names(r)
#-- element-strings
r <- is.element(c("b", "a", "b"), c("a", "c"))
r
typeof(r)
names(r)
#-- union-number-string
r <- union(c(0.1 + 0.2, 1e15, 1), c("0.3", "1e+15", "x"))
r
typeof(r)
names(r)
#-- setdiff-number-string
r <- setdiff(c(0.1 + 0.2, 1e15, 1), c("0.3", "1e+15", "x"))
r
typeof(r)
names(r)
#-- intersect-number-string
r <- intersect(c(0.1 + 0.2, 1e15, 1), c("0.3", "1e+15", "x"))
r
typeof(r)
names(r)
#-- element-number-string
r <- is.element(c(0.1 + 0.2, 1e15, 1), c("0.3", "1e+15", "x"))
r
typeof(r)
names(r)
#-- union-logical-int
r <- union(c(TRUE, NA, FALSE), c(1L, 7L))
r
typeof(r)
names(r)
#-- setdiff-logical-int
r <- setdiff(c(TRUE, NA, FALSE), c(1L, 7L))
r
typeof(r)
names(r)
#-- intersect-logical-int
r <- intersect(c(TRUE, NA, FALSE), c(1L, 7L))
r
typeof(r)
names(r)
#-- element-logical-int
r <- is.element(c(TRUE, NA, FALSE), c(1L, 7L))
r
typeof(r)
names(r)
#-- union-missing
r <- union(c(NA, NaN, 1), c(NaN, 2))
r
typeof(r)
names(r)
#-- setdiff-missing
r <- setdiff(c(NA, NaN, 1), c(NaN, 2))
r
typeof(r)
names(r)
#-- intersect-missing
r <- intersect(c(NA, NaN, 1), c(NaN, 2))
r
typeof(r)
names(r)
#-- element-missing
r <- is.element(c(NA, NaN, 1), c(NaN, 2))
r
typeof(r)
names(r)
#-- union-complex
r <- union(c(1i, 2+0i), c(2, NA))
r
typeof(r)
names(r)
#-- setdiff-complex
r <- setdiff(c(1i, 2+0i), c(2, NA))
r
typeof(r)
names(r)
#-- intersect-complex
r <- intersect(c(1i, 2+0i), c(2, NA))
r
typeof(r)
names(r)
#-- element-complex
r <- is.element(c(1i, 2+0i), c(2, NA))
r
typeof(r)
names(r)
#-- union-names
r <- union(c(a = 1, b = 2), c(z = 2, y = 3))
r
typeof(r)
names(r)
#-- setdiff-names
r <- setdiff(c(a = 1, b = 2), c(z = 2, y = 3))
r
typeof(r)
names(r)
#-- intersect-names
r <- intersect(c(a = 1, b = 2), c(z = 2, y = 3))
r
typeof(r)
names(r)
#-- element-names
r <- is.element(c(a = 1, b = 2), c(z = 2, y = 3))
r
typeof(r)
names(r)
#-- union-matrix
r <- union(matrix(1:4, 2), c(2L, 9L))
r
typeof(r)
names(r)
#-- setdiff-matrix
r <- setdiff(matrix(1:4, 2), c(2L, 9L))
r
typeof(r)
names(r)
#-- intersect-matrix
r <- intersect(matrix(1:4, 2), c(2L, 9L))
r
typeof(r)
names(r)
#-- element-matrix
r <- is.element(matrix(1:4, 2), c(2L, 9L))
r
typeof(r)
names(r)
#-- union-empty-left
r <- union(integer(0), c("a", "b"))
r
typeof(r)
names(r)
#-- setdiff-empty-left
r <- setdiff(integer(0), c("a", "b"))
r
typeof(r)
names(r)
#-- intersect-empty-left
r <- intersect(integer(0), c("a", "b"))
r
typeof(r)
names(r)
#-- element-empty-left
r <- is.element(integer(0), c("a", "b"))
r
typeof(r)
names(r)
#-- union-empty-right
r <- union(c(1.5, 2), character(0))
r
typeof(r)
names(r)
#-- setdiff-empty-right
r <- setdiff(c(1.5, 2), character(0))
r
typeof(r)
names(r)
#-- intersect-empty-right
r <- intersect(c(1.5, 2), character(0))
r
typeof(r)
names(r)
#-- element-empty-right
r <- is.element(c(1.5, 2), character(0))
r
typeof(r)
names(r)
#-- union-null-right
r <- union(c(2, 2, 1), NULL)
r
typeof(r)
names(r)
#-- setdiff-null-right
r <- setdiff(c(2, 2, 1), NULL)
r
typeof(r)
names(r)
#-- intersect-null-right
r <- intersect(c(2, 2, 1), NULL)
r
typeof(r)
names(r)
#-- element-null-right
r <- is.element(c(2, 2, 1), NULL)
r
typeof(r)
names(r)
#-- union-null-left
r <- union(NULL, 1:2)
r
typeof(r)
names(r)
#-- setdiff-null-left
r <- setdiff(NULL, 1:2)
r
typeof(r)
names(r)
#-- intersect-null-left
r <- intersect(NULL, 1:2)
r
typeof(r)
names(r)
#-- element-null-left
r <- is.element(NULL, 1:2)
r
typeof(r)
names(r)
#-- union-factors
r <- union(factor(c("a", "b", "a")), factor(c("c", "b")))
r
typeof(r)
names(r)
#-- setdiff-factors
r <- setdiff(factor(c("a", "b", "a")), factor(c("c", "b")))
r
typeof(r)
names(r)
#-- intersect-factors
r <- intersect(factor(c("a", "b", "a")), factor(c("c", "b")))
r
typeof(r)
names(r)
#-- element-factors
r <- is.element(factor(c("a", "b", "a")), factor(c("c", "b")))
r
typeof(r)
names(r)
#-- union-factor-string
r <- union(factor(c("a", "b", NA)), c("b", NA))
r
typeof(r)
names(r)
#-- setdiff-factor-string
r <- setdiff(factor(c("a", "b", NA)), c("b", NA))
r
typeof(r)
names(r)
#-- intersect-factor-string
r <- intersect(factor(c("a", "b", NA)), c("b", NA))
r
typeof(r)
names(r)
#-- element-factor-string
r <- is.element(factor(c("a", "b", NA)), c("b", NA))
r
typeof(r)
names(r)
#-- union-string-factor
r <- union(c("q", "b"), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- setdiff-string-factor
r <- setdiff(c("q", "b"), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- intersect-string-factor
r <- intersect(c("q", "b"), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- element-string-factor
r <- is.element(c("q", "b"), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- union-ordered
r <- union(factor(1:2, ordered = TRUE), factor(2:1, levels = 1:2, ordered = TRUE))
r
typeof(r)
names(r)
#-- setdiff-ordered
r <- setdiff(factor(1:2, ordered = TRUE), factor(2:1, levels = 1:2, ordered = TRUE))
r
typeof(r)
names(r)
#-- intersect-ordered
r <- intersect(factor(1:2, ordered = TRUE), factor(2:1, levels = 1:2, ordered = TRUE))
r
typeof(r)
names(r)
#-- element-ordered
r <- is.element(factor(1:2, ordered = TRUE), factor(2:1, levels = 1:2, ordered = TRUE))
r
typeof(r)
names(r)
#-- union-ordered-levels
r <- union(factor(1:2, ordered = TRUE), factor(2:3, ordered = TRUE))
r
typeof(r)
names(r)
#-- setdiff-ordered-levels
r <- setdiff(factor(1:2, ordered = TRUE), factor(2:3, ordered = TRUE))
r
typeof(r)
names(r)
#-- intersect-ordered-levels
r <- intersect(factor(1:2, ordered = TRUE), factor(2:3, ordered = TRUE))
r
typeof(r)
names(r)
#-- element-ordered-levels
r <- is.element(factor(1:2, ordered = TRUE), factor(2:3, ordered = TRUE))
r
typeof(r)
names(r)
#-- union-ordered-plain
r <- union(factor("a", levels = c("a", "b"), ordered = TRUE), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- setdiff-ordered-plain
r <- setdiff(factor("a", levels = c("a", "b"), ordered = TRUE), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- intersect-ordered-plain
r <- intersect(factor("a", levels = c("a", "b"), ordered = TRUE), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- element-ordered-plain
r <- is.element(factor("a", levels = c("a", "b"), ordered = TRUE), factor("b", levels = c("z", "b")))
r
typeof(r)
names(r)
#-- union-dates
r <- union(as.Date(c("2024-01-02", "2024-01-01", "2024-01-02")), as.Date(c("2024-01-01", NA)))
r
typeof(r)
names(r)
#-- setdiff-dates
r <- setdiff(as.Date(c("2024-01-02", "2024-01-01", "2024-01-02")), as.Date(c("2024-01-01", NA)))
r
typeof(r)
names(r)
#-- intersect-dates
r <- intersect(as.Date(c("2024-01-02", "2024-01-01", "2024-01-02")), as.Date(c("2024-01-01", NA)))
r
typeof(r)
names(r)
#-- element-dates
r <- is.element(as.Date(c("2024-01-02", "2024-01-01", "2024-01-02")), as.Date(c("2024-01-01", NA)))
r
typeof(r)
names(r)
#-- union-date-number
r <- union(as.Date("2024-01-02"), c(19724, 1))
r
typeof(r)
names(r)
#-- setdiff-date-number
r <- setdiff(as.Date("2024-01-02"), c(19724, 1))
r
typeof(r)
names(r)
#-- intersect-date-number
r <- intersect(as.Date("2024-01-02"), c(19724, 1))
r
typeof(r)
names(r)
#-- element-date-number
r <- is.element(as.Date("2024-01-02"), c(19724, 1))
r
typeof(r)
names(r)
#-- union-date-string
r <- union(as.Date("2024-01-02"), "2024-01-02")
r
typeof(r)
names(r)
#-- setdiff-date-string
r <- setdiff(as.Date("2024-01-02"), "2024-01-02")
r
typeof(r)
names(r)
#-- intersect-date-string
r <- intersect(as.Date("2024-01-02"), "2024-01-02")
r
typeof(r)
names(r)
#-- element-date-string
r <- is.element(as.Date("2024-01-02"), "2024-01-02")
r
typeof(r)
names(r)
#-- union-difftime
r <- union(as.Date(c("2024-01-02", "2024-01-03")) - as.Date("2024-01-01"), as.Date("2024-01-02") - as.Date("2024-01-01"))
r
typeof(r)
names(r)
#-- setdiff-difftime
r <- setdiff(as.Date(c("2024-01-02", "2024-01-03")) - as.Date("2024-01-01"), as.Date("2024-01-02") - as.Date("2024-01-01"))
r
typeof(r)
names(r)
#-- intersect-difftime
r <- intersect(as.Date(c("2024-01-02", "2024-01-03")) - as.Date("2024-01-01"), as.Date("2024-01-02") - as.Date("2024-01-01"))
r
typeof(r)
names(r)
#-- element-difftime
r <- is.element(as.Date(c("2024-01-02", "2024-01-03")) - as.Date("2024-01-01"), as.Date("2024-01-02") - as.Date("2024-01-01"))
r
typeof(r)
names(r)
#-- union-table
r <- union(table(c("a", "b", "b")), 2)
r
typeof(r)
names(r)
#-- setdiff-table
r <- setdiff(table(c("a", "b", "b")), 2)
r
typeof(r)
names(r)
#-- intersect-table
r <- intersect(table(c("a", "b", "b")), 2)
r
typeof(r)
names(r)
#-- element-table
r <- is.element(table(c("a", "b", "b")), 2)
r
typeof(r)
names(r)
#-- union-asis
r <- union(I(c("a", "b")), I("b"))
r
typeof(r)
names(r)
#-- setdiff-asis
r <- setdiff(I(c("a", "b")), I("b"))
r
typeof(r)
names(r)
#-- intersect-asis
r <- intersect(I(c("a", "b")), I("b"))
r
typeof(r)
names(r)
#-- element-asis
r <- is.element(I(c("a", "b")), I("b"))
r
typeof(r)
names(r)
#-- union-zero
r <- union(c(0, -0), c(-0, 3))
r
typeof(r)
names(r)
#-- setdiff-zero
r <- setdiff(c(0, -0), c(-0, 3))
r
typeof(r)
names(r)
#-- intersect-zero
r <- intersect(c(0, -0), c(-0, 3))
r
typeof(r)
names(r)
#-- element-zero
r <- is.element(c(0, -0), c(-0, 3))
r
typeof(r)
names(r)
#-- union-array
r <- union(array(1:8, c(2, 2, 2)), c(8, 3))
r
typeof(r)
names(r)
#-- setdiff-array
r <- setdiff(array(1:8, c(2, 2, 2)), c(8, 3))
r
typeof(r)
names(r)
#-- intersect-array
r <- intersect(array(1:8, c(2, 2, 2)), c(8, 3))
r
typeof(r)
names(r)
#-- element-array
r <- is.element(array(1:8, c(2, 2, 2)), c(8, 3))
r
typeof(r)
names(r)
#-- columns
setdiff(names(mtcars), c("mpg", "cyl"))
intersect(names(mtcars), c("wt", "zz", "mpg"))
#-- reduce
Reduce(intersect, list(1:5, 2:6, 3:9))
Reduce(union, list(1, 2:3, "a"))
sapply(list(1:3, 2:4), setdiff, 2L)
do.call(union, list(1:2, 3))
#-- order-of-arguments
g <- function(n, v) { cat(n, ""); v }
union(g("x", 1:2), g("y", 2:3))
union(y = g("y", 1:2), x = g("x", 2:3))
setdiff(y = g("y", 1:2), x = g("x", 2:3))
intersect(g("x", 1:2), g("y", 2:3))
is.element(g("x", 1:2), g("y", 2:3))
#-- y-not-needed
setdiff(NULL, stop("y"))
intersect(NULL, stop("y"))
tryCatch(union(NULL, stop("y")), error = function(e) conditionMessage(e))
tryCatch(setdiff(1, stop("y")), error = function(e) conditionMessage(e))
tryCatch(intersect(integer(0), stop("y")), error = function(e) conditionMessage(e))
#-- arguments-116
tryCatch(union(1), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-117
tryCatch(setdiff(y = 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-118
tryCatch(intersect(1), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-119
tryCatch(is.element(1), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-120
tryCatch(is.element(set = 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-121
tryCatch(union(1, 2, 3), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-122
tryCatch(setdiff(1, z = 3), error = function(e) cat(conditionMessage(e), "\n"))
#-- arguments-123
tryCatch(is.element(1, y = 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- in-functions
f <- function(a, b) {
  if (is.element(a, b)) "in" else setdiff(b, a)
}
f(1, 1:3)
f(9, 1:3)
lost <- function(have, want) want[!is.element(want, have)]
lost(c("a", "b"), c("b", "c", "c"))
length(union(1:1000, 500:1500))
#-- own-definition
union <- function(x, y) "mine"
union(1, 2)
rm(union)
union(1, 2)
#-- nested
nchar(union(c("ab", "c"), "def"))
sum(setdiff(1:10, seq(2, 10, by = 2)))
rev(intersect(1:5, 5:3))
paste(setdiff(letters[1:4], "b"), collapse = "")
