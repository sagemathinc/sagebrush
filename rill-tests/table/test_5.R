#-- tab5-unary-logical
x <- as.table(matrix(c(TRUE, FALSE, NA, TRUE), 2))
class(-x)
-x
+x
-(-x)
do.call("-", list(x))
class(+x)
y <- as.table(array(c(TRUE, FALSE), c(2, 2, 2)))
class(-y)
-y
z <- as.table(matrix(1:4, 2))
class(-z)
-z
class(-as.table(matrix(c(1.5, 2), 1)))
#-- tab5-unary-named
a <- array(c(TRUE, FALSE), 2, dimnames = list(c("a", "b")))
-a
+a
sum(-a)
length(-a)
dim(-a)
names(-a)
max(-a)
as.numeric(-a)
(-a) + 1
x <- as.table(array(c(TRUE, FALSE, TRUE), 3))
class(-x)
-x
sum(-x)
(-x) * 2
-array(c(TRUE, FALSE), 2)
-array(1:2, 2, dimnames = list(c("a", "b")))
#-- tab5-match
x <- as.table(c(1, 2.5, 100000))
match(1, x)
match(x, c("1", "1e+05"))
"2.5" %in% x
1e5 %in% x
x %in% 1e5
match(as.table(c(0.1 + 0.2, 1)), c(0.3, 1))
match(0.1 + 0.2, c(0.3, 1))
match(c("b", "a"), as.table(matrix(c("a", "b", "c", NA), 2)))
match(TRUE, as.table(array(c(TRUE, FALSE), 2)))
match(1, as.table(array(c(TRUE, FALSE), 2)))
table(c(3, 3, 5)) %in% 2
match(NA, as.table(c(1, NA)))
#-- tab5-na-print
x <- as.table(matrix(c(1, NA, 300, NaN), 2))
print(x, na.print = "")
print(x, na.print = "-")
print(x, na.print = "missing")
print(as.table(matrix(c(1, 2, NA, NA), 2)), na.print = "-")
print(as.table(matrix(c(1, 2, NaN, NA), 2)), na.print = "ab")
print(as.table(c(1, NA, 300)), na.print = "")
print(as.table(c(1, NA, 300)), na.print = "none")
print(as.table(c(NA_real_, NA)), na.print = "x")
print(as.table(matrix(c("a", "bb", NA, "d"), 2)), na.print = "----")
print(as.table(matrix(c(TRUE, NA, NA, FALSE), 2)), na.print = "-")
print(as.table(array(c(1, 2, 3, NA, NA, NA, NA, NA), c(2, 2, 2))), na.print = "abc")
print(as.table(matrix(c(1L, NA, 300L, NA), 2)), na.print = "-----", right = FALSE)
print(as.table(c(1, NA)), na.print = "a\nb")
print(table(c("a", "b")), na.print = "-")
#-- tab5-na-print-summary
print(summary(iris), na.print = "")
x <- summary(data.frame(a = c(1, NA, 3), b = 1:3))
x
print(x, na.print = "")
print(x, na.print = "-")
print(x, na.print = "a string wider than its column")
#-- tab5-titles-unicode
for (s in c("a\u00a0b", "a\u3000b", "a\u202fb", "a\u200bb", "a\ufeffb", "a\ue000b", "\u00e9t\u00e9")) {
  d <- list(c("u", "v"), c("w", "x"))
  names(d) <- c(s, "col")
  print(as.table(matrix(1:4, 2, dimnames = d)))
  print(matrix(1:4, 2, dimnames = d))
  names(d) <- c("row", s)
  print(as.table(matrix(1:4, 2, dimnames = d)))
  d <- list(c("u", "v"))
  names(d) <- s
  print(as.table(array(1:2, 2, dimnames = d)))
}
#-- tab5-titles-3d
for (s in c("\u00e9t\u00e9", "a\u00a0b", "a\u200bb", "a\ue000b")) {
  d <- list(c("a", "b"), c("c", "d"), c("e", "f"))
  names(d) <- c("p", "q", s)
  print(array(1:8, c(2, 2, 2), dimnames = d))
  print(as.table(array(1:8, c(2, 2, 2), dimnames = d)))
  names(d) <- c(s, "q", "r")
  print(array(1:8, c(2, 2, 2), dimnames = d))
  names(d) <- c("p", s, "r")
  print(as.table(array(1:8, c(2, 2, 2), dimnames = d)))
}
#-- tab5-outer
x <- table(g = c("a", "b", "a"))
outer(x, 1:2)
outer(1:2, x)
outer(x, x)
outer(x, c(u = 1, v = 2), "+")
x %o% 1:3
dimnames(outer(x, 1:2))
dimnames(outer(table(c("a", "b")), 1:2))
class(outer(x, x))
outer(x, table(h = c(1, 1, 2)), "-")
outer(as.table(c(1.5, 2)), 1:2)
#-- tab5-kept-class-refused
x <- as.table(array(c("Ab", "cD"), 2))
tolower(x)
toupper(x)
class(trimws(x))
class(substr(x, 1, 1))
#-- tab5-kept-names-refused
which(as.table(array(c(TRUE, FALSE, TRUE), 3)))
#-- setdimnames-own
`dimnames<-` <- function(x, value) { cat("mine\n"); x }
x <- matrix(1:4, 2)
dimnames(x) <- list(1:2, 1:2)
x
#-- setdimnames-not-a-function
`dimnames<-` <- 5
x <- matrix(1:4, 2)
dimnames(x) <- list(c("a", "b"), NULL)
x
