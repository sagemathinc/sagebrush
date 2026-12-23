# Rill corpus: the binomial and Poisson functions' tolerances and allowances, bracketed to adjacent doubles, their edge
# values, and sizes to 1e15 (lib/_rill/dist.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- d5-integer-dbinom-x
x <- c(1e-9, 1.0000000000000003e-09, 1.0000000009999999, 1.0000000010000001, 0.99999999900000003, 0.99999999899999992)
dbinom(x, 5, 0.5); suppressWarnings(dbinom(x, 5, 0.5) > 0)
#-- d5-integer-dbinom-large
x <- c(10.000000009999999, 10.000000010000001, 999999.99900000007, 999999.99899999995, 1000000.0009999999, 1000000.001)
n <- c(20, 20, 2e6, 2e6, 2e6, 2e6); dbinom(x, n, 0.5) > 0
#-- d5-integer-dpois-x
x <- c(1e-9, 1.0000000000000003e-09, 2.0000000019999997, 2.0000000020000002, 1.9999999980000001, 1.9999999979999998)
sprintf("%.17g", dpois(x, 1)); y <- c(100000000.09999999, 100000000.10000001); dpois(y, 1e+08) > 0
#-- d5-integer-size
n <- c(5.0000000049999995, 5.0000000050000004, 4.9999999950000005, 4.9999999949999996)
dbinom(1, n, 0.5); pbinom(1, n, 0.5)
#-- d5-integer-below-zero
x <- c(-1e-10, -1e-8, -5e-324); dbinom(x, 5, 0.5); dpois(c(-1e-10, -0.5), 3); dbinom(0, c(-1e-10, 1e-10), 0.5); pbinom(1, -1e-10, 0.5)
#-- d5-integer-order
dbinom(2.5, 5, 0); dbinom(-1, 5.5, 0.5); dpois(2.5, Inf); dpois(2.5, 0, log = TRUE); pbinom(-1, 5.5, 0.5); dbinom(2.5, 5.5, 0.5)
#-- d5-floor-pbinom
q <- c(0.99999990000000005, 0.99999989999999994, 9.9999999000000006, 9.9999998999999988, 0, -5e-324, -1e-7)
sprintf("%.15g", pbinom(q, 16, 0.5))
#-- d5-floor-ppois
q <- c(0.99999990000000005, 0.99999989999999994, 99999999.999999896, 99999999.999999881, 0, -5e-324)
ppois(q, c(2, 2, 1e8 + 1, 1e8 + 1, 2, 2)) == ppois(round(q), c(2, 2, 1e8 + 1, 1e8 + 1, 2, 2))
#-- d5-qbinom-size
sprintf("%.17g", qbinom(1, c(1.4999999999999998, 1.5, 2.5, 2.5000000000000004, 3.4999999999999996, 3.5, 0.5, -0.5), 0.5)); qbinom(0.5, -0.6, 0.5)
#-- d5-fuzz-lower
qbinom(0.5 * (1 + (6:10) * 2^-52), 1, 0.5)
#-- d5-fuzz-lower-pois
F <- 0x1.97db0ccceb0afp-5; sprintf("%.17g", qpois(F * (1 + (4:12) * 2^-52), 3))
#-- d5-fuzz-upper
p <- 0.25 * (1 - (10:20) * 2^-53); qbinom(p, 2, 0.5, lower.tail = FALSE)
#-- d5-fuzz-log-lower
qpois(-3 * (1 - (0:6) * 2^-52), 3, log.p = TRUE)
#-- d5-fuzz-log-upper
qbinom(log(0.25) * (1 + (0:8) * 2^-53), 2, 0.5, lower.tail = FALSE, log.p = TRUE)
#-- d5-fuzz-log-upper-strict
qpois(-0x1.fda9b050cc975p+1 - (0:6) * 2^-51, 0.0188293, lower.tail = FALSE, log.p = TRUE)
#-- d5-top-upper
# (P(X = 0) is 56 * 2^-53, so 0 is the quantile while the allowance reaches it: without one up to k = 55, with 16 * 2^-53
# from k = 65 to 71)
k <- c(1, 30, 54, 58, 60, 63, 64, 65, 66, 70, 74, 100); qpois(1 - k * 2^-53, 53 * log(2) - log(56), lower.tail = FALSE)
#-- d5-top-upper-binom
k <- c(1, 30, 54, 58, 60, 63, 64, 65, 66, 70, 74, 100); qbinom(1 - k * 2^-53, 10, 1 - (56 * 2^-53)^(1 / 10), lower.tail = FALSE)
#-- d5-top-lower
k <- c(1, 20, 30, 38, 42, 50, 64, 65, 100); qbinom(1 - k * 2^-53, 10, (56 * 2^-53)^(1 / 10))
#-- d5-zero-sign-pois
p <- c(0.022750131948179, 0.0227501319481796, 0.15865525393145, 0.1586552539314575); sprintf("%.17g", qpois(p, 1))
#-- d5-zero-sign-upper
p <- c(0.8413447460685, 0.8413447460686, 0.97724986805182, 0.977249868051822); sprintf("%.17g", qpois(p, 1, lower.tail = FALSE))
#-- d5-zero-sign-binom
p <- c(0.0224092908988, 0.0224092908989, 0.140877953546964, 0.140877953546965); sprintf("%.17g", qbinom(p, 10, 0.1))
#-- d5-zero-sign-tiny
sprintf("%.17g", qpois(c(0.1, 0.5, 0.9), 1e-6)); sprintf("%.17g", qbinom(c(0.05, 0.5, 0.9), 3, 0.02))
#-- d5-infinite-size
dbinom(0, Inf, 0); dbinom(0, Inf, 1); dbinom(Inf, Inf, 1); dbinom(1, Inf, 0, log = TRUE); pbinom(-1, Inf, 0.5); qbinom(0, Inf, 0.5)
#-- d5-edges-qpois
qpois(1, 0); qpois(0, Inf); qpois(2, 0); qpois(-Inf, 3, log.p = TRUE); qpois(1, 0, lower.tail = FALSE); ppois(-1, -1); ppois(0, 0, lower.tail = FALSE)
#-- d5-edges-qbinom
qbinom(1, 5, 0); qbinom(0, 5, 1); qbinom(0, 5, 1.5); qbinom(1, 0, 0.5); qbinom(-Inf, 5, 1, log.p = TRUE); qbinom(0.5, 5.5, 1)
#-- d5-tiny-p
sprintf("%.17g", dbinom(c(0, 5), 5, 5e-324, log = TRUE)); sprintf("%.17g", dpois(1, 5e-324)); sprintf("%.17g", dpois(1, 5e-324, log = TRUE))
#-- d5-large-dbinom
dbinom(c(3e14, 3e14 + 1e8), 1e15, 0.3); dbinom(1e6, 1e15, 1e-9); dbinom(5e14, 1e15, 0.5)
#-- d5-large-dpois
sprintf("%.15g", dpois(c(1e15, 1e15 + 1e8), 1e15)); dpois(1e12 + c(-3e6, 0, 3e6), 1e12)
#-- d5-large-pbinom
sprintf("%.15g", pbinom(5e14, 1e15, 0.5)); pbinom(3e14 + 1e8, 1e15, 0.3, lower.tail = FALSE); pbinom(1e6, 1e15, 1e-9)
#-- d5-large-pbinom-log
sprintf("%.15g", pbinom(1e13, 1e15, 0.3, log.p = TRUE)); pbinom(3e14 - 1e9, 1e15, 0.3, log.p = TRUE)
#-- d5-large-ppois
sprintf("%.14g", ppois(c(1e15, 1e15 - 1e8, 1e15 - 3e8), 1e15)); ppois(1e15 + 2e8, 1e15, lower.tail = FALSE); ppois(1e300, 1e300)
#-- d5-large-quantiles
sprintf("%.17g", c(qpois(0.3, 1e15), qpois(-1e6, 1e15, log.p = TRUE), qpois(1e-300, 1e15)))
sprintf("%.17g", c(qbinom(0.3, 1e15, 0.3), qbinom(1e-300, 1e15, 0.3), qbinom(-1e5, 1e15, 0.3, lower.tail = FALSE, log.p = TRUE)))
#-- d5-middle-sizes
print(ppois(c(1950, 2000, 2100), 2000), digits = 15)
#-- d5-long-sums
pbinom(c(499000, 500000, 501000), 1e6, 0.5); ppois(c(4990000, 5000000, 5010000), 5e6, lower.tail = FALSE)
#-- d5-deep-quantiles
sprintf("%.17g", qpois(c(-1e5, -1e6), 3, lower.tail = FALSE, log.p = TRUE)); sprintf("%.17g", qpois(c(-1e5, -1e6), 1e-300, lower.tail = FALSE, log.p = TRUE))
#-- d5-past-2-53
sprintf("%.17g", qpois(0.1, c(1e17, 1e19)))
