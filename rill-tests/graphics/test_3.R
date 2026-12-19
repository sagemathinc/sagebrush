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
