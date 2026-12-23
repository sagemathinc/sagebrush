# Rill corpus: margins, sweep, scale, xtabs, ftable, chisq.test. Each case runs in a fresh R session; its
# recorded output is test_5.out.json (run.py --regen).
#-- mar5-1
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
b
#-- mar5-2
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
prop.table(b)
#-- mar5-3
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
b / 7
#-- mar5-4
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
w <- b
w[1, 1, 1] <- NA
w
#-- mar5-5
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
w <- b
w[1, 1, 1] <- NA
w[1, 1, 2] <- 0.5
w
#-- mar5-6
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
w <- b
w[1, 1, 1] <- NA
w[1, 1, 2] <- 0.5
table(c(1, 1), c(2, 3), c(TRUE, FALSE))
#-- mar5-7
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
b <- table(rep(c("a","b"), c(120, 3)), rep(c("u","v","w"), 41), rep(1:2, c(100, 23)))
w <- b
w[1, 1, 1] <- NA
w[1, 1, 2] <- 0.5
table(a = c("p", NA), b = c("q", "r"), c = c("s", "s"), useNA = "ifany")
#-- mar5-8
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
addmargins(t2, FUN = sum)
addmargins(t2, FUN = mean)
addmargins(t2, FUN = list(A = sum, B = max))
addmargins(t2, c(2, 1))
addmargins(t2, FUN = list(sum, sum), quiet = TRUE)
p(addmargins(t2, 1))
#-- mar5-9
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
f <- function(v) length(v)
addmargins(t2, 1, FUN = f)
#-- mar5-10
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
f <- function(v) length(v)
addmargins(t2, 1, FUN = function(v) 1)
#-- mar5-11
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(addmargins(a))
p(addmargins(matrix(1:4, 2)))
p(addmargins(t2, 2, FUN = mean))
p(addmargins(prop.table(t)))
addmargins(t2, FUN = function(v) sum(v))
addmargins(t2, 1, FUN = list(sum))
#-- mar5-12
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
addmargins(t2, 1, FUN = list(list(sum, mean)))
addmargins(a, 3)
addmargins(a, c(1, 3))
addmargins(addmargins(t2))
addmargins(table(a = c(1, NA), useNA = "ifany"))
addmargins(array(1:8, c(2, 2, 2)))
#-- mar5-13
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(margin.table(t2))
p(margin.table(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)), 1))
p(margin.table(prop.table(t2), 1))
p(prop.table(matrix(1:4, 2), 1))
p(margin.table(a, c(3, 1)))
p(prop.table(t2, 1))
#-- mar5-14
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
margin.table(t2, "nosuch")
#-- mar5-15
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
margin.table(t2, 1:3)
#-- mar5-16
s <- scale(matrix(c(1, 2, 4, 4), 2))
s[, 1]
#-- mar5-17
s <- scale(matrix(c(1, 2, 4, 4), 2))
s[1, 1]
#-- mar5-18
s <- scale(matrix(c(1, 2, 4, 4), 2))
mean(s)
#-- mar5-19
s <- scale(matrix(c(1, 2, 4, 4), 2))
colMeans(s)
#-- mar5-20
s <- scale(matrix(c(1, 2, 4, 4), 2))
apply(s, 2, sd)
#-- mar5-21
s <- scale(matrix(c(1, 2, 4, 4), 2))
s * 2
#-- mar5-22
s <- scale(matrix(c(1, 2, 4, 4), 2))
as.data.frame(s)
#-- mar5-23
s <- scale(matrix(c(1, 2, 4, 4), 2))
s[1:2, ]
#-- mar5-24
s <- scale(matrix(c(1, 2, 4, 4), 2))
dim(s)
#-- mar5-25
s <- scale(matrix(c(1, 2, 4, 4), 2))
sum(s)
#-- mar5-26
s <- scale(matrix(c(1, 2, 4, 4), 2))
round(s, 2)
#-- mar5-27
x <- c("b","a","b","c","b")
t <- table(x)
s <- scale(matrix(c(1, 2, 4, 4), 2))
t(s)
#-- mar5-28
s <- scale(matrix(c(1, 2, 4, 4), 2))
attributes(s)
#-- mar5-29
s <- scale(matrix(c(1, 2, 4, 4), 2))
cbind(s, 1)
#-- mar5-30
s <- scale(matrix(c(1, 2, 4, 4), 2))
summary(as.vector(s))
#-- mar5-31
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
scale("a")
#-- mar5-32
scale(matrix(1:4, 2), center = 1:3)
#-- mar5-33
scale(matrix(1:4, 2), scale = 1:3)
#-- mar5-34
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(prop.table(t))
p(aperm(xtabs(~ x + y)))
p(aperm(prop.table(t2)))
p(prop.table(t2, c(1, 2)))
p(scale(matrix(1:4, 2)))
p(sweep(t2, 1, 1:3))
#-- mar5-35
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(sweep(t2, 1, 1:3, "/"))
p(sweep(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)), 1, 1:2))
sweep(array(1:8, c(2, 2, 2)), 3, c(10, 100))
sweep(array(1:8, c(2, 2, 2)), c(1, 3), matrix(1:4, 2))
sweep(a, 3, c(3, 2), "/")
sweep(matrix(1:6, 2), 1, c(1, 2), check.margin = FALSE)
#-- mar5-36
sweep(matrix(1:6, 2), 2, 1:2)
#-- mar5-37
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
sweep(matrix(1:4, 2), 2, c(a = 1, b = 2))
sweep(matrix(1:4, 2), 2, c(1, NA))
diff(t)
p(diff(t))
quantile(t, 0.5)
p(quantile(t, 0.5))
#-- mar5-38
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
rank(t2)
order(t2)
p(head(t2, 1))
tail(t2, 2)
tail(t, 1)
head(t, -1)
#-- mar5-39
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
tail(t, -1)
p(sort(t2))
sort(t, na.last = TRUE)
sort(prop.table(t))
rev(prop.table(t))
head(t, 10)
#-- mar5-40
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
sort(u)
#-- mar5-41
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
sort(u, na.last = TRUE)
#-- mar5-42
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
order(u)
#-- mar5-43
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
max(u)
#-- mar5-44
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
max(u, na.rm = TRUE)
#-- mar5-45
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
is.na(u)
#-- mar5-46
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
u[!is.na(u)]
#-- mar5-47
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
sum(u, na.rm = TRUE)
#-- mar5-48
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
mean(u)
#-- mar5-49
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
names(u)[is.na(u)]
#-- mar5-50
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
which(is.na(u))
#-- mar5-51
x <- c("b","a","b","c","b")
t <- table(x)
u <- t
u[2] <- NA
summary(u)$n.cases
#-- mar5-52
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
head(t, 0)
lapply(t2, identity)[1:2]
do.call(cbind, list(t, t))
unlist(list(a = t, b = t))
Reduce(function(p, q) p + q, t)
Reduce(`+`, t, accumulate = TRUE)
#-- mar5-53
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
do.call("sum", list(t))
sapply(list(a = t, b = t), function(v) v[["b"]])
sapply(list(a = t, b = t), function(v) v["b"])
sapply(list(a = t, b = t), identity)
sapply(c("a", "b"), function(k) t[k])
sapply(c("a", "b"), function(k) t[[k]])
#-- mar5-54
x <- c("b","a","b","c","b")
t <- table(x)
vapply(names(t), function(k) t[[k]] + 0, 0)
outer(1:2, t)
mapply(rep, 1:3, t)
mapply(function(v, w) v + w, t, t)
sapply(t, function(v) c(v, v))
stack(t)
#-- mar5-55
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
unique(t)
duplicated(t)
rev(t2)
as.vector(rev(t))
table(t)
table(as.vector(t))
#-- mar5-56
x <- c("b","a","b","c","b")
t <- table(x)
t[["b"]] <- 7L
t
#-- mar5-57
x <- c("b","a","b","c","b")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t
#-- mar5-58
x <- c("b","a","b","c","b")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t
#-- mar5-59
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t[["y"]] <- 2L
t
#-- mar5-60
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t[["y"]] <- 2L
t[order(names(t))]
#-- mar5-61
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t[["y"]] <- 2L
t / 2
#-- mar5-62
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t[["y"]] <- 2L
t["b"] / t["a"]
#-- mar5-63
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t[["y"]] <- 2L
sum(t)
#-- mar5-64
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t[["b"]] <- 7L
t["b"] <- 8L
t["z"] <- 1L
t[["y"]] <- 2L
t[["b"]]
#-- mar5-65
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
v + 1
#-- mar5-66
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
v == 1
#-- mar5-67
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
names(v)
#-- mar5-68
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
unname(v)
#-- mar5-69
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t["a"] + t["b"]
#-- mar5-70
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t["a"] / sum(t)
#-- mar5-71
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
c(t["a"], t["b"])
#-- mar5-72
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t[["a"]] + t[["b"]]
#-- mar5-73
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t[c("a", "b")] + 1L
#-- mar5-74
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t[1:2] / t[2:3]
#-- mar5-75
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t - mean(t)
#-- mar5-76
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
(t - mean(t)) / sd(t)
#-- mar5-77
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t^2
#-- mar5-78
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
sqrt(t)
#-- mar5-79
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
log(t)
#-- mar5-80
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
-t
#-- mar5-81
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t %% 2
#-- mar5-82
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t %/% 2
#-- mar5-83
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
exp(-t)
#-- mar5-84
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t * c(1, 2, 3)
#-- mar5-85
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
1 / t
#-- mar5-86
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t + t2[, 1]
#-- mar5-87
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t & t
#-- mar5-88
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
v <- t["a"]
t + 1:2
#-- mar5-89
f <- table(c(1.5, 2.5, 1.5))
f
#-- mar5-90
f <- table(c(1.5, 2.5, 1.5))
names(f)
#-- mar5-91
f <- table(c(1.5, 2.5, 1.5))
f["1.5"]
#-- mar5-92
f <- table(c(1.5, 2.5, 1.5))
f[["2.5"]]
#-- mar5-93
f <- table(c(1.5, 2.5, 1.5))
as.numeric(names(f)[f == max(f)])
#-- mar5-94
f <- table(c(1.5, 2.5, 1.5))
as.numeric(names(which.max(f)))
#-- mar5-95
f <- table(c(1.5, 2.5, 1.5))
as.numeric(names(f)) * f
#-- mar5-96
f <- table(c(1.5, 2.5, 1.5))
table(c(1.5, 2.5) > 2)[["TRUE"]]
#-- mar5-97
f <- table(c(1.5, 2.5, 1.5))
table(factor(c("lo", "hi"), levels = c("lo", "mid", "hi")))["mid"]
#-- mar5-98
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- table(c(1.5, 2.5, 1.5))
table(factor("a", levels = character(0)))
#-- mar5-99
f <- table(c(1.5, 2.5, 1.5))
table(character(0))
#-- mar5-100
f <- table(c(1.5, 2.5, 1.5))
length(table(character(0)))
#-- mar5-101
f <- table(c(1.5, 2.5, 1.5))
names(table(character(0)))
#-- mar5-102
f <- table(c(1.5, 2.5, 1.5))
sum(table(character(0)))
#-- mar5-103
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
t %in% c(1, 3)
match(3, t)
print(t, zero.print = ".")
print(t2, zero.print = ".")
print(prop.table(t2), digits = 2)
#-- mar5-104
x <- c("b","a","b","c","b")
t <- table(x)
message(t)
#-- mar5-105
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
knitr <- 1
print(t2[1, ])
#-- mar5-106
x <- c("b","a","b","c","b")
t <- table(x)
knitr <- 1
invisible(t)
#-- mar5-107
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
image
#-- mar5-108
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(t2, c(1, 2), function(v) v * 2)
#-- mar5-109
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(t2, 2, sort)
#-- mar5-110
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(t2, 1, function(r) paste(r, collapse = "-"))
#-- mar5-111
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(t2, 2, function(r) r[r > 0])
#-- mar5-112
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(t2, 1, sum) / sum(t2)
#-- mar5-113
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(prop.table(t2, 1), 1, max)
#-- mar5-114
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
image <- apply(t2, 2, rev)
apply(a, "z", sum)
#-- mar5-115
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
image <- apply(t2, 2, rev)
apply(a, c("x", "z"), sum)
#-- mar5-116
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
image <- apply(t2, 2, rev)
apply(a, 3, function(m) dim(m))
#-- mar5-117
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
image <- apply(t2, 2, rev)
apply(a, 3, identity)
#-- mar5-118
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
image <- apply(t2, 2, rev)
apply(a, 1, function(m) m["u", "1"])
#-- mar5-119
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
image <- apply(t2, 2, rev)
apply(a, c(2, 3), max)
#-- mar5-120
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
image <- apply(t2, 2, rev)
apply(array(1:8, c(2, 2, 2)), c(1, 2), function(v) v)
#-- mar5-121
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
apply(t2, 3, sum)
#-- mar5-122
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
apply(t2, "q", sum)
#-- mar5-123
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
print(t2, right = FALSE)
cat(t, "\n")
cat(names(t), sep = "\n")
cat(sprintf("%s: %d\n", names(t), t), sep = "")
format(t2)
#-- mar5-124
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(apply(t2, 1, function(r) { names(r) <- c("k", "l"); r }))
#-- mar5-125
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
m <- matrix(1:4, 2, dimnames = list(r = c("a", "b"), c = c("u", "v")))
m0 <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("u", "v")))
p(apply(t2, 1, function(r) c(lo = min(r), hi = max(r))))
p(apply(m, 1, function(r) c(lo = min(r), hi = max(r))))
p(apply(t2, 1, function(r) unname(r)))
p(apply(t2, 1, function(r) r[2:1]))
p(apply(m0, 1, function(r) c(lo = min(r), hi = max(r))))
p(apply(m0, 1, function(r) r))
#-- mar5-126
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(apply(matrix(1:4, 2), 1, function(r) c(lo = min(r), hi = max(r))))
p(apply(a, 1:2, function(r) r))
p(apply(a, 3, function(q) q))
p(apply(a, 1:2, sum))
p(apply(a, c(3, 1), sum))
p(apply(a, 3, sum))
#-- mar5-127
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
p(apply(array(1:8, c(2, 2, 2)), 3, sum))
p(apply(array(1:8, c(2, 2, 2)), 1:2, sum))
p(apply(matrix(1:4, 2, dimnames = list(r = NULL, c = c("u", "v"))), 1, sum))
p(apply(matrix(1:4, 2, dimnames = list(r = NULL, c = c("u", "v"))), 1, range))
p(apply(matrix(1:4, 2, dimnames = list(r = c("a", "b"), c = NULL)), c(2, 1), sum))
p(apply(t, 1, sum))
#-- mar5-128
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
m <- matrix(1:4, 2, dimnames = list(r = c("a", "b"), c = c("u", "v")))
p(apply(t2, c("y", "x"), sum))
p(apply(a, 1, function(q) names(dimnames(q))))
str(apply(t2, 1, function(r) r[r > 0]))
str(apply(t2, 1, function(r) list(r)))
str(apply(t2, 1, function(r) NULL))
str(apply(m, 1, sum, simplify = FALSE))
#-- mar5-129
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
str(apply(t2, 1, function(r) data.frame(k = 1)))
p(rowSums(a))
p(colSums(a))
rowSums(a, dims = 2)
colSums(a, dims = 2)
a["b", , ]["u", "1"]
#-- mar5-130
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
dimnames(a)$z
a[, , "1"]["b", "v"]
which(a > 0)
which(a == 1, arr.ind = TRUE)
max(a)
a[which.max(a)]
#-- mar5-131
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
range(a)
mean(a)
a + 1L
a * 2
a / sum(a)
round(prop.table(a, 3), 2)
#-- mar5-132
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
a == 1
is.na(a)
as.vector(a)
c(a)
length(a)
a[["b", "u", "1"]]
#-- mar5-133
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
margin.table(a, 1) / sum(a)
summary(c(a))
unclass(a)[1, 1, 1]
aperm(a, c(2, 3, 1))[, , "b"]
rev(dim(a))
cat(a, "\n")
#-- mar5-134
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
identical(a, a)
names(a)
NROW(a)
NCOL(a)
nrow(a)
head(as.data.frame(a), 2)
#-- mar5-135
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
xtabs(~ g + h, d, addNA = TRUE)
#-- mar5-136
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
xtabs(w ~ h, d)
#-- mar5-137
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
xtabs(~ h, d, drop.unused.levels = TRUE)
#-- mar5-138
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
xtabs(w ~ g, d, na.action = na.omit)
#-- mar5-139
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
xtabs(~ g, d, na.action = na.omit)
#-- mar5-140
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
f <- ~ g
p(xtabs(f, d))
#-- mar5-141
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = factor(c("p","q","p"), levels = c("p","q","r")), w = c(1, 2, NA))
f <- ~ g
xtabs(~ g + h, d)["a", ]
#-- mar5-142
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = 1:3, n = 1:3, l = c(TRUE, FALSE, TRUE))
p(xtabs(n ~ g, d))
#-- mar5-143
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = 1:3, n = 1:3, l = c(TRUE, FALSE, TRUE))
p(xtabs(l ~ g, d))
#-- mar5-144
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(g = c("a","b","a"), h = 1:3, n = 1:3, l = c(TRUE, FALSE, TRUE))
xtabs(n ~ g * h, d)
#-- mar5-145
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
d <- data.frame(g = c("a","b","a"), h = c("p", "q", "q"), n = 1:3)
xtabs(n ~ g:h, d)
#-- mar5-146
xtabs(~ g + h, data.frame(g = 1:2))
#-- mar5-147
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
f <- function(d) xtabs(~ g, d)
p(f(data.frame(g = c("a", "b"))))
#-- mar5-148
f <- function(d) xtabs(~ g, d)
xtabs(~ mpg > 20 + cyl, mtcars)
#-- mar5-149
f <- function(d) xtabs(~ g, d)
xtabs(~ cyl + gear, mtcars)
#-- mar5-150
f <- function(d) xtabs(~ g, d)
xtabs(~ (mpg > 20) + cyl, mtcars)
#-- mar5-151
f <- function(d) xtabs(~ g, d)
xtabs(breaks ~ wool + tension, data = warpbreaks)
#-- mar5-152
f <- function(d) xtabs(~ g, d)
xtabs(Freq ~ Sex + Class, as.data.frame(Titanic))
#-- mar5-153
f <- function(d) xtabs(~ g, d)
ftable(xtabs(~ cyl + gear + am, mtcars))
#-- mar5-154
s <- summary(xtabs(~ cyl + gear, mtcars)); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
#-- mar5-155
f <- function(d) xtabs(~ g, d)
xtabs(hp ~ cyl, mtcars)
#-- mar5-156
f <- function(d) xtabs(~ g, d)
round(prop.table(xtabs(~ cyl + am, mtcars), 1), 3)
#-- mar5-181
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
s$statistic
#-- mar5-182
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
s$parameter
#-- mar5-183
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
s$n.vars
#-- mar5-184
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
s$call
#-- mar5-185
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
s$approx.ok
#-- mar5-186
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
summary(table(factor(c("a", "a"), levels = c("a", "b")), c("u", "v")))$statistic
#-- mar5-187
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
s <- summary(a)
str(summary(t)$n.cases)
#-- mar5-188
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- as.data.frame.matrix(t2)
d$total <- rowSums(d)
d
#-- mar5-189
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
d <- as.data.frame.matrix(t2)
d$total <- rowSums(d)
rownames(d)
#-- mar5-190
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- as.data.frame.matrix(t2)
d$total <- rowSums(d)
as.data.frame.matrix(matrix(c("a", "b"), 1))
#-- mar5-191
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
d <- as.data.frame.matrix(t2)
d$total <- rowSums(d)
as.data.frame.matrix(t(t2))
#-- mar5-193
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
append(c(a = 1, b = 2), 3, 1)
append(factor("a"), factor("b"))
append(list(a = 1), 2)
append(1:2, list(3))
append(x = 1:3, values = 5L)
append(as.Date("2024-01-01"), as.Date("2024-01-02"))
#-- mar5-194
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
ftable(a, row.vars = c("x", "y"))
ftable(a, col.vars = c(1, 2))
ftable(a, row.vars = c("y", "x"))
ftable(table(mtcars$cyl, mtcars$gear))
ftable(Sex ~ Class + Age, data = as.data.frame(Titanic))
ftable(mtcars[c("cyl", "vs", "am")])
#-- mar5-195
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
sum(f)
#-- mar5-196
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
nrow(f)
#-- mar5-197
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
f[1, ]
#-- mar5-198
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
class(f)
#-- mar5-199
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
print(ftable(prop.table(a)), digits = 2)
#-- mar5-200
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
ftable(round(prop.table(a), 2))
#-- mar5-201
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
ftable(aperm(a))
#-- mar5-202
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
w <- a
w[1] <- NA
ftable(w)
#-- mar5-203
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
w <- a
w[1] <- NA
ftable(table(g = c("a", NA), h = 1:2, useNA = "ifany"))
#-- mar5-204
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
w <- a
w[1] <- NA
ftable(addmargins(t2))
#-- mar5-205
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
f <- ftable(a)
w <- a
w[1] <- NA
ftable(cyl ~ gear, mtcars)
