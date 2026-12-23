# Rill corpus: merge() by factors and Dates. Each case runs in a fresh R session; its
# recorded output is test_76.out.json (run.py --regen).
#-- merge-1
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
s <- function(...) { m <- merge(...); str(m); m }
s(f, data.frame(k = factor(c("z", "v", "b"), levels = c("z", "q", "v", "b")), y = 1:3), all = TRUE)
s(f, data.frame(k = factor(c("z", "v", "b"), levels = c("z", "q", "v", "b")), y = 1:3), all.y = TRUE)
s(f, data.frame(k = c("z", "v", "b", "z"), y = 1:4), all = TRUE)
s(f, data.frame(k = c("z", "v", "b"), y = 1:3), all.x = TRUE)
s(f, data.frame(k = factor(c("v", "u"), levels = c("q", "v", "u")), y = 1:2), all = TRUE)
s(f, data.frame(k = factor(c("v", "q", "u")), y = 1:3), all.x = TRUE)
#-- merge-2
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
s <- function(...) { m <- merge(...); str(m); m }
s(data.frame(k = c("z", "v", "b"), y = 1:3), f, all = TRUE)
s(data.frame(k = c("z", "v", "b"), y = 1:3), f, all.x = TRUE)
s(data.frame(k = c("z", "v", "b"), y = 1:3), f)
s(f, data.frame(k = factor(c("z", "v", "b"), levels = c("z", "q", "v", "b")), y = 1:3), all = TRUE, sort = FALSE)
s(f, f, by = "k", all = TRUE)
s(f, f, by = "n")
s(f, f)
s(f, data.frame(j = factor(c("v", "a")), y = 1:2), by.x = "k", by.y = "j", all = TRUE)
#-- merge-3
s <- function(...) { m <- merge(...); str(m); m }
a <- data.frame(k = factor(c("a", "b", NA)), x = 1:3)
b <- data.frame(k = factor(c("c", NA)), y = 1:2)
s(a, b)
s(a, b, all = TRUE)
s(b, a, all.x = TRUE)
#-- merge-4
s <- function(...) { m <- merge(...); str(m); m }
a <- data.frame(k = factor(c("a", "b")), x = 1:2)
b <- data.frame(k = factor(c("c", NA)), y = 1:2)
s(a, b)
s(a, b, all = TRUE)
#-- merge-5
s <- function(...) { m <- merge(...); str(m); m }
a <- data.frame(k = factor(c("a", "b")), x = 1:2)
b <- data.frame(k = c("c", NA), y = 1:2)
s(a, b, all = TRUE)
s(b, a, all = TRUE)
#-- merge-6
s <- function(...) { m <- merge(...); str(m); m }
o <- data.frame(k = factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE), x = 1:2)
s(o, o, by = "k")
s(o, data.frame(k = factor("zz"), y = 1), all = TRUE)
s(data.frame(k = factor("zz"), y = 1), o, all = TRUE)
#-- merge-7
s <- function(...) { m <- merge(...); str(m); m }
o <- data.frame(k = factor(c("lo", "hi"), levels = c("lo", "hi"), ordered = TRUE), x = 1:2)
p <- data.frame(k = factor(c("lo", "mid"), levels = c("lo", "mid"), ordered = TRUE), y = 1:2)
s(o, p, all = TRUE)
s(o, p, all.x = TRUE)
#-- merge-8
s <- function(...) { m <- merge(...); str(m); m }
a <- data.frame(k = factor(c("b", "a", "b"), levels = c("b", "a")), j = factor(c("y", "x", "x")), v = 1:3)
s(a, data.frame(k = factor(c("a", "b")), j = factor(c("x", "x"))), all = TRUE)
s(a, data.frame(k = factor(c("a", "b")), j = factor(c("x", "x"))))
#-- merge-9
s <- function(...) { m <- merge(...); str(m); m }
a <- data.frame(k = factor(c("b", "a", "b"), levels = c("b", "a")), j = c(10, 2, 9), v = 1:3)
s(a, a, by = c("k", "j"))
s(a, a, by = c("j", "k"))
s(a, a[1:2, ], by = c("k", "j"), all = TRUE)
#-- merge-10
s <- function(...) { m <- merge(...); str(m); m }
x <- data.frame(k = factor(c("B", "a", "C")), v = 1:3)
s(x, x, by = "k")
s(x, x[1:2, ], by = "k", all = TRUE)
#-- merge-11
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
D <- as.Date("2024-01-01") + 0:5
s <- function(...) { m <- merge(...); str(m); m }
s(data.frame(d = D[c(3, 1, 2)], x = 1:3), data.frame(d = D[2:4], y = 1:3))
s(data.frame(d = D[c(3, 1, 2)], x = 1:3), data.frame(d = D[2:4], y = 1:3), all = TRUE)
s(data.frame(k = 1:2, d = D[1:2]), data.frame(k = 2:3, e = D[3:4]), all = TRUE)
s(data.frame(k = 1:2, d = D[1:2]), data.frame(k = 2, t = as.difftime(3, units = "mins")), all.x = TRUE)
s(data.frame(k = c("a", "b"), g = factor(c("p", "q"))), data.frame(k = c("b", "c"), h = factor(c("m", "n"))), all = TRUE)
s(f[0, ], f, by = "k")
s(f[0, ], f, by = "k", all = TRUE)
#-- merge-12
a <- data.frame(k = factor(c("a", "b", NA)), x = 1:3)
b <- data.frame(k = factor(c("b", NA)), y = 1:2)
merge(a, b)
merge(a, b, all = TRUE)
#-- merge-13
a <- data.frame(k = factor(c("b", "a", "b"), levels = c("b", "a")), j = c(2, 1, 1), x = 1:3)
b <- data.frame(k = c("a", "b", "b"), j = c(1, 1, 2), y = 1:3)
merge(a, b)
str(merge(a, b))
#-- merge-14
a <- data.frame(k = factor(c("b", "a", "b"), levels = c("b", "a")), j = c(2, 1, 1), x = 1:3)
b <- data.frame(k = factor(c("a", "b", "c")), j = c(1, 1, 2), y = 1:3)
merge(a, b)
str(merge(a, b, all = TRUE))
merge(a, b, all = TRUE)
#-- merge-15
a <- data.frame(k = factor(c("b", "a"), ordered = TRUE), x = 1:2)
str(merge(a, a, by = "k"))
str(merge(a, data.frame(k = c("a", "z"), y = 1:2), all = TRUE))
#-- merge-16
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
D <- as.Date("2024-01-01") + 0:5
merge(f, data.frame(k = factor(c("v", "u")), z = 1:2))
merge(f, data.frame(k = c("v", "u"), z = 1:2))
str(merge(f, data.frame(k = c("v", "u"), z = 1:2)))
merge(data.frame(k = c("v", "u"), z = 1:2), f)
str(merge(data.frame(k = c("v", "u"), z = 1:2), f))
merge(f, data.frame(k = factor(c("v", "z")), z = 1:2), all.x = TRUE)
str(merge(f, data.frame(k = factor(c("v", "z")), z = 1:2), all.y = TRUE))
merge(data.frame(k = D[1:3], x = 1:3), data.frame(k = D[2:4], y = 1:3))
