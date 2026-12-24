# pnorm's exponent: tails for which exp(-x^2 / 2) with x^2 rounded gives other digits.
#-- d12-pnorm-tail
sprintf("%.17g", pnorm(-c(5.4, 5.7, 8.4, 9.3)))
sprintf("%.17g", pnorm(8.4, lower.tail = FALSE)); sprintf("%.17g", pnorm(-9.3 * 3, sd = 3))
#-- d12-pnorm-last
pnorm(-c(37.6, 38, 38.4)); pnorm(c(-38.4, -38.6))
