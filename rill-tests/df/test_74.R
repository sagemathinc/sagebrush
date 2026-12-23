# Rill corpus: rows of a data frame by name, NA, repeated and past the last. Each case runs in a fresh R session; its
# recorded output is test_74.out.json (run.py --regen).
#-- rows-1
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","q","rr","s1"))
a <- function(x) attributes(x)
d["q", ]
d["q", "x"]
d["q", "x", drop = FALSE]
d[c("s1", "p"), ]
d[c("s1", "p"), "g"]
d["p", 2]
d[["q", "x"]]
d["r", ]
d["s", "x"]
d["zz", ]
d[c("zz", "p", "yy"), ]
a(d[c("zz", "p", "yy"), ])
#-- rows-2
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","q","rr","s1"))
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
a <- function(x) attributes(x)
d[c("p", "p", "q", "p"), ]
d[NA_character_, ]
d[c("p", NA), "x"]
d["", ]
d[c(1, 1, 2, 1), ]
n[c(1, 1, 2, 1), ]
a(n[c(1, 1), ])
n[5, ]
n[c(1, 5, 6), ]
a(n[c(1, 5), ])
d[6, ]
n[c(1, 5), "x"]
n[c(1, 5), "g"]
d[9, "g"]
#-- rows-3
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
n[NA, ]
n[c(TRUE, NA, FALSE), ]
n[c(NA, 2L), ]
n[NA_integer_, ]
n[c(2, NA, NA), "g"]
n[n$x > 5, ]
n[logical(0), ]
n[integer(0), "x"]
n[0, ]
n["2", ]
n["7", ]
n[c("1", "3"), ]
n[c(1.9, 2.9), ]
n[-c(1, 1), ]
n[-10, ]
n[c(TRUE, FALSE, TRUE, TRUE, FALSE), ]
#-- rows-4
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
x <- n[c(1, 1, 2), ]
x[c(1, 1), ]
rownames(x)
#-- rows-5
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
x <- n[c(3, 1), ]
x["3", ]
x["1", "x"]
x[c("1", "1"), ]
#-- rows-6
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","q","rr","s1"))
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
a <- function(x) attributes(x)
n[c(TRUE, FALSE, TRUE, TRUE), "x"]
n[factor("b"), ]
d[factor(c("b", "a")), ]
mtcars["Fiat 128", ]
mtcars[c("Fiat 128", "Honda Civic"), c("mpg", "cyl")]
mtcars["Fiat 128", "mpg"]
mtcars[["Fiat 128", "mpg"]]
mtcars["Merc", 1:3]
mtcars["Honda", 1:3]
d[c(a = 1, b = 2), ]
d[c(u = "p"), ]
#-- rows-7
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","q","rr","s1"))
d[list(1), ]
#-- rows-8
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
n[c(-1, 1), ]
#-- rows-9
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","q","rr","s1"))
e <- data.frame(d = as.Date("2024-01-01") + 0:2, l = c(TRUE, FALSE, NA))
e[c(1, 5), ]
e[c(2, 2), ]
e["3", ]
#-- rows-10
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","q","rr","s1"))
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
d[cbind("p"), ]
n[matrix(1:2, 1), ]
n[Inf, ]
n[order(-n$x), ][1:2, ]
n[rev(seq_len(nrow(n))), ]
n[sample(3)[0], ]
n[1:3 == 2, ]
d["q", ]$x
d["q", ][["g"]]
d[c("p", "q"), ]$x * 2
merge(n, n, by = "x")["2", ]
subset(n, x > 1)["3", ]
head(d, 2)["q", ]
#-- rows-11
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","NA","p.1","NA.1"))
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
a <- function(x) attributes(x)
d[NA_character_, ]
d["NA", ]
d[c("p", "p"), ]
d[c("p", "p", "p.1"), ]
d[c("p.1", "p", "p"), ]
d[c(9, 2), ]
d[c(2, 9, 4), ]
d["N", ]
d["NA.", ]
d["p.", ]
a(n[c("1", "3"), ])
a(n["7", ])
a(n[5, ])
n[["2", "x"]]
n[[2, "g"]]
n[[2, 1]]
d[["p", 2]]
d[["p", "g"]]
#-- rows-12
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
n[["2"]]
n[NaN, ]
n[c(1, NaN), "x"]
n[c(TRUE, NA), ]
n[c(TRUE, NA), 1]
n[2, ]
n[2.999, "x"]
n[TRUE, "x"]
n[FALSE, ]
n[c("1", "1"), , drop = FALSE]
n[c("1", NA), 1, drop = FALSE]
n["1", , drop = TRUE]
#-- rows-13
a <- function(x) attributes(x)
r <- data.frame(a = 1:12)
r["1", ]
r[c("10", "12"), , drop = FALSE]
r["11", , drop = FALSE]
#-- rows-14
a <- function(x) attributes(x)
r <- data.frame(a = 10:12)[2:3, , drop = FALSE]
r["1", ]
r["2", ]
#-- rows-15
a <- function(x) attributes(x)
r <- data.frame(a = 1:3, row.names = c(10L, 20L, 21L))
r["1", ]
r["2", ]
r["20", ]
#-- rows-16
a <- function(x) attributes(x)
z <- data.frame(a = 1, b = 2)[0, ]
z["a", ]
z[1, ]
z[NA, ]
#-- rows-17
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
y <- n
y[c(1, 1), ]$g
levels(y[c(9, 1), ]$g)
str(y[c(1, 9), ])
#-- rows-18
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
k <- n[c(1, 1), ]
k$x <- 9
k
rbind(k, n)
#-- rows-19
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
a <- function(x) attributes(x)
m <- data.frame(g = c("b", "a"), v = 1:2, row.names = c("b", "a"))
m[n$g, "v"]
m[as.character(n$g), "v"]
m[as.character(n$g), ]
#-- rows-20
d <- data.frame(g = c("a","b","a","c"), x = c(1, 2, 3, 4), row.names = c("p","NA","p.1","NA.1"))
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
a <- function(x) attributes(x)
data.frame(a = 1:2)[c("1", "zz"), ]
data.frame(a = 1:2)[c(TRUE, TRUE, TRUE), , drop = FALSE]
is.na(n[c(1, 7), ])
nrow(n[c(1, 7), ])
summary(n[c(1, 7), ])
lapply(split(n, n$g)[["a"]], function(v) v)[["x"]]
split(n, n$g)$a["3", ]
n[n$g == "a" & c(TRUE, NA, NA), ]
n[match(c("b", "zz"), n$g), ]
n[!duplicated(n$g), ]
as.matrix(n[c(1, 1), ])
t(d)[, "p"]
#-- rows-21
w <- mtcars[mtcars$cyl == 4, ]["Fiat", 1:2]
w
#-- rows-22
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
x <- n
x$x[2] <- NA
x[x$x > 1, ]
x[x$x > 1 & !is.na(x$x), ]
x[-which(is.na(x$x)), ]
#-- rows-23
a <- function(x) attributes(x)
e <- data.frame(a = c(u = 1, v = 2))
e["v", ]
e["v", , drop = FALSE]
#-- rows-24
n <- data.frame(g = factor(c("a","b","a")), x = 1:3)
do.call(rbind, list(n[c(1, 1), ], n[2, ]))
