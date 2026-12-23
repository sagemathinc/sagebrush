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
print(barplot(NULL))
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
