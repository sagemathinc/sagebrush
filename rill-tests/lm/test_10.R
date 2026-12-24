# Rill corpus: R squared, its adjusted value and F of summary() of a fit of lm(), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_10.out.json (run.py --regen).
#-- explained-intercept
x <- c(1, 2, 3, 4, 5, 6); y <- c(3, 1, 4, 1, 5, 9); s <- summary(lm(y ~ x)); signif(c(s$r.squared, s$adj.r.squared, s$fstatistic), 12)
#-- explained-origin
x <- c(1, 2, 3, 4, 5, 6); y <- c(3, 1, 4, 1, 5, 9); s <- summary(lm(y ~ x + 0)); signif(c(s$r.squared, s$adj.r.squared, s$fstatistic), 12)
#-- explained-two-predictors
x <- c(1, 2, 3, 4, 5, 6, 7); z <- c(2, 7, 1, 8, 2, 8, 1); y <- c(3, 1, 4, 1, 5, 9, 2); s <- summary(lm(y ~ x + z)); signif(c(s$r.squared, s$adj.r.squared, s$fstatistic), 12)
#-- explained-two-predictors-origin
x <- c(1, 2, 3, 4, 5, 6, 7); z <- c(2, 7, 1, 8, 2, 8, 1); y <- c(3, 1, 4, 1, 5, 9, 2); s <- summary(lm(y ~ x + z + 0)); signif(c(s$r.squared, s$adj.r.squared, s$fstatistic), 12)
#-- explained-aliased
x <- c(1, 2, 3, 4, 5, 6); z <- 2 * x; y <- c(3, 1, 4, 1, 5, 9); s <- summary(lm(y ~ x + z)); signif(c(s$r.squared, s$adj.r.squared, s$fstatistic), 12)
#-- explained-saturated
x <- c(1, 3); y <- c(1, 2); s <- summary(lm(y ~ x)); s$r.squared; s$adj.r.squared; s$fstatistic
#-- explained-saturated-origin
x <- 2; y <- 4; s <- summary(lm(y ~ x + 0)); s$r.squared; s$adj.r.squared; s$fstatistic
#-- explained-zero-response
x <- c(1, 2, 4, 5); y <- c(0, 0, 0, 0); s <- summary(lm(y ~ x)); s$r.squared; s$adj.r.squared; s$fstatistic
#-- explained-nothing
x <- c(1, 0, 0, 0); y <- c(0, 1, -1, 2); s <- summary(lm(y ~ x + 0)); s$r.squared; s$adj.r.squared; s$fstatistic
#-- explained-all
x <- c(1, 0, 0, 0); y <- c(3, 0, 0, 0); s <- summary(lm(y ~ x + 0)); s$r.squared; s$adj.r.squared; s$fstatistic
#-- explained-near-one
x <- 1:6; y <- 2 * x + 1e-3 * c(1, -1, -1, 1, 1, -1); s <- summary(lm(y ~ x)); signif(1e6 * c(1 - s$r.squared, 1 - s$adj.r.squared), 6); signif(s$fstatistic, 9)
#-- explained-large-scale
x <- c(1, 2, 3, 4, 5, 6); y <- 1e150 * c(3, 1, 4, 1, 5, 9); s <- summary(lm(y ~ x)); signif(c(s$r.squared, s$adj.r.squared, s$fstatistic), 12)
#-- explained-constant-response
# (the total sum of squares and the residuals' are exactly 0 here, so both are 0 / 0; R shows the rounding of its residuals)
x <- c(1, 2, 3, 4, 6); y <- c(1, 1, 1, 1, 1); s <- suppressWarnings(summary(lm(y ~ x))); s$r.squared; s$adj.r.squared; s$fstatistic[[1]]; s$sigma < 1e-15
