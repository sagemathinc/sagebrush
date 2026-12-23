# Rill corpus: tables indexed, changed, sorted, summed and printed. Each case runs in a fresh R session; its
# recorded output is test_4.out.json (run.py --regen).
#-- tab4-1
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
n <- table(c(1, 2, 2, 10))
t["a"]
t[["a"]]
t[1]
t[[2]]
t[c("a", "b")]
t[2:3]
t[-1]
t[t > 1]
t[c(TRUE, FALSE, TRUE)]
names(t)
names(t)[t == max(t)]
names(which.max(t))
t[which.max(t)]
which(t == 1)
t[order(t)]
t[order(-t)]
t[order(names(t), decreasing = TRUE)]
sort(t)
sort(t, decreasing = TRUE)
rev(t)
rev(sort(t))
head(sort(t, decreasing = TRUE), 2)
tail(t, 1)
head(t, 2)
sum(t)
t / sum(t)
round(t / sum(t), 2)
100 * t / sum(t)
t * 2
t + 1
t == 1
t > 1
mean(t)
range(t)
max(t)
length(t)
n["2"]
n[["2"]]
n[2]
as.numeric(names(n))
as.numeric(names(n)[n == max(n)])
n[["10"]]
t2["a", ]
t2[, "u"]
t2["b", "u"]
t2[["b", "u"]]
t2[1, 2]
t2[1:2, ]
t2[, 1, drop = FALSE]
t2["b", , drop = FALSE]
t2[t2 > 1]
t2[c("a", "b"), "v"]
#-- tab4-2
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
n <- table(c(1, 2, 2, 10))
t(t2)
dim(t2)
dimnames(t2)
nrow(t2)
ncol(t2)
rownames(t2)
colnames(t2)
t(t)
margin.table(t2, 1)
margin.table(t2, 2)
margin.table(t2)
marginSums(t2, 1)
rowSums(t2)
colSums(t2)
prop.table(t2, 1)
prop.table(t2, 2)
round(prop.table(t2), 3)
proportions(t2, 1)
addmargins(t2)
addmargins(t2, 1)
addmargins(t2, 2)
addmargins(t)
addmargins(prop.table(t2))
apply(t2, 1, sum)
apply(t2, 2, max)
apply(t2, c(1, 2), function(v) v * 2)
sapply(t, identity)
lapply(t, function(v) v + 1)
for (k in names(t)) cat(k, t[k], "\n")
for (k in names(t)) cat(k, t[[k]], "\n")
print(t)
print(t2)
str(t2)
is.table(t)
is.table(1)
class(t)
unclass(t)
#-- tab4-3
x <- c("b","a","b","c","b")
t <- table(x)
table(x)[x]
table(x == "b")
table(x == "b")["TRUE"]
table(x == "b")[["TRUE"]]
sum(table(x)[c("a", "c")])
t["zz"]
t[["zz"]]
#-- tab4-4
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
xtabs(~ x + y)
xtabs(~ x)
d <- data.frame(x, y, w = 1:5)
xtabs(w ~ x, d)
xtabs(w ~ x + y, d)
xtabs(~ y, data = d)
#-- tab4-5
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
ftable(table(x, y))
a <- table(x, y, z = c(1, 1, 2, 2, 1))
a
a[, , "1"]
ftable(a)
dim(a)
#-- tab4-6
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
t[["b"]] <- 10L
t
t["a"] <- 0L
t
names(t) <- c("A", "B", "C")
t
t2["a", "u"] <- 9L
t2
dimnames(t2)$x
#-- tab4-7
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
paste(names(t), t, sep = ": ")
paste0(names(t), "=", t, collapse = ", ")
as.vector(t)
as.integer(t)
c(t)
unlist(lapply(t, function(v) v))
setNames(as.vector(t), names(t))
data.frame(t)
as.data.frame(t2)
as.data.frame(t2, stringsAsFactors = FALSE)
as.matrix(t2)
as.matrix(t)
data.frame(rbind(t))
as.data.frame.matrix(t2)
quantile(t)
cumsum(t)
cumsum(table(x)) / length(x)
diff(t)
median(t)
var(as.vector(t))
round(cumsum(prop.table(t)), 2)
any(t > 2)
all(t > 0)
ifelse(t > 1, "many", "one")
is.na(t)
t %in% 1
rank(t)
outer(t, 1:2)
aggregate(w ~ x, data.frame(x, w = 1:5), length)
tapply(1:5, x, length)
tapply(1:5, list(x, y), length)
unique(x)[which.max(tabulate(match(x, unique(x))))]
tabulate(c(1, 2, 2, 5))
do.call(rbind, tapply(1:5, x, range))
#-- tab4-8
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
p <- function(v) { cat(class(v), typeof(v), "\n"); str(attributes(v)) }
u <- t
u["a"] <- 0L
p(u)
u <- t
u[["a"]] <- 0L
p(u)
u <- t
u[2] <- 0L
p(u)
u <- t
u[u == 1] <- 0L
p(u)
u <- t
names(u) <- c("A", "B", "C")
p(u)
u <- t
dimnames(u)[[1]] <- letters[4:6]
p(u)
u <- t2
u["a", "u"] <- 5L
p(u)
u <- t2
u[u == 0] <- NA
p(u)
u <- t
u["new"] <- 4L
p(u)
u <- t
u[2] <- 1.5
p(u)
#-- tab4-9
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
p <- function(v) { cat(class(v), typeof(v), "\n"); str(attributes(v)) }
u <- t2
rownames(u) <- 1:3
p(u)
u <- t2
names(dimnames(u)) <- c("r", "c")
p(u)
u <- t2
colnames(u)[1] <- "q"
u
u <- t
names(dimnames(u)) <- NULL
u
u <- t
names(dimnames(u)) <- "k"
u
p(unlist(list(t)))
p(unlist(list(a = t, b = 1)))
#-- tab4-10
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
p <- function(v) { cat(class(v), typeof(v), "\n"); str(attributes(v)) }
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p(a[, , "1"])
p(a["b", , ])
p(a["b", "u", ])
p(a[, , 1, drop = FALSE])
p(margin.table(a, c(1, 3)))
p(margin.table(a, 3))
p(prop.table(a, 3))
p(aperm(a, c(2, 1, 3)))
p(aperm(t2))
p(a[1:2, , ])
#-- tab4-11
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
p <- function(v) { cat(class(v), typeof(v), "\n"); str(attributes(v)) }
p(t)
p(t["a"])
p(t[2:3])
p(t[t > 1])
p(t[0])
p(t[-1])
p(t["zz"])
p(t[c("a", "zz")])
p(t[["a"]])
p(t2[["b", "u"]])
p(t2["b", "u"])
p(t2["a", ])
p(t2[, "u"])
p(t2[1:2, ])
p(t2[, 1, drop = FALSE])
p(t2[t2 > 1])
p(t2[3])
p(t2[1:2])
p(t2[c("a", "b"), "v"])
p(t2[1, , drop = FALSE])
p(t2[, ])
p(t[])
p(sort(t))
p(sort(t, decreasing = TRUE))
p(rev(t))
p(order(t))
p(rev(t2))
p(sort(t2))
p(head(t, 2))
p(tail(t, 2))
p(head(t2, 2))
p(tail(t2, 1))
p(head(t, 1))
p(sort(t[1:2]))
p(sort(table("a")))
p(rev(table("a")))
p(t(t2))
p(t(t))
p(margin.table(t2, 1))
p(margin.table(t2))
p(addmargins(t2))
p(addmargins(t))
p(apply(t2, c(1, 2), sum))
p(apply(t2, 1, sum))
p(sapply(t, identity))
p(c(t))
p(c(t2))
p(as.vector(t2))
p(as.matrix(t))
p(as.matrix(t2))
p(unclass(t))
p(ifelse(t > 1, 1, 0))
p(is.na(t))
p(cumsum(t))
p(cumsum(t2))
p(diff(t))
p(rank(t))
p(quantile(t))
p(which(t == 1))
p(which(t2 == 1))
#-- tab4-12
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u["a"] <- 0L
p(u)
u
p(u["b"])
p(u[1:2])
p(u[["b"]])
p(u == 0)
p(u + 1L)
p(sort(u))
p(rev(u))
p(names(u))
p(u[u > 0])
u["b"] <- 7L
p(u)
p(sum(u))
p(u / sum(u))
u
#-- tab4-13
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u["a"] <- 0L
p(c(u))
p(sapply(u, identity))
p(head(u, 2))
p(order(u))
p(length(u))
p(max(u))
p(which.max(u))
p(is.table(u))
p(unclass(u))
p(as.vector(u))
p(round(u / 3, 2))
p(paste(u))
p(is.na(u))
p(-u)
#-- tab4-14
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
u <- t
u["a"] <- 0L
prop.table(u)
#-- tab4-15
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u["a"] <- 0L
names(u)[2] <- "B"
u
p(u)
#-- tab4-16
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
u <- t
u["a"] <- 0L
u[["d"]] <- 3L
u
for (n in names(u)) cat(n, u[n], u[[n]], "\n")
#-- tab4-17
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t2
u[2] <- 9L
u
u[["b", "u"]] <- 1L
u
u["c", ] <- c(5L, 6L)
u
u[, "v"] <- 0L
u
p(u)
#-- tab4-18
x <- c("b","a","b","c","b")
t <- table(x)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u[5] <- 1L
p(u)
u
#-- tab4-19
x <- c("b","a","b","c","b")
t <- table(x)
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u[t == 1] <- NA
u
p(u)
sum(u, na.rm = TRUE)
#-- tab4-20
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u["a"] <- "x"
p(u)
u
#-- tab4-21
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- t
u[["a"]] <- 2.5
u
p(u)
#-- tab4-22
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
u <- a
u[1, 1, 1] <- 5L
u[, , "2"] <- 0L
u
p(u)
#-- tab4-23
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
xt <- xtabs(~ x + y)
xt
p(xt[1, ])
p(xt[1:2, ])
p(xt["a", "v"])
p(t(xt))
p(xt + 1L)
p(prop.table(xt))
p(xt[2])
p(xt > 0)
p(summary(xt)$n.vars)
as.data.frame(xt)
names(dimnames(xt))
p(margin.table(xt, 1))
p(addmargins(xt))
p(sum(xt))
p(apply(xt, 1, sum))
p(xt / 2)
#-- tab4-24
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
xt <- xtabs(~ x)
xt
p(xt)
p(xt["a"])
p(xt[1:2])
p(sort(xt))
p(rev(xt))
p(names(xt))
p(xt[["b"]])
xt["a"] <- 3L
p(xt)
xt
#-- tab4-25
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
d <- data.frame(g = c("a","b","a"), h = c(1, 2, 2), k = c(TRUE, FALSE, TRUE))
xtabs(~ g + h + k, d)
xtabs(~ h + k, d)
xtabs(h ~ ., d[, c("h", "g")])
xtabs(1:3 ~ g, d)
xtabs(~ paste(g, h), d)
xtabs(~ factor(g, levels = c("b", "a", "z")), d)
xtabs(~ g, d, drop.unused.levels = TRUE)
#-- tab4-26
xtabs(~ nosuch, data.frame(g = 1))
#-- tab4-27
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
addmargins(matrix(1:4, 2, dimnames = list(c("a", "b"), c("c", "d"))))
addmargins(1:3)
#-- tab4-28
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
margin.table(t2, 1)
margin.table(t2, 2)
margin.table(t2)
margin.table(t2, NULL)
margin.table(t)
margin.table(t, 1)
margin.table(a, 1:2)
margin.table(a, c(2, 1))
marginSums(t2, "x")
margin.table(matrix(1:4, 2), 1)
marginSums(matrix(c(1.5, 2, 3, 4), 2, dimnames = list(c("a","b"), NULL)), 2)
margin.table(t2, 3)
#-- tab4-29
aperm(matrix(1:4, 2), 1:3)
#-- tab4-30
aperm(1:3)
#-- tab4-31
aperm(matrix(1:4, 2), c(1, 3))
#-- tab4-32
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
b <- array(1:12, c(2, 3, 2), dimnames = list(p = c("a", "b"), NULL, r = c("x", "y")))
b
b[, , 1]
b[1, , ]
b["a", 2, "y"]
b[, 2, ]
b[1, 2, , drop = FALSE]
b[-1, , ]
b[c(TRUE, FALSE), , ]
b[, , 3]
#-- tab4-33
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
b <- array(1:12, c(2, 3, 2))
b[, , 1]
b[1, 1, 1]
b[2, , ]
b[1:2, 1, 1]
b[b > 10]
b[1, 1]
b[[1, 2, 2]]
b[1, 2, 2] <- 0L
b[, , 2]
b[, 1, ] <- 9L
b
b[1, , 1] <- c(1.5, 2, 3)
b[, , 1]
apply(b, 3, sum)
apply(b, c(2, 3), sum)
apply(b, 1, function(m) dim(m))
b[, , c("a")]
#-- tab4-34
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
addmargins(t2, 1)
addmargins(t2, 2)
addmargins(t2, 1:2)
addmargins(t)
addmargins(prop.table(t2))
addmargins(prop.table(t2, 1), 2)
addmargins(t2, 1, FUN = mean)
addmargins(t2, 1, FUN = list(Total = sum))
addmargins(t2, 1, FUN = list(Total = sum), quiet = TRUE)
addmargins(a)
addmargins(t2, FUN = list(mean, sum))
addmargins(t2, 2, FUN = list(list(Min = min, Max = max)), quiet = TRUE)
addmargins(matrix(1:4, 2))
addmargins(xtabs(~ x + y))
a
a[1, , ]
a["b", "u", ]
a[, "v", "1"]
a[2, 1, 2]
a[["b", "u", "2"]]
a[5]
a[a > 0]
dim(a)
apply(a, 3, sum)
apply(a, c(1, 3), sum)
apply(a, c(1, 2, 3), identity)
sum(a)
str(a)
as.data.frame(a)
names(dimnames(a))
summary(a)$statistic
#-- tab4-35
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
p <- function(v) { cat(class(v), "|", typeof(v), "|", format(v), "\n"); str(attributes(v)) }
for (i in t) print(i)
for (i in t2) cat(i, "")
for (n in names(t)) cat(n, t[n], t[[n]], "\n")
if (t["a"] > 0) "yes"
names(t)[t == max(t)]
names(which.max(t))
names(sort(-t))[1:2]
t[order(-t)]
t[t == max(t)]
t[names(t) != "a"]
t[-which(t == 1)]
t[which.max(t)]
t[c(TRUE, FALSE, TRUE)]
rev(sort(t))[1:2]
names(t[t > 1])
head(sort(t, decreasing = TRUE), 1)
sapply(split(x, y), table)
lapply(split(x, y), table)
do.call(rbind, lapply(split(x, y), function(v) table(factor(v, levels = c("a", "b", "c")))))
Reduce(`+`, list(t, t))
mapply(function(n, v) paste(n, v), names(t), t)
vapply(t, function(v) v * 2, 1)
sapply(names(t), function(n, tt) tt[[n]], tt = t)
sapply(t2, function(v) v + 1L)
unlist(lapply(t, function(v) v))
Filter(function(v) v > 1, t)
Map(function(v, n) v, t, names(t))
rbind(t, prop.table(t))
cbind(n = t, p = round(prop.table(t), 2))
cbind(t2, prop.table(t2, 1))
rbind(t2, total = colSums(t2))
cbind(t, t)
cbind(t)
rbind(t)
data.frame(t)
data.frame(name = names(t), n = as.vector(t))
cbind(1:3, t)
which(t2 == 1, arr.ind = TRUE)
#-- tab4-36
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
rownames(t2)
colnames(t2)
dimnames(t2)
dimnames(t)
nrow(t2)
ncol(t2)
NCOL(t)
NROW(t)
dim(t)
length(t2)
t2["b", "u"]
t2["b", ]["v"]
t2[["b", "v"]]
t2["zz", ]
#-- tab4-37
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
t2[, "zz"]
#-- tab4-38
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
t2[4, ]
#-- tab4-39
x <- c("b","a","b","c","b")
t <- table(x)
t[5]
t[[5]]
#-- tab4-40
x <- c("b","a","b","c","b")
t <- table(x)
t[["zz"]]
#-- tab4-41
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
a <- table(x, y, z = c(1, 1, 2, 2, 1))
w <- table(c("the", "a", "the", "cat"))
w[order(w, decreasing = TRUE)]
sort(w, decreasing = TRUE)[1:2]
as.data.frame(sort(w, decreasing = TRUE))
as.data.frame(w, stringsAsFactors = FALSE)
w[w >= 2]
names(w)[w == 1]
barplot(w[order(-w)])
as.vector(w["the"])
unname(w["the"])
w["dog"]
is.na(w["dog"])
w / length(w)
round(100 * prop.table(w), 1)
max(w) - min(w)
w[sort(names(w), decreasing = TRUE)]
seq_along(w)
w * 2L
w == 2 & names(w) == "the"
ifelse(w > 1, "many", "one")
paste(names(w), w, sep = "=", collapse = ", ")
setNames(as.vector(w), names(w))
as.list(w)$the
unlist(as.list(w))
unclass(w)
c(w, dog = 5L)
c(w)[["the"]]
#-- tab4-42
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
sweep(matrix(1:4, 2), 2, c(1, 2))
sweep(matrix(1:4, 2), 1, c(1, 2), "*")
sweep(t2, 1, rowSums(t2), "/")
sweep(t2, 2, colSums(t2), FUN = "/")
m <- matrix(c(1, 2, 3, 4, 5, 6), 3, dimnames = list(NULL, c("a", "b")))
sweep(m, 2, colMeans(m))
sweep(m, 2, apply(m, 2, sd), "/")
sweep(m, c(1, 2), m)
sweep(m, 2, 1:2, function(a, b) a^b)
sweep(m, 1, 5)
sweep(data.frame(a = 1:2, b = 3:4), 2, c(1, 2))
#-- tab4-43
sweep(matrix(1:6, 3), 2, 1:3)
#-- tab4-44
f <- ftable(Survived ~ Sex, Titanic)
f
ftable(Titanic, row.vars = 1:2)
ftable(Titanic, row.vars = 1:3)
#-- tab4-51
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
s <- summary(t2)
names(s)
s$n.cases
s$statistic
s$parameter
s$approx.ok
s$p.value
s$expected
class(s)
names(summary(t))
s <- summary(table(rep(1:2, 50), rep(c(1, 1, 2, 2), 25))); print(c(s$n.vars, s$n.cases, s$parameter, s$approx.ok)); print(s$statistic, digits = 15); print(s$p.value, digits = 10)
summary(xtabs(~ x + y))$p.value
#-- tab4-52
x <- c("b","a","b","c","b")
y <- c("u","v","u","v","v")
t <- table(x)
t2 <- table(x, y)
a <- table(x, y, z = c(1, 1, 2, 2, 1))
apply(t2, 1, function(r) r / sum(r))
apply(t2, 2, max)
apply(t2, 1, function(r) names(r)[which.max(r)])
apply(t2, c(2, 1), sum)
apply(t2, 1, range)
apply(t, 1, function(v) v + 1)
apply(matrix(1:4, 2, dimnames = list(r = c("a", "b"), c = c("u", "v"))), 1, function(z) z)
apply(matrix(1:4, 2, dimnames = list(r = c("a", "b"), c = NULL)), c(1, 2), sum)
apply(t2, "y", sum)
table(c(TRUE, FALSE, TRUE))["TRUE"]
table(c(1, 2, 2))["2"]
table(c(1, 2, 2))[["2"]]
table(c(1, 2, 2))[2]
as.numeric(names(table(c(3, 1, 3))))
sum(table(c(3, 1, 3)) * as.numeric(names(table(c(3, 1, 3)))))
table(cut(c(1, 5, 9), c(0, 3, 6, 10)))
table(x, useNA = "ifany")["b"]
table(d = c("a", NA), useNA = "always")
scale(matrix(c(1, 2, 3, 4, 5, 6), 3))
scale(matrix(c(1, 2, 3, 4, 5, 6), 3), scale = FALSE)
scale(matrix(c(1, 2, 3, 4), 2, dimnames = list(NULL, c("a", "b"))), center = FALSE)
scale(1:3)
scale(c(1, 2, 3))[, 1]
scale(data.frame(a = c(1, 3), b = c(2, 6)))
scale(matrix(c(1, NA, 3, 4), 2))
scale(matrix(1:4, 2), center = c(1, 2), scale = c(2, 2))
attr(scale(1:3), "scaled:center")
as.vector(scale(1:5))
scale(matrix(1:4, 2), FALSE, FALSE)
colMeans(scale(matrix(c(1, 2, 3, 4, 5, 9), 3)))
scale(cbind(a = c(1, 1), b = c(1, 2)))
append(1:3, 4)
append(1:3, 9, after = 1)
append(c(a = 1), c(b = 2))
append(list(1), list("a"))
append(1:3, 9, after = 0)
append(1:3, 9:10, 2)
append(1:3, "x")
append(NULL, 1)
append(1:3, 0, after = 10)
append(letters[1:2], "z", after = 1)
append(1:3, NULL)
is.table(t)
is.table(t2)
is.table(1:3)
is.table(matrix(1:4, 2))
is.table(as.data.frame(t))
is.array(t)
is.matrix(t2)
is.matrix(t)
is.vector(t)
is.numeric(t)
is.integer(t)
class(t2)
inherits(t, "table")
is.character(t)
is.list(t)
