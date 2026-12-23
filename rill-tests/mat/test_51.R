# Rill corpus: matrices longer than max.print, by options(max.print =) and print(max =) (R 4.5.3): whole rows and the
# first columns, each as wide as in the whole matrix, then a line counting what is left out.  Each case runs in a fresh
# R session; its recorded output is test_51.out.json (run.py --regen).
#-- matrix-max-print-option
options(max.print = 7); m <- matrix(1:20, 5); m; options(max.print = 20); m; options(max.print = 19); m
#-- matrix-print-max
m <- matrix(1:20, 5); for (n in c(1, 2, 3, 4, 7, 8.9, 12, 16, 20)) print(m, max = n)
#-- matrix-print-max-widths
m <- matrix(c(1.5, 22.25, 100000, 1e-10, 4, 5), 3); print(m, max = 4); print(m, max = 1); m <- matrix(c("a", "bb", "cccccccc"), 3); print(m, max = 2); rownames(m) <- c("r", "s", "a long name"); print(m, max = 1)
#-- matrix-print-max-row-labels
print(matrix(1:24, 12), max = 6); print(matrix(1:18, 9), max = 4)
#-- matrix-print-max-wraps
m <- matrix(1:60, 2); print(m, max = 30); print(m, max = 29)
#-- matrix-print-max-one-extent
options(max.print = 3); matrix(1:4, 1); matrix(1:4, 4); matrix(1:3, 3); t(1:5); print(matrix(0, 0, 5)); matrix(0, 5, 0)
#-- matrix-print-max-dimnames
m <- matrix(1:6, 2, dimnames = list(rows = c("a", "b"), cols = c("x", "y", "z"))); print(m, max = 3); print(m, max = 2); options(max.print = 6); cbind(u = 1:4, v = 2); diag(3)
#-- matrix-max-print-types
options(max.print = 2); matrix(c(TRUE, NA, FALSE, TRUE), 2); matrix(c(1i, 2.5+3i, 1, 2), 2); I(matrix(c(NA, 3000, 1, 2), 2)); model.matrix(~ x, data.frame(x = 1:3))
#-- list-max-print-elements
options(max.print = 3); list(1:10, list(matrix(1:9, 3), "a"), c(x = 1, y = 2, z = 3, w = 4, v = 5)); print(list(1:4, k = matrix(1:4, 2)), max = 2)
