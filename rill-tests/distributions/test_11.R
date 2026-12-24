# qunif: its edges, and arguments beside the values that a neighbouring form gives.
#-- d11-qunif-edges
p <- c(-1, 0, 0.25, 1, 2); l <- c(-Inf, -1, 0, 1); a <- c(0, 1, 2, -1, -Inf, 0, Inf); b <- c(1, 1, 1, 0, 1, Inf, Inf)
for (i in 1:7) print(suppressWarnings(c(qunif(p, a[i], b[i]), qunif(p, a[i], b[i], FALSE), qunif(l, a[i], b[i], TRUE, TRUE), qunif(l, a[i], b[i], FALSE, TRUE))))
1 / qunif(0.5, -0, 0); 1 / qunif(0.5, 0, -0)
#-- d11-qunif-lower
sprintf("%.17g", qunif(c(0.03, 0.1, 0.3, 0.9), -1.1, -0.4)); sprintf("%.17g", qunif(0.1, -0.3, 0.4)); sprintf("%.17g", qunif(1 - 1e-10, -1, 0))
#-- d11-qunif-log
sprintf("%.17g", qunif(c(-1.2, -1.98), -0.3, 0.4, log.p = TRUE)); sprintf("%.17g", qunif(c(-0.06, -0.2, -0.6, -1e-20), -0.3, 0.4, lower.tail = FALSE, log.p = TRUE)); qunif(-1e-20, lower.tail = FALSE, log.p = TRUE)
#-- d11-qunif-upper
sprintf("%.17g", qunif(c(0.1, 0.9), -1.1, -0.4, lower.tail = FALSE))
#-- d11-qunif-ends
a <- c(0.001, 1e-20, 0.1, 0.2, -0.3); b <- c(1e12, 1, 0.7, 0.9, 0.4)
qunif(1, a, b, lower.tail = FALSE) == a; qunif(0, a, b) == a; sprintf("%.17g", qunif(1 - 2^-53, 0, 3, lower.tail = FALSE))
#-- d11-qunif-lower-end
qunif(1, c(0.2, -0.3, 1e-20), c(0.9, 0.4, 1)) == c(0.9, 0.4, 1); qunif(0, c(0.2, -0.3), c(0.9, 0.4), lower.tail = FALSE) == c(0.9, 0.4); sprintf("%.17g", qunif(1 - 2^-53, -3, 0))
#-- d11-qunif-halves
p <- c(0.48, 0.499, 0.5, 0.501, 0.52)
sprintf("%.17g", qunif(p, -3, 1.7)); sprintf("%.17g", qunif(p, -3, 1.7, lower.tail = FALSE))
#-- d11-qunif-near-zero
qunif(c(1e-20, 1e-17), -1, 0, lower.tail = FALSE); sprintf("%.17g", qunif(1e-10, -1, 0, lower.tail = FALSE)); qunif(-1e-20, -1, 0, log.p = TRUE); qunif(-40, -1, 0, lower.tail = FALSE, log.p = TRUE)
#-- d11-qunif-wide
suppressWarnings(qunif(c(0, 0.25, 0.5, 1), -1e308, 1e308)); qunif(0.25, -1e308, 1e308, lower.tail = FALSE)
