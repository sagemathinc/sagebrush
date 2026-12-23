#-- scope-methods-in-verbs
library(dplyr)
y <- 1
o <- structure(3, class = "foo")
median.foo <- function(x, ...) y
length.foo <- function(x) y
"+.foo" <- function(e1, e2) y + 10 * e2
mean.foo <- function(x, z, ...) y + 10 * sum(z)
d <- data.frame(y = 2:4, g = c("a", "b", "a"))
mutate(d, a = median(o), b = length(o), c = o + y, e = mean(o, y))
filter(d, y > median(o) + 1)
summarise(d, a = median(o), b = mean(o, y))
summarise(group_by(d, g), a = mean(o, y), b = mean(o, n()))
arrange(d, desc(y) * median(o))
count(d, a = median(o))
#-- scope-functions-in-verbs
library(dplyr)
y <- 1
f <- function(x, ...) x + y + sum(...)
k <- function() y
d <- data.frame(y = 2:4, g = c("a", "b", "a"))
mutate(d, a = f(y), b = f(y, y), c = k(), y = y * 2, e = f(y))
filter(d, f(y) > 3)
summarise(d, a = sum(f(y)), b = k())
mutate(group_by(d, g), a = f(sum(y)), b = f(n()))
mutate(d, a = sapply(y, f, sum(y)))
#-- scope-function-error-in-verb
library(dplyr)
f <- function(x) stop("bad ", x)
tryCatch(mutate(data.frame(y = 2), z = f(y)), error = function(e) cat(conditionMessage(e), "\n"))
#-- scope-late-break-inside-mutate
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 1:2); f <- function(x) x; mutate(d, z = { for (i in 1:3) f(break); i })
#-- scope-verb-in-function-with
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) mutate(df, ...)
d <- data.frame(v = 1:2)
k <- 100
with(list(k = 3), b(d, z = v + k))
#-- scope-verb-in-verb
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) mutate(df, ...)
u <- 100L
d <- data.frame(v = 1:2)
d2 <- data.frame(u = 5:6)
mutate(d2, z = b(d, q = v + u)$q)
#-- scope-verb-in-verb-own-column
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) mutate(df, ...)
u <- 100L
d <- data.frame(u = 1:2)
d2 <- data.frame(u = 5:6)
mutate(d2, z = b(d, q = u)$q)
#-- scope-verb-embraced
suppressPackageStartupMessages(library(dplyr))
b <- function(df, e) mutate(df, z = {{ e }}); d <- data.frame(v = 1:2); k <- 100; with(list(k = 3), b(d, v + k))
#-- scope-verb-embraced-filter
suppressPackageStartupMessages(library(dplyr))
b <- function(df, e) filter(df, {{ e }}); d <- data.frame(v = 1:4); k <- 100; with(list(k = 3), b(d, v < k))
#-- scope-verb-embraced-summarise
suppressPackageStartupMessages(library(dplyr))
b <- function(df, e) summarise(df, z = sum({{ e }})); d <- data.frame(v = 1:4); k <- 100; with(list(k = 3), b(d, v < k))
#-- scope-verb-select-all-of
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) select(df, ...)
d <- data.frame(v = 1:4, w = 2)
k <- "v"
with(list(k = "w"), b(d, all_of(k)))
#-- scope-verb-select-all-of-two
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) select(df, ...)
d <- data.frame(v = 1:4, w = 2)
with(list(k = "w"), b(d, all_of(k)))
#-- scope-verb-arrange
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) arrange(df, ...)
d <- data.frame(v = 1:3)
k <- 1
with(list(k = -1), b(d, k * v))
#-- scope-verb-count
suppressPackageStartupMessages(library(dplyr))
b <- function(df, ...) count(df, ...)
d <- data.frame(v = 1:3)
k <- 1
with(list(k = 2), b(d, v > k))
#-- scope-verb-tibble
suppressPackageStartupMessages(library(dplyr))
b <- function(...) tibble(...)
k <- 1
as.data.frame(with(list(k = 2), b(a = k, c = a + k)))
#-- scope-missing-column
suppressPackageStartupMessages(library(dplyr))
m <- function(x) missing(x)
h <- function(d, y) mutate(d, z = m(y))
h(data.frame(y = 1:2))
#-- scope-missing-no-column
suppressPackageStartupMessages(library(dplyr))
m <- function(x) missing(x)
h <- function(d, v) mutate(d, z = m(v))
h(data.frame(y = 1:2))
#-- scope-missing-column-filter
suppressPackageStartupMessages(library(dplyr))
m <- function(x) if (missing(x)) "none" else x
h <- function(d, y) filter(d, m(y) == 1)
h(data.frame(y = 1:2))
#-- scope-missing-subscript-sum
suppressPackageStartupMessages(library(dplyr))
m <- function(x, i) x[i]
h <- function(d, i) mutate(d, z = sum(m(y, i)))
h(data.frame(y = 1:2, i = 1:2))
#-- scope-missing-subscript
suppressPackageStartupMessages(library(dplyr))
m <- function(x, i) x[i]
h <- function(d, i) mutate(d, z = m(y, i))
h(data.frame(y = 1:2, i = 2:1))
#-- scope-late-next-group
suppressPackageStartupMessages(library(dplyr))
L <- NULL; d <- data.frame(y = 1:4, g = c(1, 1, 2, 2)); S <- function(x) { if (is.null(L)) { L <<- function() x; 0 } else L() }; summarise(group_by(d, g), z = S(sum(y)))
#-- scope-late-changed-column
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(y = 1:4); S <- function(x) { L <<- function() x; 1 }; mutate(d, z = S(y), y = y * 10, w = L())
#-- scope-missing-in-verb
suppressPackageStartupMessages(library(dplyr))
h <- function(d, y) tryCatch(mutate(d, z = missing(y)), error = function(e) cat("error\n"))
h(data.frame(y = 1:2))
#-- scope-return-in-verb
suppressPackageStartupMessages(library(dplyr))
f <- function(x) x
h <- function(d) {
  tryCatch(mutate(d, z = return(y)), error = function(e) cat("error\n"))
  tryCatch(mutate(d, z = f(return(y))), error = function(e) cat("error\n"))
  5
}
h(data.frame(y = 1:2))
#-- scope-break-in-verb
suppressPackageStartupMessages(library(dplyr))
f <- function(x) x
d <- data.frame(y = 1:2)
for (i in 1:3) {
  tryCatch(mutate(d, z = break), error = function(e) cat("error\n"))
  tryCatch(mutate(d, z = f(break)), error = function(e) cat("error\n"))
}
i
#-- scope-jump-callcc
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
r <- callCC(function(kk) { mutate(d, z = kk(5)); 6 }); r
#-- scope-jump-return-outside
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
h <- function(x) { mutate(d, z = x); 8 }; g <- function() { h(return(7)); 5 }
g()
#-- scope-jump-break-outside
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
h <- function(x) mutate(d, z = x); for (i in 1:3) h(break); i
#-- scope-jump-next-outside
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
h <- function(x) mutate(d, z = x); for (i in 1:3) { h(next); print(i) }; i
#-- scope-jump-break-filter
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
h <- function(x) filter(d, x); for (i in 1:3) h(break); i
#-- scope-jump-break-two
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
f <- function(x) x; h <- function(x) { mutate(d, z = f(x)); 8 }; for (i in 1:3) h(break); i
#-- scope-jump-break-try
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
f <- function(x) x; h <- function(x) { mutate(d, z = f(x)); 8 }; r <- "none"; for (i in 1:3) r <- tryCatch(h(break), error = function(e) "err"); r; i
#-- scope-jump-break-function
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
h <- function(x) { mutate(d, z = x); 8 }; g <- function() { for (i in 1:3) h(break); i }
g()
#-- scope-subscript-own-column
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
j2 <- function(v) mutate(d, z = (5:8)[v]); j2()
#-- scope-subscript-filter
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
j2 <- function(v) filter(d, (5:8)[v] > 6); j2()
#-- scope-subscript-missing
suppressPackageStartupMessages(library(dplyr))
j <- function(i) tryCatch(mutate(data.frame(v = 1:2), z = v[i]), error = function(e) cat("error\n"))
j()
#-- scope-replace-in-verb
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
j <- function() { v <- 1:4; r <- mutate(d, z = { v[1] <- 99L; v }); print(r$z); v }
j()
#-- scope-replace-made-in-verb
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
j <- function() mutate(d, z = { q <- 5:8; q[v] <- v; q })
j()
#-- scope-replace-second-column
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
j <- function() { v <- 1:4; r <- mutate(d, z = { v[[2]] <- 0L; v }, w = v); print(r); v }
j()
#-- scope-replace-user-function
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
"sec<-" <- function(x, value) { x[2] <- value; x }; j <- function() { v <- 1:4; r <- mutate(d, z = { sec(v) <- 7L; v }); print(r); v }
j()
#-- scope-replace-superassign
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(v = 4:1)
j <- function() { v <- 1:4; f <- function(x) { x[1] <- 5L; v[1] <<- 77L; x }; r <- mutate(d, z = f(v)); print(r); v }
j()
