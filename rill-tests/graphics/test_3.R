# Base graphics breadth, R-80 family 6 (design/rill.md A5): hist(), barplot() and boxplot(), as Rscript runs them
# (R 4.5.3). They draw on the device and print nothing; their values are R's: hist()'s "histogram" list (invisible
# when it plots, visible with plot = FALSE), barplot()'s bar midpoints and boxplot()'s statistics. Each case runs in a
# fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- hist-plots-silently
hist(c(1, 2, 2, 3, 3, 3, 7))
#-- hist-sturges-values
h <- hist(c(1, 2, 2, 3, 3, 3, 7))
print(h$breaks)
print(h$counts)
print(h$density)
print(h$mids)
print(h$xname)
print(class(h))
print(names(h))
#-- hist-plot-false-prints
hist(c(1, 2, 2, 3), plot = FALSE)
#-- hist-breaks-number
print(hist(c(1, 2, 2, 3, 3, 3, 7), breaks = 3, plot = FALSE)$breaks)
#-- hist-breaks-vector
h <- hist(c(1, 2, 2, 3, 3, 3, 7), breaks = c(0, 2, 4, 8), plot = FALSE)
print(h$counts)
print(h$density)
print(h$equidist)
#-- hist-boundary-in-left-cell
print(hist(c(0, 1, 2, 3, 4), breaks = c(0, 2, 4), plot = FALSE)$counts)
#-- hist-of-name-and-labels
x <- c(5.1, 4.9, 4.7, 4.6, 5, 5.4, 4.6, 5, 4.4, 4.9)
h <- hist(x, main = "Widths", xlab = "cm", col = "grey")
print(h$xname)
print(h$counts)
#-- hist-freq-false
h <- hist(c(1, 2, 2, 3), freq = FALSE)
print(h$density)
#-- barplot-vector
b <- barplot(c(3, 5, 2))
print(b)
#-- barplot-silent
barplot(1:3)
#-- barplot-named-and-table
print(barplot(c(a = 1, b = 2)))
print(barplot(table(c("x", "y", "y"))))
print(barplot(table(c(1, 1, 2), c("a", "b", "a"))))
#-- barplot-matrix-stacked
print(barplot(matrix(1:6, 2)))
#-- barplot-matrix-beside
print(barplot(matrix(1:6, 2), beside = TRUE))
#-- barplot-width-space-horiz
print(barplot(1:3, width = 2))
print(barplot(1:3, space = 0))
print(barplot(1:3, horiz = TRUE, names.arg = c("p", "q", "r"), col = "red", main = "m"))
#-- boxplot-silent
boxplot(1:10)
#-- boxplot-one-vector
b <- boxplot(c(1:10, 30))
print(b$stats)
print(b$n)
print(b$conf)
print(b$out)
print(b$group)
#-- boxplot-list
b <- boxplot(list(a = 1:5, b = c(2, 9, 4)))
print(b)
#-- boxplot-data-frame
df <- data.frame(u = c(1, 5, 3, 8), v = c(2, 2, 7, 1))
b <- boxplot(df)
print(b$stats)
print(b$names)
#-- boxplot-several-vectors
b <- boxplot(1:4, 5:9)
print(b$names)
print(b$n)
#-- boxplot-formula-data
b <- boxplot(len ~ supp, data = ToothGrowth)
print(b$stats)
print(b$names)
#-- boxplot-plot-false
print(boxplot(c(1, 2, 3, 100), plot = FALSE)$out)
#-- hist-fuzz-at-a-break
print(hist(c(0, 0.1 + 0.2, 0.6), breaks = c(0, 0.3, 0.6), plot = FALSE)$counts)
print(hist(c(-1e-8, 1, 3), breaks = c(0, 2, 4), plot = FALSE)$counts)
#-- hist-breaks-capped
length(hist(0:1, breaks = 2e6, plot = FALSE)$counts)
#-- hist-breaks-not-spanning
hist(c(5, 1, 3), breaks = c(0, 2, 4))
#-- hist-breaks-infinite
hist(1:4, breaks = Inf)
#-- hist-freq-length-zero
hist(1:4, freq = logical(0))
#-- hist-plot-na
hist(1:3, plot = NA)
#-- hist-plot-zero-visible
hist(1:3, plot = 0)$counts
h <- hist(1:3, plot = 0)
h$equidist
#-- barplot-plot-false-visible
barplot(1:3, plot = FALSE)
#-- barplot-plot-na
barplot(1:3, plot = NA)
#-- barplot-width-recycled
print(barplot(1:3, width = c(1, 2)))
print(barplot(matrix(1:4, 2), width = c(1, 2)))
#-- barplot-beside-widths
print(barplot(matrix(1:4, 2), beside = TRUE, width = 1:3))
print(barplot(matrix(1:6, 2), beside = TRUE, width = c(1, 2)))
#-- barplot-beside-one-space
print(barplot(matrix(1:4, 2), beside = TRUE, space = 0))
x <- barplot(matrix(1:6, 2), beside = TRUE, space = 0.3)
print(x)
#-- barplot-names-count
barplot(1:3, names.arg = c("a", "b"))
#-- barplot-usr
barplot(1:3)
print(par("usr"))
barplot(c(-2, 3))
print(par("usr"))
barplot(1:3, horiz = TRUE, xlim = c(0, 10))
print(par("usr"))
barplot(1:3, ylim = c(0, 10))
print(par("usr"))
#-- barplot-stacked-usr
barplot(matrix(c(3, -2), 2))
print(par("usr"))
barplot(matrix(c(3, NA, 6), 3))
print(par("usr"))
barplot(matrix(1:4, 2))
print(par("usr"))
#-- boxplot-options-not-groups
b <- boxplot(1:4, outline = FALSE, ylim = c(0, 10), notch = TRUE, axes = FALSE, main = "m", col = "red", plot = FALSE)
print(b$n)
print(b$names)
#-- boxplot-formula-positional-data
y <- 5
g <- "c"
boxplot(y ~ g, data.frame(y = 1:2, g = c("a", "b")), plot = FALSE)$n
#-- boxplot-formula-subset
b <- boxplot(y ~ g, data = data.frame(y = 1:2, g = c("a", "b")), subset = c(TRUE, FALSE), plot = FALSE)
print(b$n)
print(b$names)
#-- boxplot-formula-group-order
boxplot(y ~ g, data = data.frame(y = 1:4, g = c("b", "a", "B", "A")), plot = FALSE)$names
boxplot(y ~ g, data = data.frame(y = 1:2, g = c(TRUE, FALSE)), plot = FALSE)$names
boxplot(y ~ g, data = data.frame(y = 1:2, g = c(0.2, 0.1)), plot = FALSE)$names
#-- boxplot-names-given
boxplot(1:4, names = character(0), plot = FALSE)$names
boxplot(1:4, 5:8, names = "A", plot = FALSE)$names
boxplot(1:4, 5:8, names = 1:2, plot = FALSE)$names
#-- boxplot-names-too-many
boxplot(1:4, 5:8, names = c("u", "v", "w"), plot = FALSE)
#-- boxplot-names-implicit
boxplot(list(a = 1:3, 4:6), plot = FALSE)$names
boxplot(1:3, main = "X", plot = FALSE)$names
boxplot(a = 1:3, 4:6, plot = FALSE)$n
#-- boxplot-range-negative
boxplot(1:4, range = -1, plot = FALSE)
#-- boxplot-range-na
boxplot(1:4, range = NA, plot = FALSE)
#-- boxplot-infinite-outliers
b <- boxplot(c(1, Inf, Inf), plot = FALSE)
print(b$stats)
print(b$out)
#-- boxplot-outlier-names
boxplot(c(1:8, z = 100), plot = FALSE)$out
#-- boxplot-plot-na
boxplot(1:3, plot = NA)
#-- boxplot-draws-labels-and-outliers
boxplot(list(AAA = 1:4, BBB = c(1:8, 100)))
#-- box-formula-subset-column-first
y <- 1:4; d <- data.frame(y = y + 2, g = c("a", "b", "a", "b"))
print(boxplot(y ~ g, data = d, subset = y > 2, plot = FALSE)$n)
#-- box-formula-subset-only-in-data
print(boxplot(len ~ supp, data = data.frame(len = 1:6, supp = rep(c("a", "b"), 3), dose = c(1, 1, 2, 2, 3, 3)),
              subset = dose > 1, plot = FALSE)$n)
#-- box-log-empty-linear
boxplot(c(1, 10, 100), log = ""); print(par("ylog"))
#-- box-dots-forced-once
print(boxplot(1:4, main = print("M"), plot = FALSE)$n)
#-- hist-breaks-storage
print(typeof(hist(1:5, plot = FALSE)$breaks))
print(typeof(hist(1:10, plot = FALSE)$breaks))
print(typeof(hist(1:4, breaks = 0:4, plot = FALSE)$breaks))
print(typeof(hist(1:4, breaks = c(0, 2, 4), plot = FALSE)$breaks))
#-- hist-short-breaks-fuzz
print(hist(1:4, breaks = c(0, 2, Inf), plot = FALSE)$counts)
print(hist(1:4, breaks = c(-Inf, 1, 2, Inf), plot = FALSE)$counts)
x <- c(0, 1.00000015, 2)
print(hist(x, breaks = c(0, 1, 2), plot = FALSE)$counts)
print(hist(x, breaks = c(0, 1, 100, 200, 300), plot = FALSE)$counts)
print(hist(x, breaks = c(0, 1, 100, 200, 300, 400), plot = FALSE)$counts)
#-- boxplot-xlim
boxplot(1:5, xlim = c(0, 4))
print(par("usr"))
boxplot(1:4, xlim = c(0, 4), ylim = c(0, 10), horizontal = TRUE)
print(par("usr"))
#-- barplot-equal-limits
barplot(1:3, ylim = c(0, 0))
arrows(1, 0, 1, 1)
print(par("usr"))
barplot(1:3, horiz = TRUE, xlim = c(2, 2))
arrows(1, 1, 2, 1)
print(par("usr"))
#-- barplot-infinite-height
barplot(c(Inf, 1))
#-- barplot-infinite-height-horizontal
barplot(c(Inf, 1), horiz = TRUE)
#-- barplot-overflow-span
barplot(c(-1e308, 1e308))
print(par("usr"))
#-- barplot-subnormal-span
barplot(1:3, ylim = c(0, 5e-324))
print(par("usr"))
#-- boxplot-option-defaults
b <- boxplot(1:5, add = FALSE, notch = FALSE, varwidth = FALSE, at = NULL, width = NULL, axes = TRUE)
print(par("usr"))
#-- boxplot-ignored-options-no-plot
print(boxplot(1:5, at = 3, add = TRUE, yaxs = "i", pars = list(ylim = c(0, 10)), plot = FALSE)$stats)
#-- hist-open-ends-equidist
print(hist(1:3, breaks = c(-Inf, 2, Inf), plot = FALSE)$equidist)
print(hist(1:3, breaks = c(0, 2, Inf), plot = FALSE)$equidist)
#-- hist-named-breaks
x <- c(1, 2, 4, 7, 9, 10, 15)
h <- hist(x, breaks = quantile(x), plot = FALSE)
print(h$breaks); print(h$mids); print(names(h$density)); print(names(h$counts))
print(hist(1:4, breaks = c(a = 0L, b = 2L, c = 4L), plot = FALSE)$mids)
#-- hist-unused-arguments
h <- hist(1:3, plot = FALSE, main = "t", border = "red", col = "red", ylim = c(0, 1), xlab = "q")
h <- hist(1:3, plot = FALSE, freq = TRUE)
#-- barplot-space-recycled-warning
print(barplot(1:3, space = c(0.1, 0.5)))
#-- barplot-stacked-space-recycled-warning
print(barplot(matrix(1:6, 2), space = c(0.1, 0.5)))
#-- barplot-one-name-per-bar
print(barplot(matrix(1:4, 2), beside = TRUE, names.arg = c("a", "b", "c", "d")))
#-- barplot-on-off-as-numbers
print(barplot(matrix(1:4, 2), beside = 1, horiz = 0))
#-- boxplot-infinite-outlier-warning
boxplot(c(1, 2, 3, 4, Inf))
print(par("usr"))
#-- boxplot-infinite-outliers-by-group
boxplot(list(c(1, 2, 3, 4, Inf, -Inf), c(1:4, Inf)))
#-- boxplot-formula-by-name
print(boxplot(formula = mpg ~ cyl, data = mtcars)$n)
#-- boxplot-repeated-infinite-outlier
boxplot(c(1, Inf, Inf))
boxplot(c(1:4, Inf, Inf, -Inf))
#-- boxplot-formula-by-name-subset
y <- 1:4; d <- data.frame(y = y + 2, g = c("a", "b", "a", "b"))
print(boxplot(formula = y ~ g, data = d, subset = y > 2, plot = FALSE)$n)
print(boxplot(formula = y ~ g, data = d, subset = y > 3, plot = FALSE)[c("n", "names", "stats")])
f <- y ~ g; print(boxplot(formula = f, data = d, subset = y > 3, plot = FALSE)$n)
h <- function() { z <- 5; boxplot(formula = y ~ g, data = d, subset = y >= z)$n }; print(h()); print(par("usr"))
#-- boxplot-formula-by-name-subset-column
d <- data.frame(y = 1:6, g = c("a", "b"), k = c(1, 1, 0, 1, 1, 1))
print(boxplot(formula = y ~ g, data = d, subset = k == 1, plot = FALSE)$n)
#-- boxplot-formula-by-name-no-data
y <- 1:4; g <- c("u", "u", "v", "v"); print(boxplot(formula = y ~ g, subset = y > 1, plot = FALSE)$n)
#-- boxplot-formula-by-name-second
d <- data.frame(y = 1:4, g = c("a", "b")); boxplot(data = d, formula = y ~ g)
#-- boxplot-formula-by-name-not-one
boxplot(formula = 1:3)
#-- boxplot-formula-data-shortened-names
y <- 1:4; g <- c("u", "u", "v", "v"); d <- data.frame(y = y + 2, g = c("a", "b", "a", "b"))
f <- function(b) { print(b$n); print(b$names); print(b$stats) }
f(boxplot(y ~ g, dat = d, subset = y > 3, plot = FALSE))
f(boxplot(y ~ g, d = d, plot = FALSE))
f(boxplot(form = y ~ g, data = d, subset = y > 3, plot = FALSE))
f(boxplot(form = y ~ g, dat = d, subset = y > 3, plot = FALSE))
boxplot(y ~ g, dat = d, main = "M", subset = y > 3); print(par("usr"))
#-- boxplot-formula-arguments-in-other-orders
y <- 1:4; g <- c("u", "u", "v", "v"); d <- data.frame(y = y + 2, g = c("a", "b", "a", "b"))
print(boxplot(formula = y ~ g, subset = y > 3, data = d, plot = FALSE)$n)
print(boxplot(data = d, y ~ g, subset = y > 3, plot = FALSE)$n)
print(boxplot(subset = y > 3, y ~ g, data = d, plot = FALSE)$n)
#-- boxplot-formula-do-call
y <- 1:4; g <- c("u", "u", "v", "v"); d <- data.frame(y = y + 2, g = c("a", "b", "a", "b"))
print(do.call(boxplot, list(formula = y ~ g, data = d, subset = c(TRUE, FALSE, TRUE, TRUE), plot = FALSE))$n)
print(do.call("boxplot", list(formula = y ~ g, data = quote(d), subset = quote(y > 3), plot = FALSE))$n)
print(do.call("boxplot", list(y ~ g, dat = quote(d), subset = quote(y > 3), plot = FALSE))$n)
#-- boxplot-formula-mtcars-subset
hp <- 1:32
print(boxplot(formula = mpg ~ cyl, data = mtcars, subset = hp > 100, plot = FALSE)$n)
print(boxplot(mpg ~ cyl, mtcars, subset = hp > 100, plot = FALSE)$n)
#-- boxplot-formula-environment-values
make <- function() { y <- 1:4; g <- c("a", "a", "b", "b"); y ~ g }; y <- c(10, 20, 30, 40); g <- c("a", "b", "a", "b"); boxplot(make(), plot = FALSE)$stats
#-- boxplot-formula-passed-to-function
y <- 1:4; g <- c("a", "a", "b", "b"); f <- function(fo) { y <- c(9, 8, 7, 6); boxplot(fo, plot = FALSE)$stats }; f(y ~ g)
#-- boxplot-formula-passed-subset
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); k <- 3; f <- function(fo) { k <- 1; boxplot(fo, data = d, subset = y > k, plot = FALSE)$n }; f(y ~ g)
#-- boxplot-forwarded-subset
k <- c(TRUE, FALSE); d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b"), k = c(TRUE, TRUE, TRUE, FALSE)); f <- function(...) boxplot(y ~ g, ...); f(d, subset = k, plot = FALSE)$n
#-- boxplot-forwarded-formula
y <- 1:4; g <- c("a", "a", "b", "b"); f <- function(...) { y <- 5:8; boxplot(..., plot = FALSE)$stats }; f(y ~ g)
#-- boxplot-local-formula
y <- 1:4; f <- function() { y <- 5:8; g <- c("a", "a", "b", "b"); boxplot(y ~ g, plot = FALSE)$stats }; f()
#-- boxplot-local-formula-subset
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); k <- 9; f <- function(k) boxplot(y ~ g, data = d, subset = y > k, plot = FALSE)$n; f(1)
#-- boxplot-stored-formula-in-function-data
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); f <- function() { fo <- y ~ g; boxplot(fo, data = d, subset = y > 1, plot = FALSE)$n }; f()
#-- boxplot-lazy-argument-in-subset
y <- c(3, 0); d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); f <- function(k) boxplot(y ~ g, data = d, subset = y > k, plot = FALSE)$n; f(y[1])
#-- boxplot-formula-in-with
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); y <- 9; with(d, boxplot(y ~ g, plot = FALSE)$stats)
#-- boxplot-outer-formula-in-with
y <- 5:8; g <- c("a", "a", "b", "b"); fo <- y ~ g; d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); with(d, boxplot(fo, plot = FALSE)$stats)
#-- boxplot-formula-passed-subset-no-data
y <- 1:4; g <- c("a", "a", "b", "b"); f <- function(fo) { y <- 4:1; boxplot(fo, subset = y > 1, plot = FALSE)$n }; f(y ~ g)
#-- boxplot-formula-error-restores-frame
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); f <- function(fo) { zz <- 7; try(boxplot(fo, data = d, subset = nosuch > 1, plot = FALSE), silent = TRUE); zz }; f(y ~ g)
#-- boxplot-named-formula-passed
y <- 1:4; g <- c("a", "a", "b", "b"); f <- function(fo) { y <- 9:6; boxplot(formula = fo, plot = FALSE)$stats }; f(y ~ g)
#-- boxplot-formulas-in-lapply
d <- data.frame(y = 1:4, z = 4:1, g = c("a", "b", "a", "b")); lapply(list(y ~ g, z ~ g), function(f) boxplot(f, data = d, plot = FALSE)$stats)
#-- boxplot-formula-through-two-functions
y <- 1:4; g <- c("a", "a", "b", "b"); h <- function(...) boxplot(...); f <- function(fo) { y <- 9:6; h(fo, plot = FALSE)$stats }; f(y ~ g)
#-- boxplot-lazy-argument-chain-in-subset
y <- 3; d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); h <- function(k) boxplot(y ~ g, data = d, subset = y > k, plot = FALSE)$n; f <- function(m) h(m); f(y)
