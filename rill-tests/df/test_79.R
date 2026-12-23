# Rill corpus: cor() and cov() of data frames. Each case runs in a fresh R session; its
# recorded output is test_79.out.json (run.py --regen).
#-- cor-1
d <- data.frame(a = c(1, 2, 4, 3), b = c(2, 1, 5, 9))
e <- data.frame(a = c(1, NA, 3), b = c(2, 5, 1))
cor(d)
cov(d)
cor(d, use = "complete.obs")
cov(e)
cor(e)
cor(e, use = "complete.obs")
#-- cor-2
e <- data.frame(a = c(1, NA, 3), b = c(2, 5, 1))
cor(e, use = "all.obs")
#-- cor-3
cor(data.frame(a = c(NA, NA), b = 1:2), use = "complete.obs")
#-- cor-4
cor(data.frame(a = 1:3, s = c("x", "y", "z")))
#-- cor-5
cor(data.frame(a = c(1, 1, 1), b = 1:3))
#-- cor-6
d <- data.frame(a = c(1, 2, 4, 3), b = c(2, 1, 5, 9))
e <- data.frame(a = c(1, NA, 3), b = c(2, 5, 1))
cov(e, use = "pairwise.complete.obs")
cor(data.frame(a = 1:3))
cor(data.frame(a = c(TRUE, FALSE, TRUE), b = 1:3))
cor(mtcars[, 1:3])
cor(as.matrix(d))
cor(data.frame(x = character(0)))
#-- cor-7
cor(data.frame(x = character(0)), use = "all.obs")
#-- cor-8
cov(data.frame(x = factor(character(0))))
cor(data.frame(x = numeric(0), y = character(0)))
cor(data.frame(x = numeric(0), y = numeric(0)))
cor(matrix(c(NA, 2, 3, 4), 2), use = "complete.obs")
cov(matrix(c(NA, 2, 3, 4), 2), use = "complete.obs")
cor(longley)
#-- cor-9
cov(swiss)
