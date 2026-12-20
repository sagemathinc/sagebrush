# Rill corpus: gl(), generating factor levels (R-80 family #10). Each case runs in a fresh R session; its
# recorded output is test_12.out.json (run.py --regen).
#-- gl-1
gl(3, 3)
gl(2, 4, 8)
gl(3, 1, 9)
gl(2, 3, 7)
#-- gl-2
gl(2, 10, 20, labels = c("Ctl", "Trt"))
gl(3, 2, 12, labels = c("apple", "salad", "orange"))
gl(3, 1, 6, labels = c(0, 4, 8))
gl(3, 1, labels = LETTERS[3:1])
gl(2, 1, labels = c(1e5, 0.1))
gl(2, 1, labels = c(TRUE, FALSE))
#-- gl-3
f <- gl(2, 2, ordered = TRUE)
f
is.ordered(f); nlevels(f); levels(f); as.integer(f); typeof(f); class(f)
gl(n = 2, k = 1, length = 4, labels = c("x", "y"))
#-- gl-4
gl(2.7, 1)
gl(2, 1.9)
gl(2.5, 1.5)
gl(2, 1, 3.5)
gl(0, 1)
gl(2, 0)
gl(2, 0, 3)
gl(TRUE, 2)
#-- gl-5
g <- gl(3, 4, labels = c("a", "b", "c"))
table(g)
y <- c(5, 3, 4, 6, 8, 7, 9, 8, 2, 1, 3, 2)
as.integer(g)
summary(g)
d <- data.frame(y = y, g = g)
d[5:8, ]
levels(d$g)
#-- gl-6
x <- 1
gl(k = x, n = (x <- 2))
y <- 3
gl(labels = c("p", "q", "r"), n = (y <- 3), k = y - 2)
