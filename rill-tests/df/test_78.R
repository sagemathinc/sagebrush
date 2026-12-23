# Rill corpus: data frames in everyday programs: rows by name, split and combine, tables, merge, by(), identity(). Each case runs in a fresh R session; its
# recorded output is test_78.out.json (run.py --regen).
#-- everyday-1
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
rn["Bob", "pay"] <- 99
rn
rn[c("Ann", "Ed"), "yrs"] <- c(0L, 0L)
rn
rn["Zed", ] <- list("q", 1, 1L)
rn
#-- everyday-2
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
rn[order(rn$pay), ]
rn[order(rn$pay, decreasing = TRUE), "pay", drop = FALSE]
rn[rn$dept == "x", ]
rn[rn$pay > 15, ]
rn[which(rn$pay > 15), "dept"]
rn[!is.na(rn$pay) & rn$pay > 15, c("dept", "pay")]
sapply(rn[c("pay", "yrs")], mean, na.rm = TRUE)
colMeans(rn[c("Ann", "Bob"), c("pay", "yrs")])
rowSums(rn[c("pay", "yrs")])
apply(rn[c("pay", "yrs")], 1, sum)
t(rn["Bob", ])
as.list(rn["Bob", ])
unlist(rn["Bob", ])
do.call(rbind, lapply(split(s, s$dept), function(g) g[which.max(g$pay), ]))
do.call(rbind, lapply(split(s, s$dept), function(g) data.frame(dept = g$dept[1], n = nrow(g), top = max(g$pay, na.rm = TRUE))))
#-- everyday-3
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
a <- aggregate(pay ~ dept, data = s, FUN = mean)
names(a)[2] <- "avg"
merge(s, a)
merge(s, a, by = "dept")[, c("name", "avg")]
a[a$dept == "x", "avg"]
#-- everyday-4
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
m <- merge(s, data.frame(dept = c("x", "y", "w"), boss = c("P", "Q", "R")), all.x = TRUE)
m
m[is.na(m$boss), ]
m[order(m$name), ]
row.names(m) <- m$name
m["Di", ]
#-- everyday-5
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
s$grade <- cut(s$yrs, c(0, 2, 5, 10), labels = c("lo", "mid", "hi"))
s
table(s$dept, s$grade)
as.data.frame(table(s$grade))
levels(droplevels(s[s$grade != "mid", ])$grade)
summary(s)
#-- everyday-6
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
s$dept <- factor(s$dept)
tapply(s$pay, s$dept, sum, na.rm = TRUE)
summary(s$dept)
s[s$dept %in% c("x", "z"), ]
droplevels(s[s$dept != "y", ])$dept
str(s)
#-- everyday-7
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
s[nrow(s) + 1, ] <- list("Flo", "x", 1, 1L)
s
tail(s, 2)
s[-1, ]
s[-(1:3), ]
s[-nrow(s), ]
#-- everyday-8
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
s2 <- s[c(1, 1, 2), ]
s2
rownames(s2)
s2["1.1", ]
rownames(s2) <- NULL
s2
unique(s2)
duplicated(s2)
s2[!duplicated(s2$name), ]
#-- everyday-9
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
x <- s[s$pay > 100, ]
nrow(x)
x
is.na(s$pay) |> which()
s[s$pay > 12, "name"]
sum(s$pay > 12, na.rm = TRUE)
mean(s[s$dept == "y", "pay"])
#-- everyday-10
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
within(s, { bonus <- pay * 0.1; total <- pay + bonus })
transform(s, pay = ifelse(is.na(pay), 0, pay), senior = yrs > 2)
#-- everyday-11
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
s[["pay"]][3] <- 7
s$pay[s$name == "Bob"] <- 0
s
s[s$name == "Cy", c("pay", "yrs")] <- c(1, 2)
s
s[s$pay == 0, "pay"] <- NA
s
#-- everyday-12
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
l <- split(mtcars$mpg, mtcars$cyl)
stack(l)[1:3, ]
sapply(l, length)
data.frame(n = sapply(l, length), m = sapply(l, mean))
#-- everyday-13
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
d <- data.frame(id = 1:3)
d$v <- c("a", NA, "b")
d[is.na(d$v), "v"] <- "zz"
d
d$v <- NULL
d
ncol(d)
d[d$id == 2, ]
d[2, ]
d[2, , drop = FALSE]
#-- everyday-14
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
d <- data.frame(a = 1:3, b = letters[1:3])
d[2, "a"] <- NA
d
colSums(is.na(d))
complete.cases(d)
na.omit(d)
d[complete.cases(d), ]
mean(d$a, na.rm = TRUE)
all.equal(d, d)
str(d)
identical(d[1, "b"], "a")
#-- everyday-15
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
d <- data.frame(k = c("a", "b"))
rownames(d) <- c("r1", "r2")
d["r1", ]
d["r1", "k"]
d["r3", "k"]
d["r1", , drop = FALSE]
cbind(d, n = 1:2)["r2", ]
rbind(d, r3 = "c")
rbind(d, d)
#-- everyday-16
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
d <- data.frame(x = c(3, 1, 2), row.names = c("c", "a", "b"))
d[order(rownames(d)), , drop = FALSE]
d[sort(rownames(d)), ]
d[rev(rownames(d)), , drop = FALSE]
rownames(d)[d$x == max(d$x)]
#-- everyday-17
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
e <- expand.grid(a = 1:2, b = c("u", "v"))
e[e$a == 2, ]
e$r <- e$a * 2
e
nrow(e)
merge(e, data.frame(b = c("u", "v"), w = c(0.1, 0.2)))
#-- everyday-18
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
p <- prop.table(table(s$dept))
round(as.data.frame(p)$Freq, 2)
as.data.frame(p, responseName = "p")
#-- everyday-19
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
u <- data.frame(d = as.Date(c("2024-03-01", "2024-01-15")), v = 1:2)
u[order(u$d), ]
u[u$d > as.Date("2024-02-01"), ]
range(u$d)
str(u)
summary(u)
u$m <- format(u$d, "%m")
u
merge(u, data.frame(d = as.Date("2024-01-15"), z = 9))
rbind(u, u[1, ])
#-- everyday-20
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
iris[c(1, 51, 101), c("Species", "Petal.Length")]
aggregate(. ~ Species, iris, mean)
head(iris[iris$Species == "virginica", ], 2)
summary(iris)
Reduce(function(a, b) merge(a, b, by = "k"), list(data.frame(k = 1:3, a = 1:3), data.frame(k = 2:4, b = 2:4), data.frame(k = 3:5, c = 3:5)))
as.data.frame(matrix(1:4, 2))
as.data.frame(matrix(1:4, 2, dimnames = list(c("a", "b"), c("u", "v"))))["b", ]
as.data.frame(list(a = 1:2, b = 3:4))
as.data.frame(sapply(split(s$yrs, s$dept), range))
Filter(is.numeric, s)
s[sapply(s, is.numeric)]
s[, sapply(s, is.numeric)]
lapply(s, class)$pay
names(s)[sapply(s, is.character)]
Map(function(n, v) paste(n, v[1]), names(s), s)
s[sample(nrow(s))[0], ]
s[s$name == "Nobody", "pay"]
s[FALSE, ]
dim(s[s$yrs > 99, ])
summary(s[s$yrs > 99, "pay"])
rn["Bo", ]
rn["B", "pay"]
rn[c("Ann", "Ann"), ]
rn["ann", ]
rn[NA, "pay"]
rn[-1, ]["Ann", ]
nrow(rn["none", ])
#-- everyday-21
s <- data.frame(name = c("Ann","Bob","Cy","Di","Ed"), dept = c("x","y","x","z","y"), pay = c(10, 20.5, NA, 40, 15), yrs = c(1L, 5L, 3L, 8L, 2L))
rn <- s
rownames(rn) <- rn$name
rn$name <- NULL
colnames(rn)[1] <- "D"
rn
dimnames(rn)
rn[["D"]]
rn$D
names(rn) <- toupper(names(rn))
rn
rn[["Bob", "PAY"]]
#-- by-22
s <- data.frame(d = c("x","y","x","z"), p = c(10, 20.5, 5, 40), k = c("m", "m", "n", "n"))
b <- by(s, s$d, function(g) data.frame(m = mean(g$p), n = nrow(g)))
do.call(rbind, b)
names(b)
length(b)
b[["x"]]
b$y
b[[1]]$m
#-- by-23
s <- data.frame(d = c("x","y","x","z"), p = c(10, 20.5, 5, 40), k = c("m", "m", "n", "n"))
b <- by(s, s$d, function(g) summary(g$p))
b
#-- by-24
s <- data.frame(d = c("x","y","x","z"), p = c(10, 20.5, 5, 40), k = c("m", "m", "n", "n"))
by(s, s$d, function(g) g[1, ])
do.call(rbind, by(s, s$d, function(g) g[1, ]))
by(s, s$d, function(g) c(a = 1, b = nrow(g)))
do.call(rbind, by(s, s$d, function(g) c(a = 1, b = nrow(g))))
sapply(by(s, s$d, nrow), identity)
by(s$p, s$d, mean)
by(s, list(D = s$d), function(g) list(1, "a"))
lapply(by(s, s$d, function(g) g$p), sum)
by(s, s$d, function(g) lm(p ~ 1, g)$coefficients)
#-- identity-25
identity(3)
x <- identity(c(a = 1))
x
sapply(1:3, identity)
mapply(identity, c(a=1,b=2))
Map(identity, 1:2)
Filter(identity, c(TRUE, FALSE))
identity(data.frame(a = 1))
identity(x = "k")
identity(factor("a"))
#-- identity-26
s <- data.frame(a = 1:2, b = c("x", "y"), c = c(1.5, NA))
s[sapply(s, is.numeric)]
s[, sapply(s, is.numeric)]
s[c(k = 1, j = 3)]
s[c(z = "b")]
names(s[!sapply(s, is.numeric)])
s[c(b = TRUE, a = FALSE, c = FALSE)]
#-- identity-27
identity()
