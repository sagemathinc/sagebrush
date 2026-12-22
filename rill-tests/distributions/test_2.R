# Rill corpus: the d, p and q functions of the normal, uniform and exponential families.
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- dist2-1
dnorm(0)
dnorm(c(-2, -1, 0, 1, 2))
dnorm(3, 1, 2)
dnorm(1, log = TRUE)
#-- dist2-2
pnorm(c(-3, -1.96, 0, 1, 1.96, 3))
pnorm(1.5, lower.tail = FALSE)
pnorm(2, log.p = TRUE)
pnorm(-2, lower.tail = FALSE, log.p = TRUE)
#-- dist2-3
qnorm(c(0.025, 0.05, 0.5, 0.95, 0.975))
qnorm(0.9, 100, 15)
qnorm(0.1, lower.tail = FALSE)
qnorm(-1, log.p = TRUE)
#-- dist2-4
pnorm(-10)
pnorm(-40, log.p = TRUE)
pnorm(40, lower.tail = FALSE, log.p = TRUE)
pnorm(-1e10, log.p = TRUE)
pnorm(10, log.p = TRUE)
#-- dist2-5
qnorm(1e-300)
qnorm(1e-10)
qnorm(-1e5, log.p = TRUE)
qnorm(-1e-300, log.p = TRUE)
qnorm(0.5 + 1e-16)
#-- dist2-6
qnorm(c(0, 1))
qnorm(0, log.p = TRUE)
pnorm(c(-Inf, Inf))
dnorm(c(-Inf, Inf))
#-- dist2-7
qnorm(1.5)
#-- dist2-8
qnorm(c(0.5, -0.1, 0.2))
#-- dist2-9
dnorm(1, sd = -1)
#-- dist2-10
dnorm(c(0, 1), 0, 0)
pnorm(c(-1, 0, 1), 0, 0)
qnorm(0.3, 5, 0)
dnorm(1, 0, Inf)
pnorm(1, 0, Inf)
qnorm(0.5, Inf)
#-- dist2-11
pnorm(Inf, Inf)
#-- dist2-12
dnorm(c(a = 1, b = 2))
dnorm(matrix(1:4, 2))
dnorm(1, mean = c(x = 1, y = 2))
dnorm(c(a = 1, b = 2), mean = 1:4)
dnorm(c(a = 1), c(x = 0, y = 0), c(s = 1, t = 2))
#-- dist2-13
dnorm(1:3, mean = 1:2)
dnorm(numeric(0))
pnorm(1, mean = numeric(0))
#-- dist2-14
dnorm(c(NA, NaN, 1))
pnorm(1, NA)
qnorm(NaN)
#-- dist2-15
dnorm(TRUE)
pnorm(1, lower.tail = NA)
pnorm(1, lower.tail = 0)
dnorm(1, log = 1)
#-- dist2-16
dnorm("a")
#-- dist2-17
dunif(c(-1, 0, 0.5, 1, 2))
dunif(3, 2, 6)
dunif(0.5, log = TRUE)
punif(c(-1, 0.3, 2))
punif(0.3, lower.tail = FALSE, log.p = TRUE)
qunif(c(0, 0.3, 1))
qunif(0.25, 10, 20)
qunif(-1, log.p = TRUE)
#-- dist2-18
punif(1, 1, 1)
punif(0.5, 1, 1)
qunif(0.3, 1, 1)
dunif(0.5, -Inf, Inf)
#-- dist2-19
dunif(1, 1, 1)
#-- dist2-20
punif(0.5, 0, Inf)
#-- dist2-21
dexp(c(-1, 0, 1, 2))
dexp(2, 3)
dexp(1, log = TRUE)
pexp(c(-1, 0, 1))
pexp(50, lower.tail = FALSE)
pexp(800, lower.tail = FALSE, log.p = TRUE)
pexp(1e-20)
qexp(c(0, 0.5, 1))
qexp(0.5, 2)
qexp(-1e-20, log.p = TRUE)
#-- dist2-22
dexp(1, 0)
pexp(1, 0)
pexp(1, Inf)
qexp(0.5, 0)
qexp(0.5, Inf)
#-- dist2-23
dexp(1, -1)
#-- dist2-24
qexp(1.5)
#-- dist2-25
pnorm(1, lower.tail = 0.4)
pnorm(1, lower.tail = list(FALSE))
pnorm(1, lower.tail = NULL)
pnorm(1, lower.tail = "0")
#-- dist2-26
pnorm(1, lower.tail = "FALSE")
#-- dist2-27
pnorm(1, lower.tail = Inf)
#-- dist2-28
dnorm(NULL)
#-- dist2-29
pnorm(c(1e308, -1e308))
pnorm(-1e308, log.p = TRUE)
pnorm(c(-38.4, -38.5, -39))
dnorm(mean = 1, x = 2)
qnorm(c(a = 0.1, b = 0.9), lower.tail = c(FALSE, TRUE))
#-- dist2-30
dnorm()
#-- dist2-31
qnorm(c(-1e16, -1e24, -1e120, -1e308), log.p = TRUE)
qnorm(-1e16, log.p = TRUE, lower.tail = FALSE)
qnorm(c(-800, -1e4), log.p = TRUE)
#-- dist2-32
dnorm(c(NaN, NA), sd = c(NA, NaN))
qexp(c(NaN, NA), c(NA, NaN))
#-- dist2-33
dnorm(0.5, log = "0x1p-1")
pnorm(1, lower.tail = "0x0.8")
dnorm(0.5, log = "0x1P+1")
#-- dist2-34
qnorm(c(0, 1), sd = -1)
qnorm(c(-Inf, 0), sd = -Inf, log.p = TRUE)
#-- dist2-35
qnorm(0.5, sd = -Inf)
#-- dist2-36
dnorm(factor(c("1", "2")))
#-- dist2-37
pnorm(-1.7e308, log.p = TRUE)
pnorm(1.7e308, lower.tail = FALSE, log.p = TRUE)
dunif(c(0, 5e-324, 1e-323), min = 0, max = 1e-323, log = TRUE)
pexp(-1, -Inf)
qexp(0.5, -Inf)
#-- dist2-38
dexp(1, -Inf)
#-- dist2-39
pexp(0.5, -Inf)
pexp(0.5, -Inf, lower.tail = FALSE)
pexp(0.5, -Inf, lower.tail = FALSE, log.p = TRUE)
pexp(c(a = 0.5, b = 2), rate = c(-Inf, 1))
#-- dist2-40
dnorm(1, mean = factor("1"))
#-- dist2-41
qunif(0.5, min = factor("0"))
#-- dist2-42
pexp(0.5, -Inf, log.p = TRUE)
#-- dist2-43
dexp(c(a = 1, b = 2), rate = factor(c("1", "2")))
#-- dist2-44
pexp(1, rate = factor(c("1", "2", "3")))
qexp(0.5, rate = factor(character(0)))
#-- dist2-45
pnorm(c(-1.1e154, -1.89e154, -1.9e154), log.p = TRUE)
pnorm(c(-1e8, -1e10), log.p = TRUE)
#-- dist2-46
pnorm(0.5, lower.tail = "0x1p1024")
#-- dist2-47
pnorm(1, lower.tail = 0i)
pnorm(1, lower.tail = 2+0i)
dnorm(1, log = c(0i, 1i))
#-- dist2-48
pnorm(1, lower.tail = 1i)
#-- dist2-49
pnorm(0.25, lower.tail = complex(real = 0, imaginary = NaN))
dnorm(0.25, log = complex(real = 0, imaginary = NaN))
pnorm(0.25, lower.tail = complex(real = NaN, imaginary = 1))
#-- dist2-50
qexp(c(0.1, 0.5), rate = factor(c("a", "b", "a")))
#-- qnorm-tail-last-bit
p <- c(0.9588178752688691, 0.9644829951052089, 0.9568452882347629, 0.9809557017579209)
cat(sprintf("%a", qnorm(p)), sep = "\n")
cat(sprintf("%a", qnorm(1 - p)), sep = "\n")
cat(sprintf("%a", qnorm(p, lower.tail = FALSE)), sep = "\n")
cat(sprintf("%a", qnorm(p, mean = 3, sd = 2)), sep = "\n")
set.seed(1)
x <- rnorm(200)
cat(sprintf("%a", x[c(7, 46, 54, 61, 104, 127, 178)]), sep = "\n")
