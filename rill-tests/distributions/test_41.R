#-- d41-qunif-zero-ends
# (1 / 0 shows the zero's sign: an upper end of -0 is reached as 0, a lower one as it is given)
1 / qunif(c(0, -0), -1, -0, lower.tail = FALSE); 1 / qunif(1, -1, -0); 1 / qunif(c(0, -0), -0, 1); 1 / qunif(1, -0, 1, lower.tail = FALSE)
#-- d41-qunif-zero-ends-log
1 / qunif(0, -1, -0, log.p = TRUE); 1 / qunif(c(-Inf, -800), -1, -0, lower.tail = FALSE, log.p = TRUE); 1 / qunif(c(-Inf, -800), -0, 1, log.p = TRUE); 1 / qunif(0, -0, 1, lower.tail = FALSE, log.p = TRUE)
#-- d41-qunif-zero-ends-equal
1 / qunif(0.5, -0, -0); 1 / qunif(c(0, 0.5, 1), 0, -0); 1 / qunif(c(0, 0.5, 1), -0, 0); 1 / qunif(1, 0, -0, lower.tail = FALSE)
#-- d41-qunif-zero-ends-wide
1 / qunif(1, -1e308, -0); 1 / qunif(1, -1.7e308, 0); 1 / qunif(c(1e-320, 0.3), c(-1e-300, -5e-324), -0, lower.tail = FALSE); 1 / qunif(c(1e-320, 1 - 1e-16), c(-0, -5e-324), c(1e-300, -0)); 1 / qunif(0.5, -1, 1)
#-- d41-zero-ends-others
1 / qnorm(0.5, c(0, -0)); 1 / qnorm(0.5, -0, -0); 1 / qexp(c(0, -0), 2); 1 / qexp(1, 2, lower.tail = FALSE); 1 / qexp(0, 2, log.p = TRUE); 1 / qpois(c(0, -0, 1), c(3, 3, 0)); 1 / qpois(1, 3, lower.tail = FALSE)
#-- d41-zero-ends-t-f
1 / qt(0.5, 3); 1 / qt(0.5, 3, lower.tail = FALSE); 1 / qf(c(0, -0), 3, 4); 1 / qf(1, 3, 4, lower.tail = FALSE)
