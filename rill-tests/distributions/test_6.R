# Zeros and their signs, exact midpoints and the largest double in the binomial and Poisson functions; adjacent doubles at each switch.
#-- d6-midpoint-lower
qbinom(1 - 2^-52, 1, 37 * 2^-54)
#-- d6-midpoint-upper
qbinom(1 - 2^-51, 2, 1 - 3 * 2^-27, lower.tail = FALSE)
#-- d6-midpoint-beside
qbinom(1 - 2^-52, 1, c(36, 38) * 2^-54); qbinom(1 - 2^-51, 2, 1 - c(2, 4) * 2^-27, lower.tail = FALSE)
#-- d6-near-one-upper
qbinom(1 - c(1, 2, 3, 4) * 2^-53, 1000, 0.5, lower.tail = FALSE); qbinom(1 - c(1, 2, 3, 4) * 2^-53, 1e6, 0.5, lower.tail = FALSE)
#-- d6-near-one-lower
qbinom(1 - c(1, 2, 3, 4) * 2^-53, 1000, 0.5); qbinom(1 - c(1, 2, 3, 4) * 2^-53, 1e6, 0.5)
#-- d6-near-one-large
print(qbinom(1 - c(1, 2, 63, 64, 65, 66) * 2^-53, 1e12, 0.5, lower.tail = FALSE), digits = 15); print(qbinom(1 - c(1, 2, 63, 64) * 2^-53, 1e12, 0.5), digits = 15)
#-- d6-near-one-quarters
qbinom(1 - 2^-51, 1, 1 - c(18, 19, 20) * 2^-55, lower.tail = FALSE); qbinom(1 - 3 * 2^-53, 1, 1 - c(12, 13, 14) * 2^-55, lower.tail = FALSE)
#-- d6-three-quarters
qbinom(0.75 + c(-1, 0, 1, 2) * 2^-53, 1000, 0.5); qbinom(0.75 + c(-1, 0, 1, 2) * 2^-53, 1e12, 0.5, lower.tail = FALSE)
#-- d6-qpois-largest
m <- 1.7976931348623157e308; qpois(c(0.001, 0.75), m) == m; qpois(0.75, m, lower.tail = FALSE) == m; qpois(-1e-5, m, log.p = TRUE) == m; qbinom(0.5, m, 0.5) == m / 2
#-- d6-zero-start
1 / c(qbinom(0.5, 1, 0.125), qpois(0.001, 6.381521114226392))
#-- d6-zero-qpois-top
1 / qpois(c(0.013164610752705586, 0.013164610752705587), 3.5)
#-- d6-zero-qpois-bottom
1 / qpois(c(0.02260987913803157, 0.022609879138031575), 1.0625)
#-- d6-zero-qpois-upper
1 / qpois(c(0.9773901208619684, 0.9773901208619685), 1.0625, lower.tail = FALSE)
#-- d6-zero-qpois-log
1 / qpois(c(-7.870390763991414, -7.870390763991413), 0.8125, log.p = TRUE); 1 / qpois(c(-0.26190870158262775, -0.2619087015826277), 0.6875, FALSE, TRUE)
#-- d6-zero-qpois-upper-log
1 / qpois(c(-0.0011901016292030877, -0.0011901016292030875), 4.75, lower.tail = FALSE, log.p = TRUE)
#-- d6-zero-qbinom-top
1 / qbinom(c(0.006759094091203485, 0.006759094091203486), 10, 0.016129032258064516)
#-- d6-zero-qbinom-bottom
1 / qbinom(c(0.0036451790457678163, 0.0036451790457678167), 5, 0.5)
#-- d6-zero-qbinom-upper
1 / qbinom(c(0.999533406573453, 0.9995334065734531), 60, 0.09375, lower.tail = FALSE)
#-- d6-zero-qbinom-log
1 / qbinom(c(-5.827698680974437, -5.827698680974436), 10, 0.3125, log.p = TRUE)
#-- d6-zero-qbinom-upper-log
1 / qbinom(c(-0.01809354478747827, -0.018093544787478266), 7, 0.1875, lower.tail = FALSE, log.p = TRUE)
#-- d6-zero-qbinom-prob
1 / qbinom(0.3, 4, -0); 1 / qbinom(0.3, 4, 0); 1 / qbinom(0.3, 0, 0.5); 1 / qbinom(0.3, -0.3, 1); 1 / qbinom(0, 4, 0.5); 1 / qbinom(1, -0.3, 0.5)
#-- d6-zero-qpois-support
1 / qpois(0, 3); 1 / qpois(0.3, 0); 1 / qpois(0.3, -0); 1 / qpois(1, 3, lower.tail = FALSE); 1 / qpois(0, 3, FALSE, TRUE)
#-- d6-zero-dpois
1 / dpois(0, 0, log = TRUE); 1 / dpois(0, -0, log = TRUE); 1 / dpois(1, 0); 1 / dpois(-1, 3)
#-- d6-zero-dbinom
1 / dbinom(0, 0, 0.5, log = TRUE); 1 / dbinom(0, 3, 0, log = TRUE); 1 / dbinom(3, 3, 1, log = TRUE); 1 / dbinom(1, 3, 0)
#-- d6-zero-pbinom
1 / pbinom(-1, 3, 0.5, FALSE, TRUE); 1 / pbinom(3, 3, 0.5, log.p = TRUE); 1 / pbinom(1, 3, 1, FALSE, TRUE); 1 / pbinom(1, 3, 0, log.p = TRUE); 1 / pbinom(-1, 3, 0.5)
#-- d6-zero-ppois
1 / ppois(-1, 3, FALSE, TRUE); 1 / ppois(Inf, 3, log.p = TRUE); 1 / ppois(2, Inf, FALSE, TRUE); 1 / ppois(0, 0, log.p = TRUE); 1 / ppois(-1, 3)
#-- d6-zero-rounded
1 / ppois(1000, 0.5, log.p = TRUE); 1 / pbinom(170, 1000, 1e-5, log.p = TRUE); 1 / ppois(0, 1000, FALSE, TRUE)
#-- d6-zero-pnorm
1 / pnorm(c(-Inf, -1e170, -9.999999999999999e169, -39), lower.tail = FALSE, log.p = TRUE); 1 / pnorm(c(39, 9.999999999999999e169, 1e170, Inf), log.p = TRUE); 1 / pnorm(-1, 0, 0, FALSE, TRUE)
#-- d6-zero-punif-pexp
1 / punif(-1, lower.tail = FALSE, log.p = TRUE); 1 / punif(2, log.p = TRUE); 1 / pexp(-1, lower.tail = FALSE, log.p = TRUE); 1 / pexp(0, 1, FALSE, TRUE); 1 / pexp(800, log.p = TRUE)
