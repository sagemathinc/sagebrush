# Base graphics breadth (Q7 part 2, design/rill.md A5): hist(), barplot() and boxplot() values as Rscript prints
# them (a histogram's breaks, counts, density and mids; the bars' midpoints; boxplot.stats of each group), the plot
# windows they draw in (par("usr")), their errors and warnings; and dev.cur(), dev.list() (R 4.5.3). Each case runs
# in a fresh R session; its recorded output is test_4.out.json (run.py --regen).
#-- hist-value-print
x <- c(1, 2, 2, 3, 3, 3, 4, 7.5)
h <- hist(x)
print(h)
print(par("usr"))
#-- hist-plot-false-visible
hist(c(1, 2, 2, 3, 3, 3, 4, 7.5), plot = FALSE)
#-- hist-types
h <- hist(1:10, plot = FALSE)
print(c(typeof(h$breaks), typeof(h$counts), typeof(h$density), typeof(h$mids), typeof(h$equidist)))
h <- hist(1:10, breaks = c(0L, 5L, 10L), plot = FALSE)
print(typeof(h$breaks))
print(names(h))
print(class(h))
#-- hist-nonfinite-dropped
h <- hist(c(1, 2, 2, 3, NA, 3, 3, 4, 7.5, NaN, Inf, -Inf), plot = FALSE)
print(h$counts)
print(h$breaks)
print(h$density)
#-- hist-xname
h <- hist(c(1, Inf, 2), plot = FALSE)
print(h$xname)
f <- function(v) hist(v, plot = FALSE)$xname
print(f(1:3))
#-- hist-breaks-vector
h <- hist(c(1, 2, 2, 3, 9), breaks = c(0, 2, 3, 10), plot = FALSE)
print(h)
#-- hist-breaks-unsorted
print(hist(1:10, breaks = c(3, 1, 10, 0), plot = FALSE)$breaks)
#-- hist-breaks-duplicated
h <- hist(1:10, breaks = c(0, 5, 5, 10), plot = FALSE)
print(h$counts)
print(h$density)
print(h$equidist)
#-- hist-breaks-number
print(hist(1:100, breaks = 3, plot = FALSE)$breaks)
print(hist(1:100, breaks = 3.7, plot = FALSE)$breaks)
print(hist(1:100, breaks = 4, plot = FALSE)$breaks)
print(hist(1:10, breaks = 2.5, plot = FALSE)$breaks)
print(hist(c(1.3, 2.9, 7.1, 8.4), breaks = 6, plot = FALSE)$breaks)
#-- hist-breaks-rules
print(hist(1:100, breaks = "Scott", plot = FALSE)$breaks)
print(hist(1:100, breaks = "FD", plot = FALSE)$breaks)
print(hist(1:100, breaks = "Freedman-Diaconis", plot = FALSE)$breaks)
print(hist(1:100, breaks = "sturges", plot = FALSE)$breaks)
print(hist(c(1, 2, 2, 3), breaks = "st", plot = FALSE)$breaks)
print(hist(c(1, 2, 2, 3), breaks = "SCOTT", plot = FALSE)$breaks)
#-- hist-breaks-fd-fallback
print(hist(c(rep(5, 20), 1, 9), breaks = "FD", plot = FALSE)$breaks)
print(hist(c(rep(5, 30), 2.49, 5.89, 11.55, 12.62), breaks = "FD", plot = FALSE)$breaks)
print(hist(rep(1, 11), breaks = "FD", plot = FALSE)$breaks)
print(hist(c(1.000001, 1.000002, 1, 1, 1, 1), breaks = "FD", plot = FALSE)$breaks)
#-- hist-breaks-scott-constant
print(hist(c(2, 2, 2), breaks = "Scott", plot = FALSE)$breaks)
#-- hist-breaks-rule-unknown
h <- hist(1:10, breaks = "foo")
#-- hist-scott-one-value
h <- hist(5, breaks = "Scott")
#-- hist-fd-one-value
h <- hist(5, breaks = "FD")
#-- hist-breaks-function
print(hist(1:100, breaks = function(x) 4, plot = FALSE)$breaks)
print(hist(1:100, breaks = function(x) c(0, 50, 100), plot = FALSE)$counts)
h <- hist(c(-3.5, 0, 0, 1, 7, 12), breaks = function(x) 3)
print(h$breaks)
print(h$counts)
#-- hist-breaks-function-bad
h <- hist(1:10, breaks = function(x) "a")
#-- hist-breaks-zero
h <- hist(1:10, breaks = 0)
#-- hist-breaks-na
h <- hist(1:10, breaks = NA)
#-- hist-not-spanned
h <- hist(c(1, 5), breaks = c(0, 1, 2))
#-- hist-include-lowest-right
print(hist(c(1, 2, 2, 3), breaks = c(0, 1, 2, 3), plot = FALSE)$counts)
print(hist(c(1, 2, 2, 3), breaks = c(0, 1, 2, 3), right = FALSE, plot = FALSE)$counts)
h <- hist(c(1, 2, 3), breaks = c(1, 2, 3), include.lowest = FALSE, plot = FALSE)
#-- hist-right-false-default-breaks
h <- hist(c(1, 2, 2, 3), right = FALSE)
print(h$counts)
#-- hist-fuzz-rounding
print(hist(c(0.1, 0.2, 0.30000000000000004), breaks = c(0.1, 0.2, 0.3), plot = FALSE)$counts)
print(hist(c(0.1, 0.2, 0.3), plot = FALSE)$breaks)
#-- hist-fuzz-negative
h <- hist(1:10, fuzz = -1)
#-- hist-empty
h <- hist(numeric(0))
#-- hist-all-na
h <- hist(c(NA_real_, NA_real_))
#-- hist-not-numeric
h <- hist(letters)
#-- hist-logical
h <- hist(c(TRUE, FALSE, TRUE), plot = FALSE)
#-- hist-factor
h <- hist(factor(1:3))
#-- hist-single-value
h <- hist(5, plot = FALSE)
print(h$breaks)
print(h$counts)
print(hist(c(5, 5, 5), plot = FALSE)$breaks)
#-- hist-matrix
print(hist(matrix(1:6, 2), plot = FALSE)$counts)
#-- hist-unused-args
h <- hist(c(1, 2, 3), plot = FALSE, main = "m", col = "red")
x <- 1:3
h <- hist(x, plot = FALSE, col = 2)
h <- hist(x, plot = FALSE, col = 2, warn.unused = FALSE)
#-- hist-freq-unequal-warning
h <- hist(1:10, breaks = c(0, 2, 10), freq = TRUE)
#-- hist-density-window
h <- hist(1:10, breaks = c(0, 2, 10))
print(par("usr"))
h <- hist(c(1, 2, 2, 3), probability = TRUE)
print(par("usr"))
#-- hist-limits
h <- hist(c(1, 2, 2, 3), freq = FALSE, xlim = c(-5, 10), ylim = c(0, 2))
print(par("usr"))
#-- hist-nclass
print(hist(c(1, 2, 2, 3), nclass = 2, plot = FALSE)$breaks)
#-- hist-labels-options
h <- hist(c(1, 2, 2, 3), main = NULL, xlab = "a", ylab = "b", col = "red", border = "blue", axes = FALSE)
print(par("usr"))
#-- barplot-vector
print(barplot(1:3))
print(par("usr"))
#-- barplot-invisible
barplot(1:3)
barplot(1:3, plot = FALSE)
#-- barplot-negative
print(barplot(c(-1, -2)))
print(par("usr"))
print(barplot(c(a = 3, b = -1, c = 2)))
print(par("usr"))
#-- barplot-na
print(barplot(c(1, NA, 3)))
print(par("usr"))
#-- barplot-stacked
print(barplot(matrix(1:6, 2)))
print(par("usr"))
print(barplot(matrix(c(1, -2, 3, 4), 2)))
print(par("usr"))
#-- barplot-beside
print(barplot(matrix(1:6, 2), beside = TRUE))
print(par("usr"))
print(barplot(matrix(1:6, 2), beside = TRUE, space = c(0.5, 2)))
print(par("usr"))
#-- barplot-horiz
print(barplot(1:3, horiz = TRUE))
print(par("usr"))
#-- barplot-width-space
print(barplot(1:3, width = c(1, 2, 3)))
print(par("usr"))
print(barplot(1:3, space = 0))
print(par("usr"))
print(barplot(1:3, space = c(1, 0, 2)))
print(par("usr"))
#-- barplot-limits
x <- barplot(1:3, ylim = c(0, 10))
print(par("usr"))
x <- barplot(1:3, xlim = c(0, 10))
print(par("usr"))
#-- barplot-names
x <- barplot(c(a = 1, b = 2), names.arg = c("x", "y"))
print(par("usr"))
x <- barplot(matrix(1:6, 2, dimnames = list(c("r1", "r2"), c("A", "B", "C"))))
print(x)
x <- barplot(matrix(1:6, 2, dimnames = list(c("r1", "r2"), c("A", "B", "C"))), beside = TRUE)
print(x)
#-- barplot-names-wrong-length
x <- barplot(1:3, names.arg = c("a", "b"))
#-- barplot-table
print(barplot(table(c(1, 1, 2))))
print(par("usr"))
#-- barplot-one-and-zero
print(barplot(5))
print(par("usr"))
print(barplot(c(0, 0)))
print(par("usr"))
#-- barplot-logical
print(barplot(c(TRUE, FALSE)))
print(par("usr"))
#-- barplot-character
x <- barplot(letters)
#-- barplot-data-frame
x <- barplot(data.frame(a = 1))
#-- barplot-colours
x <- barplot(1:3, col = c("red", "blue"), border = NA, main = "M", xlab = "X", ylab = "Y")
x <- barplot(matrix(1:4, 2), col = 2:3)
print(par("usr"))
#-- boxplot-one
b <- boxplot(c(1:10, 30))
print(b)
print(par("usr"))
#-- boxplot-plot-false-visible
boxplot(c(1:10, 30), plot = FALSE)
#-- boxplot-invisible
boxplot(1:3)
#-- boxplot-list
print(boxplot(list(a = 1:5, b = c(2, 8, 9, 40))))
print(par("usr"))
#-- boxplot-several
print(boxplot(1:5, c(2, 8, 9, 40))$names)
x <- 1:5
y <- c(2, 8, 9, 40)
print(boxplot(x, y)$names)
#-- boxplot-data-frame
print(boxplot(data.frame(u = 1:4, v = c(2, 4, 6, 100))))
print(par("usr"))
#-- boxplot-matrix
b <- boxplot(matrix(c(1:5, 2, 4, 6, 8, 50), 5, dimnames = list(NULL, c("P", "Q"))))
print(b)
print(par("usr"))
print(boxplot(matrix(c(1:5, 2, 4, 6, 8, 50), 5))$names)
#-- boxplot-na-inf
print(boxplot(c(1, 2, NA, 4, Inf)))
print(par("usr"))
#-- boxplot-range-zero
b <- boxplot(c(1:10, 30), range = 0)
print(b$stats)
print(b$out)
print(par("usr"))
#-- boxplot-range-negative
b <- boxplot(1:5, range = -1)
#-- boxplot-empty-group
print(boxplot(list(a = 1:5, b = numeric(0))))
print(par("usr"))
b <- boxplot(list(a = 1:5, b = c(NA, NA)))
print(b$n)
#-- boxplot-constant
b <- boxplot(c(5, 5, 5))
print(b$stats)
print(b$conf)
print(par("usr"))
#-- boxplot-horizontal
b <- boxplot(1:6, horizontal = TRUE)
print(b$stats)
print(par("usr"))
#-- boxplot-outline-false
b <- boxplot(c(1:10, 30), outline = FALSE)
print(b$out)
print(par("usr"))
#-- boxplot-names
print(boxplot(1:7, names = "z")$names)
b <- boxplot(1:5, names = c("a", "b"))
#-- boxplot-types
b <- boxplot(c(1:10, 30L), plot = FALSE)
print(c(typeof(b$stats), typeof(b$n), typeof(b$conf), typeof(b$out), typeof(b$group)))
#-- boxplot-logical
b <- boxplot(c(TRUE, FALSE, TRUE), plot = FALSE)
print(b$stats)
print(b$conf)
#-- boxplot-fivenum-hinges
for (n in 1:9) print(as.vector(boxplot(seq_len(n)^2, plot = FALSE)$stats))
#-- boxplot-outliers-groups
b <- boxplot(list(c(1:9, -20, 40), c(5, 6, 7, 100, -50)), plot = FALSE)
print(b$out)
print(b$group)
print(b$stats)
#-- dev-cur-list
print(dev.cur())
print(dev.list())
plot(1:3)
print(dev.cur())
print(dev.list())
dev.cur()
invisible(dev.off())
dev.cur()
dev.list()
#-- dev-cur-after-hist
h <- hist(1:5)
dev.cur()
dev.off()
dev.cur()
