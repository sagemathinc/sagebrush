#-- t-summary-matrix-positions
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
m <- matrix(c(0.123456789, 3.456789, 9.99), 3)
tryCatch(print(summary(m, 7L, 2L)), error = e)
tryCatch(print(summary(m, 2L, 7L)), error = e)
#-- t-summary-lm-positions
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
d <- data.frame(x = c(1, 2, 3, 5), y = c(2, 1, 4, 6))
m <- lm(y ~ x, data = d)
tryCatch(print(is.null(summary(m, TRUE)$correlation)), error = e)
tryCatch(print(is.null(summary(m, FALSE, TRUE)$correlation)), error = e)
tryCatch(print(summary(m, TRUE, FALSE)$symbolic.cor), error = e)
#-- t-summary-twelve-digits-ties
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (x in c(7676.082903355, 20.18853681885, 111.8027706305, 467.3359494775, 92.47108346285, 0.002436437911225)) tryCatch(print(summary(data.frame(x = x), digits = 12)), error = e)
#-- t-summary-twice
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(print(summary(factor(letters[1:4]), max = 2, maxs = 3)), error = e)
tryCatch(print(summary(data.frame(x = 1:4), digits = 2, digits = 4, maxsum = 2, maxsum = 3)), error = e)
tryCatch(print(summary(data.frame(x = 1:4), dig = 2, digi = 3)), error = e)
#-- t-summary-twelve-digits-default
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
options(digits = 15)
tryCatch(print(summary(data.frame(x = c(7676.082903355, 20.18853681885, 111.8027706305)), digits = NULL)), error = e)
#-- t2-summary-length-na
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(print(summary(c("a", NA, "b"))), error = e)
tryCatch(print(summary(c(1i, NA))), error = e)
#-- t2-summary-digits-low
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (d in c(0, -1, 1, 1.4, 1.6, 2.5, 3.5)) tryCatch(print(summary(c(1.2654, 37.7654), digits = d), digits = 7), error = e)
#-- t2-summary-digits-ties
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (x in c(0.45, 0.35, 0.285, 2.675, 1.005, 8.345)) for (d in 1:3) tryCatch(print(summary(x, digits = d), digits = 7), error = e)
for (x in c(7676.082903355, 20.18853681885)) tryCatch(print(summary(x, digits = 12), digits = 15), error = e)
#-- t2-summary-digits-ties-time
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (x in c(7676.082903355, 20.18853681885, 467.3359494775)) tryCatch(print(summary(as.difftime(x, units = "mins"), digits = 12), digits = 15), error = e)
#-- t2-summary-frame-time-ties
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (x in c(7676.082903355, 20.18853681885, 467.3359494775)) tryCatch(print(summary(data.frame(t = as.difftime(x, units = "mins")), digits = 12)), error = e)
#-- t2-summary-head-width
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
d <- data.frame(1:3, 4:6, 7:9)
names(d) <- c("日本語", "é", "日本")
tryCatch(print(summary(d)), error = e)
#-- t2-summary-zap-ties
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
tryCatch(print(summary(c(6.25, 6.55e-05, 1.95, 6.05e-05))), error = e)
tryCatch(print(summary(c(83050, 0.2265, 0.4775))), error = e)
tryCatch(print(summary(data.frame(x = c(83050, 0.2265, 0.4775)))), error = e)
#-- t2-summary-signif-outside
e <- function(e, ...) cat("error: ", conditionMessage(e), "\n", sep = "")
for (x in c(1.5e21, 7.5e21, 6.5e-40, 4.5e-12, 2.5e20)) tryCatch(print(summary(x, digits = 1), digits = 7), error = e)
tryCatch(print(summary(1.2345e25, digits = 4), digits = 7), error = e)
