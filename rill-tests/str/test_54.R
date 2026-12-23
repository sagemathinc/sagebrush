# Rill corpus: str() of Dates, matrices, arrays and tables. Each case runs in a fresh R session; its
# recorded output is test_54.out.json (run.py --regen).
#-- str-1
D <- as.Date("2024-01-01") + 0:29
for (n in 1:7) str(D[1:n])
str(D[1:12])
str(D)
for (n in 1:7) str(list(D[1:n]))
str(list(D))
for (n in 1:7) str(data.frame(d = D[1:n]))
str(data.frame(d = D))
options(width = 200)
str(D)
str(D[1:4])
str(data.frame(d = D))
str(list(D))
options(width = 60)
str(D)
str(D[1:3])
str(data.frame(d = D))
str(list(D))
options(width = 40)
str(D)
str(D[1:2])
options(width = 20)
str(D)
str(D[1:2])
#-- str-2
D <- as.Date("2024-01-01") + 0:29
x <- D[1:2]
names(x) <- c("a", "b")
str(x)
str(list(x))
x <- D
names(x) <- 1:30
str(x)
str(data.frame(k = 1:2, x = D[1:2]))
#-- str-3
D <- as.Date("2024-01-01") + 0:29
str(as.Date("12024-01-01") + 0:9)
str(list(a = list(D)))
#-- str-4
D <- as.Date("2024-01-01") + 0:29
options(width = 71)
str(D)
options(width = 70)
str(D)
options(width = 69)
str(D)
options(width = 100)
str(D)
options(width = 93)
str(D)
str(c(NA, D[1:9]))
str(rep(as.Date(NA), 9))
str(c(D[1], NA, D[2:9]))
str(matrix(c(TRUE, NA), 2, 2))
str(matrix(c(1.5, 2.25, 3.125, 4), 2, dimnames = list(c("a", "b"), c("x", "y"))))
str(list(m = matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)), k = 1))
str(as.matrix(data.frame(a = 1:2, b = 3:4)))
str(as.matrix(mtcars))
str(array(1:3, 3))
str(array(1:3, 3, dimnames = list(c("a", "b", "c"))))
str(array(1:24, 2:4))
str(matrix(letters[1:4], 2, dimnames = list(r = c("a", "b"), c = c("x", "y"))))
str(list(list(m = matrix(1:4, 2, dimnames = list(NULL, c("a", "b"))))))
str(table(c(1, 1, 2), c("a", "b", "a")))
str(table(g = c("a", "b")))
str(prop.table(table(c("a", "b", "b"))))
str(list(t = table(c("a", "b"))))
#-- str-5
D <- as.Date("2024-01-01") + 0:29
str(t(mtcars[1:2, 1:2]))
str(sapply(list(a = 1:3, b = 4:6), range))
str(cor(mtcars[, 1:2]))
str(data.frame(a = 1:2, t = as.difftime(c(1, 2), units = "mins"), d = D[1:2]))
#-- str-6
D <- as.Date("2024-01-01") + 0:5
x <- D
names(x) <- letters[1:6]
str(x)
#-- str-7
d <- data.frame(g = c("a","b","a"), x = c(1, 2, 3))
D <- as.Date("2024-01-01") + 0:5
str(data.frame(d = D, x = 1:6))
str(D)
str(D[1])
str(list(D, D[1]))
str(D[0])
str(data.frame(d = D[1]))
str(as.Date(NA))
str(data.frame(d = c(D[1:2], NA)))
str(as.Date("2024-01-01") + 0:20)
str(matrix(1:6, 2))
str(matrix(1:6, 2, dimnames = list(NULL, c("a", "b", "c"))))
str(matrix(c("a", "b"), 1))
#-- str-8
f <- data.frame(k = factor(c("u","v","u"), levels = c("w","v","u")), n = 1:3)
str(array(1:8, c(2, 2, 2)))
str(list(m = matrix(c(1.5, 2), 1)))
str(table(c("a", "b", "a")))
str(tapply(1:4, c(1, 1, 2, 2), sum))
str(merge(f, data.frame(k = factor(c("v", "z")), z = 1:2), all = TRUE))
merge(f, data.frame(k = factor(c("v", "z")), z = 1:2), all = TRUE)
structure(list(a = 1:2, b = 3:4), class = "data.frame", row.names = c(NA, -2L))
structure(list(a = 1:2), class = "data.frame", row.names = c("u", "v"))
attributes(structure(list(a = 1:2), class = "data.frame", row.names = 1:2))
