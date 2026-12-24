# Rill corpus: rows and print of a frame with a matrix column, str() of dates on narrow lines. Each case runs in a fresh R session; its
# recorded output is test_82.out.json (run.py --regen).
#-- matcol-1
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
names(r) <- c("g", "")
r
#-- matcol-2
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
r$note <- c(NA, "z")
r[1, ]
#-- matcol-3
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
r$note <- c(NA, "z")
head(r, 1)
r[r$g == "a", ]
#-- matcol-4
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
r$note <- c(NA, "z")
r[c(1, 1), ]
#-- matcol-5
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
r$note <- c(NA_character_, NA)
r[2:1, ]
r
#-- matcol-6
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
r$note <- c("q", NA)
tail(r, 1)
r[-1, ]
#-- matcol-7
d <- data.frame(g = c("a","a","b"), x = 1:3)
d$l <- list(1, 2:3, "a")
d$s <- c(NA, NA, "u")
d[1:2, ]
d[2, ]
head(d, 2)
#-- matcol-8
d <- data.frame(g = c("a","a","b"), x = 1:3)
d$l <- list(1, 2:3, "a")
d$s <- c(NA, NA, "u")
d[d$x < 3, c("s", "l")]
#-- matcol-9
d <- data.frame(g = c("a","a","b"), x = 1:3)
r <- aggregate(x ~ g, d, function(v) c(n = 1, k = 2))
names(r) <- c("", "x")
r
#-- matcol-10
options(max.print = 21)
aggregate(1:14, list(k = 1:14 %% 7), function(v) range(v))
options(max.print = 4)
data.frame(a = 1:3, b = 1:3)
options(max.print = 4)
data.frame(a = 1:4, b = 1:4)
#-- narrow-11
options(width = 40)
d <- data.frame(g = 1:2)
d$V <- as.Date("2024-02-08") + 1:2
str(d)
#-- narrow-12
options(width = 52)
d <- data.frame(g = 1:2)
d$V <- as.Date("2024-02-08") + 1:2
str(d)
#-- narrow-13
options(width = 53)
d <- data.frame(g = 1:2)
d$V <- as.Date("2024-02-08") + 1:2
str(d)
#-- narrow-14
options(width = 54)
d <- data.frame(g = 1:2)
d$V <- as.Date("2024-02-08") + 1:2
str(d)
#-- narrow-15
options(width = 54)
d <- data.frame(g = 1:9)
d$V <- as.Date("2024-02-08") + 1:9
str(d)
#-- narrow-16
options(width = 60)
d <- data.frame(g = 1:9)
d$V <- as.Date("2024-02-08") + 1:9
str(d)
#-- narrow-17
options(width = 70)
d <- data.frame(g = 1:9)
d$V <- as.Date("2024-02-08") + 1:9
str(d)
#-- narrow-18
options(width = 90)
d <- data.frame(g = 1:9)
d$V <- as.Date("2024-02-08") + 1:9
str(d)
#-- narrow-19
options(width = 40)
d <- data.frame(g = 1:2)
d$Verylongname <- as.Date("2024-02-08") + 1:2
str(d)
#-- narrow-20
options(width = 56)
d <- data.frame(g = 1:2)
d$Verylongname <- as.Date("2024-02-08") + 1:2
str(d)
#-- narrow-21
options(width = 40)
x <- as.Date("2024-02-08") + 1:2
str(x)
#-- narrow-22
options(width = 30)
x <- as.Date("2024-02-08") + 1:2
str(x)
#-- narrow-23
options(width = 40)
d <- data.frame(a = c("x","y"), b = 1.5, f = factor(c("u","v")))
str(d)
#-- narrow-24
options(width = 40)
str(list(a = as.Date("2024-02-08"), b = 1:20, c = letters))
options(width = 20)
str(list(a = as.Date("2024-02-08") + 0:3, b = 1:20, c = letters))
options(width = 40)
str(list(a = as.Date("2024-02-08"), b = list(c = as.Date("2024-02-08") + 0:9)))
options(width = 56)
str(list(a = as.Date("2024-02-08"), b = list(c = as.Date("2024-02-08") + 0:9)))
options(width = 57)
str(list(a = as.Date("2024-02-08"), b = list(c = as.Date("2024-02-08") + 0:9)))
