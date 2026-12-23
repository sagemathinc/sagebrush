# Rill corpus: tables beside data frames in data.frame(), cbind() and rbind(). Each case runs in a fresh R session;
# its recorded output is test_11.out.json (run.py --regen).
#-- frame-1
data.frame(a = 1:2, table(c("u", "v")))
data.frame(a = 1:2, n = table(c("u", "v")))
data.frame(table(c("u", "v")))
data.frame(n = table(c("u", "v")))
#-- frame-2
data.frame(table(c("u", "v")), a = 1:2)
cbind(data.frame(a = 1:2), table(c("u", "v")))
cbind(data.frame(a = 1:2), n = table(c("u", "v")))
cbind(table(c("u", "v")), data.frame(a = 1:2))
#-- frame-3
cbind(data.frame(a = 1:4), table(c("u", "v"), c("p", "q")))
cbind(data.frame(a = 1:4), table(x = c("u", "v"), y = c("p", "q")))
cbind(data.frame(a = 1:2), table(c(1, 1, 2)) / 3)
cbind(data.frame(a = 1:2), prop.table(table(c(1, 1, 2))))
#-- frame-4
cbind(data.frame(a = 1:4), n = table(x = c("u", "v"), y = c("p", "q")))
d <- data.frame(a = 1:2); transform(d, n = table(c("u", "v")))
rbind(data.frame(a = 1L, b = 2L), table(c("u", "v")))
cbind(data.frame(a = 1:2), table(c("u", "v"))[2:1])
#-- frame-5
cbind(data.frame(a = 1:2), as.vector(table(c("u", "v"))))
cbind(data.frame(a = 1:2), names(table(c("u", "v"))))
x <- table(c("u", "v")); cbind(data.frame(a = 1:2), x)
x <- table(g = c("u", "v")); cbind(data.frame(a = 1:2), x)
#-- frame-6
cbind(data.frame(a = 1:6), table(c("u", "v")))
data.frame(k = names(table(c("u", "v"))), n = as.vector(table(c("u", "v"))))
data.frame(a = 1, table(c("u", "v")), stringsAsFactors = FALSE)
aggregate(a ~ n, transform(data.frame(a = 1:2), n = c("x", "y")), sum)
#-- frame-7
sapply(data.frame(a = c(1, 1, 2), b = c(1, 2, 2)), table)
rbind(data.frame(p = 5L, q = 2L), table(x = c("u", "v"), y = c("p", "q")))
rbind(data.frame(u = 5L, v = 2L), table(c("u", "v")), table(c("u", "v", "v")))
rbind(table(c("u", "v")), data.frame(u = 5L, v = 2L))
#-- frame-8
rbind(data.frame(p = 1L, q = 2L), k = table(c("u", "v")))
cbind(data.frame(a = 1:8), table(c(1, 2), c(1, 2), c(1, 2)))
cbind(data.frame(a = 1:2), as.matrix(table(c("u", "v"))))
cbind(data.frame(a = 1:2), as.data.frame.matrix(table(c("u", "v"), c("p", "q"))))
#-- frame-9
cbind(data.frame(a = 1:2), unclass(table(c("u", "v"))))
cbind(data.frame(a = 1:2), tapply(c(1, 2, 3), c("x", "x", "y"), sum))
cbind(data.frame(a = 1:2), cut = table(cut(c(1, 5), c(0, 2, 6))))
cbind(a = 1:2, table(c("u", "v")))
#-- frame-10
cbind(table(c("u", "v")), table(c("u", "v", "v")))
cbind(table(c("u", "v"), c("p", "q")), Sum = 1:2)
data.frame(xtabs(~ cyl + am, mtcars), z = 1)
cbind(data.frame(z = 1:6), xtabs(~ cyl + am, mtcars))
#-- frame-11
cbind(data.frame(z = 1:3), xtabs(mpg ~ cyl, mtcars))
#-- frame-errors
e <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
e(cbind(data.frame(a = 1:3), table(c("u", "v"))))
e(rbind(data.frame(p = 1L, q = 2L), table(c("u", "v"), c("p", "q"))))
e(rbind(data.frame(p = 1, q = 2), prop.table(table(c("u", "v"), c("p", "q")), 1)))
e(rbind(data.frame(p = 1L, q = 2L), k = table(c("u", "v"), c("p", "q"))))
#-- summary-bits-1
for (x in list(c(11, 28, 26, 14, 5, 20), c(11, 29, 27, 28, 25, 30), c(2, 27, 26, 2, 3, 26))) {
  s <- summary(xtabs(x ~ a + b, expand.grid(a = 1:2, b = 1:3)))
  print(s$statistic, digits = 17)
  print(s$p.value)
}
#-- summary-bits-2
for (x in list(c(3, 8, 3, 2, 4, 8, 1, 2), c(9, 6, 2, 5, 9, 9, 1, 6), c(6, 8, 8, 1, 1, 4, 9, 7))) {
  s <- summary(xtabs(x ~ a + b + c, expand.grid(a = 1:2, b = 1:2, c = 1:2)))
  print(s$statistic, digits = 17)
  print(s$p.value, digits = 10)
}
#-- summary-approx-limit
d <- expand.grid(a = 1:2, b = 1:2)
summary(xtabs(c(5, 5, 5, 5) ~ a + b, d))$approx.ok
summary(xtabs(c(5, 5, 5, 4) ~ a + b, d))$approx.ok
#-- summary-no-cases
s <- summary(xtabs(c(0, 0, 0, 0) ~ a + b, expand.grid(a = 1:2, b = 1:2)))
s$approx.ok
s$statistic
s$p.value
summary(xtabs(c(1, 0, 2, 0) ~ a + b, expand.grid(a = 1:2, b = 1:2)))$approx.ok
