# Rill corpus: coef(), fitted(), residuals(), deviance() and their other names.
# coef(), fitted(), residuals(), deviance() and their other names (lib/_rill/modelparts.py)
#-- mp-lm-parts
m <- lm(mpg ~ wt, data = mtcars)
coef(m); coefficients(m)
head(fitted(m)); head(fitted.values(m), 3); head(resid(m)); tail(residuals(m), 2)
deviance(m)
#-- mp-same-as-components
m <- lm(mpg ~ wt + hp, data = mtcars)
identical(coef(m), m$coefficients); identical(fitted(m), m$fitted.values); identical(resid(m), m$residuals)
all.equal(deviance(m), sum(resid(m)^2)); all.equal(unname(fitted(m) + resid(m)), mtcars$mpg)
identical(coef(summary(m)), summary(m)$coefficients)
#-- mp-summary
s <- summary(lm(mpg ~ wt, data = mtcars))
coef(s); coef(s)["wt", "Estimate"]; coef(s)[, 4]; head(residuals(s), 2)
is.null(fitted(s)); is.null(deviance(s))
#-- mp-aliased
d <- data.frame(x = c(1, 2, 3, 4, 5, 6), v = c(3, 1, 4, 1, 5, 9), y = c(2.1, 3.9, 6.2, 7.8, 10.1, 12.2))
d$z <- 2 * d$x
m <- lm(y ~ x + z + v, data = d)
coef(m); coef(m, complete = FALSE); coef(m, FALSE); coef(m, comp = FALSE); coefficients(complete = FALSE, m)
coef(summary(m))
#-- mp-summary-incomplete
s <- summary(lm(mpg ~ wt, data = mtcars))
coef(s, complete = FALSE)
coef(list(coefficients = matrix(c(1, NA, 3, 4), 2)), complete = FALSE)
#-- mp-complete-read
l <- list(coefficients = c(a = 1, b = 2))
tryCatch(coef(l, complete = stop("read")), error = function(e) cat(conditionMessage(e), "\n"))
coef(l, foo = stop("not read")); residuals(l, stop("not read")); fitted(l, stop("not read")); deviance(l, 1, stop("not read"))
#-- mp-complete-na
l <- list(coefficients = c(a = 1, b = 2))
f <- function(k) tryCatch(coef(l, complete = k), error = function(e) cat(conditionMessage(e), "\n"))
f(NA); f(NULL); f(logical(0)); f(c(TRUE, FALSE)); f("a"); f("F"); f(0); f(2); f(NaN); f(list(TRUE)); f(l)
#-- mp-complete-twice
l <- list(coefficients = c(a = 1, b = NA))
tryCatch(coef(l, c = FALSE, comp = TRUE), error = function(e) cat(conditionMessage(e), "\n"))
coef(l, foo = 1, FALSE); coef(FALSE, object = l); coef(l, TRUE, FALSE)
#-- mp-complete-kinds
f <- function(b) coef(list(coefficients = b), complete = FALSE)
f(NULL); f(c("a", NA)); f(c(NA, TRUE)); f(NaN); f(1:3); f(c(1i, NA)); f(c(a = NA)); f(numeric(0))
#-- mp-short-name
l <- list(coef = 1, resid = 2, dev = 4)
is.null(coef(l)); is.null(residuals(l)); is.null(deviance(l))
#-- mp-longer-name
l <- list(coefficients.x = 1, residuals.x = 2, fitted.values.x = 3, deviance.x = 4)
coef(l); residuals(l); fitted(l); deviance(l)
#-- mp-two-longer
l <- list(coefficients.x = 1, coefficients.y = 2, residuals.x = 1, residuals.y = 2, fitted.x = 1, fitted.y = 2)
is.null(coef(l)); is.null(residuals(l)); is.null(fitted(l))
#-- mp-same-name-twice
l <- list(coefficients = 1, coefficients = 2, residuals = 3, residuals = 4, fitted.values = 5, fitted.values = 6)
coef(l); residuals(l); fitted(l)
#-- mp-fitted-both
fitted(list(fitted.values = 1, fitted = 2)); fitted(list(fitted = 2, fitted.values = 1))
is.null(fitted(list(fitted.values = NULL, fitted = 5)))
#-- mp-fitted-short
fitted(list(fitted = 2)); fitted(list(fitted.x = 3)); fitted(list(fitted = 2, fitted.values.x = 1))
is.null(fitted(list(fitted = NULL, fitted.values.x = 5))); is.null(fitted(list(fitted.values.x = 1, fitted.x = 2)))
#-- mp-atomic
f <- function(g, x) tryCatch(g(x), error = function(e) cat(conditionMessage(e), "\n"))
f(coef, 1:3); f(residuals, c(a = 1)); f(fitted, "a"); f(deviance, TRUE); f(coef, factor("a")); f(resid, as.Date("2020-01-01"))
f(coef, matrix(1:4, 2)); f(fitted, sum); f(coef, NULL)
#-- mp-others
e <- new.env(); e$coefficients <- 5; e$residuals <- 6; e$fitted.values <- 7; e$deviance <- 8
coef(e); residuals(e); fitted(e); deviance(e)
d <- data.frame(coefficients = c(1, NA), residuals = 3:4)
coef(d); coef(d, complete = FALSE); residuals(d); is.null(fitted(d)); is.null(coef(list()))
#-- mp-missing
f <- function(g, ...) tryCatch(g(...), error = function(e) cat(conditionMessage(e), "\n"))
f(coef); f(fitted); f(residuals); f(deviance); f(coef, complete = FALSE); f(coef, x = 1); f(coef, object = 1, object = 2)
#-- mp-exclude
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
m <- lm(y ~ x, data = d, na.action = na.exclude)
m; residuals(m); fitted(m); deviance(m); coef(m); resid(summary(m)); m$residuals; class(m$na.action); length(resid(m))
residuals(m, type = "pearson"); cbind(d, r = round(resid(m), 3))
#-- mp-exclude-summary
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
summary(lm(y ~ x, data = d, na.action = "na.exclude"))
#-- mp-exclude-rows
d <- data.frame(x = c(NA, 2, 3, 4, 5, NA), y = c(2.1, 4, 6.2, 7.8, 10.1, 12.2), row.names = c("p", "q", "r", "s", "t", "u"))
residuals(lm(y ~ x, data = d, na.action = na.exclude)); residuals(lm(y ~ x, data = d))
#-- mp-exclude-none
m <- lm(mpg ~ wt, data = mtcars, na.action = na.exclude)
"na.action" %in% names(m); head(resid(m), 2)
#-- mp-omit-kept
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
m <- lm(y ~ x, data = d, na.action = na.omit)
m; residuals(m); fitted(m); deviance(m); class(m$na.action)
#-- mp-pad-unnamed
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
act <- lm(y ~ x, data = d, na.action = na.exclude)$na.action
residuals(list(residuals = c(1, 2, 3, 4), na.action = act)); fitted(list(fitted = c("a", "b", "c", "d"), na.action = act))
residuals(list(residuals = c(p = 1L, q = 2L, r = 3L), na.action.x = act)); is.null(residuals(list(na.action = act)))
residuals(list(residuals = numeric(3), na.action = "exclude"))
#-- mp-type
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
for (t in c("working", "response", "deviance", "pearson", "w", "resp", "d", "pe")) print(residuals(m, t))
resid(m, ty = "resp")
#-- mp-type-null
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
residuals(m, type = NULL)
#-- mp-type-all
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
residuals(m, c("working", "response", "deviance", "pearson", "partial"))
#-- mp-type-two
m <- lm(mpg ~ wt, data = mtcars)
f <- function(...) tryCatch(residuals(m, ...), error = function(e) cat(conditionMessage(e), "\n"))
f("p"); f("zz"); f(""); f(NA_character_); f(1); f(NA); f(c("response", "pearson")); f(character(0)); f(stop("read"))
f(t = "zz"); f(foo = 1, "zz"); f(ty = "resp", t = "resp")
#-- mp-type-others
s <- summary(lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8))))
residuals(s, type = "zz"); residuals(list(residuals = 1), type = "zz")
#-- mp-users-class
coef.mine <- function(object, ...) { cat("coef.mine", nargs(), "\n"); "C" }
residuals.mine <- function(object, ...) "R"; fitted.mine <- function(object, ...) "F"; deviance.mine <- function(object, ...) "D"
resid.mine <- function(object, ...) "no"; coefficients.mine <- function(object, ...) "no"; fitted.values.mine <- function(object, ...) "no"
o <- structure(list(coefficients = 1), class = "mine")
coef(o); coefficients(o); residuals(o); resid(o); fitted(o); fitted.values(o); deviance(o)
coef(o, stop("not read")); coef(complete = 3, object = o)
#-- mp-users-class-default
o <- structure(list(coefficients = c(a = 1, b = NA), residuals = 1:3, fitted.values = 4:6, deviance = 7), class = "mine")
coef(o); coef(o, complete = FALSE); residuals(o); fitted(o); deviance(o)
#-- mp-users-invisible
coef.v <- function(object, ...) invisible(3)
coef(structure(1, class = "v")); x <- coef(structure(1, class = "v")); x
#-- mp-users-next
coef.a <- function(object, k = 2, ...) { cat("a", k, "\n"); NextMethod() }
coef.b <- function(object, ...) { cat("b\n"); NextMethod() }
o <- structure(list(coefficients = c(u = 1, v = NA)), class = c("a", "b"))
coef(o); coef(o, k = 5); coef(o, complete = FALSE)
#-- mp-users-lm
m <- lm(mpg ~ wt, data = mtcars)
coef.lm <- function(object, ...) { cat("mine\n"); round(NextMethod(), 1) }
coef(m); coefficients(m); coef(summary(m))
#-- mp-users-default
m <- lm(mpg ~ wt, data = mtcars)
coef.default <- function(object, ...) "own"; residuals.default <- function(object, ...) "own"
coef(m); coef(1:3); head(residuals(m), 2); residuals(list())
#-- mp-users-implicit
coef.list <- function(object, ...) "list"; coef.numeric <- function(object, ...) "numeric"; coef.matrix <- function(object, ...) "matrix"
coef(list()); coef(1:2); coef(2.5); coef(matrix(1:4, 2)); coef(lm(mpg ~ wt, data = mtcars))
coef.function <- function(object, ...) "function"; coef(sum); is.null(coef(data.frame(x = 1)))
#-- mp-users-error
coef.mine <- function(object, ...) stop("no coefficients here")
tryCatch(coef(structure(list(), class = "mine")), error = function(e) cat(conditionMessage(e), "\n"))
#-- mp-users-local
m <- lm(mpg ~ wt, data = mtcars)
f <- function() { coef.lm <- function(object, ...) "local"; coef(m) }
f(); coef(m); coef.lm <- 5; coef(m)
#-- mp-own-generic
g <- function(object, ...) UseMethod("coef")
coef.mine <- function(object, ...) { cat("mine\n"); NextMethod() }
f <- function(x) tryCatch(g(x), error = function(e) cat(conditionMessage(e), "\n"))
o <- structure(list(coefficients = 1), class = "mine")
f(lm(mpg ~ wt, data = mtcars)); f(list(1)); f(o); coef(o)
#-- mp-own-name
m <- lm(mpg ~ wt, data = mtcars)
coef <- coef(m); coef; coef(m); resid <- 3; head(resid(m), 1)
coef <- function(x) "own"; coef(m); rm(coef); coef(m)
#-- mp-apply
d <- data.frame(x = c(1, 2, 3, 4, 5, 6), v = c(3, 1, 4, 1, 5, 9), y = c(2.1, 3.9, 6.2, 7.8, 10.1, 12.2))
m1 <- lm(y ~ x, data = d); m2 <- lm(y ~ v, data = d)
sapply(list(m1, m2), coef); sapply(list(a = m1, b = m2), deviance); lapply(list(m1, m2), coef, complete = FALSE)
sapply(list(m1, m2), "coef"); vapply(list(m1, m2), deviance, numeric(1)); Map(coef, list(m1))
sapply(list(y ~ x, y ~ v), function(f) coef(lm(f, data = d))); Reduce(`+`, lapply(list(m1, m1), coef))
#-- mp-do-call
d <- data.frame(x = c(1, 2, 3, 4), z = c(2, 4, 6, 8), y = c(2.1, 3.9, 6.2, 7.8))
m <- lm(y ~ x + z, data = d)
do.call(coef, list(m)); do.call("coef", list(object = m, complete = FALSE)); do.call(residuals, list(m, "pearson"))
f <- function(...) coef(...); f(m, complete = FALSE); m |> coef(); g <- function(m, k) { t <- k; residuals(m, type = t) }; g(m, "resp")
#-- mp-formula
f <- mpg ~ wt + hp
coef(lm(f, data = mtcars)); coef(lm(as.formula(paste("mpg ~", "qsec")), data = mtcars)); coef(lm(mpg ~ 1, data = mtcars)); coef(lm(mpg ~ 0 + wt, data = mtcars))
f <- function(k) { m <- lm(mpg ~ wt, data = mtcars); coef(m)[[k]] }; f(2)
#-- mp-uses
m <- lm(mpg ~ wt, data = mtcars)
coef(m)["wt"]; coef(m)[["wt"]]; coef(m)[2] * 2; round(coef(m), 2); names(coef(m)); unname(coef(m))
print(coef(m), digits = 3); str(coef(m)); data.frame(est = coef(m)); cbind(coef(m), coef(m)); names(which.max(resid(m)))
mean(resid(m)^2); sqrt(deviance(m) / m$df.residual); paste(names(coef(m)), round(coef(m), 3)); options(digits = 4); coef(summary(m))
#-- mp-changed-copy
m <- lm(mpg ~ wt, data = mtcars)
b <- list(coefficients = m$coefficients, residuals = m$residuals)
b$coefficients["wt"] <- 10; coef(b); is.null(deviance(b)); b$residuals <- NULL; is.null(residuals(b)); b$deviance <- 4; deviance(b)
#-- mp-deviance-na-refused
b <- lm(mpg ~ wt, data = mtcars)
b$residuals <- c(1, NA, 3, NaN); deviance(b); b$residuals <- NULL; deviance(b); b$residuals <- 1:3; deviance(b)
#-- mp-deviance-own-refused
b <- lm(mpg ~ wt, data = mtcars)
b$deviance <- 99; deviance(b)
#-- mp-weights-refused
b <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
b$weights <- c(1, 2, 0, 1); deviance(b); residuals(b, "response"); residuals(b, "pearson")
#-- mp-partial-refused
residuals(lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8))), type = "partial")
#-- mp-users-lm-next
residuals.lm <- function(object, ...) NextMethod()
head(residuals(lm(mpg ~ wt, data = mtcars)), 2)
#-- mp-inherits-refused
m <- lm(mpg ~ wt, data = mtcars); class(m) <- c("big", "lm")
residuals.big <- function(object, ...) 10 * NextMethod(); head(residuals(m), 2); deviance(m)
#-- mp-pad-beyond-refused
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
residuals(list(residuals = c(1, 2), na.action = lm(y ~ x, data = d, na.action = na.exclude)$na.action))
#-- mp-users-dollar-refused
`$.mine` <- function(x, name) "own"
coef(structure(list(coefficients = 1), class = "mine"))
#-- mp2-complete-null
f <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
f(coef(list(), complete = NA)); f(coef(list(), complete = stop("read"))); f(coef(NULL, complete = NA)); f(coef(list(), complete = FALSE))
#-- mp2-complete-order
f <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
f(coef(1:3, complete = stop("read"))); f(residuals(lm(mpg ~ wt, data = mtcars), type = stop("read")))
#-- mp2-exclude-odd-refused
f <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
ex <- function(a) structure(a, class = "exclude")
for (a in list("a", TRUE, integer(0), list(1))) { f(residuals(list(residuals = 1:3, na.action = ex(a)))); f(fitted(list(fitted = 1:3, na.action = ex(a)))) }
f(fitted(list(na.action = ex("a"))))
#-- mp2-deviance-odd-refused
f <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
b <- lm(mpg ~ wt, data = mtcars); r <- list("a", list(1), c(TRUE, FALSE), numeric(0), c(1, Inf), matrix(1:4, 2))
for (a in r) { b$residuals <- a; f(deviance(b)) }
#-- mp2-deviance-na-action-refused
f <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
b <- lm(mpg ~ wt, data = mtcars); b$residuals <- c(1, 2, 3)
b$na.action <- structure("a", class = "exclude"); f(deviance(b)); b$na.action <- structure(2L, class = "exclude"); f(deviance(b))
#-- mp2-deviance-digits-refused
b <- lm(mpg ~ wt, data = mtcars)
b$residuals <- c(-1.7963294925748463e0, -0.13493487155824785e0, -3.816174612129279e0, 5.8450560563120018e0, -6.7627998743524085e0); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(3.6244480666193839e100, -5.4902589097226961e100, -2.7121839165809938e100, -1.8033826359201903e100, 4.2590179630176515e100); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(-2.9636906052962564e-150, 1.9678146869143052e-150, -0.1667019685943569e-150, 0.50202290496988589e-150, -0.50896694641992934e-150, 0.81991598635349883e-150, 3.4418403241595095e-150, 0.22876475640165778e-150, -2.6549640615645043e-150); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(0.56318530387500243e5, 0.13314969911049943e5); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(2.1818316583889894e5); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(1.3190006143599438e0, 3.0015978548150706e0, -0.61566426119210804e0, -2.5317983642585826e0); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(2.4372479678056576e0, -1.1171778127428929e0, 2.7718874233146176e0, 6.4624342777317043e0, -0.017715319108605014e0, -0.76362742660085647e0, -1.4987416904688815e0, -2.5136389678954369e0); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(2.0213719520871516e0, 6.2677908517550236e0, -2.0691695586002354e0); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(-1.584015898032225e5, 0.22934612266774229e5, 1.1273692665294155e5, -4.1758325659212492e5, -0.74927463173174025e5, 2.6121049148671229e5); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(-1.9162034902003664e100, 0.77872777652895486e100, -1.6599905664852108e100, 2.0154808156422561e100, 0.016451159003091388e100, 0.63324810642357887e100); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(-8.2577407930038902e5); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(4.5869225353831382e-8, -6.4358699147925753e-8, 5.7293486456297487e-8, 1.3574439258326301e-8, -4.6846773207701773e-8, -1.8192472304207306e-8, 0.7883037418314448e-8); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(0.80394649638704108e5, 2.8639347895873284e5, 2.9589164872211495e5, 0.6405717256073491e5, 1.1754425239599724e5, -4.4609919180487045e5, -4.2441041003466866e5); cat(sprintf('%.17g', deviance(b)), '\n')
b$residuals <- c(-2.1294232470882748e5, 0.52425095714266423e5, -2.9299186006986875e5, -8.1153476872543688e5, 0.51875724923715982e5, 3.6488858384414478e5, 0.8916881598497941e5, 2.7814236702987643e5, 4.4345434392682579e5, 3.3806821664953652e5, -1.324086868963875e5, 3.1572796376418566e5); cat(sprintf('%.17g', deviance(b)), '\n')
#-- mp2-type-order
f <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m <- lm(mpg ~ wt, data = mtcars[1:4, ]); f(residuals(m, factor("working"))); f(residuals(m, c(a = "resp"))); f(residuals(m, c(NA, "w"))); f(residuals(m, c(a = "working", "response", "deviance", "pearson", "partial"))); f(residuals(m, rev(c("working", "response", "deviance", "pearson", "partial"))))
#-- mp2-string-omit
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
m <- lm(y ~ x, data = d, na.action = "na.omit"); length(resid(m)); class(m$na.action)
na.exclude <- function(object, ...) stop("mine"); length(resid(lm(y ~ x, data = d, na.action = "na.exclude")))
#-- mp2-own-generic-users-default
m <- lm(mpg ~ wt, data = mtcars)
deviance.default <- function(object, ...) "mine"; residuals.default <- function(object, ...) "mine"
g <- function(object, ...) UseMethod("deviance"); h <- function(object, ...) UseMethod("residuals")
g(m); h(m); g(1)
#-- mp-own-generic-names
m <- lm(mpg ~ wt, data = mtcars); o <- structure(list(residuals = 1), class = "mine")
f <- function(e) tryCatch(print(e), error = function(e) cat(conditionMessage(e), "\n"))
g <- function(object, ...) UseMethod("resid"); f(g(m)); f(g(list(residuals = 1)))
resid.mine <- function(object, ...) "resid.mine"; residuals.mine <- function(object, ...) "residuals.mine"; f(g(o)); f(resid(o))
resid.default <- function(object, ...) "own default"; f(g(m)); f(g(1)); f(length(resid(m)))
#-- mp-own-generic-next-default
deviance.default <- function(object, ...) "own default"
deviance.lm <- function(object, ...) { cat("own lm\n"); NextMethod() }
g <- function(object, ...) UseMethod("deviance"); m <- lm(mpg ~ wt, data = mtcars)
g(m); deviance(m); g(list(deviance = 2)); deviance(list(deviance = 2))
#-- mp-users-naresid
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
naresid.exclude <- function(omit, x, ...) 7; naresid.default <- function(omit, x, ...) 7; napredict.default <- function(omit, x, ...) 7
residuals(lm(y ~ x, data = d, na.action = na.exclude)); residuals(lm(y ~ x, data = d)); fitted(lm(y ~ x, data = d))
residuals.lm <- function(object, ...) 100; deviance(lm(y ~ x, data = d))
#-- mp-users-naresid-refused
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2))
naresid.omit <- function(omit, x, ...) 7
residuals(lm(y ~ x, data = d))
#-- mp-users-napredict-refused
napredict.NULL <- function(omit, x, ...) 7
fitted(lm(mpg ~ wt, data = mtcars))
#-- mp3-naresid-local
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2)); m <- lm(y ~ x, data = d); n7 <- function(omit, x, ...) 7
h <- function(m) { naresid.omit <- n7; length(resid(m)) }; h(m)
h <- function(m) { naresid.omit <- n7; g <- function() deviance(m); g() }; h(m)
h <- function(m, naresid.omit) length(resid(m)); h(m, n7)
h <- function(m) { napredict.omit <- n7; length(fitted(m)) }; h(m)
h <- function(m) { napredict.NULL <- n7; naresid.NULL <- n7; c(length(fitted(m)), length(resid(m))) }; h(lm(mpg ~ wt, data = mtcars))
local({ naresid.omit <- n7; length(resid(m)) })
#-- mp3-naresid-removed
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2)); m <- lm(y ~ x, data = d); n7 <- function(omit, x, ...) 7
naresid.omit <- n7; rm(naresid.omit); length(resid(m)); naresid.omit <- 5; length(resid(m))
#-- mp3-naresid-attached
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2)); m <- lm(y ~ x, data = d); n7 <- function(omit, x, ...) 7
attach(list(naresid.omit = n7), name = "own"); length(resid(m)); detach("own")
#-- mp3-naresid-global-refused
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2)); m <- lm(y ~ x, data = d); n7 <- function(omit, x, ...) 7
naresid.omit <- n7; h <- function(m) { naresid.omit <- 5; length(resid(m)) }; h(m)
#-- mp3-naresid-superassigned-refused
d <- data.frame(x = c(1, 2, 3, 4, NA, 6), y = c(2.1, NA, 6.2, 7.8, 10.1, 12.2)); m <- lm(y ~ x, data = d); n7 <- function(omit, x, ...) 7
h <- function() naresid.omit <<- n7; h(); length(resid(m))
#-- mp3-attached-method
o <- structure(list(coefficients = 1), class = "mine")
attach(list(coef.mine = function(object, ...) "attached"), name = "own"); coef(o); f <- function() coef(o); f(); detach("own")
#-- mp3-dollar-local
o <- structure(list(coefficients = 1, deviance = 4), class = "mine")
h <- function(o) { `$.mine` <- function(x, name) "own"; list(coef(o), deviance(o), o$coefficients) }; h(o)
#-- mp3-dollar-list
`$.list` <- function(x, name) "own"; coef(list(coefficients = 1))
#-- mp3-dollar-lm-refused
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
`$.lm` <- function(x, name) 100; coef(m)
#-- mp3-dollar-default-refused
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
`$.default` <- function(x, name) 100; coef(m)
#-- mp3-residuals-local-refused
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
class(m) <- c("big", "lm")
h <- function(m) { residuals.big <- function(object, ...) 100; deviance(m) }; h(m)
#-- mp3-residuals-global-refused
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
class(m) <- c("big", "lm")
residuals.big <- function(object, ...) 100; h <- function(m) deviance(m); h(m)
#-- mp3-next-lm
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
deviance.lm <- function(object, ...) { cat("own\n"); NextMethod() }; residuals.lm <- function(object, ...) 10 * NextMethod()
deviance(m); residuals(m); residuals(m, type = "zz")
deviance.lm <- function(object, ...) sum(residuals(object)^2); deviance(m)
#-- mp3-next-after-lm-refused
m <- lm(y ~ x, data = data.frame(x = c(1, 2, 3, 4), y = c(2.1, 3.9, 6.2, 7.8)))
z <- m; class(z) <- c("lm", "zz"); deviance.lm <- function(object, ...) NextMethod(); residuals.lm <- function(object, ...) NextMethod()
deviance(z); residuals(z, type = "zz"); deviance.zz <- function(object, ...) { cat("zz\n"); NextMethod() }; deviance(z)
class(z) <- c("a", "lm", "zz"); deviance(z); class(z) <- c("zz", "lm"); deviance(z)
rm(deviance.lm); deviance(z); class(z) <- c("lm", "zz"); deviance(z)
#-- mp3-next-changed
o <- structure(list(residuals = c(1, 2), deviance = 4), class = c("a", "b"))
deviance.a <- function(object, ...) { object <- lm(mpg ~ wt, data = mtcars); NextMethod() }; is.null(deviance(o))
residuals.a <- function(object, ...) { object <- list(residuals = 3); NextMethod() }; residuals(o, type = "zz")
#-- mp3-next-unclassed-refused
z <- lm(mpg ~ wt, data = mtcars); class(z) <- c("a", "lm")
deviance.a <- function(object, ...) { object <- list(residuals = c(1, 3), deviance = 5); NextMethod() }; deviance(z)
#-- mp4-inside-default
o <- structure(list(coefficients = 1, fitted.values = 2, residuals = 3, deviance = 4), class = "mine")
coef.default <- fitted.default <- residuals.default <- deviance.default <- function(object, ...) "own default"
for (f in c("coef", "fitted", "residuals", "deviance", "coefficients", "resid", "fitted.values")) { cat("#", f, "\n"); g <- get(f)
  print(sapply(list(o), g)); print(g(o)); print(do.call(g, list(o))); print(unlist(Map(g, list(o)))); print(mapply(g, list(o))); print(sapply(list(o), f)); print(sapply(list(o), function(z, ...) g(z))) }
#-- mp4-inside-lm
m <- lm(mpg ~ wt, data = mtcars); coef.default <- function(object, ...) 99; print(coef(m)); print(sapply(list(m, m), coef)); rm(coef.default)
residuals.lm <- deviance.lm <- coef.lm <- fitted.lm <- function(object, ...) "own lm"
for (f in c("coef", "fitted", "residuals", "deviance")) { cat("#", f, "\n"); g <- get(f); print(length(sapply(list(m), g))); print(g(m)); print(head(lapply(list(m), g)[[1]], 2)) }
#-- mp4-inside-next
o <- structure(list(coefficients = 1, fitted.values = 2, residuals = 3, deviance = 4), class = "mine")
coef.default <- fitted.default <- residuals.default <- deviance.default <- function(object, ...) "own default"
coef.mine <- fitted.mine <- residuals.mine <- deviance.mine <- function(object, ...) c("own mine", NextMethod())
for (f in c("coef", "fitted", "residuals", "deviance")) { cat("#", f, "\n"); g <- get(f); print(sapply(list(o), g)); print(g(o)); print(do.call(g, list(o))) }
#-- mp4-inside-local
o <- structure(list(coefficients = 1), class = "other")
h <- function() { coef.default <- function(object, ...) "local default"; print(coef(1)); coef.other <- function(object, ...) "local other"
  print(sapply(list(o), coef)); print(coef(o)) }; h()
#-- mp4-inside-callers
o <- structure(list(coefficients = 1, residuals = 3), class = "mine"); coef.default <- function(object, ...) 99
print(vapply(list(o), coef, 1)); print(rapply(list(1, 2), function(x) coef(o), how = "unlist")); print(Reduce(function(a, b) coef(b), list(o, o)))
print(length(Filter(function(z) coef(z) > 50, list(o)))); print(outer(1, 1, function(a, b) coef(o))); k <- coef; print(k(o)); print(sapply(list(a = o), k))
print(sapply(list(o), coef, complete = FALSE)); print(local(coef(o))); print(eval(quote(coef(o))))
#-- mp5-masked-action
d <- data.frame(x = 1:5, y = c(1, NA, 2, 6, 4)); e <- list(na.exclude = "na.omit", d = d)
print(with(e, length(resid(lm(y ~ x, d, na.action = na.exclude))))); print(with(e, class(lm(y ~ x, d, na.action = "na.exclude")$na.action)))
local({ na.omit <- "na.exclude"; print(class(lm(y ~ x, d, na.action = na.omit)$na.action)) }); print(class(lm(y ~ x, d, na.action = na.exclude)$na.action))
d$na.exclude <- 1; print(class(lm(y ~ x, d, na.action = na.exclude)$na.action))
#-- mp5-action-order
y <- c(1, NA, 3, 4); x <- 1:4; z <- lm(y ~ x, na.action = { y <- 1:4; "na.exclude" }); print(fitted(z)); print(y)
lm(y ~ zz, na.action = { cat("not read\n"); "na.omit" })
#-- mp5-action-length
y <- c(1, NA, 2); x <- 1:2; cat(tryCatch(lm(y ~ x, na.action = { cat("read\n"); "na.omit" }), error = conditionMessage), "\n")
#-- mp5-action-forwarded
d <- data.frame(x = 1:5, y = c(1, NA, 2, 6, 4)); f <- function(...) length(resid(lm(y ~ x, d, ...)))
print(c(f(), f(na.action = na.exclude), f(na.action = na.omit), f(na.action = "na.exclude"))); a <- na.exclude; print(f(na.action = a))
print(sapply(list(na.omit, na.exclude), function(a) length(resid(lm(y ~ x, d, na.action = a))))); print(lm(y ~ x, d, na.action = na.exclude)$call)
#-- mp5-rank-zero
d <- data.frame(x = 0, y = c(1, NA, 2, 6, 4)); z <- lm(y ~ x - 1, d, na.action = na.exclude); s <- summary(z)
print(c(length(resid(z)), length(resid(s)))); print(names(s)); print(is.null(rownames(s$coefficients))); print(s)
#-- mp5-no-object
m <- lm(mpg ~ wt, data = mtcars); coef.lm <- function(x, ...) length(x$residuals); print(coef(x = m)); print(coefficients(x = m))
fitted.lm <- function(m, ...) "own"; print(fitted.values(m = m)); coef.foo <- function(object, ...) c(missing(object), names(list(...)))
p <- structure(list(coefficients = 3), class = "foo"); print(coef(y = p, x = 2)); g <- function(...) coef(...); print(g(x = p)); cat(tryCatch(coef(complete = TRUE, x = p), error = conditionMessage), "\n")
residuals.numeric <- function(x, type, ...) c(x, type); print(resid(type = 4, x = 2)); coef.default <- function(x, ...) "mine"; print(coef(y = "a"))
#-- mp5-no-object-error
m <- lm(mpg ~ wt, data = mtcars); e <- function(x) cat(tryCatch(x, error = conditionMessage), "\n")
e(coef(x = m)); e(residuals(x = m)); e(deviance(x = m)); e(fitted(x = m)); e(coef()); e(resid(x = stop("read"))); coef.foo <- function(x, ...) NextMethod()
e(coef(x = structure(list(coefficients = 3), class = "foo")))
#-- mp5-default-no-type
m <- lm(mpg ~ wt, data = mtcars); print(length(resid(summary(m), t = 1, ty = 2))); print(residuals(list(residuals = 3), t = "x", type = stop("not read")))
residuals.foo <- function(object, ...) NextMethod(); print(residuals(structure(list(residuals = 3), class = "foo"), t = 1, ty = 2)); cat(tryCatch(resid(m, t = "working", ty = "working"), error = conditionMessage), "\n")
#-- mp5-environment-null
e <- new.env(); e$fitted.values <- NULL; e$fitted <- 42; print(fitted(e)); e$fitted.values <- 7; print(fitted(e))
p <- new.env(); assign("fitted.values", 5, p); f <- new.env(parent = p); f$fitted <- 6; print(fitted(f))
#-- mp5-exclude-function
x <- na.exclude(c(a = 1, b = NA, c = 3)); print(attributes(x)); print(length(x)); print(na.exclude(1:3)); d <- data.frame(x = c(1, NA, 3), y = c("a", "b", NA))
print(na.exclude(d)); print(attributes(na.exclude(d))); print(class(attr(na.exclude(airquality), "na.action"))); print(sapply(list(c(1, NA), 1:3), function(v) length(na.exclude(v))))
cat(tryCatch(na.exclude(), error = conditionMessage), "\n")
#-- mp5-exclude-own-refused
na.exclude.default <- function(object, ...) "mine"; print(na.exclude(data.frame(x = 1))); print(na.exclude(1))
#-- mp5-omit-own-refused
na.omit.numeric <- function(object, ...) "mine"; print(na.omit("a")); print(na.omit(1:2))
