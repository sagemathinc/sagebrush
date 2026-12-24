#-- quant-13
# (next to probability 1/2 the quantile is small, and p must be read against log(1/2) with all its digits)
sprintf("%.17g", qnorm(c(-0.6931, -0.69314718, -0.6931471805599454, -0.6931471805599453), log.p = TRUE))
#-- quant-14
sprintf("%.17g", qnorm(c(-0.6931, -0.69314718), lower.tail = FALSE, log.p = TRUE)); qnorm(log(0.5), 10, 2, log.p = TRUE)
#-- quant-15
# (the centre, and both sides of a quantile of 1)
sprintf("%.17g", qnorm(c(-0.17629555126559904, -0.9088802472332096, -1.84, -1.85, -0.172, -0.173), log.p = TRUE))
#-- quant-16
print(qnorm(c(-0.17629555126559904, -0.9, -1.84, -1.85, -0.172, -0.173, -2.58, -2.6, -5.8, -6.9, -0.6, -0.7), log.p = TRUE), digits = 13)
#-- quant-17
sprintf("%.17g", qnorm(c(-5.919782401807714, -3.258048207491624, -2.5, -2.7), log.p = TRUE))
