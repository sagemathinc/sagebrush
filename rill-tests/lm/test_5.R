# Rill corpus: summary() of an lm fit of one observation, and of responses whose squares leave the doubles
# (lib/_rill/lm.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- perfect-one-value
y <- 5; x <- 0; m <- lm(y ~ x + 0); s <- summary(m); s$df; s$sigma; s$r.squared
#-- perfect-one-zero
y <- 0; x <- 0; m <- lm(y ~ x + 0); s <- summary(m); s$df; s$sigma
#-- perfect-square-overflow
y <- rep(1e160, 5); s <- summary(lm(y ~ 1)); s$df; s$r.squared; s$sigma < 1e145
#-- perfect-square-near
x <- 1:5; y <- 1e155 + 1e140 * c(1, 3, 2, 5, 4); s <- summary(lm(y ~ x)); s$df; s$sigma < 1e141
#-- perfect-both-infinite
x <- 1:5; y <- 1e200 * c(1, 1, 1, 1, 2); s <- summary(lm(y ~ x)); s$df; s$sigma; s$r.squared
#-- perfect-both-infinite-mean
y <- 1e200 * c(1, 1, 1, 1, 2); s <- summary(lm(y ~ 1)); s$df; s$sigma; s$r.squared; s$adj.r.squared
#-- perfect-spread-overflow
x <- 1:6; y <- 1e200 * (1:6); s <- summary(lm(y ~ x)); s$df; s$sigma; s$r.squared; s$adj.r.squared; s$fstatistic
#-- perfect-spread-overflow-origin
x <- 1:6; y <- 1e200 * (1:6); s <- summary(lm(y ~ x + 0)); s$df; s$sigma; s$r.squared
#-- perfect-spread-overflow-rough
x <- 1:6; y <- 1e200 * c(1, 3, 2, 5, 4, 6); s <- summary(lm(y ~ x)); s$df; s$sigma; s$fstatistic
