# Rill corpus: matrices and arrays by one subscript, their head and tail, scale()'s value. Each case runs in a fresh R session; its
# recorded output is test_3.out.json (run.py --regen).
#-- arr3-1
m <- matrix(1:20, 10)
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
head(m)
head(m, 2)
head(m, -7)
head(n, 2)
head(n, 1)
tail(m)
#-- arr3-2
m <- matrix(1:20, 10)
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
q <- matrix(letters[1:8], 4)
tail(m, 2)
tail(n, 2)
tail(n, 1)
tail(m, -8)
head(q, 1)
tail(q, 1)
#-- arr3-3
m <- matrix(1:20, 10)
str(tail(m, 2))
str(head(m, 2))
tail(matrix(1:4, 2, dimnames = list(NULL, c("a", "b"))), 1)
str(tail(matrix(1:4, 2, dimnames = list(NULL, c("a", "b"))), 1))
str(tail(m, 20))
head(m, 0)
#-- arr3-4
m <- matrix(1:20, 10)
head(m, 2.7)
tail(m, 2.7)
head(matrix(1:6, 3, dimnames = list(r = c("a", "b", "c"), k = c("u", "v"))), 2)
tail(matrix(1:6, 3, dimnames = list(r = NULL, k = c("u", "v"))), 2)
head(as.matrix(mtcars), 3)
head(cbind(a = 1:3, b = 4:6), 1)
#-- arr3-5
m <- matrix(1:20, 10)
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
head(rbind(1:3, 4:6), n = 1)
tail(m, 2)[1, ]
#-- arr3-6
m <- matrix(c(3, 1, NA, 2, 5, 4), 3)
m[m > 1]
m[!is.na(m)]
m[which(m > 1)]
m[5]
m[-1]
m[c(TRUE, FALSE)]
#-- arr3-7
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[n > 2]
n["a"]
n[c(1, 9)]
n[]
n[cbind(1:2, 2:1)]
n[cbind(c("a", "c"), c("u", "v"))]
#-- arr3-8
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[matrix(1:4, 2)]
#-- arr3-9
m <- matrix(c(3, 1, NA, 2, 5, 4), 3)
m[is.na(m)] <- 0
m
#-- arr3-10
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[n > 2] <- 0L
n
#-- arr3-11
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[2] <- 9L
n
#-- arr3-12
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[cbind(1:2, 2:1)] <- 0L
n
#-- arr3-13
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[cbind(1:2, 2:1)] <- c(7L, 8L)
n
#-- arr3-14
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[n > 2] <- c(10L, 20L)
n
#-- arr3-15
q <- matrix(letters[1:8], 4)
q[q == "b"] <- "z"
q
#-- arr3-16
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[7] <- 1L
n
#-- arr3-17
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n["a"] <- 1L
n
#-- arr3-18
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[] <- 0L
n
#-- arr3-19
m <- matrix(c(3, 1, NA, 2, 5, 4), 3)
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
q <- matrix(letters[1:8], 4)
n[matrix(1:3, 1)]
n[which(n > 2, arr.ind = TRUE)]
q[q == "b"]
q[2]
m[m > 1 & !is.na(m)]
n[NULL]
#-- arr3-20
a <- array(1:8, c(2, 2, 2))
a[a > 5] <- 0L
a
#-- arr3-21
a <- array(1:8, c(2, 2, 2))
a[2]
#-- arr3-22
a <- array(1:8, c(2, 2, 2))
a[cbind(1, 2, 2)]
#-- arr3-23
a <- array(1:8, c(2, 2, 2))
a[1, 1, 1] <- 0L
a
#-- arr3-24
a <- array(1:8, c(2, 2, 2))
a[, , 1] <- 0L
a
#-- arr3-25
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[0]
n[NA]
n[factor("a")]
sum(n[n > 1])
array(1:8, c(2, 2, 2))[array(1:8, c(2, 2, 2)) > 5]
n[-1, ][1]
#-- arr3-26
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
n[["a", "v"]] <- 0L
n
#-- arr3-27
m <- matrix(c(3, 1, NA, 2, 5, 4), 3)
n <- matrix(1:6, 3, dimnames = list(c("a", "b", "c"), c("u", "v")))
m[m > 9]
n[["a", "v"]]
n[[2, 1]]
n[[4]]
#-- arr3-30
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
which(a > 6, arr.ind = TRUE)
which(a == 1, arr.ind = TRUE, useNames = FALSE)
summary(t2)$statistic
s <- summary(table(mtcars$cyl, mtcars$am)); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
s <- summary(table(mtcars$cyl, mtcars$gear, mtcars$am)); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
#-- arr3-31
s <- summary(table(rep(1:2, 500), rep(1:2, c(700, 300)))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
s <- summary(table(rep(1:2, 5000), rep(1:2, c(7000, 3000)))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
s <- summary(table(rep(1:2, 5000), rep(1:2, 5000))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
s <- summary(table(rep(1:2, 50), rep(c(1, 1, 2, 1), 25))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
s <- summary(table(rep(1:2, c(60, 40)), rep(c(1, 1, 2, 1), 25))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
s <- summary(table(rep(1:2, c(601, 399)), rep(1:2, c(610, 390)))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
#-- arr3-32
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
outer(1:2, t)
outer(1:2, t2)
outer(t, t)
outer(t, 1:2)
outer(t2, 1:2)
outer(t, 1:2, "+")
#-- arr3-33
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
f
#-- arr3-34
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
xt <- xtabs(~ x + y)
names(attributes(prop.table(xt, 1)))
#-- arr3-35
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
xt <- xtabs(~ x + y)
names(attributes(prop.table(xt)))
#-- arr3-36
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
m <- addmargins(t2)
names(attributes(prop.table(m)))
#-- arr3-37
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
m <- addmargins(t2)
names(attributes(sweep(m, 1, 1:4)))
#-- arr3-38
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
xt <- xtabs(~ x + y)
names(attributes(sweep(xt, 1, 1:3)))
#-- arr3-39
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
xt <- xtabs(~ x + y)
names(attributes(sweep(xt, 1, c(1, 2, 3))))
#-- arr3-40
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
outer(c(p = 1, q = 2), t)
outer(1:2, a)
ftable(t2)
names(attributes(prop.table(t2 + 0.5, 1)))
names(attributes(prop.table(t2 + 0.5)))
str(attributes(prop.table(t2, 1)))
#-- arr3-41
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
m <- addmargins(t2)
str(attributes(prop.table(m, 1)))
#-- arr3-42
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
u <- t2
u[2] <- NA
u
#-- arr3-43
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
u <- a
u[2] <- 9
u
#-- arr3-44
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(d / d))
#-- arr3-45
x <- c("b","a","b","c","b")
t <- table(x)
d <- t + 0.5
names(attributes(d / d))
#-- arr3-46
x <- c("b","a","b","c","b")
t <- table(x)
d <- t + 0.5
names(attributes(d / 2))
#-- arr3-47
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(d / 2))
#-- arr3-48
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(d / c(1, 2, 3)))
#-- arr3-49
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(2 / d))
#-- arr3-50
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(d / t2))
#-- arr3-51
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(t2 / d))
#-- arr3-52
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
names(attributes(d + 1L))
#-- arr3-53
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- t2 + 0.5
e <- d
names(attributes(d / e))
#-- arr3-54
s <- scale(matrix(c(1, 2, 4, 3), 2))
s + s
#-- arr3-55
s <- scale(matrix(c(1, 2, 4, 3), 2))
-s
#-- arr3-56
s <- scale(matrix(c(1, 2, 4, 3), 2))
s > 0
#-- arr3-57
s <- scale(matrix(c(1, 2, 4, 3), 2))
head(s, 1)
#-- arr3-58
s <- scale(matrix(c(1, 2, 4, 3), 2))
abs(s)
#-- arr3-59
s <- scale(matrix(c(1, 2, 4, 3), 2))
sqrt(abs(s))
#-- arr3-60
s <- scale(matrix(c(1, 2, 4, 3), 2))
is.na(s)
#-- arr3-61
s <- scale(matrix(c(1, 2, 4, 3), 2))
apply(s, 2, mean)
#-- arr3-62
s <- scale(matrix(c(1, 2, 4, 3), 2))
as.matrix(s)
#-- arr3-63
s <- scale(matrix(c(1, 2, 4, 3), 2))
s[s > 0]
#-- arr3-64
s <- scale(matrix(c(1, 2, 4, 3), 2))
s[1, 1] <- 9
s
#-- arr3-65
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- scale(matrix(c(1, 2, 4, 3), 2))
colnames(s) <- c("a", "b")
s
#-- arr3-66
s <- scale(matrix(c(1, 2, 4, 3), 2))
attr(s, "scaled:center")
#-- arr3-67
s <- scale(matrix(c(1, 2, 4, 3), 2))
s / colSums(s^2)
#-- arr3-68
s <- scale(matrix(c(1, 2, 4, 3), 2))
s - matrix(1:4, 2)
#-- arr3-69
s <- scale(matrix(c(1, 2, 4, 3), 2))
class(s)
typeof(s)
length(s)
dim(s)
nrow(s)
#-- arr3-70
s <- scale(matrix(c(1, 2, 4, 3), 2))
ifelse(s > 0, 1, 0)
#-- arr3-71
s <- scale(matrix(c(1, 2, 4, 3), 2))
lapply(1:2, function(j) s[, j])
#-- arr3-72
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(a = c(1, 2, 4))
d$z <- as.vector(scale(d$a))
d
#-- arr3-73
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(a = c(1, 2, 4))
d$z <- scale(d$a)[, 1]
d
#-- arr3-74
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(a = c(1, 2, 4), g = c("p", "q", "p"))
d$z <- ave(d$a, d$g, FUN = scale)
d
#-- arr3-75
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
str(attributes(prop.table(t2)))
names(attributes(t2 / t2))
names(attributes(t2 + t2))
names(attributes(2L * t2))
scale(1:3)[, 1]
data.frame(scale(cbind(a = 1:3, b = c(2, 4, 9))))
#-- arr3-76
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
scale(mtcars[1:3, 1:2])
round(scale(mtcars[1:3, 1:2]), 1)
print(a, zero.print = "-")
rowMeans(a)
colMeans(a, dims = 2)
rowSums(array(1:24, c(2, 3, 4)))
#-- arr3-77
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- function(d) xtabs(n ~ g, data = d)
f(data.frame(g = c("a", "b", "a"), n = 1:3))
#-- arr3-78
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- function(v, w) { z <- v; xtabs(~ z + w) }
f(c("a", "b"), c("u", "u"))
#-- arr3-79
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- function(fo, d) xtabs(fo, d)
f(~ g, data.frame(g = c("a", "b", "a"), n = 1:3))
#-- arr3-80
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- function(d) xtabs(n * 2 ~ g, data = d)
f(data.frame(g = c("a", "b", "a"), n = 1:3))
#-- arr3-81
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- function(d) xtabs(~ nope, data = d)
f(data.frame(g = c("a", "b", "a"), n = 1:3))
#-- arr3-82
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- function(d) xtabs(~ g, data = d)
f(data.frame(g = c("a", NA, "a"), n = 1:3))
#-- arr3-83
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
names(u)[u > 1]
#-- arr3-84
x <- c("b","a","b","c","b")
t <- table(x)
colSums(array(1:24, c(2, 3, 4)))
rowSums(array(1:24, c(2, 3, 4)), dims = 2)
colMeans(array(c(1:23, NA), c(2, 3, 4)), na.rm = TRUE)
with(mtcars, xtabs(~ cyl + gear))
with(mtcars, xtabs(mpg ~ cyl))
names(t)[t == max(t)]
#-- arr3-85
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
names(t)[t > 5]
letters[t]
letters[1:3][t > 1]
c(a = 1, b = 2, c = 3)[t > 1]
c(a = 1, b = 2, c = 3)[t]
c(a = 1, b = 2, c = 3)[names(t)]
