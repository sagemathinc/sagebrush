#-- tab6-value
x <- matrix(1:4, 2)
v <- list(1:2, 3:4)
r <- (dimnames(x) <- v)
str(r)
str(v)
r <- (dimnames(x) <- list(c("a", "b"), NULL))
str(r)
r <- (dimnames(x) <- list(1:2))
str(r)
f <- function(x) { dimnames(x) <- list(1:2, 3:4); x }
f(x)
if (TRUE) dimnames(x) <- list(1:2, 5:6)
for (i in 1:2) dimnames(x) <- list(1:2, i + 0:1)
x
y <- x
dimnames(y) <- dimnames(x) <- list(7:8, 9:10)
y
#-- tab6-value-not-fresh
L <- list(1:2, 3:4)
setNames <- function(z) z
x <- matrix(1:4, 2)
dimnames(x) <- setNames(L)
str(L)
x
#-- tab6-value-refused
x <- matrix(1:4, 2)
r <- (dimnames(x) <- list(1:2, 1:2))
str(r)
#-- tab6-value-call-refused
x <- matrix(1:4, 2)
f <- function() list(1:2, 3:4)
r <- dimnames(x) <- f()
str(r)
#-- tab6-na-print-null
print(summary(cars), na.print = NULL)
print(as.table(c(1, 2)), na.print = NULL)
#-- tab6-dimnames-element
x <- matrix(1:4, 2)
dimnames(x)[[1]] <- c("a", "b")
x
dimnames(x)[[2]] <- 5:6
x
x <- matrix(1:4, 2)
dimnames(x)[[2]] <- c("a", "b")
x
x <- matrix(1:2, 1)
dimnames(x)[[1]] <- "a"
x
x <- matrix(1:4, 2, dimnames = list(p = NULL, q = c("u", "v")))
dimnames(x)[["p"]] <- c("s", "t")
x
tryCatch(dimnames(x)[[1]] <- c("a", "b", "c"), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(dimnames(x)[[3]] <- c("a", "b"), error = function(e) cat(conditionMessage(e), "\n"))
#-- tab6-list-element
x <- NULL
x[[1]] <- c("a", "b")
x[[3]] <- 5
x
x <- NULL
x[["q"]] <- TRUE
x[["r"]] <- 1:3
x[["q"]] <- "z"
x[[4]] <- 9
x
x <- NULL
x[[1]] <- "a"
x
x <- NULL
x[[1]] <- NULL
x
x <- list(1, 2)
y <- x
y[[1]] <- list(3, 4)
str(x)
str(y)
x <- list()
for (i in 1:3) x[[i]] <- i^2
str(x)
#-- tab6-own-skipped
x <- 1:2
f <- function(x, `names<-` = NULL) { names(x) <- c("a", "b"); x }
f(x)
g <- function(x, `names<-`) { names(x) <- c("a", "b"); x }
g(x, `names<-`)
g(x, 3)
with(list(`names<-` = 5), { names(x) <- c("a", "b"); x })
names <- 7
names(x)[1] <- "z"
`names<-` <- `names<-`
names(x) <- c("c", "d")
x
#-- tab6-own-missing
f <- function(x, `names<-`) { names(x) <- c("a","b"); x }; r <- tryCatch(f(1:2), error=function(e) conditionMessage(e)); r
#-- tab6-own-hidden
`names<-` <- function(x, value) "own"
f <- function(x) { `names<-` <- NULL; names(x) <- c("a", "b"); x }
f(1:2)
#-- tab6-own-with-refused
x <- 1:2
with(list(`names<-` = function(x, value) "own"), { names(x) <- c("a", "b"); x })
#-- tab6-own-attach
x <- 1:2
attach(list(`names<-` = function(x, value) "own"), warn.conflicts = FALSE)
names(x) <- c("a", "b")
x
#-- tab6-own-getter
x <- 1:2
names <- function(x) c("p", "q")
names(x)[1] <- "z"
x
#-- tab6-own-dimnames
x <- matrix(1:4, 2, dimnames = list(a = c("p", "q"), b = c("r", "s")))
dimnames <- function(x) list(5:6, 7:8)
names(dimnames(x)) <- c("u", "v")
x
#-- tab6-method-refused
as.table.numeric <- function(x, ...) "own"
as.table(c(1, 2))
#-- tab6-method-matrix-refused
as.table.matrix <- function(x, ...) "own"
as.table(matrix(1:4, 2))
#-- tab6-method-default-refused
as.table.default <- function(x, ...) "own"
as.table(1:2)
#-- tab6-method-data-frame-refused
as.table.data.frame <- function(x, ...) "own"
as.table(data.frame(a = 1))
#-- tab6-method-dimnames-refused
`dimnames<-.table` <- function(x, value) "own"
x <- as.table(1:2)
dimnames(x) <- list(1:2)
x
#-- tab6-method-print-refused
print.table <- function(x, ...) cat("own\n")
as.table(1:2)
#-- tab6-method-ops-refused
Ops.table <- function(e1, e2) "own"
as.table(1:2) + 1
#-- tab6-method-other
as.table.foo <- function(x, ...) "own"
print.foo <- function(x, ...) cat("own\n")
cat.table <- function(x) "own"
as.table.integer <- 5
x <- as.table(1:2)
x
cat(x, "\n")
#-- tab6-minus-null
tryCatch(-NULL, error = function(e) cat(conditionMessage(e), "\n"))
-NULL
