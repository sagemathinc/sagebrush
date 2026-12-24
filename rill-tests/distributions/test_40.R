#-- d40-qnorm-far-mean
# (sd z is past the doubles, mean + sd z isn't)
sprintf("%.17g", qnorm(c(1e-5, 0.99999), c(1e308, -1e308), 4.593045035329905e307)); sprintf("%.17g", qnorm(1e-5, -1e308, 4.593045035329905e307, lower.tail = FALSE))
#-- d40-qnorm-far-mean-log
sprintf("%.5g", c(qnorm(-10, 1e308, 4.593045035329905e307, log.p = TRUE), qnorm(-0.001, -1e308, 5.81706028743367e307, log.p = TRUE), qnorm(-1e300, 1.7e308, 2e158, log.p = TRUE)))
#-- d40-qnorm-overflow
# (the sum itself is past the doubles, or sd z isn't)
qnorm(c(1e-5, 0.99999), 1e307, 1e308); qnorm(-10, -1e308, 4.593045035329905e307, log.p = TRUE); sprintf("%.17g", qnorm(1e-4, 1e308, 4.593045035329905e307))
#-- d40-pnorm-wide
sprintf("%.17g", c(pnorm(1.5e308, -1.5e308, 1e308), pnorm(-1.5e308, 1.5e308, 1e308), pnorm(-1.5e308, 1.5e308, 1e308, log.p = TRUE))); pnorm(1e308, -1e308, Inf)
#-- d40-pnorm-wide-certain
pnorm(1.5e308, -1.5e308, 1e306); pnorm(1.5e308, -1.5e308, 1, lower.tail = FALSE); pnorm(Inf, -1.5e308, 1e308); pnorm(8e307, -8e307, Inf)
#-- d40-unif-wide
sprintf("%.17g", c(punif(c(0, 1e308), -1e308, 1e308), punif(1e307, -1e308, 1.7e308, lower.tail = FALSE), punif(0, -1e308, 1e308, log.p = TRUE))); dunif(0, -1e308, 1e308); dunif(0, -1e308, 1e308, log = TRUE)
#-- d40-unif-not-wide
sprintf("%.17g", c(punif(0, -8e307, 8e307), dunif(0, -8e307, 8e307), dunif(0, -8e307, 8e307, log = TRUE))); punif(c(-1e308, 1e308), -1e308, 1e308); dunif(0, -Inf, 1); dunif(0, -Inf, 1, log = TRUE)
#-- d40-qunif-half
# (both tails have the same midpoint, here where it is halfway between two doubles)
qunif(0.5, 0, c(5e-324, 1.5e-323), lower.tail = FALSE); qunif(0.5, 0, c(5e-324, 1.5e-323)); qunif(0.5, -5e-324, 0, lower.tail = FALSE)
#-- d40-qunif-half-tails
a <- c(0.1, -0.3, 1, -1.1, 0, 1e-320); b <- c(0.7, 0.4, 1 + 2^-52, -0.4, 5e-324, 3e-320)
p <- c(0.5, 0.25, 0.125, 0, 1, 1 - 2^-53, 0.75); sapply(p, function(p) all(qunif(p, a, b) == qunif(1 - p, a, b, lower.tail = FALSE)))
#-- d40-qunif-half-log
qunif(log(0.5), 0, 5e-324, log.p = TRUE); qunif(log(0.5), 0, 5e-324, lower.tail = FALSE, log.p = TRUE)
#-- d40-qunif-subnormal
qunif(c(0.25, 0.75), 0, 1e-323); qunif(c(0.25, 0.75), 0, 1e-323, lower.tail = FALSE); qunif(c(0.4, 0.6), 0, 5e-324, lower.tail = FALSE)
#-- d40-pexp-tiny
# (rate x underflows, its log doesn't)
sprintf("%.17g", c(pexp(1e-200, 1e-200, log.p = TRUE), pexp(3e-162, 3e-162, log.p = TRUE), pexp(5e-324, 5e-324, log.p = TRUE), pexp(1e-15, 1e-300, log.p = TRUE)))
#-- d40-pexp-round-trip
suppressWarnings(sprintf("%.13g", pexp(qexp(-800, 1e-310, log.p = TRUE), 1e-310, log.p = TRUE)))
#-- d40-pexp-not-tiny
# (2^-1022 and more, a rate of 0, and the other tail)
sprintf("%.17g", pexp(2^-511, c(2^-511, 2^-510), log.p = TRUE)); pexp(5, 0, log.p = TRUE); pexp(1e-200, 1e-200, lower.tail = FALSE, log.p = TRUE); pexp(1e-200, 1e-200)
#-- d40-qnorm-infinite-mean
# (an infinite mean stays, whether or not sd z alone is past the doubles)
suppressWarnings(qnorm(c(1e-5, 0.3, 0.99999), Inf, 1e308)); qnorm(c(1e-5, 0.99999), Inf, 1); suppressWarnings(qnorm(0.99999, -Inf, 1e308))
#-- d40-qnorm-infinite-mean-far
# (a quarter of sd z is past the doubles too)
suppressWarnings(c(qnorm(c(1e-300, 1 - 1e-16), Inf, 1.7e308), qnorm(c(1e-300, 1 - 1e-16), -Inf, 1.7e308), qnorm(-700, Inf, 1.7e308, log.p = TRUE)))
