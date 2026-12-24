# Rill corpus: print() of a summary of lm() with signif.stars =, signif.legend = and digits =, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_13.out.json (run.py --regen).
#-- lm13-no-stars
fit <- lm(mpg ~ wt + hp, data = mtcars); print(summary(fit), signif.stars = FALSE); print(summary(fit), signif.stars = FALSE, digits = 3)
#-- lm13-stars
# (TRUE comes before the option)
options(show.signif.stars = FALSE); s <- summary(lm(mpg ~ wt, mtcars)); s; print(s, signif.stars = TRUE); options(show.signif.stars = TRUE); print(signif.stars = FALSE, s)
#-- lm13-legend
s <- summary(lm(mpg ~ wt, mtcars)); print(s, signif.legend = FALSE); print(s, signif.legend = TRUE, signif.stars = FALSE)
#-- lm13-concise
# (not an argument of this method: accepted and without effect)
s <- summary(lm(mpg ~ wt, mtcars)); print(s, concise = TRUE); print(s, concise = TRUE, signif.stars = FALSE)
#-- lm13-aliased
d <- data.frame(y = c(1, 3, 2, 5, 4, NA), a = 1:6); d$b <- d$a * 2; print(summary(lm(y ~ a + b, d)), signif.stars = FALSE)
#-- lm13-weighted
print(summary(lm(mpg ~ wt, mtcars, subset = 1:9, weights = hp)), digits = 3, signif.stars = FALSE)
#-- lm13-value
# (print() gives its argument back, invisibly)
s <- summary(lm(mpg ~ wt, mtcars)); r <- print(s, signif.stars = FALSE); identical(r, s); f <- function(v) print(v, signif.stars = FALSE); r <- f(s); class(r)
#-- lm13-other-values
s <- summary(lm(mpg ~ wt, mtcars)); print(s, signif.stars = NA)
#-- lm13-other-class
print(c(a = 1, b = 2), signif.stars = FALSE)
