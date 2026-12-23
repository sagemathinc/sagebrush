# Rill corpus: what sapply() and mapply() take as simplify. Each case runs in a fresh R session; its
# recorded output is test_9.out.json (run.py --regen).
#-- simplify-1
f <- function(x) x
sapply(1:2, f, simplify = c(FALSE, FALSE))
mapply(f, 1:2, SIMPLIFY = c(FALSE, FALSE))
sapply(integer(0), f, simplify = c(FALSE, FALSE))
#-- simplify-2
f <- function(x) x
sapply(1:2, f, simplify = c(TRUE, FALSE))
mapply(f, 1:2, SIMPLIFY = c(TRUE, FALSE))
sapply(integer(0), f, simplify = c(TRUE, FALSE))
#-- simplify-3
f <- function(x) x
sapply(1:2, f, simplify = NA)
mapply(f, 1:2, SIMPLIFY = NA)
sapply(integer(0), f, simplify = NA)
sapply(1:2, function(x) c(a = x, b = 1), simplify = NA)
#-- simplify-4
f <- function(x) x
sapply(1:2, f, simplify = 0)
mapply(f, 1:2, SIMPLIFY = 0)
sapply(integer(0), f, simplify = 0)
sapply(1:2, function(x) c(a = x, b = 1), simplify = 0)
#-- simplify-5
f <- function(x) x
sapply(1:2, f, simplify = 1)
mapply(f, 1:2, SIMPLIFY = 1)
sapply(integer(0), f, simplify = 1)
sapply(1:2, function(x) c(a = x, b = 1), simplify = 1)
#-- simplify-6
f <- function(x) x
sapply(1:2, f, simplify = "a")
mapply(f, 1:2, SIMPLIFY = "a")
sapply(integer(0), f, simplify = "a")
sapply(1:2, function(x) c(a = x, b = 1), simplify = "a")
#-- simplify-7
f <- function(x) x
sapply(1:2, f, simplify = "FALSE")
mapply(f, 1:2, SIMPLIFY = "FALSE")
sapply(integer(0), f, simplify = "FALSE")
sapply(1:2, function(x) c(a = x, b = 1), simplify = "FALSE")
#-- simplify-8
f <- function(x) x
sapply(1:2, f, simplify = "array")
mapply(f, 1:2, SIMPLIFY = "array")
sapply(integer(0), f, simplify = "array")
sapply(1:2, function(x) c(a = x, b = 1), simplify = "array")
#-- simplify-9
f <- function(x) x
sapply(1:2, f, simplify = NULL)
mapply(f, 1:2, SIMPLIFY = NULL)
sapply(integer(0), f, simplify = NULL)
sapply(1:2, function(x) c(a = x, b = 1), simplify = NULL)
#-- simplify-10
f <- function(x) x
sapply(1:2, f, simplify = list(1))
mapply(f, 1:2, SIMPLIFY = list(1))
sapply(integer(0), f, simplify = list(1))
sapply(1:2, function(x) c(a = x, b = 1), simplify = list(1))
#-- simplify-11
f <- function(x) x
sapply(1:2, f, simplify = c(a = FALSE))
mapply(f, 1:2, SIMPLIFY = c(a = FALSE))
sapply(integer(0), f, simplify = c(a = FALSE))
sapply(1:2, function(x) c(a = x, b = 1), simplify = c(a = FALSE))
#-- simplify-12
f <- function(x) x
sapply(1:2, f, simplify = character(0))
mapply(f, 1:2, SIMPLIFY = character(0))
sapply(integer(0), f, simplify = character(0))
sapply(1:2, function(x) c(a = x, b = 1), simplify = character(0))
#-- simplify-13
f <- function(x) x
sapply(1:2, f, simplify = FALSE)
mapply(f, 1:2, SIMPLIFY = FALSE)
sapply(integer(0), f, simplify = FALSE)
sapply(1:2, function(x) c(a = x, b = 1), simplify = FALSE)
#-- simplify-dim-1
sapply(1:2, function(x) matrix(1:4, 2), simplify = 0)
mapply(function(x) matrix(1:4, 2), 1:2, SIMPLIFY = 0)
#-- simplify-dim-2
sapply(1:2, function(x) matrix(1:4, 2), simplify = "a")
mapply(function(x) matrix(1:4, 2), 1:2, SIMPLIFY = "a")
#-- simplify-dim-3
sapply(1:2, function(x) matrix(1:4, 2), simplify = c(a = FALSE))
mapply(function(x) matrix(1:4, 2), 1:2, SIMPLIFY = c(a = FALSE))
#-- simplify-dim-4
sapply(1:2, function(x) matrix(1:4, 2), simplify = TRUE)
mapply(function(x) matrix(1:4, 2), 1:2, SIMPLIFY = TRUE)
#-- simplify-table
t <- table(c("a", "b"))
dimnames(t) <- NULL
lapply(t, function(x) x)
sapply(t, function(x) x)
vapply(t, function(x) x, 0L)
apply(t, 1L, function(x) x)
mapply(function(x) x, t)
sapply(1L, function(x) x, simplify = t)
mapply(function(x) x, integer(0), SIMPLIFY = t)
#-- simplify-matrices
sapply(1:3, function(i) diag(2) * i)
sapply(c(a = 1, b = 2), function(i) matrix(i, 2, 2, dimnames = list(c("x", "y"), NULL)))
sapply(c("p", "q"), function(i) matrix(i))
sapply(1:2, function(i) matrix(i, 1, 1, dimnames = list("r", "c")))
sapply(1:2, function(i) if (i == 1) matrix(1:4, 2) else c(a = 1, b = 2, c = 3, d = 4))
sapply(1:2, function(i) if (i == 2) matrix(1:4, 2) else c(a = 1, b = 2, c = 3, d = 4))
mapply(function(x, y) matrix(x, 2, y), 1:2, 2)
sapply(1:2, function(i) matrix(1:4, 2)[1:i, ])
sapply(1:2, function(i) array(i, c(1, 2, 2)))
sapply(1:2, function(i) t(i))
x <- sapply(split(mtcars$mpg, mtcars$cyl), function(v) as.matrix(range(v)))
x
#-- simplify-crossed
sapply(1:2, function(i) table(c(1, 1, 2), c(1, 2, i)))
sapply(1:2, function(i) outer(1:2, 1:3))
#-- simplify-array-1
sapply(1:2, function(x) matrix(x, 2, 2), simplify = "array")
sapply(c(a = 1, b = 2), function(x) matrix(x, 2, 2), simplify = "array")
sapply(c("a", "b"), function(x) matrix(1:4, 2, 2, dimnames = list(c("r", "s"), c("u", "v"))), simplify = "array")
sapply(1:2, function(x) matrix(1:4, 2, 2, dimnames = list(c("r", "s"), c("u", "v"))), simplify = "array")
#-- simplify-array-2
sapply(1:2, function(x) matrix(1:4, 2, 2, dimnames = list(NULL, c("u", "v"))), simplify = "array")
sapply(1:2, function(x) matrix(1:4, 2, 2, dimnames = list(R = NULL, C = c("u", "v"))), simplify = "array")
sapply(c(a = 1, b = 2), function(x) matrix(1:4, 2, 2, dimnames = list(R = NULL, C = c("u", "v"))), simplify = "array")
sapply(1:3, function(x) c(a = x, b = 2), simplify = "array")
#-- simplify-array-3
sapply(1:3, function(x) x, simplify = "array")
sapply(1:3, function(x) seq_len(x), simplify = "array")
sapply(1:2, function(x) matrix(1:4, if (x == 1) 2 else 1), simplify = "array")
sapply(1:2, function(x) matrix(x, 1, 1), simplify = "array")
#-- simplify-array-4
sapply(c(a = 1, b = 2), function(x) matrix(x, 1, 1, dimnames = list("r", "c")), simplify = "array")
sapply(1:2, function(x) if (x == 1) matrix(1:4, 2) else matrix(c(0.5, 1, 2, 3), 2), simplify = "array")
sapply(1:2, function(x) if (x == 1) matrix(1:4, 2) else 1:4, simplify = "array")
sapply(1:2, function(x) if (x == 1) 1:4 else matrix(1:4, 2), simplify = "array")
#-- simplify-array-5
sapply(1:2, function(x) array(x, c(1, 2, 2)), simplify = "array")
mapply(function(x, y) matrix(x, 2, 2), 1:2, 3:4, SIMPLIFY = "array")
mapply(function(x, y) matrix(x, 2, 2), c(a = 1, b = 2), 3:4, SIMPLIFY = "array")
str(sapply(1:3, function(i) table(c("x", "y"), c("x", "y")), simplify = "array"))
#-- simplify-array-6
sapply(1:2, function(x) if (x == 1) matrix(1:4, 2, 2, dimnames = list(NULL, c("u", "v"))) else matrix(1:4, 2, 2, dimnames = list(NULL, c("p", "q"))), simplify = "array")
sapply(1:2, function(x) matrix(1:4, 2), simplify = "matrix")
