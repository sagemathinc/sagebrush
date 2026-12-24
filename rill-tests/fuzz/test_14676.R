# Fuzz witness #14676 (R differential fuzzer, seeds 747 and 1287, shrunk): summary() of a numeric vector zaps its
# values to digits + 4 decimals below the largest, the NA count among them (R 4.5.3).
#-- fuzz-14676-summary-zap
summary(c(1e-12, -0, NaN))
summary(c(1e-12, 0, 1))
#-- fuzz-14676-summary-zap-na-count
summary(c(1e-12, 0))
summary(c(1e-12, 0, NA))
summary(c(0, 1.23456789e-6, NA))
summary(c(1e-12, 0, 1e-8, NA))
summary(c(1e-12, 0, rep(NA, 20000)))
summary(c(-1.23456789e-6, -5, NA))
summary(c(1.5, 2.25, -Inf, NA))
#-- fuzz-14676-summary-zap-print-and-frame
print(summary(c(0, 1.23456789e-6, NA)), digits = 3)
summary(data.frame(x = c(1e-12, 0, NA)))
summary(data.frame(x = c(0, 1.23456789e-6, NA), y = c(1e-12, 1, 2)))
#-- fuzz-14676-summary-na-count-whole
summary(c(1e-12, 0, NA, NA, NA))
summary(c(1, rep(NA, 100001)))
summary(c(1e-12, 0, rep(NA, 123456)))
summary(data.frame(x = c(1, rep(NA, 100001))))
#-- fuzz-14676-summary-na-count-format
summary(c(1, rep(NA, 100000)))
summary(data.frame(x = c(1, rep(NA, 100000))))
summary(c(0, 1e-8, rep(NA, 10)))
x <- summary(c(1, NA)); x[7] <- 10000001; x
x <- summary(c(1, NA)); x[7] <- 2.5; x
x <- summary(c(1, NA)); x[7] <- 0; x
s <- summary(c(10, 20, NA)); s["NA's"] <- NA; s
options(scipen = -5); summary(c(1, NA))
