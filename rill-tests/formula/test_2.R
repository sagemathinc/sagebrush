# Rill corpus: model frames: model.frame(), I(), and terms() with data (a formula's `.`). Each case runs in a fresh
# R session; its outputs are test_2.out.json (run.py --regen).
#-- mf-mtcars
mf <- model.frame(mpg ~ wt + hp + cyl, data = mtcars)
head(mf, 3)
class(mf)
dim(mf)
names(mf)
attr(mf, "row.names")[1:3]
attr(mf, "na.action")
#-- mf-mtcars-terms
mf <- model.frame(mpg ~ wt + hp + cyl, data = mtcars)
attr(mf, "terms")
#-- mf-na-omit
d <- data.frame(y = c(1, NA, 3, 4), x = c(2, 3, NA, 5), g = factor(c("a", "b", "a", "b")))
mf <- model.frame(y ~ x + g, d)
mf
attr(mf, "na.action")
attr(mf, "row.names")
mf$g
levels(mf$g)
attr(attr(mf, "terms"), "dataClasses")
attr(attr(mf, "terms"), "predvars")
#-- mf-na-kinds
d <- data.frame(y = c(1, NaN, 3, 4), s = c("p", "q", NA, "r"), b = c(TRUE, FALSE, TRUE, NA))
model.frame(y ~ s + b, d)
attr(model.frame(y ~ s + b, d), "na.action")
#-- mf-na-all
d <- data.frame(y = c(1, NA), x = c(NA, 2))
mf <- model.frame(y ~ x, d)
mf
attr(mf, "na.action")
#-- mf-na-actions
d <- data.frame(y = c(1, NA, 3), x = 1:3)
model.frame(y ~ x, d, na.action = "na.pass")
model.frame(y ~ x, d, na.action = "na.omit")
mf <- model.frame(y ~ x, d, na.action = "na.exclude")
mf
attr(mf, "na.action")
#-- mf-row-names
d <- data.frame(y = c(1, NA, 3), x = 1:3, row.names = c("a", "b", "c"))
mf <- model.frame(y ~ x, d)
mf
attr(mf, "na.action")
attr(mf, "row.names")
#-- mf-asis
d <- data.frame(y = c(1, NA, 3, 4), x = c(2, 3, NA, 5))
mf <- model.frame(y ~ I(x * 2) + I(x^2), d)
mf
names(mf)
class(mf[["I(x^2)"]])
attr(attr(mf, "terms"), "dataClasses")
#-- mf-data-classes
d <- data.frame(y = 1:3, g = factor(c("a", "b", "a")), o = ordered(c("lo", "hi", "lo")), s = c("p", "q", "r"),
                b = c(TRUE, FALSE, TRUE), i = 4:6)
attr(attr(model.frame(y ~ g + o + s + b + i, d), "terms"), "dataClasses")
#-- mf-dot
d <- data.frame(y = c(1, NA, 3), x = 1:3, g = 4:6)
model.frame(y ~ ., d)
names(model.frame(~ ., d))
names(model.frame(y ~ . - g, d))
#-- mf-globals
x <- 1:3; y <- c(2, 4, 7)
model.frame(y ~ x)
d <- data.frame(y = c(1, NA, 3), x = 1:3); z <- 7:9
model.frame(y ~ x + z, d)
#-- mf-named-global
y <- 1:3; x <- c(a = 1, b = 2, c = 3)
mf <- model.frame(y ~ x)
mf
names(mf$x)
#-- mf-intercept-only
d <- data.frame(y = 1:2, x = 3:4)
model.frame(y ~ 1, d)
model.frame(~ 1, d)
#-- mf-interaction-names
d <- data.frame(y = 1:2, x = 3:4, g = factor(c("a", "b")))
names(model.frame(y ~ x:g, d))
names(model.frame(y ~ x * g - 1, d))
#-- mf-terms-object
d <- data.frame(y = c(1, NA, 3), x = 1:3)
t <- terms(y ~ x)
model.frame(t, d)
#-- mf-positional
d <- data.frame(y = c(1, NA, 3), x = 1:3)
model.frame(y ~ x, d)
model.frame(data = d, formula = y ~ x)
#-- mf-object-not-found
d <- data.frame(y = c(1, NA, 3))
model.frame(y ~ z, d)
#-- mf-no-data-not-found
model.frame(y ~ x)
#-- mf-null-data
model.frame(y ~ x, data = NULL)
#-- mf-lengths-differ
d <- data.frame(y = c(1, NA, 3)); z <- 1:2
model.frame(y ~ z, d)
#-- mf-error-in-variable
d <- data.frame(y = c(1, NA, 3), s = c("a", "b", "c"))
model.frame(y ~ sum(s), d)
#-- mf-terms-error
d <- data.frame(y = 1:2, x = 3:4)
model.frame(y ~ x^b, d)
#-- asis
I(1:3)
class(I(1:3))
class(I(factor("a")))
I("a")
x <- I(c(a = 1)); x
class(I(I(1)))
#-- terms-data-dot
d <- data.frame(y = 1, x = 1, g = 1)
terms(y ~ ., data = d)
formula(terms(y ~ .^2, data = d))
formula(terms(y ~ a - ., data = d))
formula(terms(y ~ a:., data = d))
formula(terms(y ~ log(.), data = d))
attr(terms(y ~ log(.), data = d), "term.labels")
formula(terms(y ~ . + ., data = d))
formula(terms(y ~ a + ., data = d))
formula(terms(y ~ (.), data = d))
formula(terms(y ~ a * ., data = d))
formula(terms(y ~ x, data = d))
formula(terms(~ ., data = d))
attr(terms(log(y) ~ ., data = d), "term.labels")
attr(terms(y ~ . - g, data = d), "term.labels")
#-- terms-data-dot-one-column
d1 <- data.frame(y = 1, x = 1)
formula(terms(y ~ a - ., data = d1))
formula(terms(y ~ .^2, data = d1))
#-- terms-data-dot-no-columns
d0 <- data.frame(y = 1)
formula(terms(y ~ a + ., data = d0))
attr(terms(y ~ a + ., data = d0), "term.labels")
attr(terms(y ~ a + ., data = d0), "variables")
formula(terms(y ~ ., data = d0))
attr(terms(y ~ ., data = d0), "term.labels")
#-- na-action-print
d <- data.frame(y = c(NA, 2, NA), x = 1:3, row.names = c("p", "q", "r"))
attr(model.frame(y ~ x, d), "na.action")
#-- terms-data-dot-then-calls
d <- data.frame(y = 1:3, x = 1:3, z = 1:3)
attr(terms(y ~ . + I(x^2), data = d), "term.labels")
attr(terms(y ~ . + log(w), data = d), "term.labels")
#-- terms-data-dot-duplicated-names
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
terms(y ~ ., data = d)
#-- mf-duplicated-names
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
model.frame(y ~ x, d)
#-- mf-na-action-null
d <- data.frame(y = 1:3, x = c(2, NA, 4))
model.frame(y ~ x, d, na.action = NULL)
#-- asis-matrix
I(matrix(1:4, 2))
class(I(matrix(1:4, 2)))
#-- mf-dup-names-dot
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
model.frame(y ~ ., d)
#-- terms-dup-names-no-dot
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
attr(terms(y ~ x + 1, data = d), "term.labels")
model.frame(y ~ x, d)
#-- terms-dup-names-dot
d <- data.frame(y = 1:2, x = 2:3, x = 3:4, check.names = FALSE)
terms(y ~ ., data = d)
#-- mf-variable-loop-refused
d <- data.frame(y = 1:3, x = 2:4, i = 10:12); i <- 42L
model.frame(y ~ I({ for (i in 1:2) x; x + i }), d)[[2]]
#-- mf-variable-unrun-assignment
d <- data.frame(y = 1:3, x = 4:6)
model.frame(y ~ I(if (any(is.na(x))) { x[is.na(x)] <- 0; x } else x), d)[[2]]
model.frame(y ~ I(x + length(quote(z <- 42L))), d)[[2]]
#-- mf-nested-assignment-refused
z <- 42L; d <- data.frame(x = 4:6)
model.frame(~ I(model.frame(~ I({ z <- 2L; 1:3 + z }))[[1]]), d)[[1]]
#-- mf-with-inside-variable
d <- data.frame(y = 1:3, x = 4:6)
model.frame(y ~ I(with(list(x = 7:9), x)), d)[[2]]
model.matrix(y ~ I(with(list(x = 7:9), x)), d)
#-- mf-inside-with-refused
x <- 4:6; f <- y ~ x; d <- data.frame(y = 1:3)
with(list(x = 7:9), model.frame(f, d)[[2]])
#-- mf-formula-from-with-refused
x <- 4:6; d <- data.frame(y = 1:3); f <- with(list(x = 7:9), y ~ x)
model.frame(f, d)[[2]]
#-- formula-with-null-global
with(NULL, y ~ x)
with(NULL, terms(y ~ x))
#-- mf-as-formula-from-with-refused
x <- 4:6; d <- data.frame(y = 1:3); f <- with(list(x = 7:9), as.formula("y ~ x"))
model.frame(f, d)[[2]]
#-- mf-formula-text-from-with-refused
x <- 4:6; d <- data.frame(y = 1:3); f <- with(list(x = 7:9), formula("y ~ x"))
model.frame(f, d)[[2]]
#-- mf-as-formula-quote-from-with-refused
x <- 4:6; d <- data.frame(y = 1:3); f <- with(list(x = 7:9), as.formula(quote(y ~ x)))
model.matrix(f, d)
#-- formula-of-terms-in-with
t <- terms(y ~ x); with(list(x = 7:9), formula(t))
#-- mf-in-with-null-variable-refused
x <- 4:6; d <- data.frame(x = 7:9)
model.frame(~ I(with(NULL, model.frame(~ x)[[1]])), d)[[1]]
#-- mm-in-with-null-refused
d <- data.frame(y = 1:3, x = 10:12)
with(NULL, { x <- 7:9; model.matrix(y ~ I(x), d) })
