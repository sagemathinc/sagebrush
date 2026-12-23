# Rill corpus: all.equal() of lists, data frames, factors and arrays, and structure(). Each case runs in a fresh R session; its
# recorded output is test_77.out.json (run.py --regen).
#-- equal-1
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
all.equal(d, d[c("x", "g")])
all.equal(d, setNames(d, c("g", "z")))
e <- setNames(d, c("g", "z"))
e$z <- 5
e$g <- "q"
all.equal(d, e)
#-- equal-2
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
row.names(d) <- letters[1:3]
e <- d
row.names(e)[2] <- "z"
all.equal(d, e)
all.equal(d, d[1:2, ])
#-- equal-3
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))
all.equal(m, matrix(1:4, 2))
all.equal(m, m)
all.equal(m, matrix(1:4, 2, dimnames = list(c("a", "z"), NULL)))
#-- equal-4
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
f <- factor(c("u","v","u"))
all.equal(list(a = 1, b = 2), list(a = 5, c = 3))
all.equal(list(a = 1, b = 2), list(b = 2, a = 1))
all.equal(list(a = 1, b = 2, c = 3), list(a = 9, b = 2))
all.equal(list(1, 2), list(1, b = 2))
all.equal(list(a = 1), list(1))
all.equal(list(1), list(a = 1))
all.equal(d, d[c(1, 3, 2), ])
all.equal(d[1:2, ], d[2:3, ])
all.equal(d, d[-1, ])
all.equal(f, factor(c("u","v","u"), levels = c("v", "u")))
all.equal(matrix(1:6, 2), matrix(1:6, 3))
all.equal(matrix(1:4, 2), matrix(1:6, 2))
all.equal(matrix(c("a", "b"), 1), matrix(c("a", "c"), 1))
all.equal(list(1, NULL), list(1, NULL))
all.equal(list(1, NULL), list(1, 2))
all.equal(list(d), list(d))
all.equal(list(k = d), list(k = transform(d, x = x * 2)))
#-- equal-5
library(tibble)
all.equal(tibble(a = 1), tibble(a = 1))
all.equal(tibble(a = 1), tibble(a = 2))
all.equal(tibble(a = 1), data.frame(a = 1))
#-- equal-6
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
all.equal(list(1, "a", TRUE), list(1, "b", FALSE))
all.equal(list(), list())
all.equal(list(), list(1))
all.equal(list(1), list())
all.equal(list(a = 1:3), list(a = 1:2))
all.equal(list(a = c(x = 1)), list(a = c(y = 2)))
all.equal(list(a = c(x = 1)), list(a = 1))
all.equal(split(d, d$g), split(d, d$g))
all.equal(d$x, d$x + 1e-7)
all.equal(d, transform(d, x = x + 1e-7))
all.equal(list(1), list(1 + 1e-7), tolerance = 1e-8)
all.equal(data.frame(a = c(1, NA)), data.frame(a = c(NA, 1)))
all.equal(data.frame(), data.frame())
all.equal(mtcars, mtcars[order(mtcars$mpg), ])
#-- equal-7
x <- structure(list(a = 1:2, b = c("u", "v")), class = "data.frame", row.names = c(NA, -2L))
x
attributes(x)
identical(x, data.frame(a = 1:2, b = c("u", "v")))
x$a <- 5
x
rbind(x, x)
#-- equal-8
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
all.equal(d, d[c(1, 3, 2), ], tolerance = 0.41)
all.equal(d, d[c(1, 3, 2), ], tolerance = 0.39)
all.equal(d, d[c(1, 3, 2), ], scale = 1)
structure(list(a = 1:2, f = structure(c(1L, 2L), levels = c("x", "y"), class = "factor")), row.names = c(NA, -2L), class = "data.frame")
structure(list(a = 1:3, f = c("u", "v", "w")), row.names = 2:4, class = "data.frame")["3", ]
all.equal(matrix(1:4, 2), matrix(c(1, 2, 3, 4.5), 2), tolerance = 0.5)
all.equal(list(1, list(2, "a")), list(1, list(3, "b")))
all.equal(list(x = list(1, y = 2)), list(x = list(1, y = 3)))
all.equal(matrix(1:6, 2), matrix(1:6, 3), tolerance = 0.5)
all.equal(list(1), list(1.01), tolerance = 0.1)
all.equal(matrix(1:4, 2), t(matrix(1:4, 2)))
#-- equal-9
f <- structure(c(2L, 1L), class = "factor", levels = c("x", "y"))
attributes(f)
levels(f)
table(f)
f == "x"
as.integer(f)
#-- equal-10
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
all.equal(cor(mtcars$mpg, mtcars$wt), -0.8676594, tolerance = 1e-6)
all.equal(colMeans(mtcars[1:2]), sapply(mtcars[1:2], mean))
all.equal(as.matrix(d["x"]), as.matrix(d["x"]))
structure(c(1L, 2L, NA), levels = c("x", "y"), class = "factor")
structure(1:2, .Label = c("x", "y"), class = c("ordered", "factor"))
identical(structure(1:2, levels = c("x", "y"), class = "factor"), factor(c("x", "y")))
#-- equal-11
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
e$x[2] <- 2.5
all.equal(d, e)
isTRUE(all.equal(d, e))
#-- equal-12
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
e$g[2] <- "z"
all.equal(d, e)
#-- equal-13
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
names(e)[2] <- "y"
all.equal(d, e)
#-- equal-14
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
row.names(e) <- c("p","q","r")
all.equal(d, e)
#-- equal-15
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
e$x <- 1:3
all.equal(d, e)
#-- equal-16
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
e$x <- c("1","2","3")
all.equal(d, e)
#-- equal-17
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
e <- d
e$z <- 1
all.equal(d, e)
#-- equal-18
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
all.equal(f, f)
g <- f
g$k <- factor(g$k)
all.equal(f, g)
#-- equal-19
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
g <- f
g$k[1] <- "v"
all.equal(f, g)
#-- equal-20
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
all.equal(d, d)
all.equal(d, d[1:2, ])
all.equal(d, d["x"])
all.equal(f$k, f$k)
all.equal(f$k, droplevels(f$k))
all.equal(list(1, "a"), list(1, "a"))
all.equal(list(1, "a"), list(2, "a"))
all.equal(list(a = 1, b = 2), list(a = 1, b = 3))
all.equal(list(a = 1), list(a = 1, b = 2))
all.equal(list(a = 1), list(b = 1))
#-- equal-21
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
all.equal(d, d, tolerance = 0.1)
e <- d
e$x <- e$x * 1.05
all.equal(d, e, tolerance = 0.1)
all.equal(d, e, tolerance = 0.01)
#-- equal-22
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
D <- as.Date("2024-01-01") + 0:5
all.equal(list(a = list(b = 1)), list(a = list(b = 2)))
all.equal(matrix(1:4, 2), matrix(1:4, 2))
all.equal(matrix(1:4, 2), matrix(c(1, 2, 3, 5), 2))
all.equal(D, D)
all.equal(D, D + 1)
attr(d, "row.names")
attr(d, "names")
attr(d, "class")
attr(mtcars, "row.names")[1:2]
attr(d, "nope")
structure(list(a = 1:2, b = 3:4), class = "data.frame", row.names = c(NA, -2L))
structure(list(a = 1:2), class = "data.frame", row.names = c("u", "v"))
attributes(structure(list(a = 1:2), class = "data.frame", row.names = 1:2))
