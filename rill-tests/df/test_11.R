# aggregate() (R 4.5.3): the formula, data frame and vector forms; the groups' order (the first grouping vector
# varying fastest), their values and types; FUN by name or string, with extra arguments; NA handling; R's errors.
#-- agg-formula
df <- data.frame(g = c("b", "a", "b", NA, "a"), h = factor(c("x", "y", "x", "x", "y"), levels = c("y", "x", "z")),
                 v = c(1, 5, 3, 2, NA), w = 1:5)
aggregate(v ~ g, data = df, FUN = mean)
aggregate(v ~ g + h, data = df, FUN = sum)
aggregate(w ~ h, data = df, FUN = sum)
str(aggregate(v ~ h, data = df, FUN = sum))
#-- agg-formula-cbind-dot
df <- data.frame(g = c("b", "a", "b", NA, "a"), v = c(1, 5, 3, 2, NA), w = 1:5)
aggregate(cbind(v, w) ~ g, data = df, FUN = sum)
aggregate(cbind(w, v) ~ g, data = df, FUN = sum)
aggregate(. ~ g, data = df, FUN = sum)
aggregate(w ~ ., data = df, FUN = max)
#-- agg-mtcars
aggregate(mpg ~ cyl, data = mtcars, FUN = mean)
aggregate(mpg ~ cyl + am, data = mtcars, FUN = length)
aggregate(cbind(mpg, hp) ~ gear, data = mtcars, FUN = median)
aggregate(. ~ cyl, data = mtcars[, c("mpg", "cyl", "wt")], FUN = mean)
#-- agg-mtcars-by
aggregate(mtcars$mpg, by = list(cyl = mtcars$cyl), FUN = mean)
aggregate(mtcars[, c("mpg", "hp")], by = list(mtcars$cyl, mtcars$am), FUN = max)
aggregate(mtcars["wt"], mtcars[c("vs", "am")], mean)
#-- agg-by-forms
df <- data.frame(g = c("b", "a", "b", NA, "a"), v = c(1, 5, 3, 2, NA), w = 1:5)
aggregate(df$v, by = list(df$g), FUN = sum)
aggregate(df$v, by = list(grp = df$g), FUN = sum, na.rm = TRUE)
aggregate(df[, c("v", "w")], by = list(df$g), FUN = "max")
aggregate(x = df$w, FUN = sum, by = list(df$g))
aggregate(df$v, list(df$g, h = c(1, 1, 2, 2, 2), 3:7), FUN = sum)
aggregate(df["w"], df["g"], FUN = sum)
#-- agg-key-types
v <- 1:5
str(aggregate(v, by = list(k = c(0.1 + 0.2, 0.3, 1, NaN, 2L)), FUN = sum))
str(aggregate(v, by = list(k = c(TRUE, NA, FALSE, TRUE, FALSE)), FUN = sum))
str(aggregate(v, by = list(k = c(3L, 1L, 3L, 2L, NA)), FUN = sum))
str(aggregate(v, by = list(k = c("b", "B", "a", "A", "b")), FUN = sum))
aggregate(v, by = list(f = factor(c("u", "v", "u", "v", "u")), g = c(2, 2, 1, 1, 1)), FUN = sum)
aggregate(v, list(factor(c("x", NA, "y", "x", "y"), levels = c("y", "x", "z"))), FUN = sum)
#-- agg-first-value
r <- aggregate(c(1, 2, 3), by = list(a = c(0.1 + 0.2, 0.3, 0.3), b = c(1, 2, 2)), FUN = sum)
sprintf("%.17g", r$a)
r <- aggregate(c(1, 2, 3), by = list(a = c(0.3, 0.1 + 0.2, 0.3), b = c(1, 2, 2)), FUN = sum)
sprintf("%.17g", r$a)
#-- agg-result-types
g <- c(1, 1, 2, 2, 2)
str(aggregate(c(1L, 3L, 5L, 7L, 9L), list(g), FUN = median))
str(aggregate(c(1L, NA, 3L, 4L, 5L), list(g), FUN = sum))
str(aggregate(c("p", "q", "r", "s", "t"), list(g), FUN = paste, collapse = "+"))
str(aggregate(c(2, 5, 1, 4, 3), list(g), FUN = max, 4.5))
aggregate(factor(c("x", "y", "y", "x", "x")), list(g), FUN = length)
aggregate(c(a = 1, b = 2, c = 3, d = 4, e = 5), list(g), FUN = sum)
#-- agg-na-action
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, NA, 3, 4))
aggregate(v ~ g, data = df, FUN = mean)
aggregate(v ~ g, data = df, FUN = mean, na.action = na.pass)
aggregate(v ~ g, data = df, FUN = mean, na.action = "na.omit")
aggregate(v ~ g, data = df, FUN = mean, na.action = na.pass, na.rm = TRUE)
#-- agg-formula-globals
x <- c(1, 2, 3)
g <- c("a", "b", "a")
aggregate(x ~ g, FUN = sum)
aggregate(log(x) ~ toupper(g), FUN = sum)
#-- agg-formula-operators
df <- data.frame(g = c("b", "a", "b", "a"), h = c(1, 1, 2, 2), v = c(1, 2, 3, 4))
aggregate(v ~ g:h, df, sum)
aggregate(v ~ g * h, df, sum)
aggregate(v ~ g + g, df, sum)
aggregate(v + h ~ g, df, sum)
#-- agg-assign
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
r <- aggregate(v ~ g, data = df, FUN = sum)
r$v
nrow(r)
names(r)
r[2, ]
#-- agg-warnings
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$g, list(df$g), FUN = mean)
#-- agg-error-by-list
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, by = df$g, FUN = sum)
#-- agg-error-by-list-df
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df, by = df$g, FUN = sum)
#-- agg-error-length
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, by = list(1:3), FUN = sum)
#-- agg-error-fun-missing
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, by = list(df$g))
#-- agg-error-fun-missing-df
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df["v"], list(df$g))
#-- agg-error-fun-missing-formula
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(v ~ g, data = df)
#-- agg-error-by-missing
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, FUN = sum)
#-- agg-error-fun-string
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, by = list(df$g), FUN = "nosuch")
#-- agg-error-fun-string-df
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df["v"], list(df$g), FUN = "nosuch")
#-- agg-error-fun-symbol
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, by = list(df$g), FUN = nosuch)
#-- agg-error-fun-number
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$v, list(df$g), FUN = 3)
#-- agg-error-in-fun
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df$g, list(df$g), FUN = sum)
#-- agg-error-in-fun-df
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df, list(df$g), FUN = sum)
#-- agg-error-in-fun-formula
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(g ~ v, df, sum)
#-- agg-error-in-method
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(df["v"], list(df$g), FUN = quantile, probs = 2)
#-- agg-error-in-method-formula
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(v ~ g, df, FUN = quantile, probs = 2)
#-- agg-error-one-sided
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(~ g, df, length)
#-- agg-error-variable
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(v ~ nosuch, data = df, FUN = sum)
#-- agg-error-variable-lengths
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
x <- 1:3
aggregate(v ~ x, df, sum)
#-- agg-error-no-rows
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 4))
aggregate(v ~ g, df[0, ], sum)
#-- agg-error-no-rows-na
df <- data.frame(g = c("b", "a"), v = c(NA, NA))
aggregate(v ~ g, df, sum)
#-- agg-error-no-rows-df
aggregate(numeric(0), list(character(0)), sum)
#-- agg-response-repeated
d <- data.frame(y = 1:4, g = c(1, 1, 2, 2), w = c(5, 6, 7, 8))
aggregate(y ~ y + g, d, sum)
aggregate(y ~ g - y, d, sum)
aggregate(y ~ y:g, d, sum)
aggregate(log(y) ~ g + log(y), d, sum)
aggregate(cbind(y, w) ~ y + g, d, sum)
#-- agg-response-matrix
d <- data.frame(a = c(2, 10), b = c("b", "a"), f = factor(c("q", "p")), i = c(1L, 2L), g = c(1, 1))
aggregate(cbind(a, b) ~ g, d, min)
str(aggregate(. ~ g, d[c("a", "b", "g")], min))
str(aggregate(. ~ g, d[c("a", "f", "g")], max))
str(aggregate(cbind(a, i) ~ g, d, sum))
str(aggregate(cbind(i, i) ~ g, d, sum))
aggregate(cbind(f, b) ~ g, d, paste, collapse = "+")
aggregate(f ~ g, d, paste, collapse = "+")
#-- agg-response-names
d <- data.frame(y = 1:4, g = c(1, 1, 2, 2), w = c(5, 6, 7, 8))
aggregate(cbind(y, 2 * y, log(w), w) ~ g, d, sum)
aggregate(cbind(a = y, w) ~ g, d, sum)
#-- agg-visible
aggregate(1:2, list(g = 1:2), print)
#-- agg-factor-length
aggregate(factor(c("a", "b", "a", "b")), list(c(1, 1, 2, 2)), length)
aggregate(factor(c("a", "b", "a", "b")), list(c(1, 1, 2, 2)), paste, collapse = "")
#-- agg-no-columns
d <- data.frame(x = 1:4)
d$x <- NULL
aggregate(d, list(c(1, 1, 2, 2)), sum)
#-- agg-error-data
aggregate(y ~ g, data = nosuch, FUN = sum)
#-- agg-long-strings
s <- paste(rep("x", 4096), collapse = "")
r <- aggregate(rep(s, 20), list(rep(1:10, each = 2)), paste, collapse = "")
c(nrow(r), nchar(r$x)[1], sum(nchar(r$x)))
#-- agg-factor-mean
aggregate(factor(c("a", "b", "a", "b")), list(c(1, 1, 2, 2)), mean)
#-- agg-fun-alias
g <- sum
aggregate(c(1, 2, 3), list(c(1, 1, 2)), g)
#-- agg-fun-string-binding
mean <- sum
aggregate(data.frame(y = 1:2), list(g = c(1, 1)), FUN = "mean")
aggregate(1:2, list(g = c(1, 1)), FUN = "mean")
aggregate(y ~ g, data.frame(y = 1:2, g = c(1, 1)), FUN = "mean")
#-- agg-fun-string-closure-scope
f <- function(mean) aggregate(data.frame(y = 1:2), list(g = c(1, 1)), "mean")
f(sum)
h <- function() { mean <- 3; aggregate(data.frame(y = 1:2), list(g = c(1, 1)), "mean") }
mean <- sum
h()
#-- agg-fun-string-r-function-methods
mean <- function(z) 99
aggregate(1:2, list(g = c(1, 1)), FUN = "mean")
aggregate(y ~ g, data.frame(y = 1:2, g = c(1, 1)), FUN = "mean")
#-- agg-fun-symbol-masked
mean <- 3
aggregate(data.frame(y = 1:2), list(g = c(1, 1)), FUN = mean)
aggregate(1:2, list(g = c(1, 1)), FUN = mean)
#-- agg-fun-symbol-masked-formula
mean <- 3
aggregate(y ~ g, data.frame(y = 1:2, g = c(1, 1)), FUN = mean)
#-- agg-fun-string-global-alias
h <- sum
aggregate(1:2, list(g = c(1, 1)), FUN = "h")
aggregate(y ~ g, data.frame(y = 1:2, g = c(1, 1)), FUN = "h")
aggregate(data.frame(y = 1:2), list(g = c(1, 1)), FUN = "h")
#-- agg-fun-symbol-resolved-once
h <- sum
f <- function() { h <- 3; sum <- mean; aggregate(data.frame(y = 1:2), list(g = c(1, 1)), h) }
f()
#-- agg-fun-namespace-lookup
mean <- sum
sum <- max
f <- function(mean) aggregate(data.frame(y = 1:2), list(g = c(1, 1)), FUN = mean)
f(3)
#-- agg-formula-nonsyntactic-names
d <- data.frame(`value total` = c(1, 2, 3), `group code` = c("a", "a", "b"), check.names = FALSE)
names(aggregate(`value total` ~ `group code`, d, sum))
aggregate(`value total` ~ `group code`, d, sum)
#-- agg-fun-namespace-user-first
nclass.Sturges <- sum
aggregate(c(1, 2, 3), list(g = c(1, 1, 1)), FUN = "nclass.Sturges")
#-- agg-fun-namespace-default-path
mean <- sum
`-` <- sum
`!` <- sum
aggregate(c(1, 2, 3), list(g = c(1, 1, 2)), FUN = "mean")
aggregate(1:2, list(g = 1:2), FUN = "-")
aggregate(y ~ g, data.frame(y = 1:2, g = 1:2), FUN = "-")
aggregate(c(TRUE, FALSE), list(g = 1:2), FUN = "!")
aggregate(y ~ g, data.frame(y = c(TRUE, FALSE), g = 1:2), FUN = "!")
#-- agg-formula-term-vs-column
d <- data.frame(y = 1:2, g = c(1, 1), `log(g)` = 1:2, check.names = FALSE)
aggregate(y ~ log(g) + `log(g)`, d, sum)
aggregate(y ~ `log(g)` + log(g), d, sum)
aggregate(y ~ g + g, d, sum)
aggregate(cbind(g = y) ~ g, d, sum)
aggregate(log(g) ~ `log(g)`, d, sum)
#-- agg-formula-terms-alike-printed
d <- data.frame(y = 1:2, g = c(1, 0), `g > 1` = c(0, 0), check.names = FALSE)
aggregate(y ~ (g > 1) + `g > 1` + (g > 0.9999999999999999), d, sum)
aggregate(y ~ (g > 1) + (g > 1), d, sum)
aggregate(y ~ log(g + 2) + log(g + 2.0), d, sum)
aggregate(y ~ g + (g), d, sum)
aggregate(y ~ log(g + 2, base = 2) + log(g + 2, 2), d, sum)
#-- agg-formula-term-constants
d <- data.frame(y = 1:2, g = c(1, 2))
names(aggregate(y ~ log(g + 1L) + log(g + 1), d, sum))
names(aggregate(y ~ log(g + 1) + log(g + 1.0), d, sum))
names(aggregate(y ~ log(g + 1e0) + log(g + 1), d, sum))
names(aggregate(y ~ log(g + 0) + log(g - 0), d, sum))
names(aggregate(y ~ log(g + 0) + log(g + -0), d, sum))
names(aggregate(y ~ log(g + 2L) + log(g + 2.0), d, sum))
names(aggregate(y ~ is.na(g + NaN) + is.na(g + NA_real_), d, sum))
names(aggregate(y ~ is.na(g + NaN) + is.na(g + NaN), d, sum))
names(aggregate(y ~ is.na(g + NA) + is.na(g + NA_real_), d, sum))
names(aggregate(y ~ is.na(g + NA) + is.na(g + NA), d, sum))
names(aggregate(y ~ is.na(g + NA) + is.na(g + NA_integer_), d, sum))
names(aggregate(y ~ is.na(g + NA_integer_) + is.na(g + NA_real_), d, sum))
names(aggregate(y ~ is.na(paste(g, NA_character_)) + is.na(paste(g, NA)), d, sum))
names(aggregate(y ~ log(g + TRUE) + log(g + 1), d, sum))
names(aggregate(y ~ log(g + TRUE) + log(g + 1L), d, sum))
names(aggregate(y ~ paste(g, 'a') + paste(g, "a"), d, sum))
names(aggregate(y ~ paste(g, "NA") + paste(g, NA), d, sum))
names(aggregate(y ~ paste(g, "1") + paste(g, 1), d, sum))
names(aggregate(y ~ log(g + Inf) + log(g + 1/0), d, sum))
names(aggregate(y ~ log(g + Inf) + log(g + Inf), d, sum))
names(aggregate(y ~ (g > 1L) + (g > 1), d, sum))
aggregate(y ~ log(g + 2L) + log(g + 2.0), d, sum)
aggregate(y ~ is.na(g + NaN) + is.na(g + NA_real_), d, sum)
names(aggregate(y ~ is.na(g + NA_real_) + is.na(g + NA_real_), d, sum))
names(aggregate(y ~ is.na(g + NA_integer_) + is.na(g + NA_integer_), d, sum))
names(aggregate(y ~ is.na(paste(g, NA_character_)) + is.na(paste(g, NA_character_)), d, sum))
names(aggregate(y ~ log(g + TRUE) + log(g + TRUE), d, sum))
names(aggregate(y ~ (g > FALSE) + (g > 0), d, sum))
names(aggregate(y ~ (g == 1) + (g == 1L), d, sum))
names(aggregate(y ~ is.na(paste(g, NA_character_)) + is.na(paste(g, "NA")), d, sum))
#-- agg-formula-term-functions-deep
d <- data.frame(y = 1:2, g = 1:2)
aggregate(y ~ (if (TRUE) g else function(x) x) + (if (TRUE) g else function(x) x), d, sum)
names(aggregate(y ~ (if (TRUE) g else function(x) x) + (if (TRUE) g else function(y) y), d, sum))
names(aggregate(y ~ (if (TRUE) g else function(x = 1) x) + (if (TRUE) g else function(x = 2) x), d, sum))
names(aggregate(y ~ (if (TRUE) g else function(x = 1) x) + (if (TRUE) g else function(x = 1L) x), d, sum))
names(aggregate(y ~ (if (TRUE) g else function(x, y) x) + (if (TRUE) g else function(x) x), d, sum))
aggregate(y ~ (if (TRUE) g else (0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0 + 0)), d, sum)$y
#-- aggregate-data-frame-by-formula
df <- data.frame(len = c(1, 2, 3, 4), supp = c("a", "a", "b", "b"))
print(aggregate(df, len ~ ., FUN = mean)); print(aggregate(df, len ~ supp, mean)); print(aggregate(df, by = len ~ supp, FUN = mean))
print(aggregate(x = df, len ~ supp, FUN = mean)); print(df |> aggregate(len ~ supp, FUN = mean))
#-- aggregate-by-formula-fun-matched-first
d <- data.frame(y = 1:2, g = c("a", "a"))
print(tryCatch(aggregate(d, missing_y ~ g, FUN = 1), error = conditionMessage))
print(tryCatch(aggregate(d, {cat("term\n"); y} ~ g, FUN = 1), error = conditionMessage))
mean <- 3; print(aggregate(d, y ~ g, FUN = mean))
#-- aggregate-by-formula-fun-missing-first
d <- data.frame(y = 1:2, g = c("a", "a"))
tryCatch(aggregate(d, {cat("term\n"); y} ~ g), error = function(e) cat(conditionMessage(e), "\n"))
aggregate(d, {cat("term\n"); y} ~ g)
#-- aggregate-fun-lookup-fails-catchable
d <- data.frame(y = 1:2, g = c("a", "a")); fun <- 3
print(tryCatch(aggregate(d, y ~ g, FUN = fun), error = conditionMessage)); cat("after\n")
print(tryCatch(aggregate(data.frame(y = 1:2), by = list(c(1, 1)), FUN = fun), error = conditionMessage))
aggregate(d, {cat("term\n"); y} ~ g, FUN = fun)
