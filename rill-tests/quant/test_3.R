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
#-- quant-18
# (the tail P(X > 1) = lambda^2 / 2 - lambda^3 / 3 + ...: its first term is the limit itself, the second decides)
qpois(-4.0764476097479114e-91 * c(1, 1 + 2^-50, 1 - 2^-50), 9.029338414023381e-46, log.p = TRUE)
#-- quant-19
qbinom(-0x1.7fffffffffffep-199 * c(1, 1 + 2^-50, 1 - 2^-50), 3, 0x1.0000000000001p-200, log.p = TRUE); qbinom(-0x1.7fffffffffffep-399 * c(1, 1 + 2^-50, 1 - 2^-50), 3, 0x1.0000000000001p-400, log.p = TRUE)
#-- quant-20
# (the same for a large size)
qbinom(-0x1.7fffffffffffep-386 * c(1, 1 + 2^-50, 1 - 2^-50), 24576, 0x1.0000000000001p-400, log.p = TRUE)
#-- quant-21
# (log P(X = 0) is -lambda, here the largest double and its neighbours; 1 - 2^-51 is within the allowance, 1 - 2^-50 isn't)
x <- 1.7976931348623157e308; ppois(0, x, log.p = TRUE) == -x
sprintf("%.17g", c(qpois(-x, c(x, x * (1 - 2^-52), 1e300), log.p = TRUE), qpois(-x * (1 - c(2^-51, 2^-50)), x, log.p = TRUE)))
#-- quant-22
x <- 1.7976931348623157e308; suppressWarnings(qbinom(-x, x, 0.5, log.p = TRUE)); pbinom(0, x, 0.5, log.p = TRUE) > -x
#-- quant-23
qpois(-1e200, 1e200, log.p = TRUE); sprintf("%.13g", qpois(-1e307, 1.7976931348623157e308, log.p = TRUE))
#-- quant-24
f <- function(re, im) { z <- median(complex(real = re, imaginary = im)); 1 / c(Re(z), Im(z)) }
f(c(1, 2), c(-0, 0)); f(c(1, 2), c(0, -0)); f(c(0, -0), c(1, 2)); f(c(-0, 0), c(2, 1)); f(c(-0, 0), c(-0, 0))
#-- quant-25
median(c(2+3i, 1-5i)); median(c(1+1i, 1-1i, 4+0i, 0+9i)); 1 / median(c(-0, 0)); 1 / median(c(0, -0)); 1 / mean(c(-0, 0), trim = 0.5); 1 / mad(c(-0, 0)); 1 / mad(c(1, 1))
