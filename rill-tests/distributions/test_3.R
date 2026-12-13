# Rill corpus: the binomial and Poisson d, p and q functions (lib/_rill/dist.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- dist3-1
dbinom(0:10, 10, 0.3)
#-- dist3-2
dbinom(c(a = 1, b = 2), 5, 0.5); dbinom(3, 5, 0.5, log = TRUE)
#-- dist3-3
dbinom(2.5, 5, 0.5)
#-- dist3-4
dbinom(c(1.5, 2, -2.5), 5, 0.5)
#-- dist3-5
dbinom(1, 2.5, 0.5); dbinom(1, -1, 0.5)
#-- dist3-6
dbinom(1, 5, 1.5); dbinom(1, 5, -0.1)
#-- dist3-7
dbinom(0, 0, 0.5); dbinom(5, 5, 1); dbinom(0, 5, 0); dbinom(3, 5, 0); dbinom(3, 5, 1, log = TRUE)
#-- dist3-8
dbinom(Inf, 5, 0.5); dbinom(1, Inf, 0.5); dbinom(-1, 5, 0.5); dbinom(6, 5, 0.5)
#-- dist3-9
dbinom(2 + 1e-9, 5, 0.5); dbinom(2 + 2e-9, 5, 0.5)
#-- dist3-10
dbinom(1000 + 1e-8, 2000, 0.5); dbinom(1000 + 2e-6, 2000, 0.5); dbinom(2, 5 + 1e-9, 0.5); dbinom(2, 5 + 1e-8, 0.5)
#-- dist3-11
dbinom(1, 1e15, 1e-15); dbinom(500, 1000, 0.5); dbinom(0, 1e4, 0.5, log = TRUE)
#-- dist3-12
print(dbinom(0:6, 6, 0.37), digits = 15)
#-- dist3-13
dbinom(c(NA, 1, NaN), 5, 0.5); dbinom(NaN, 5, NA); dbinom(1, NaN, 0.5); dbinom(numeric(0), 5, 0.5)
#-- dist3-14
dbinom(1, 5)
#-- dist3-15
dbinom(factor(1), 5, 0.5)
#-- dist3-16
dbinom(2.5, 5, 1.5)
#-- dist3-17
pbinom(0:5, 5, 0.5); pbinom(3, 10, 0.3, lower.tail = FALSE)
#-- dist3-18
pbinom(2.5, 5, 0.5); pbinom(2.9999999, 5, 0.5); pbinom(2.99999989, 5, 0.5); pbinom(-0.5, 5, 0.5); pbinom(-1e-8, 5, 0.5)
#-- dist3-19
pbinom(2, 5.5, 0.5)
#-- dist3-20
pbinom(2, 5 + 1e-9, 0.5); pbinom(2, 5 + 5e-9, 0.5)
#-- dist3-21
pbinom(2, 5, 1.5); pbinom(2, Inf, 0.5); pbinom(2, -1, 0.5)
#-- dist3-22
pbinom(c(-Inf, Inf, 10, -1), 5, 0.5); pbinom(2, 5, 0); pbinom(2, 5, 1); pbinom(5, 5, 1, lower.tail = FALSE)
#-- dist3-23
pbinom(0, 1e4, 0.5, log.p = TRUE); pbinom(2, 5, 0.5, lower.tail = FALSE, log.p = TRUE)
#-- dist3-24
pbinom(9990, 1e4, 0.5, lower.tail = FALSE, log.p = TRUE); pbinom(1, 1e4, 0.5, lower.tail = FALSE)
#-- dist3-25
pbinom(1e7 + 0.9999999, 2e7, 0.5); pbinom(1e7 + 0.999999, 2e7, 0.5)
#-- dist3-26
print(pbinom(0:8, 8, 0.3), digits = 15)
#-- dist3-27
pbinom(2, -1.5, 0.5)
#-- dist3-28
qbinom(c(0.1, 0.5, 0.9), 10, 0.3); qbinom(0.5, 10, 0.5, lower.tail = FALSE)
#-- dist3-29
qbinom(0.5, 5.5, 0.5); qbinom(0.99, 2.5, 0.5); qbinom(0.99, 3.5, 0.5); qbinom(1, 2.7, 0.5)
#-- dist3-30
qbinom(c(0, 1), 5, 0.5); qbinom(c(0, 1), 5, 0.5, lower.tail = FALSE); qbinom(0.5, 5, 0); qbinom(0.5, 5, 1); qbinom(0.5, 0, 0.5)
#-- dist3-31
qbinom(1.5, 5, 0.5); qbinom(0.5, -1, 0.5); qbinom(0.5, Inf, 0.5); qbinom(0.5, 5, 1.5)
#-- dist3-32
qbinom(-1, 5, 0.5, log.p = TRUE); qbinom(-1e-300, 5, 0.5, log.p = TRUE); qbinom(0.5, 5, 0.5, log.p = TRUE)
#-- dist3-33
qbinom(-800, 1e4, 0.5, log.p = TRUE); qbinom(-800, 1e4, 0.5, lower.tail = FALSE, log.p = TRUE)
#-- dist3-34
qbinom(pbinom(3, 10, 0.5), 10, 0.5); qbinom(pbinom(3, 10, 0.5, lower.tail = FALSE), 10, 0.5, lower.tail = FALSE)
#-- dist3-35
x <- 0:12; all(qbinom(pbinom(x, 12, 0.41), 12, 0.41) == x); all(qbinom(pbinom(x, 12, 0.41, log.p = TRUE), 12, 0.41, log.p = TRUE) == x)
#-- dist3-36
qbinom(0.3, 1e6, 0.3); qbinom(c(0.001, 0.999), 50, 0.02)
#-- dist3-37
qbinom(0, -1, 0.5)
#-- dist3-38
dpois(0:8, 3); dpois(2, 3, log = TRUE)
#-- dist3-39
dpois(2.5, 3); dpois(-1, 3); dpois(0, 0); dpois(1, 0); dpois(1, Inf); dpois(Inf, 3)
#-- dist3-40
dpois(1, -1)
#-- dist3-41
dpois(1e6, 1e6); dpois(0, 1e6, log = TRUE); dpois(c(0, 50, 200), 1e-5)
#-- dist3-42
print(dpois(0:7, 2.5), digits = 15)
#-- dist3-43
dpois(1)
#-- dist3-44
ppois(0:6, 3); ppois(2.5, 3); ppois(2.9999999, 3); ppois(2.9999998, 3); ppois(-0.5, 3)
#-- dist3-45
ppois(2, 0); ppois(2, Inf); ppois(Inf, 3); ppois(2, -1)
#-- dist3-46
ppois(0, 1000, log.p = TRUE); ppois(3000, 1000, lower.tail = FALSE, log.p = TRUE); ppois(10, 3, lower.tail = FALSE)
#-- dist3-47
ppois(c(9900, 10000, 10100), 1e4)
#-- dist3-48
qpois(c(0.1, 0.5, 0.9), 3); qpois(0.5, 0); qpois(c(0, 1), 3); qpois(c(0, 1), 3, lower.tail = FALSE)
#-- dist3-49
qpois(0.5, -1); qpois(0.5, Inf); qpois(1.5, 3)
#-- dist3-50
qpois(0.9, 1e6); qpois(-800, 1e4, log.p = TRUE); qpois(0.5, 1e-300); qpois(0.5, 2.5)
#-- dist3-51
x <- 0:15; all(qpois(ppois(x, 4.2), 4.2) == x); all(qpois(ppois(x, 4.2, lower.tail = FALSE), 4.2, lower.tail = FALSE) == x)
#-- dist3-52
m <- matrix(0:3, 2); dbinom(m, 3, 0.5); ppois(m, 1)
#-- dist3-53
dbinom(0:2, c(2, 4), c(0.5, 0.25, 0.1))
#-- dist3-54
pbinom(3e11, 1e12, 0.3)
#-- dist3-55
qpois(0.5, 3, log.p = NA); dbinom(1, 5, 0.5, log = "TRUE"); ppois("2", 3)
#-- dist3-56
dpois(1e-10, 0); dpois(1e-10, 0, log = TRUE); dbinom(1e-10, 5, 0); dbinom(5 - 1e-10, 5, 1)
#-- dist3-57
ppois(Inf, Inf); ppois(Inf, Inf, lower.tail = FALSE); ppois(Inf, Inf, log.p = TRUE); ppois(-1, Inf)
#-- dist3-58
dbinom(1, 1e155, 1e-155); dpois(1e155, 1e155); dpois(1e154, 1e154); pbinom(1, 1e155, 1e-155); dbinom(1, 1e300, 1e-300)
#-- dist3-59
qpois(0.999999999999999, 10000, lower.tail = FALSE); qpois(0.999999999999999, 100, lower.tail = FALSE); qbinom(0.999999999999999, 10, 0.5, lower.tail = FALSE)
#-- dist3-60
qbinom(-700, 1e4, 0.9, lower.tail = FALSE, log.p = TRUE); qbinom(-700, 1e4, 0.1, log.p = TRUE)
#-- dist3-61
qbinom(-1000, 1e4, 0.9, lower.tail = FALSE, log.p = TRUE)
#-- dist3-62
qbinom(c(1e-16, 1e-15, 5e-15, 1e-14), 10, 1e-15, lower.tail = FALSE); pbinom(0, 10, 1e-15, lower.tail = FALSE) > 0
#-- dist3-63
qpois(c(-800, -10000, -1e6), 1e-300, lower.tail = FALSE, log.p = TRUE); ppois(3, 1e-300, lower.tail = FALSE, log.p = TRUE)
#-- dist3-64
x <- c(0.5, 1e-6, 5e-324); qpois(0.5, x, lower.tail = FALSE); sprintf("%.17g", qpois(0.5, x, lower.tail = FALSE)); sprintf("%.17g", qpois(0.9, 1, lower.tail = FALSE))
#-- dist3-65
pbinom(0, 1e155, 5e-156); qbinom(0.5, 1e155, 5e-156); pbinom(3, 1e155, 5e-156, lower.tail = FALSE, log.p = TRUE)
#-- dist3-66
pbinom(9999999999999998, 1e16, 0.9999999999999999); pbinom(9999999999999996, 1e16, 0.9999999999999999)
#-- dist3-67
pbinom(7, 10, 0.7); pbinom(7, 10, 0.7, lower.tail = FALSE, log.p = TRUE); qbinom(c(0.3, 0.9), 25, 0.8); qbinom(0.3, 25, 0.8, lower.tail = FALSE)
#-- dist3-68
qbinom(0.999999999999999, 1e6, 0.9)
#-- dist3-69
qbinom(0.999999999999999, 1e6, 0.5, lower.tail = FALSE)
#-- dist3-70
qpois(1e-300, 1e-300, lower.tail = FALSE)
#-- dist3-71
qbinom(2e-15, 2, 1e-15, lower.tail = FALSE)
#-- dist3-72
qpois(-1e-300, 1e-300, log.p = TRUE)
#-- dist3-73
qbinom(0.5, 1e16, 0.9999999999999999)
#-- dist3-74
pbinom(1, 10, 1e-200 / 10, lower.tail = FALSE, log.p = TRUE); pbinom(18, 100, 1e-16 / 100, lower.tail = FALSE, log.p = TRUE); pbinom(17, 100, 1e-17 / 100, lower.tail = FALSE, log.p = TRUE)
pbinom(3, 50, 1e-90, lower.tail = FALSE, log.p = TRUE); pbinom(0, 10, 1e-200, lower.tail = FALSE, log.p = TRUE); ppois(5, 1e-70, lower.tail = FALSE, log.p = TRUE)
pbinom(18, 100, 1e-18, lower.tail = FALSE); pbinom(2, 1e6, 1e-120, lower.tail = FALSE, log.p = TRUE)
