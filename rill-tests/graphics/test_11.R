# hist(), barplot() and boxplot(): what they say about arguments they can't use, uncaught as a script sees it, and values
# at the edge of what they take (R 4.5.3).

#-- boxplot-empty-list
boxplot(list())
#-- boxplot-empty-list-forwarded
h <- function(...) boxplot(...); h(list(), plot = FALSE)
#-- boxplot-range-null
boxplot(1:3, range = NULL)
#-- boxplot-range-two
boxplot(1:3, range = 1:2)
#-- boxplot-plot-null
boxplot(1:3, plot = NULL)
#-- boxplot-plot-two
boxplot(1:3, plot = c(TRUE, FALSE))
#-- boxplot-at-two
boxplot(1:3, at = 1:2)
#-- boxplot-notch-na
boxplot(1:3, notch = NA)
#-- boxplot-notch-null
boxplot(1:3, notch = NULL)
#-- boxplot-notch-two
boxplot(1:3, notch = c(TRUE, FALSE))
#-- boxplot-add-na
boxplot(1:3, add = NA)
#-- boxplot-add-two
boxplot(1:3, add = c(TRUE, FALSE))
#-- boxplot-add-no-plot
boxplot(1:3, add = TRUE)
#-- boxplot-col-unknown
boxplot(1:3, col = "nocol")
#-- boxplot-border-unknown
boxplot(1:3, border = "nocol")
#-- boxplot-col-negative
boxplot(1:3, col = -1)
#-- boxplot-ylim-na
boxplot(1:3, ylim = c(NA, 1))
#-- boxplot-xlim-na
boxplot(1:3, xlim = c(NA, 1))
#-- boxplot-no-values
boxplot(numeric(0))
#-- boxplot-notch-infinite
boxplot(c(1, 2, Inf, Inf), notch = TRUE)
#-- boxplot-no-room
par(mfrow = c(9, 1)); boxplot(1:3)
#-- boxplot-formula-all-na
d <- data.frame(y = c(NA_real_, NA), g = c("a", "b")); boxplot(y ~ g, d)
#-- boxplot-formula-range-negative
boxplot(y ~ g, data.frame(y = 1:2, g = c("a", "b")), range = -1)
#-- boxplot-factor-range-negative
plot(factor(c("a", "b")), 1:2, range = -1)
#-- boxplot-factor-empty
plot(factor(character(0)), numeric(0))
#-- boxplot-notch-warning
boxplot(1:4, notch = TRUE)
#-- boxplot-infinite-warning
r <- boxplot(c(Inf, Inf), plot = FALSE); print(r$stats)
#-- barplot-null
barplot(NULL)
#-- barplot-factor
barplot(factor("a"))
#-- barplot-tiny
print(barplot(c(1e-300, 2e-300))); print(par("usr"))
#-- barplot-negative-names
print(barplot(c(a = 1, b = -2, c = 3))); print(par("usr"))
#-- hist-probability
r <- hist(c(1, 2, 2, 5), probability = TRUE); print(par("usr")); print(r$density)
#-- boxplot-null
r <- boxplot(NULL); print(r)
#-- legend-merge-without-lines
plot(1:3)
r <- legend("top", c("a", "b"), pch = 1, merge = TRUE)
r <- legend("top", c("a", "b"), fill = 2, merge = TRUE, plot = FALSE)
r <- legend("top", c("a", "b"), lty = 0, merge = TRUE)
r <- legend("top", c("a", "b"), lty = c(NA, 1), merge = TRUE); r <- legend("top", c("a", "b"), lwd = NA, merge = TRUE)
r <- legend("top", c("a", "b"), pch = 1); r <- legend("top", c("a", "b"), pch = 1, merge = FALSE)
#-- legend-merge-warned-before-errors
plot(1:3); say <- function(e) cat("error:", conditionMessage(e), "\n")
tryCatch(legend("top", "a", lty = NA, merge = TRUE), error = say)
tryCatch(legend("top", "a", pch = 1, merge = TRUE, col = "nocol"), error = say)
#-- legend-horiz-overrides-ncol
plot(1:3)
r <- legend("top", c("a", "b"), pch = 1, horiz = TRUE, ncol = 2); print(r$rect$w)
r <- legend("top", c("a", "b", "c"), horiz = TRUE, ncol = 2, plot = FALSE); r <- legend("top", c("a", "b"), horiz = TRUE, ncol = 0)
r <- legend("top", c("a", "b"), horiz = TRUE, ncol = 1); r <- legend("top", c("a", "b"), horiz = TRUE); r <- legend("top", c("a", "b"), horiz = FALSE, ncol = 2)
#-- legend-horiz-warned-before-errors
say <- function(e) cat("error:", conditionMessage(e), "\n"); L <- c("a", "b")
tryCatch(legend("top", L, horiz = TRUE, ncol = 2), error = say); plot(1:3)
tryCatch(legend("top", L, horiz = TRUE, ncol = 3, text.width = -1), error = say); tryCatch(legend("zz", L, horiz = TRUE, ncol = 2), error = say)
tryCatch(legend("top", L, horiz = TRUE, ncol = NA), error = say); tryCatch(legend("top", L, horiz = TRUE, ncol = NULL), error = say); tryCatch(legend("top", L, horiz = TRUE, ncol = 1:2), error = say)
#-- legend-three-warnings
plot(1:3); r <- legend("top", c("a", "b"), pch = c("ab", "c"), merge = TRUE, horiz = TRUE, ncol = 2)
#-- legend-text-whole-points
plot(1:3); for (k in c(8.4, 8.49, 8.51, 8.6, 10.49, 10.5, 11.51)) print(legend("top", "MMMMMMMMMM", cex = k / 12, plot = FALSE)$rect$w)
#-- legend-corners-title
plot(1:10); r <- legend(c(3, 4), c(4, 8), c("a", "b"), title = "A long title over it", fill = 2); print(unlist(r))
#-- legend-corners-three-columns
plot(1:10); print(legend(c(2, 9), c(4, 8), c("a", "b", "c"), ncol = 3)$text$x); print(legend(c(2, 9), c(4, 8), letters[1:5], ncol = 4, text.width = 1)$text$x)
print(legend(c(2, 9), c(4, 8), c("a", "b"), ncol = 4, text.width = NA)$text$x)
#-- legend-zero-width-column
plot(1:10); w <- function(...) { r <- legend("top", ...); cat(signif(c(r$rect$w, r$text$x), 5), "\n") }
w(c("ccc", NA, "a"), horiz = TRUE, text.width = NA); w(c("a", "", "bb"), horiz = TRUE, text.width = NA); w(c("a", "bb"), ncol = 4, text.width = NA)
w(c("a", "bbb"), ncol = 2, text.width = c(0, 1)); w(c("a", "bbb"), ncol = 2, text.width = 0); w(c("a", "bbb"), text.width = 0)
#-- barplot-usr-hundredth
for (h in list(c(-0.02985, 3), c(-0.03015, 3), c(-2, 0.0199), c(-2, 0.0201))) { barplot(h); print(par("usr"), digits = 10) }
#-- barplot-one-extent
x <- barplot(tapply(mtcars$mpg, mtcars$cyl, mean)); print(x); print(par("usr"), digits = 10)
print(barplot(array(1:3), beside = TRUE))
#-- barplot-long-width
print(barplot(1:3, width = 1:5)); print(par("usr"), digits = 10)
#-- barplot-long-names
barplot(1:3, names.arg = 1:1000)
#-- barplot-width-na
print(barplot(c(a = 1, b = 2), space = c(0.2, NA), xlim = c(0, 3))); print(par("usr"), digits = 10)
