# Steps of the normal, uniform, binomial and t functions, each beside the values that a neighbouring form gives.
#-- d8-qnorm-scale
sprintf("%.17g", qnorm(c(0.3, 0.6, 0.95), 0.1, 3)); sprintf("%.17g", qnorm(0.01, 1e-3, 7, lower.tail = FALSE)); sprintf("%.17g", qnorm(-2, 0.1, 3, log.p = TRUE))
#-- d8-qnorm-log-centre
# (the centre for a log probability, up to |p - 1/2| = 0.425 at log p = -0.0779 and -2.590)
sprintf("%.17g", qnorm(c(log(0.5), -0.6931471805599452, -0.6931471805599454, -0.3, -0.08), log.p = TRUE))
#-- d8-punif-upper
sprintf("%.17g", punif(2.9999999999999996, 1, 3, lower.tail = FALSE)); sprintf("%.17g", punif(1 - 1e-10, 1 - 3e-10, 1, lower.tail = FALSE)); sprintf("%.17g", punif(0.1, -0.3, 0.7, lower.tail = FALSE))
#-- d8-qbinom-size
1 / qbinom(1, c(-0.5, -0.3, -5e-324, 0), 0.5); suppressWarnings(qbinom(1, -0.50000000000000011, 0.5))
#-- d8-t-half
qt(0.5, c(1, 5, 30, Inf)) == 0; 1 / qt(0.5, 5); 1 / qt(0.5, 5, lower.tail = FALSE); sprintf("%.17g", pt(c(0, -0), c(0.7, 5)))
sprintf("%.17g", pt(0, c(1e-10, 1e10))); sprintf("%.17g", pt(0, 5, log.p = TRUE)); sprintf("%.17g", pt(0, 5, lower.tail = FALSE, log.p = TRUE))
#-- d8-near-one
# (the upper tail passes 2^-54, where 1 - tail rounds to 1, at 8.2923610758)
sprintf("%.17g", pt(c(8.2923, 8.29236, 8.29237, 8.2924, 12), Inf))
#-- d8-log-near-one
# (log(1 - tail) for tails from 1e-3 to 1e-198)
sprintf("%.13g", pt(c(3, 6, 8, 9, 12, 30), Inf, log.p = TRUE))
