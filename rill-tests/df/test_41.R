# Rill corpus: aggregate() with a function of the program's own, and with several values a group. Each case runs in a fresh R session; its
# recorded output is test_41.out.json (run.py --regen).
#-- agg-1
d <- data.frame(g = c("a", "b", "a", "b"), h = c(1, 1, 2, 2), x = 1:4, y = c(2.5, 3.5, 4.5, 5.5))
aggregate(cbind(x, y) ~ g, data = d, FUN = function(v) mean(v) + 1)
#-- agg-2
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(d$x, by = list(grp = d$g), function(v) length(unique(v)))
#-- agg-3
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(x ~ g, d, function(v) c(m = mean(v), s = sum(v)))
#-- agg-4
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(x ~ g, d, range)
#-- agg-5
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(x ~ g, d, summary)
#-- agg-6
d <- data.frame(g = c("a", "b", "a", "b"), x = c(1, NA, 3, 4))
aggregate(x ~ g, d, function(v) sum(is.na(v)))
#-- agg-7
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) v)
#-- agg-8
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) list(v))
#-- agg-9
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) any(v > 2))
#-- agg-10
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function(v) stop("bad")), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-11
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
f <- function(v) sum(v) + 0.5
aggregate(x ~ g, d, f)
#-- agg-12
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
f <- function(v) sum(v) + 0.5
aggregate(d$x, d["g"], "f")
#-- agg-13
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(k) aggregate(x ~ g, d, function(v) sum(v) * k)
h(3)
#-- agg-14
d <- data.frame(g = factor(c("a", "b", "a")), x = factor(c("u", "v", "v")))
aggregate(x ~ g, d, function(v) length(levels(v)))
#-- agg-15
d <- data.frame(g = c("a", "b", "a"), x = c("u", "v", "v"))
aggregate(x ~ g, d, function(v) paste(sort(unique(v)), collapse = ","))
#-- agg-16
d <- data.frame(g = c("a", "b", "a"), x = as.Date("2024-01-01") + 0:2)
aggregate(d["x"], d["g"], function(v) max(v))
#-- agg-17
m <- data.frame(x = c("a", "b", "a"), y = 1:3)
aggregate(y ~ x, m, sum)$x
#-- agg-18
m <- data.frame(x = factor(c("a", "b", "a")), y = 1:3)
aggregate(y ~ x, m, sum)$x
#-- agg-19
d <- data.frame(g = c("a", "b", "a", "b"), h = c(1, 1, 2, 2), x = 1:4, y = c(2.5, 3.5, 4.5, 5.5))
aggregate(x ~ g, d, function(v) sum(v) / 2)
#-- agg-20
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4, y = c(2.5, 3.5, 4.5, 5.5))
aggregate(. ~ g, data = d, FUN = function(v) v[1])
#-- agg-21
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4, y = 5:8)
aggregate(d[, c("x", "y")], by = list(g = d$g), FUN = function(v) sum(v))
#-- agg-22
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), s = sum(v)))
dim(r)
names(r)
r$x
class(r$x)
#-- agg-23
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
r <- aggregate(x ~ g, d, range)
str(r)
#-- agg-24
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(x ~ g, d, function(v, p) sum(v^p), p = 2)
#-- agg-25
d <- data.frame(g = c("a", "b", "a", "b"), x = c(1, NA, 3, 4))
aggregate(d$x, list(d$g), function(v) mean(v, na.rm = TRUE))
#-- agg-26
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) v)
str(r)
r$x
#-- agg-27
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) paste(v, collapse = "+"))
#-- agg-28
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) if (length(v) > 1) 1L else 2.5)
#-- agg-29
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) { cat(v, "\n"); sum(v) })
#-- agg-30
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
f <- function(v) sum(v) + 0.5
aggregate(x ~ g, d, "f")
#-- agg-31
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() { f <- function(v) sum(v) * 10; aggregate(x ~ g, d, f) }
h()
#-- agg-32
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(d, f) aggregate(x ~ g, data = d, FUN = f)
h(d, function(v) -sum(v))
#-- agg-33
d <- data.frame(g = c("a", "b", "a"), x = factor(c("u", "v", "v")))
aggregate(d["x"], d["g"], function(v) as.character(v)[1])
#-- agg-34
d <- data.frame(g = c("a", "b", "a"), x = as.Date("2024-01-01") + 0:2)
aggregate(x ~ g, d, function(v) max(v))
#-- agg-35
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) c(a = 1))
#-- agg-36
m <- data.frame(x = c("a", "b", "a"), y = 1:3)
aggregate(y ~ x, m, sum)$y
#-- agg-37
d <- data.frame(g = c("a", "b", "a", "b"), h = c(1, 1, 2, 2), x = 1:4, y = c(2.5, 3.5, 4.5, 5.5))
aggregate(x ~ g + h, data = d, FUN = function(v) max(v) - min(v))
#-- agg-38
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(d$x, by = list(d$g), FUN = function(v) sum(v^2))
#-- agg-39
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4, y = 5:8)
aggregate(d[c("x", "y")], d["g"], function(v) mean(v))
#-- agg-40
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(x ~ g, d, function(v) c(mean(v), sum(v)))
#-- agg-41
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(d$x, list(d$g), quantile)
#-- agg-42
d <- data.frame(g = c("a", "b", "a", "b"), x = 1:4)
aggregate(x ~ g, d, function(v, p) sum(v^p), 3)
#-- agg-43
d <- data.frame(g = c("a", "b", "a", "b"), x = c(1, NA, 3, 4))
aggregate(x ~ g, d, function(v) length(v), na.action = na.pass)
#-- agg-44
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) NULL)
#-- agg-45
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) v > 2)
#-- agg-46
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) if (length(v) > 1) 1L else "z")
#-- agg-47
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
aggregate(d[2:3], d[1], function(v) { cat(v, "\n"); sum(v) })
#-- agg-48
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
f <- function(v) sum(v) + 0.5
aggregate(d["x"], d["g"], "f")
#-- agg-49
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() { f <- function(v) sum(v) * 10; aggregate(d["x"], d["g"], "f") }
h()
#-- agg-50
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
n <- 0
r <- aggregate(x ~ g, d, function(v) { n <<- n + 1; sum(v) })
n
#-- agg-51
d <- data.frame(g = c("a", "b", "a"), x = factor(c("u", "v", "v")))
aggregate(d["x"], d["g"], function(v) v[1])
#-- agg-52
d <- data.frame(g = c("a", "b", "a"), x = as.Date("2024-01-01") + 0:2)
aggregate(d["x"], d["g"], function(v) format(max(v)))
#-- agg-53
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(a = 1))
r$x
#-- agg-54
m <- data.frame(x = c("a", "b", "a"), y = 1:3)
attributes(aggregate(y ~ x, m, sum))
#-- agg-55
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) as.Date("2024-01-01") + v[1])
r
class(r$x)
#-- agg-56
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) matrix(1:4, 2))
r
dim(r$x)
#-- agg-57
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) if (length(v) == 2) c(a = 1, 2) else c(c = 3, d = 4))
r
#-- agg-58
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) list(v[1]))
class(r$x)
str(r)
#-- agg-59
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) numeric(0))
r
str(r)
#-- agg-60
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(d["x"], d["g"], function(v) range(v), simplify = FALSE)
#-- agg-61
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, {cat("d\n"); d}, {cat("fun\n"); function(v, k) { cat("in\n"); sum(v) + k }}, k = {cat("k\n"); 1})
#-- agg-62
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function(v) 1, k = 1 + 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-63
x <- c(a = 1, b = 2, c = 3)
aggregate(x, list(c("u", "v", "u")), function(v) { print(v); 1 })
#-- agg-64
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) invisible(1))
#-- agg-65
d <- data.frame(g = c("a", NA, "a"), x = 1:3)
aggregate(d["x"], d["g"], function(v) length(v))
#-- agg-66
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
r <- aggregate(cbind(x, y) ~ g, d, function(v) c(n = length(v), s = sum(v)))
r$y[, "s"]
r[["x"]][1, ]
#-- agg-67
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = length(v)))
cbind(r["g"], r$x)
#-- agg-68
aggregate(cbind(mpg, hp) ~ cyl + am, data = mtcars, FUN = function(x) round(mean(x), 1))
#-- agg-69
aggregate(iris[1:2], list(Sp = iris$Species), function(x) max(x) - min(x))
#-- agg-70
r <- aggregate(mpg ~ cyl, mtcars, function(x) mean(x))
r$mpg <- round(r$mpg)
r
#-- agg-71
mtcars |> aggregate(mpg ~ cyl, FUN = function(x) max(x))
#-- agg-72
d <- data.frame(g = c("a", "b", "a"), x = factor(c("u", "v", "v")))
r <- aggregate(d["x"], d["g"], function(v) v[1])
class(r$x)
levels(r$x)
str(r)
#-- agg-73
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) as.Date("2024-01-01") + c(v[1], 1))
r
class(r$x)
#-- agg-74
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) if (length(v) == 2) c(a = 1, b = 2) else c(c = 3, d = 4))
r
#-- agg-75
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) if (length(v) == 2) c(1L, 2L) else c("p", "q"))
r
r$x
#-- agg-76
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) structure(sum(v), class = "foo"))
class(r$x)
r$x
#-- agg-77
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) if (length(v) == 2) 1 else NULL)
r
#-- agg-78
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) data.frame(p = sum(v)))
r
class(r$x)
#-- agg-79
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(d["x"], d["g"], sum, simplify = FALSE)
#-- agg-80
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate({cat("x\n"); d$x}, {cat("by\n"); d["g"]}, {cat("fun\n"); function(v, k) { cat("in\n"); sum(v) + k }}, k = {cat("k\n"); 1})
#-- agg-81
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function() 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-82
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function(v, k) k), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-83
x <- c(a = 1, b = 2, c = 3)
g <- c("u", "v", "u")
aggregate(x ~ g, FUN = function(v) { print(v); 1 })
#-- agg-84
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) { v[1] <- 100L; sum(v) })
d
#-- agg-85
d <- data.frame(g = c("a", "b", "a"), h = c("p", "p", "q"), x = 1:3)
aggregate(x ~ g + h, d, function(v) c(n = length(v), s = sum(v)))
#-- agg-86
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, range)
r$x[, 1]
r[1, ]
r[r$g == "b", ]
#-- agg-87
aggregate(mtcars$mpg, by = list(cyl = mtcars$cyl), FUN = function(x) round(mean(x), 1))
#-- agg-88
aggregate(. ~ Species, data = iris, FUN = function(x) round(mean(x), 2))
#-- agg-89
with(mtcars, aggregate(mpg, list(cyl), function(x) max(x)))
#-- agg-90
aggregate(mpg ~ cyl, mtcars, \(x) sum(x > 20))
#-- agg-91
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) factor(v[1]))
r
class(r$x)
levels(r$x)
#-- agg-92
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) as.difftime(v[1], units = "hours"))
r
class(r$x)
#-- agg-93
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) if (length(v) == 2) c(1, 2) else c(c = 3, d = 4))
r
#-- agg-94
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) structure(sum(v), note = "n"))
attributes(r$x)
#-- agg-95
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) sum(v), simplify = FALSE)
r
class(r$x)
#-- agg-96
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate({cat("x\n"); d["x"]}, {cat("by\n"); d["g"]}, {cat("fun\n"); function(v, k) { cat("in\n"); sum(v) + k }}, k = {cat("k\n"); 1})
#-- agg-97
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function(v) 1, 5), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-98
d <- data.frame(g = c("a", "b", "a"), x = c(a = 1, b = 2, c = 3))
aggregate(d$x, d["g"], function(v) { print(v); 1 })
#-- agg-99
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(d["x"], d["g"], function(v) { print(names(v)); 1 })
#-- agg-100
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) { return(9); 1 })
#-- agg-101
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
aggregate(cbind(x, y) ~ g, d, function(v) c(n = length(v), s = sum(v)))
#-- agg-102
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = length(v)))
do.call(data.frame, r)
#-- agg-103
aggregate(mpg ~ cyl, data = mtcars, FUN = function(x) c(mean = mean(x), sd = sd(x)))
#-- agg-104
aggregate(len ~ ., data = ToothGrowth, FUN = function(x) length(x))
#-- agg-105
r <- aggregate(mpg ~ cyl, mtcars, function(x) mean(x))
names(r)[2] <- "avg"
r[order(-r$avg), ]
#-- agg-106
library(dplyr, warn.conflicts = FALSE)
mtcars %>% aggregate(mpg ~ cyl, data = ., FUN = function(x) max(x))
#-- agg-107
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
r[2:1, ]
r[order(r$x[, "m"], decreasing = TRUE), ]
r[r$x[, 1] > 2.1, ]
#-- agg-108
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
as.data.frame(r$x)
data.frame(g = r$g, r$x)
#-- agg-109
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
names(r) <- c("grp", "val")
r
#-- agg-110
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(a = 0.001, b = 1000))
#-- agg-111
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c("x", "yy"))
#-- agg-112
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(TRUE, 1.25))
#-- agg-113
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) quantile(v, c(0.1, 0.9)))
#-- agg-114
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d[d$g == "a", ], range)
#-- agg-115
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(d["x"], list(d$g), range)
#-- agg-116
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) rev(v))
#-- agg-117
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) v[1:2])
#-- agg-118
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, sort)
#-- agg-119
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(-1, 1))
#-- agg-120
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, summary, digits = 3)
#-- agg-121
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, data.frame(g = 1:2, x = {cat("e\n"); 3:4}), function(v) sum(v))
#-- agg-122
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
k <- 0
f <- function() { k <<- k + 1; d$x <- d$x * k; d }
aggregate(x ~ g, f(), sum)
#-- agg-123
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
r[1, ]
r["g"]
r[["g"]]
r$g
ncol(r)
nrow(r)
length(r)
#-- agg-124
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
str(r)
colnames(r$x)
dimnames(r$x)
names(r)
#-- agg-125
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
r$m <- r$x[, "m"]
r
#-- agg-126
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
is.data.frame(r)
class(r)
is.matrix(r$x)
r$x["m"]
tryCatch(r$x[["m"]], error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-127
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(a = 1/3, b = NA))
#-- agg-128
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(p = "x", q = "yy"))
#-- agg-129
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(1e-10, 123456789))
#-- agg-130
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, quantile, probs = c(0.1, 0.9))
#-- agg-131
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d[1, ], function(v) c(a = 1, b = 2))
#-- agg-132
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(d$x, list(d$g), range)
#-- agg-133
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(a = 1.123456789, b = 2))
options(digits = 3)
aggregate(x ~ g, d, function(v) c(a = 1.123456789, b = 2))
#-- agg-134
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, cumsum)
#-- agg-135
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, fivenum)
#-- agg-136
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(a = Inf, b = NaN))
#-- agg-137
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, summary)
#-- agg-138
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
set.seed(1)
aggregate(x ~ g, data.frame(g = c(1, 1), x = c(5, 6)), function(v) sum(v))
k <- 0
f <- function() { k <<- k + 1; d }
r <- aggregate(x ~ g, f(), sum)
k
#-- agg-139
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
r["x"]
r[, "x"]
r[, 2]
r[2, 2]
r[["x"]][2, "n"]
r$x[1, 1]
#-- agg-140
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
head(r, 1)
tail(r, 1)
#-- agg-141
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
r$x <- NULL
r
#-- agg-142
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
r <- aggregate(x ~ g, d, function(v) c(m = mean(v), n = 100 * length(v)))
barplot(r$x[, 1])
r$x * 2
colMeans(r$x)
apply(r$x, 1, sum)
t(r$x)
#-- agg-143
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(a = sum(v), b = 1e10))
#-- agg-144
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) c(TRUE, FALSE))
#-- agg-145
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) table(c("p", "q", "p")))
#-- agg-146
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, quantile, 0.5)
#-- agg-147
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(cbind(x, y = x * 2) ~ g, d, range)
#-- agg-148
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(d$x, list(G = d$g), function(v) c(1L, NA))
#-- agg-149
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, function(v) as.integer(v)[1:2])
#-- agg-150
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, unique)
#-- agg-151
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(x ~ g, d, head, 1)
#-- agg-152
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(g ~ x, d, function(v) c(v, "k"))
#-- agg-153
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
aggregate(d$x, list(d$g), summary)
#-- agg-154
d <- data.frame(g = c("a", "b", "a"), x = c(1.5, 2, 3))
k <- 0
f <- function() { k <<- k + 1; d }
r <- aggregate(x ~ g, data = f(), FUN = sum)
k
r <- aggregate(f(), by = list(d$g), FUN = length)
k
#-- agg-155
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() { ff <- function(v) -1; aggregate(d$x, d["g"], "ff") }
tryCatch(h(), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-156
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() { range <- function(v) -1; aggregate(x ~ g, d, range) }
h()
#-- agg-157
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd) aggregate(cbind(x, g) ~ g, dd, length)
h(d)
#-- agg-158
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd, ...) aggregate(x ~ g, dd, ...)
h(d, function(v, k) sum(v) * k, k = 2)
#-- agg-159
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
with(d, aggregate(x, list(g), function(v) sum(v)))
#-- agg-160
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
lapply(split(d, d$g), function(s) aggregate(x ~ g, s, function(v) sum(v)))
#-- agg-161
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
d$t <- as.Date("2024-01-01") + 0:2
aggregate(t ~ g, d, function(v) diff(range(as.numeric(v))))
#-- agg-162
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
x <- c(a = 1, b = NA, c = 3)
g <- c("u", "v", "u")
aggregate(x ~ g, FUN = function(v) { print(v); 1 })
#-- agg-163
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() stop("deep")
tryCatch(aggregate(x ~ g, d, function(v) h()), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-164
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, Negate(function(v) FALSE))
#-- agg-165
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, FUN = 5), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-166
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(d["x"], list(1:2), function(v) 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-167
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) c(lo = min(v), hi = max(v)))[["x"]]
#-- agg-168
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(lo = min(v), hi = max(v)))
nrow(r)
names(r)[2] <- "z"
r
is.data.frame(r)
class(r)
#-- agg-169
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(lo = min(v), hi = max(v)))
r[["y"]] <- 5:6
r
r[c("y", "g")]
r[-1]
r[c(TRUE, FALSE), ]
#-- agg-170
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
f <- function(v) sum(v) + 0.5
h <- function() { f <- function(v) -1; aggregate(x ~ g, d, "f") }
h()
#-- agg-171
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() { range <- function(v) -1; aggregate(x ~ g, d, "range") }
h()
#-- agg-172
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd, fm) aggregate(fm, dd, mean)
h(d, x ~ g)
#-- agg-173
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd) aggregate(. ~ g, dd, function(v) sum(v))
h(d)
#-- agg-174
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd, ...) aggregate(x ~ g, dd, FUN = function(v, ...) sum(v, ...), ...)
h(d, 10)
#-- agg-175
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
with(list(k = 10), aggregate(x ~ g, d, function(v) sum(v) * k))
#-- agg-176
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, sum, simplify = TRUE)
aggregate(x ~ g, d, sum, simplify = FALSE)
#-- agg-177
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
d$t <- as.Date("2024-01-01") + 0:2
aggregate(t ~ g, d, function(v) { print(class(v)); v[1] })
#-- agg-178
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) { warning("hm"); 1 })
#-- agg-179
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function(v) undefined_thing), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-180
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) aggregate(v, list(v > 1), function(w) sum(w))$x[1])
#-- agg-181
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-182
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(lo = min(v), hi = max(v)))
r$range <- r$x[, "hi"] - r$x[, "lo"]
r
r[r$range > 0, "g"]
#-- agg-183
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) v)
r$x[[1]]
r[[2]][[2]]
sapply(r$x, length)
r[1, "x"]
#-- agg-184
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function() { ff <- function(v) -1; aggregate(x ~ g, d, "ff") }
tryCatch(h(), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-185
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
range <- function(v) -1
aggregate(x ~ g, d, "range")
aggregate(d["x"], d["g"], "range")
aggregate(d$x, d["g"], range)
#-- agg-186
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd) { g <- 5; x <- 7; aggregate(x ~ g, dd, sum) }
h(d)
#-- agg-187
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd) aggregate(x ~ ., dd, function(v) sum(v))
h(d)
#-- agg-188
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd, what) aggregate(dd[what], by = list(k = dd$g), FUN = function(v) mean(v))
h(d, "x")
#-- agg-189
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
sapply(1:2, function(i) aggregate(x ~ g, d, function(v) sum(v) * i)$x)
#-- agg-190
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v, drop) sum(v), drop = TRUE)
#-- agg-191
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
d$t <- as.Date(c("2024-01-01", NA, "2024-01-05"))
aggregate(t ~ g, d, function(v) v[1])
aggregate(d["t"], d["g"], function(v) v[1])
#-- agg-192
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, function(v) if (sum(v) == 2) stop("two") else 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-193
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) { for (i in v) if (i > 1) break; i })
#-- agg-194
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(y ~ g, d, function(v) 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-195
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(d$x, d$g, function(v) 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-196
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
d$h <- c(1, 2, 2)
aggregate(x ~ g + h, d, function(v) c(s = sum(v), n = length(v)))
aggregate(d$x, d[c("h", "g")], function(v) rev(v))
#-- agg-197
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(lo = min(v), hi = max(v)))
for (i in seq_len(nrow(r))) cat(r$g[i], r$x[i, ], "\n")
#-- agg-198
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(d$x, d["g"], 5), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-199
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(d["x"], d["g"], 5), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-200
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, FUN = "nosuch"), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-201
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, FUN = NULL), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-202
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, FUN = 1 + 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-203
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
tryCatch(aggregate(x ~ g, d, FUN = TRUE), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-204
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
k <- 3
tryCatch(aggregate(x ~ g, d, FUN = k), error = function(e) cat(conditionMessage(e), "\n"))
#-- agg-205
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
e <- data.frame(g = c("a", "b"))
e$l <- list(1:2, 3)
e[c(1, 3), ]
#-- agg-206
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
h <- function(dd) aggregate(x ~ g, data = dd[dd$x > 1, ], FUN = function(v) c(mean = mean(v), n = length(v)))
h(d)
#-- agg-207
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
sum2 <- function(v) sum(v) * 2
aggregate(x ~ g, d, "sum2")
aggregate(x ~ g, d, sum2)
#-- agg-208
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
mean <- function(v) -99
aggregate(x ~ g, d, mean)
aggregate(x ~ g, d, "mean")
aggregate(d["x"], d["g"], "mean")
#-- agg-209
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) stop("bad"))
#-- agg-210
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
f <- function(v) stop("bad"); h <- function() aggregate(d["x"], d["g"], f)
h()
#-- agg-211
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) { warning("hm"); sum(v) })
#-- agg-212
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(d["x"], d["g"], function(v) sys.nframe())
#-- agg-213
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(d$x, d["g"], function(v) sys.nframe())
#-- agg-214
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(x ~ g, d, function(v) sys.nframe())
#-- agg-215
d <- data.frame(g = c("a", "b", "a"), x = 1:3)
aggregate(d, x ~ g, function(v) sys.nframe())
#-- aggregate-own-review-1
e <- data.frame(k = 1:2); e$z <- list(c("a", "bbb"), "q"); e; format(e$z)
#-- aggregate-own-review-2
d <- data.frame(g = c("a", "a", "b", "c", "b"), s = c("vv", "xyz", "u", "www", NA)); aggregate(s ~ g, d, unique); aggregate(d$s, list(d$g), function(v) v)
#-- aggregate-own-review-3
d <- data.frame(g = c("a", "b", "a"), x = 1:3); r <- aggregate(x ~ g, d, function(v) c(first = v[1], 2)); r; colnames(r$x); str(r); r$x; r$x[1, ]; r[1, ]
#-- aggregate-own-review-4
d <- data.frame(g = 1:3, x = 1:3); str(aggregate(d$x, list(d$g), function(v) c("vv", "b"))); str(aggregate(d$x, list(d$g), function(v) c(p = "vv", q = "b", "c")))
#-- aggregate-own-review-5
r <- aggregate(x ~ g, data.frame(g = 1:3, x = 1:3), range); tryCatch(r[c(TRUE, FALSE, TRUE, FALSE), ], error = function(e) cat(conditionMessage(e), "\n")); r[c(TRUE, FALSE, TRUE, FALSE), "g"]; r[c(TRUE, FALSE, TRUE), ]
#-- aggregate-own-review-6
d <- data.frame(g = 1:3, x = 1:3); r <- aggregate(x ~ g, d, function(v) v); r$x; tryCatch(r$x[, 2], error = function(e) cat(conditionMessage(e), "\n"))
