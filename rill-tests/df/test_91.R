#-- subset-of-everyday-calls
aggregate(mpg ~ cyl, data = mtcars, FUN = mean, subset = am == 1)
aggregate(mpg ~ cyl, mtcars, mean, subset = am == 1 & hp > 100)
aggregate(cbind(mpg, hp) ~ cyl + am, data = mtcars, FUN = mean, subset = gear > 3)
aggregate(. ~ Species, data = iris, FUN = mean, subset = Sepal.Length > 6)
aggregate(breaks ~ wool + tension, data = warpbreaks, FUN = mean, subset = tension != "M")
aggregate(weight ~ feed, data = chickwts, FUN = length, subset = feed %in% c("casein", "soybean"))
#-- subset-with-missing-values
aggregate(Ozone ~ Month, airquality, mean, subset = Temp > 80)
aggregate(Temp ~ Month, airquality, length, subset = Ozone > 30)
aggregate(Temp ~ Month, airquality, length, subset = Ozone > 30, na.action = na.pass)
aggregate(Ozone ~ Month, airquality, mean, na.action = na.pass, subset = Day < 4)
aggregate(Ozone ~ Month, airquality, mean, na.rm = TRUE, na.action = na.pass, subset = Temp > 80)
#-- subset-by-an-index
p <- function(v) paste(v, collapse = " ")
aggregate(mpg ~ cyl, mtcars, p, subset = 1:10); aggregate(mpg ~ cyl, mtcars, p, subset = -(1:20)); aggregate(mpg ~ cyl, mtcars, p, subset = c(3, 1, 3, 2))
aggregate(mpg ~ cyl, mtcars, p, subset = c(1.9, 2.2, 0)); aggregate(mpg ~ cyl, mtcars, p, subset = c(1, NA, 50)); aggregate(mpg ~ cyl, mtcars, p, subset = c(TRUE, FALSE))
aggregate(mpg ~ cyl, mtcars, p, subset = c("Valiant", "Fiat 128", "no such car")); aggregate(mpg ~ cyl, mtcars, p, subset = rep(TRUE, 40)); aggregate(mpg ~ cyl, mtcars, p, subset = NULL)
aggregate(mpg ~ cyl, mtcars, p, subset = which(mpg > 25)); aggregate(mpg ~ cyl, mtcars, p, subset = mtcars["am"] == 1); aggregate(mpg ~ cyl, mtcars, p, subset = factor(c("u", "v")))
#-- subset-past-the-end-of-a-matrix
d <- data.frame(y = 1:4, x = c(2, 4, 6, 8), g = c("a", "b", "a", "b")); m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
m(aggregate(cbind(y, x) ~ g, d, sum, subset = c(1, 9))); m(aggregate(. ~ g, d, sum, subset = c(1, 9))); m(aggregate(cbind(y, x) ~ g, d, sum, subset = c(-1, 9)))
m(aggregate(cbind(y, x) ~ g, d, sum, subset = c(TRUE, TRUE, TRUE, TRUE, FALSE))); m(aggregate(cbind(y, x) ~ g, d, sum, subset = -9)); m(aggregate(cbind(y, x) ~ g, d, sum, subset = c(TRUE, NA, TRUE)))
m(aggregate(cbind(y, x) ~ g, d, sum, subset = c("1", "zz"))); m(aggregate(cbind(y, x) ~ g, d, sum, subset = c(1, NA, 2)))
#-- subset-in-a-function
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b"), h = c("p", "p", "q", "q"))
f <- function(d, lim) aggregate(y ~ g, data = d, FUN = sum, subset = y > lim); f(d, 1); f(d, 2)
lapply(c("p", "q"), function(k) aggregate(y ~ g, d, sum, subset = h == k))
o <- function(d, big) { ok <- function(v) v > big; w <- d$y * 10; aggregate(w ~ g, d, sum, subset = ok(y)) }; o(d, 2)
u <- function(d, ...) aggregate(y ~ g, d, sum, ...); u(d, subset = c(TRUE, FALSE, TRUE, TRUE))
do.call(aggregate, list(y ~ g, data = d, FUN = sum, subset = d$y > 1)); d |> aggregate(y ~ g, data = _, FUN = sum, subset = h == "p")
#-- subset-in-the-caller-not-found
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); f <- function(d, cond) aggregate(y ~ g, d, sum, subset = cond)
tryCatch(f(d, y > 1), error = function(e) cat(conditionMessage(e), "\n")); y <- 4:1; f(d, y > 1)
#-- subset-of-a-formula-from-elsewhere-refused
F <- y ~ g; d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); s <- c(TRUE, TRUE, FALSE, FALSE)
f <- function(d) { s <- c(FALSE, FALSE, TRUE, TRUE); aggregate(F, d, sum, subset = s) }; f(d)
#-- subset-of-a-formula-from-elsewhere-by-columns
f <- function(F, d) aggregate(F, d, sum, subset = y > 1 & g != "a"); f(y ~ g, data.frame(y = 1:4, g = c("a", "b", "a", "b")))
#-- subset-without-data
y <- 5:8; g <- c("a", "b", "a", "b"); aggregate(y ~ g, FUN = sum, subset = y > 5); aggregate(y ~ g, FUN = sum, subset = -1)
#-- subset-without-data-by-strings
y <- 5:8; g <- c("a", "b", "a", "b"); aggregate(y ~ g, FUN = sum, subset = "a")
#-- subset-by-a-part-of-a-row-name-refused
aggregate(mpg ~ cyl, mtcars, mean, subset = "Fiat 12")
#-- subset-by-a-matrix-refused
aggregate(mpg ~ cyl, mtcars, mean, subset = matrix(1:4, 2))
#-- subset-errors
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
m(aggregate(y ~ g, d, sum, subset = y > 9)); m(aggregate(y ~ g, d, sum, subset = FALSE)); m(aggregate(y ~ g, d, sum, subset = "y > 1")); m(aggregate(y ~ g, d, sum, subset = nosuch > 1))
m(aggregate(y ~ g, d, sum, subset = list(1))); m(aggregate(y ~ g, d, sum, subset = 1i)); m(aggregate(y ~ g, d, sum, subset = c(-1, 2))); m(aggregate(nosuch1 ~ g, d, sum, subset = nosuch2))
#-- subset-no-rows
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); aggregate(y ~ g, d, sum, subset = y > 9)
#-- subset-of-a-column-not-there
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); aggregate(y ~ g, d, sum, subset = nosuch > 1)
#-- subset-of-the-wrong-type
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); aggregate(y ~ g, d, sum, subset = list(1))
#-- subset-of-both-signs
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); aggregate(y ~ g, d, sum, subset = c(-1, 2))
#-- subset-is-evaluated-once
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); z <- 1:3
aggregate(y ~ g, d, sum, subset = { cat("once\n"); y > 1 }); tryCatch(aggregate(z ~ g, d, sum, subset = { cat("before the lengths\n"); TRUE }), error = function(e) cat(conditionMessage(e), "\n"))
#-- subset-and-factor-levels
d <- data.frame(y = 1:4, f = factor(c("a", "b", "a", "b"), levels = c("b", "a", "z"))); r <- aggregate(y ~ f, d, sum, subset = f != "b"); r; str(r)
#-- subset-with-other-options
d <- data.frame(y = 1:6, g = c("a", "b"), h = c("p", "p", "q")); aggregate(y ~ g, d, range, subset = y > 1); aggregate(y ~ g, d, sum, subset = y > 1, simplify = FALSE); aggregate(log(y) ~ g + h, d, sum, subset = y %in% 2:5); aggregate(y ~ g, d, function(v) c(n = length(v), s = sum(v)), subset = y > 1)
#-- subset-given-to-the-other-methods
aggregate(mtcars$mpg, by = list(c = mtcars$cyl), FUN = mean, subset = mtcars$am == 1)
#-- subset-strings-and-variables-from-elsewhere
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(z = 1:3); y <- 1:2; g <- 1:2; m(aggregate(y ~ g, d, sum, subset = c("1", "3"))); m(aggregate(cbind(y, w = y) ~ g, d, sum, subset = c("1", "3"))); m(aggregate(cbind(y, w = y) ~ g, d, sum, subset = c("1", "zz")))
y <- 1:4; g <- c(1, 1, 2, 2); aggregate(y ~ g, d, sum, subset = c("1", "4")); rownames(d) <- c("a", "b", "c"); aggregate(y ~ g, d, sum, subset = c("a", "4")); y <- c(u = 1, v = 2, w = 3); g <- c(1, 1, 2); aggregate(y ~ g, d, sum, subset = c("a", "c", "u"))
d <- data.frame(y = 1:4, g = 1)[c(2, 4, 1), ]; aggregate(y ~ g, d, sum, subset = c("1", "4", "3", NA))
#-- subset-strings-without-data
y <- c(a = 1, b = 2, c = 3); g <- c(1, 1, 2); aggregate(y ~ g, FUN = sum, subset = c("a", "c", "c")); aggregate(cbind(q = 1:3, y) ~ g, FUN = sum, subset = c("b", "zz")); y <- 1:3; names(g) <- c("a", "b", "c"); aggregate(y ~ g, FUN = sum, subset = c("a", "3", "03"))
#-- subset-before-na-action
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(y = c(1, NA, 3), g = c(1, 1, 2)); i <- 1; aggregate(y ~ g, d, sum, subset = i, na.action = { i <- 3; NULL }); m(aggregate(y ~ g, d, sum, subset = stop("subset"), na.action = stop("na.action"))); m(aggregate(nosuch ~ g, d, sum, subset = stop("subset"), na.action = stop("na.action"))); m(aggregate(y ~ g, d, sum, subset = list(1), na.action = stop("na.action"))); z <- 1:2; m(aggregate(z ~ g, d, sum, subset = list(1))); m(aggregate(y ~ g, d, sum, subset = sum)); k <- na.omit; aggregate(y ~ g, d, sum, na.action = k)
#-- names-of-the-response-for-fun
y <- c(a = 1, b = NA, c = 3, d = 2); g <- c(1, 1, 1, 2); k <- c(p = 3L, q = 1L, r = 2L, s = 7L); h <- c(1, 1, 2, 2); aggregate(y ~ g, FUN = names); aggregate(k ~ h, FUN = identity); aggregate(k ~ h, FUN = sort); aggregate(k ~ h, FUN = rev, subset = c("s", "p", "r", "q")); aggregate(k ~ h, FUN = cumsum); aggregate(k ~ h, FUN = range); aggregate(k ~ h, FUN = which.max); aggregate(k ~ h, FUN = is.na); aggregate(k ~ h, FUN = sum); aggregate(k ~ h, FUN = names, subset = c(1, 1, 3, 3))
s <- c(u = "x", v = "yy"); w <- c(1, 1); l <- c(i = TRUE, j = FALSE); aggregate(s ~ w, FUN = nchar); aggregate(s ~ w, FUN = toupper); aggregate(l ~ w, FUN = c); str(aggregate(k ~ h, FUN = identity)); f <- function(...) aggregate(k ~ h, FUN = paste, ...); f(sep = "z")
#-- names-of-the-response-dropped
y <- c(a = 1, b = 2, c = 3); g <- c(1, 1, 2); aggregate(cbind(y, g) ~ g, FUN = names); aggregate(cbind(y, z = y) ~ g, FUN = function(v) is.null(names(v))); aggregate(y, list(g), names); d <- data.frame(g = g); d$y <- y; aggregate(y ~ g, d, names); aggregate(d["y"], d["g"], identity)
#-- subset-with-the-formula-anywhere
f <- function() { y <- 1:4; g <- c(1, 1, 2, 2); s <- y > 1; print(aggregate(FUN = sum, x = y ~ g, subset = s)); print(aggregate((y ~ g), FUN = sum, subset = s)); print(aggregate(subset = s, ((cbind(y, z = y) ~ g)), FUN = sum)); aggregate(data.frame(a = 1:4), by = y ~ g, sum) }; f()
#-- by-a-formula-and-a-subset
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(y = 1:3, g = 1); m(aggregate(d, by = y ~ g, sum, subset = y > 1)); m(aggregate(d, by = y ~ g, sum, na.rm = TRUE, na.action = na.omit, subset = 1:2)); m(aggregate(d, by = y ~ g, sum, subset = NULL)); m(aggregate(d, by = nosuch ~ g, sum, subset = y > 1)); aggregate(d, by = y ~ g, sum, subset = 2); aggregate(d, y ~ g, sum, na.rm = TRUE, subset = "2")
f <- function(...) aggregate(d, y ~ g, sum, ...); f(subset = 2:3); f(subset = -1); m(f(subset = y > 1)); f <- function(s) aggregate(d, y ~ g, sum, subset = s); m(f(2:3))
#-- by-a-formula-and-a-subset-uncaught
aggregate(data.frame(y = 1:3, g = 1), by = y ~ g, sum, subset = y > 1)
#-- subset-of-large-numbers
m <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(y = 1:3, g = c(1, 1, 2)); s <- function(i) m(aggregate(y ~ g, d, sum, subset = i)); s(c(1, 2147483648)); s(1e10); s(-1e10); s(c(-1, -1e10)); s(c(-1, -Inf)); s(c(-1e10, 2)); s(c(-Inf, 2)); s(c(1, NaN, Inf, 2)); s(c(-3e9, 0)); s(2147483647)
#-- subset-of-large-numbers-and-several-variables-refused
aggregate(cbind(y, z = y) ~ g, data.frame(y = 1:3, g = c(1, 1, 2)), sum, subset = c(1, 3e9))
#-- subset-by-a-part-of-a-response-name-refused
y <- c(alpha = 1, beta = 2); aggregate(y ~ c(1, 1), FUN = sum, subset = "alp")
