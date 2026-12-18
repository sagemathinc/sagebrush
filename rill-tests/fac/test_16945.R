# factor() of values whose text coincides (#16945): the default levels are the sorted values' text, each text once,
# and duplicated labels merge their levels, as R 4.5.3 does.
#-- fac-16945-text-levels-scipen
options(scipen = -5)
f <- factor(c(2^60, 2^60 + 256))
length(f)
levels(f)
as.integer(f)
f <- factor(c(0.1, 0.1 + 1e-17, 0.2))
levels(f)
as.integer(f)
#-- fac-16945-text-levels-default
f <- factor(c(1/3, 1/3 + 1e-16))
levels(f)
as.integer(f)
nlevels(f)
f <- factor(c(1/3, 1/3 + 1e-16, NA))
levels(f)
as.integer(f)
f <- factor(c(2^60, 2^60 + 256))
levels(f)
as.integer(f)
#-- fac-16945-duplicated-labels
options(scipen = -5)
f <- factor(1:2, labels = c(2^60, 2^60 + 256))
f
levels(f)
as.integer(f)
options(scipen = 0)
f <- factor(1:3, labels = c("a", "b", "a"))
f
as.integer(f)
f <- factor(c("x", "y", "z", "x"), labels = c("p", "p", "q"))
f
as.integer(f)
f <- factor(c(3, 1, 2), labels = c("b", "a", "b"))
f
as.integer(f)
o <- factor(1:3, labels = c("lo", "hi", "lo"), ordered = TRUE)
o
as.integer(o)
