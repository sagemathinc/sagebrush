#-- s2-lm-correlation-zero-response
d <- data.frame(x = c(1, 2, 3, 5), z = c(1, 0, 2, 1), y = 0)
for (f in list(y ~ x, y ~ x + z, y ~ x + 0, y ~ 1)) print(summary(lm(f, d), correlation = TRUE)$correlation)
#-- s2-lm-correlation-no-df
print(summary(lm(y ~ x, data.frame(x = 1:2, y = 1:2)), correlation = TRUE)$correlation)
#-- s2-lm-correlation-constant-response
d <- data.frame(x = c(1, 2, 3, 5), y = 3); print(suppressWarnings(summary(lm(y ~ x, d), correlation = TRUE))$correlation)
#-- s2-lm-digits-df-6-5
show <- function(v, ...) invisible(withCallingHandlers(tryCatch(v, error = function(e, ...) cat("E:", conditionMessage(e), "\n")), warning = function(w, ...) invokeRestart("muffleWarning")))
for (n in c(8, 7, 3)) { s <- summary(lm(mpg ~ wt, mtcars[1:n, ])); show(print(s, digits = "3")); show(print(s, digits = numeric(0))) }
#-- s6-lm-correlation-underflow
d <- data.frame(x = c(1, 2, 3, 5), y = c(3e-200, 1e-200, 7e-200, 2e-200)); s <- suppressWarnings(summary(lm(y ~ x, d), correlation = TRUE)); print(s$sigma); print(s$correlation)
d$y <- c(3e-150, 1e-150, 7e-150, 2e-150); print(summary(lm(y ~ x, d), correlation = TRUE)$correlation)
#-- s6-maxsum-factor-several
show <- function(v, ...) withCallingHandlers(print(tryCatch(v, error = function(e, ...) conditionMessage(e))), warning = function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
g <- factor(1:3); f <- factor(c(1:3, NA))
show(summary(g, maxsum = factor(1:2))); show(summary(g, maxsum = factor(character(0)))); show(summary(f, maxsum = ordered(1:2))); show(summary(f, maxsum = ordered(character(0)))); show(summary(f, maxsum = factor(1:2)))
