#-- quant-1
# a log probability next to 0 and far below
print(qnorm(c(-1e-300, -1e-17, -0.5, -1e5, -1e300), log.p = TRUE), digits = 14)
print(qnorm(c(-1e-300, -1e-17, -0.5, -1e5, -1e300), lower.tail = FALSE, log.p = TRUE), digits = 14)
#-- quant-2
sprintf("%.17g", qnorm(-443.52, log.p = TRUE))
#-- quant-3
sprintf("%.17g", qnorm(-0.6931471805599452, log.p = TRUE))
#-- quant-4
sprintf("%.17g", c(median(c(5e-324, 5e-324)), median(c(5e-324, 1e-323)), median(c(1.7976931348623157e308, 1.7976931348623155e308))))
#-- quant-5
median(c(-2.264, 7.894)) == (-2.264 + 7.894) / 2; median(c(0.105, 7.388)) == (0.105 + 7.388) / 2; 1 / median(c(0, -5e-324))
#-- quant-6
sprintf("%.17g", median(c(1.0713672570735397e-14, 0.753907684333335)))
#-- quant-7
1 / median(c(-0, -0))
#-- quant-8
qbinom(c(1e-20, 1e-40, 1e-50), 3, 1 - 2^-53)
#-- quant-9
sprintf("%.17g", c(qpois(0.927, 9007199256172908), qpois(0.918, 9007199254923064), qpois(0.054, 36028797020716216)))
#-- quant-10
qpois(-1e200, 1e200, log.p = TRUE); qpois(-7e10, 7.1e10, log.p = TRUE); qpois(-7.2e10, 7.1e10, log.p = TRUE)
