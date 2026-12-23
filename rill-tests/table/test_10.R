# Rill corpus: everyday programs with tables. Each case runs in a fresh R session; its
# recorded output is test_10.out.json (run.py --regen).
#-- tab6-1
x <- c("b","a",NA,"c","b")
n <- table(x, useNA = "always")
n["a"]
n[is.na(names(n))]
n[NA_character_]
sort(n)
rev(n)
n[order(n)]
#-- tab6-2
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
n <- table(x, useNA = "always")
w <- table(x, g)
n / sum(n)
w["a", ]
w[, "w"]
w[, "w", drop = FALSE]
w[w[, "u"] > 0, ]
addmargins(w)
#-- tab6-3
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
n <- table(x, useNA = "always")
b <- table(c(TRUE, FALSE, TRUE))
addmargins(n)
addmargins(table(x, g, useNA = "ifany"))
b["TRUE"]
b[["FALSE"]]
b[TRUE]
names(b)
#-- tab6-4
b <- table(c(TRUE, FALSE, TRUE))
e <- table(factor(character(0), levels = c("p", "q")))
sort(b, decreasing = TRUE)
e
e["p"]
sort(e)
e + 1
sum(e)
#-- tab6-5
x <- c("b","a",NA,"c","b")
t <- table(x)
b <- table(c(TRUE, FALSE, TRUE))
e <- table(factor(character(0), levels = c("p", "q")))
e / sum(e)
addmargins(e)
barplot(t)
t[["b"]] / sum(t)
t["b"] / sum(t)
100 * t / sum(t)
#-- tab6-6
x <- c("b","a",NA,"c","b")
n <- table(x, useNA = "always")
t <- table(x)
paste0(names(t), "=", t, collapse = ", ")
paste(names(t), t)
sprintf("%s: %d", names(t), t)
for (i in seq_along(t)) cat(names(t)[i], t[i], "\n")
for (v in t) print(v)
sapply(names(t), function(k) t[[k]])
#-- tab6-7
x <- c("b","a",NA,"c","b")
t <- table(x)
sapply(t, function(v) v * 2)
lapply(t, function(v) v)
vapply(names(t), function(k) t[k] * 1.5, 1)
Map(function(k, v) paste(k, v), names(t), t)
names(which.max(t))
names(t)[which.max(t)]
#-- tab6-8
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
n <- table(x, useNA = "always")
t <- table(x)
w <- table(x, g)
which(t == max(t))
t[t == max(t)]
max(t)
min(t)
range(t)
mean(t)
as.data.frame(t)
as.data.frame(w)
as.data.frame(n)
#-- tab6-9
x <- c("b","a",NA,"c","b")
n <- table(x, useNA = "always")
t <- table(x)
data.frame(t)
setNames(as.data.frame(t), c("k", "n"))
as.data.frame(t, responseName = "n")
as.data.frame(t)[order(-as.data.frame(t)$Freq), ]
as.vector(t)
as.integer(t)
#-- tab6-10
x <- c("b","a",NA,"c","b")
b <- table(c(TRUE, FALSE, TRUE))
r <- tapply(c(1, 2, 3, 4, 5), x, sum)
r["b"] <- 0
r
#-- tab6-11
x <- c("b","a",NA,"c","b")
b <- table(c(TRUE, FALSE, TRUE))
r <- tapply(c(1, 2, 3, 4, 5), x, sum)
r[["b"]] <- 0
r
#-- tab6-12
x <- c("b","a",NA,"c","b")
r <- tapply(c(1, 2, 3, 4, 5), x, sum)
r[r > 4] <- 0
r
#-- tab6-13
x <- c("b","a",NA,"c","b")
r <- tapply(c(1, 2, 3, 4, 5), x, sum)
r["z"] <- 0
r
#-- tab6-14
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
r <- tapply(c(1, 2, 3, 4, 5), list(x, g), sum)
r
#-- tab6-15
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
r <- tapply(c(1, 2, 3, 4, 5), list(x, g), sum)
r[is.na(r)] <- 0
r
#-- tab6-16
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
t <- table(x)
w <- table(x, g)
b <- table(c(TRUE, FALSE, TRUE))
c(t)
c(t, d = 4L)
tapply(c(1, 2, 3, 4, 5), x, sum)["b"]
apply(w, 1, function(r) r / sum(r))
apply(w, 2, max)
apply(w, c(1, 2), function(v) v * 2)
#-- tab6-17
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
apply(w, 1, which.max)
apply(prop.table(w, 1), 1, round, 2)
round(prop.table(w), 2)
round(prop.table(w, 2), 2)
w * 2
w + w
#-- tab6-18
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
w[1, 1] <- 10L
w
#-- tab6-19
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
w["a", "v"] <- NA
w
#-- tab6-20
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
w[w == 0] <- NA
w
#-- tab6-21
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
t <- table(x)
w <- table(x, g)
w == 1
sum(w == 1)
any(w > 1)
all(w >= 0)
dim(w)
length(w)
nrow(w)
is.table(w)
is.matrix(w)
is.array(t)
is.vector(t)
is.numeric(t)
#-- tab6-22
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
t <- table(x)
w <- table(x, g)
str(t)
str(w)
summary(t)$n.cases
summary(c(w))
print(t)
print(prop.table(t), digits = 2)
#-- tab6-23
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
t <- table(x)
w <- table(x, g)
print(w, digits = 3)
print(prop.table(w), digits = 2)
format(t)
format(prop.table(t), digits = 2)
format(w)
t(w)
#-- tab6-24
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
n <- table(x, useNA = "always")
t <- table(x)
w <- table(x, g)
t(t)
cbind(w, all = rowSums(w))
cbind(t, prop.table(t))
rbind(t, n = 1:3)
cbind(count = t)
rbind(w, colSums(w))
#-- tab6-25
x <- c("b","a",NA,"c","b")
t <- table(x)
head(sort(t, decreasing = TRUE), 2)
tail(sort(t), 1)
head(sort(t, decreasing = TRUE), 1)
names(sort(-t))[1]
names(sort(t, decreasing = TRUE))[1:2]
sort(t)[1:2]
#-- tab6-26
x <- c("b","a",NA,"c","b")
t <- table(x)
rev(sort(t))[1:2]
sort(t, decreasing = TRUE)[1]
sort(t[t > 0])
t[order(-t, names(t))]
t[c("c", "a")]
t[-1]
#-- tab6-27
x <- c("b","a",NA,"c","b")
t <- table(x)
t[-(1:2)]
t[names(t) != "a"]
t[!names(t) %in% c("a")]
t[seq_len(2)]
t %in% 1:2
"a" %in% names(t)
#-- tab6-28
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
t <- table(x)
w <- table(x, g)
b <- table(c(TRUE, FALSE, TRUE))
is.na(t["zz"])
ifelse(t > 1, "many", "one")
ifelse(w > 0, 1, 0)
cut(as.vector(t), 2)
identical(as.vector(t), c(1L, 2L, 1L))
identical(names(t), c("a", "b", "c"))
#-- tab6-29
x <- c("b","a",NA,"c","b")
t <- table(x)
identical(t, t)
all.equal(as.vector(t), c(1, 2, 1))
length(t)
quantile(as.vector(t))
var(as.vector(t))
t^2
#-- tab6-30
x <- c("b","a",NA,"c","b")
t <- table(x)
sqrt(t)
log(t)
exp(-t)
-t
t %/% 2
t %% 2
#-- tab6-31
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
t <- table(x)
w <- table(x, g)
b <- table(c(TRUE, FALSE, TRUE))
1 / t
t - mean(t)
t * c(1, 2, 3)
t * c(a = 1, b = 2, c = 3)
t > c(0, 5, 0)
sweep(w, 2, colSums(w), "/")
#-- tab6-32
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
sweep(prop.table(w), 1, 0.1)
margin.table(w, 1)
margin.table(w, 2)
prop.table(margin.table(w, 1))
marginSums(w, "g")
proportions(w, "x")
#-- tab6-33
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
aperm(w)
aperm(w, c(2, 1))
xtabs(~ x + g)
xtabs(c(1, 2, 3, 4, 5) ~ x)
xtabs(Freq ~ x + g, as.data.frame(w))
xtabs(Freq ~ x, as.data.frame(w))
#-- tab6-34
x <- c("b","a",NA,"c","b")
g <- factor(c("u","v","u",NA,"v"), levels = c("v","u","w"))
w <- table(x, g)
ftable(w)
ftable(Titanic, row.vars = 1:2)
Titanic[, , "Adult", "Yes"]
margin.table(Titanic, 1)
apply(Titanic, c(1, 4), sum)
apply(Titanic, 3, sum)
#-- tab6-35
prop.table(margin.table(Titanic, c(1, 4)), 1)
s <- summary(Titanic); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
dim(Titanic)
as.data.frame(Titanic)[1:3, ]
UCBAdmissions[, , 1]
margin.table(UCBAdmissions, c(1, 3))
#-- tab6-39
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
w <- table(x, y)
f <- function(x, ...) UseMethod("f")
f.table <- function(x, ...) "tab"
f.default <- function(x, ...) "def"
f(t)
f(w[1, ])
f(w)
f(1)
#-- tab6-40
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
w <- table(x, y)
f <- function(x) UseMethod("f")
f.matrix <- function(x) "mat"
f.integer <- function(x) "int"
f.default <- function(x) "def"
f(unclass(w))
f(unclass(t))
f(t)
#-- tab6-41
x <- c("b","a","b","c","b")
t <- table(x)
l <- list(t = t)
l$t["b"]
l$t[["b"]] <- 9L
l
#-- tab6-42
y <- c("u","v","u","v","v")
l <- list()
l[["k"]] <- table(y)
l$k
#-- tab6-43
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(x, y)
table(d)
table(d$x, d$y)
table(d$x)[["a"]]
#-- tab6-44
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
d <- data.frame(x, y)
with(d, table(x, y))["b", ]
#-- tab6-45
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(x, y)
aggregate(y ~ x, d, length)
table(d[d$x != "a", ])
#-- tab6-46
y <- c("u","v","u","v","v")
f <- function(v) { r <- table(v); r[order(-r, names(r))] }
f(y)
#-- tab6-47
x <- c("b","a","b","c","b")
f <- function(v) { r <- sort(table(v), decreasing = TRUE); names(r)[1] }
f(x)
#-- tab6-48
x <- c("b","a","b","c","b")
f <- function(v) { u <- unique(v); u[which.max(tabulate(match(v, u)))] }
f(x)
#-- tab6-49
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
w <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
list(a = t, b = w)
str(list(a = t))
str(list(a = w, n = 1))
table("a b" = c("p q", "r"), c(1, 2))
table(c("p\nq", "r"))
table(rep(c("alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu"), 1:13))
#-- tab6-50
s <- strsplit("the quick brown fox jumps over the lazy dog the end", " ")[[1]]
sort(table(s), decreasing = TRUE)[1:3]
#-- tab6-51
x <- c("b","a","b","c","b")
t <- table(x)
s <- strsplit("mississippi", "")[[1]]
t <- table(s)
t
t[t == max(t)]
paste0(names(t), t, collapse = "")
#-- tab6-52
s <- strsplit("mississippi", "")[[1]]
rev(sort(table(s)))
#-- tab6-53
s <- strsplit("mississippi", "")[[1]]
as.data.frame(table(s), stringsAsFactors = FALSE)
#-- tab6-54
s <- strsplit("mississippi", "")[[1]]
r <- table(s)
r[["i"]] <- r[["i"]] + 1L
r
#-- tab6-55
s <- strsplit("mississippi", "")[[1]]
r <- table(s)
r["i"] <- r["i"] + 1L
r["z"] <- 0L
r[order(names(r))]
#-- tab6-56
r <- table(c(3, 1, 2, 3))
as.numeric(names(r))[r == max(r)]
#-- tab6-57
r <- table(c(3, 1, 2, 3))
names(r) <- c("one", "two", "three")
r
sum(r * c(1, 2, 3))
#-- tab6-58
r <- table(cut(c(1, 5, 9), c(0, 3, 6, 10)))
r
r / length(r)
barplot(r)
#-- tab6-59
r <- table(c(1.5, 2, 1.5))
r["1.5"]
r[as.character(2)]
#-- tab6-60
r <- table(mtcars$cyl, mtcars$gear, dnn = c("cyl", "gear"))
r["4", "5"]
r[c("4", "8"), ]
addmargins(prop.table(r))
#-- tab6-61
r <- table(mtcars$cyl)
r[r > 7 & names(r) != "8"]
#-- tab6-62
r <- table(mtcars$cyl)
r / nrow(mtcars) * 100
#-- tab6-63
r <- table(mtcars$cyl)
sprintf("%.1f%%", 100 * r / sum(r))
#-- tab6-64
r <- table(mtcars$cyl)
cat(paste(names(r), r, sep = ": "), sep = "\n")
#-- tab6-65
r <- table(mtcars$cyl)
cat(r, "\n")
cat(names(r), "\n")
print(r[["6"]])
#-- tab6-66
r <- table(mtcars$cyl)
data.frame(cyl = names(r), n = as.vector(r))
#-- tab6-67
r <- table(mtcars$cyl)
merge(data.frame(k = c("4", "6")), as.data.frame(r), by.x = "k", by.y = "Var1")
#-- tab6-68
r <- table(mtcars$cyl)
cbind(n = r, pct = round(100 * prop.table(r), 1))
#-- tab6-69
r <- table(mtcars$cyl)
rbind(r, r)
#-- tab6-70
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
r <- table(mtcars$cyl)
do.call(rbind, list(a = r, b = r))
#-- tab6-71
r <- table(mtcars$cyl)
Reduce(`+`, r)
Reduce(`+`, list(r, r))
#-- tab6-72
r <- table(mtcars$cyl)
r["4"] == 11
if (r["4"] > 10) "yes"
#-- tab6-73
r <- table(mtcars$cyl)
r[r == 100]
#-- tab6-74
r <- table(mtcars$cyl)
r[["9"]]
#-- tab6-75
r <- table(mtcars$cyl)
r[5]
#-- tab6-76
r <- table(mtcars$cyl)
as.integer(r["9"])
#-- tab6-77
r <- table(mtcars$cyl)
r["9"] <- 1L
r
sum(r)
length(r)
#-- tab6-78
r <- table(mtcars$cyl)
r + 0.5
#-- tab6-79
r <- table(mtcars$cyl)
r[2:1] - 1
#-- tab6-80
r <- table(mtcars$cyl)
r - r[2:1]
#-- tab6-81
r <- table(mtcars$cyl)
r - rev(r)
#-- tab6-82
r <- table(mtcars$cyl)
outer(r, r, "-")
#-- tab6-83
r <- table(mtcars$cyl, mtcars$am)
r[, "1"] / rowSums(r)
#-- tab6-84
r <- table(mtcars$cyl, mtcars$am)
r[order(rowSums(r)), ]
#-- tab6-85
r <- table(mtcars$cyl, mtcars$am)
r[r[, 1] > r[, 2], ]
#-- tab6-86
r <- table(mtcars$cyl, mtcars$am)
colnames(r) <- c("auto", "man")
r
r["4", "man"]
#-- tab6-87
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
r <- table(mtcars$cyl, mtcars$am)
dimnames(r) <- list(cyl = c("a", "b", "c"), am = c("x", "y"))
r
#-- tab6-88
r <- table(mtcars$cyl, mtcars$am)
r[2, 2] <- NA
r
sum(r, na.rm = TRUE)
rowSums(r, na.rm = TRUE)
#-- tab6-89
r <- table(mtcars$cyl, mtcars$am)
r[r < 4] <- 0
r
#-- tab6-90
r <- table(mtcars$cyl, mtcars$am)
sum(diag(r[1:2, ])) / sum(r)
#-- tab6-91
y <- c("u","v","u","v","v")
r <- table(p = c("y", "n", "y", "n"), o = c("y", "n", "n", "n"))
sum(diag(r)) / sum(r)
r["y", "y"] / sum(r["y", ])
#-- tab6-92
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
sort(table(rep(c("alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu"), 1:13)), decreasing = TRUE)
round(addmargins(prop.table(table(mtcars$cyl, mtcars$gear)) * 100), 1)
addmargins(table(mtcars$cyl, mtcars$gear), 1)
addmargins(table(mtcars$cyl, mtcars$gear), 2)
a[["b", "u", "2"]]
a["b", , ]
a[, , "1"][["a", "v"]]
a[1:2, , 1]
dim(a[, 1, ])
a[, , 1, drop = FALSE]
#-- tab6-93
m <- matrix(1:6, 2)
m[m > 2 & m < 6]
m[m %% 2 == 0] <- 0L
m
sum(m[m > 1])
mean(m[, 2])
m[order(m)]
rev(m)
sort(m)
#-- tab6-94
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
m <- matrix(c(2, 7, 1, 8), 2, dimnames = list(c("a", "b"), NULL))
m[m == max(m)]
which(m == max(m))
which(m == max(m), arr.ind = TRUE)
m["a", 2]
m["a", ] * 2
#-- tab6-95
m <- matrix(0, 3, 3)
m[cbind(1:3, 1:3)] <- 1
m
m[2, ] <- m[1, ] + m[3, ]
m
#-- tab6-96
m <- matrix(1:4, 2)
m[5]
#-- tab6-97
m <- matrix(1:4, 2)
m[3, 1]
#-- tab6-98
m <- matrix(1:4, 2)
m[c(TRUE, NA, FALSE, TRUE)]
#-- tab6-99
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
m <- matrix(1:4, 2)
m[["a"]]
#-- tab6-100
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
m <- matrix(1:4, 2)
m["a"]
#-- tab6-101
x <- c("b","a","b","c","b")
x <- c(2, 4, 4, 4, 5, 5, 7, 9)
z <- (x - mean(x)) / sd(x)
all.equal(z, as.vector(scale(x)))
round(scale(x)[, 1], 3)
#-- tab6-102
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
scale(c(a = 1, b = 2, c = 6))
scale(matrix(c(1, 1, 1, 2, 3, 4), 3))
apply(scale(as.matrix(mtcars[, 1:3])), 2, sd)
round(colMeans(scale(mtcars)), 10)
head(scale(mtcars[, 1:2]), 2)
sweep(as.matrix(mtcars[1:3, 1:3]), 2, c(1, 2, 3))
#-- tab6-103
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
sweep(as.matrix(mtcars[1:3, 1:3]), 2, colMeans(mtcars[1:3, 1:3]))
sweep(matrix(1:6, 2), 2, c(1, 2, 3), "*")
sweep(matrix(1:6, 2), 1, c(10, 20), function(a, b) a + b)
