# Rill corpus: the totals of prop.table() are summed as sum() does, R 4.5.3 (tables.py).
#-- prop-table-extended-total
x <- c(1, 1e-16, 1e-16, 1e-16)
cat(sprintf("%.17g", prop.table(x)), "\n"); cat(sprintf("%.17g", x / sum(x)), "\n")
s <- 0; for (e in x) s <- s + e; cat(sprintf("%.17g", x / s), "\n")
m <- rbind(x, c(1e16, 1, 1, 1)); cat(sprintf("%.17g", prop.table(m, 1)), "\n"); cat(sprintf("%.17g", prop.table(t(m), 2)), "\n")
#-- prop-table-total-out-of-range
prop.table(c(1e308, 1e308, 1e308)); prop.table(matrix(c(1e308, 1e308, 1, 1), 2, byrow = TRUE), 1); prop.table(c(1e-320, 3e-320))
