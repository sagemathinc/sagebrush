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
