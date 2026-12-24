# The ends and seams of the normal, t and F tails: each case holds arguments on both sides of a switch, or a pair that tells
# two ways of computing apart
#-- t1
sprintf("%.13g", pf(c(134217727, 134217728, 134217729, 2^28, 2^29), 2^-24, Inf, lower.tail = FALSE))
#-- t2
sprintf("%.10g", c(pf(c(1 - 2^-53, 1, 1 + 2^-52), 2^24, Inf), pf(c(1 - 2^-53, 1, 1 + 2^-52), 2^24, Inf, lower.tail = FALSE)))
#-- t3
sprintf("%.14g", pt(c(2.8284271247461898, 2.8284271247461903, -2.8284271247461898, -2.8284271247461903), Inf))
#-- t4
sprintf("%.10g", pf(c(0.99, 0.999, 1.001, 1.01), 2^24, Inf, log.p = TRUE)); sprintf("%.10g", pf(c(0.99, 0.999, 1.001, 1.01), 2^24, Inf, lower.tail = FALSE))
#-- t5
sprintf("%.14g", pnorm(c(-37.1, -33.3, -20.177114406941)))
#-- t6
sprintf("%.14g", pnorm(c(0.125, 0.1250001, 15.875, 15.9999999, 16, 16.0000001), lower.tail = FALSE))
#-- t7
sprintf("%.14g", pnorm(c(0.5, 5, 9, 20, 37), log.p = TRUE))
#-- t8
pnorm(c(-37.6, -38.3, -38.4, -38.49, -38.6))
#-- t9
sprintf("%.15g", pnorm(c(-16, -100, -1e5, -1.3e154, -1.35e154, -1.8e154), log.p = TRUE))
#-- t10
sprintf("%.14g", qnorm(c(-728.9, -729, -729.1, -1e4, -1e10, -1e300), log.p = TRUE))
#-- t11
sprintf("%.14g", c(qnorm(5e-324), qnorm(1e-320, lower.tail = FALSE), qnorm(3e-317)))
#-- t12
sprintf("%.15g", qnorm(c(-1.8e19, -1.9e19, -1.7976931348623157e308), lower.tail = FALSE, log.p = TRUE))
#-- t13
sprintf("%.10g", pf(c(1.9e7, 6.7e7, 2.7e8), 2^-24, 2^24, lower.tail = FALSE))
#-- t14
sprintf("%.12g", c(dt(0, 2^24), dt(0, 2^-24), dt(3, 2^24), df(1, 2^24, 2^24), df(1, 2^-24, 2^24)))
#-- t15
sprintf("%.12g", c(pt(-3, 2^24), pt(-3, 2^-24), pt(-1e-300, 3), pt(-1e300, 0.5)))
#-- t16
df(1e-10, 2, 10, log = TRUE)
#-- t17
df(1e-30, 2, 10, log = TRUE)
#-- t18
pnorm(-38.48)
#-- t19
df(1e-20, 2, 10, log = TRUE)
#-- t20
1 / pnorm(c(-38.4, -38.6, -1e9, -1e100, -1e150, -1.1e150)); 1 / pnorm(c(1e9, 1e100, 1e150, 1.1e150), lower.tail = FALSE)
#-- t21
1 / pnorm(c(38.4, 38.6, 1e9, 1e100, 1e150, 1.1e150), log.p = TRUE); 1 / pnorm(c(-1e9, -1e150), lower.tail = FALSE, log.p = TRUE)
#-- t22
sprintf("%.17g", pnorm(-2.790989601076314))
#-- t23
sprintf("%.17g", qnorm(-3.100935266679676e+125, log.p = TRUE))
#-- t24
sprintf("%.15g", df(1.3982820236806687e-14, 1.999999999999999, 10, log = TRUE))
