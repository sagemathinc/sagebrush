# The exponential and uniform distributions where exp(p) or exp(-rate x) alone leaves the doubles, or loses digits below 2^-1022.
#-- d14-qexp-rate-zero
qexp(c(-Inf, -800, -760, -745, -1), 0, log.p = TRUE); qexp(-760, 0L, log.p = TRUE); qexp(c(-800, -1), FALSE, log.p = TRUE)
#-- d14-qexp-tiny-rate
# (exp(p) is 0, 0 and subnormal)
q <- suppressWarnings(qexp(c(-800, -760, -745), 1e-310, log.p = TRUE))
sprintf("%.17g", q)
#-- d14-qexp-normal
# (exp(p) is a normal double)
qexp(c(-707, -650, -1), 1e-300, log.p = TRUE)
#-- d14-qexp-rate-one
qexp(c(-744, -745, -746, -800), 1, log.p = TRUE); qexp(-1000, 1e-30, log.p = TRUE); 1 / qexp(-800, c(-Inf, Inf), log.p = TRUE)
#-- d14-dexp-far
sprintf("%.17g", dexp(c(7.4e-298, 7.6e-298), 1e300))
#-- d14-dexp-normal
dexp(c(1e-298, 6.9e-298), 1e300); dexp(1, c(700, 800))
#-- d14-dexp-overflow
# (rate x is past the doubles, or its error would be)
dexp(c(1e200, 0.5, 1e160, 1e-200, 1e308), c(1e200, 2, 1e165, 1e200, 1e308)); dexp(1e200, 1e200, log = TRUE)
#-- d14-dexp-least-rate
dexp(1, 5e-324); dexp(1, 1e-300)
#-- d14-dexp-log
# (rate x is near log(rate))
sprintf("%.17g", dexp(c(0.34, 0.14531800680373108), c(1.48, 1.1885380511944255), log = TRUE))
#-- d14-dexp-log-one
# (rate next to 1 and x next to the zero: about the cube of rate - 1 in the first)
sprintf("%.17g", dexp(c(2.2204460492503123e-16, 2^-30), 1 + c(2^-52, 2^-30), log = TRUE))
#-- d14-dexp-log-apart
dexp(c(0.01, 3), 1.48, log = TRUE); dexp(2, 0.5, log = TRUE)
#-- d14-qunif-far
qunif(c(-745, -760, -800), 0, 1e308, log.p = TRUE); qunif(-800, -1e308, 0, lower.tail = FALSE, log.p = TRUE)
#-- d14-qunif-normal
qunif(c(-700, -650), 0, 1e308, log.p = TRUE); qunif(-800, 1, 2, log.p = TRUE)
