# Rill corpus: the elementary mathematical functions of a two-way table: the result is double and keeps the table's dim, dimnames and class, printed as R prints a double two-way table.  Each case runs in a fresh R session.
#-- math-table2-sqrt
x <- c("a", "b", "b", "c"); y <- c("u", "v", "v", "u"); t2 <- table(x, y); sqrt(t2)
#-- math-table2-log-exp
x <- c("a", "b", "b", "c"); y <- c("u", "v", "v", "u"); t2 <- table(x, y); log(t2 + 1); exp(t2)
#-- math-table2-rounding
x <- c("a", "b", "b", "c"); y <- c("u", "v", "v", "u"); round(sqrt(table(x, y)), 2); signif(exp(table(x, y)), 3)
#-- math-table2-types
x <- c("a", "b", "b", "c"); y <- c("u", "v", "v", "u"); t2 <- table(x, y); typeof(sqrt(t2)); class(sqrt(t2)); dim(sqrt(t2))
#-- math-table2-integer-valued
t2 <- table(c(1, 1, 2), c("p", "q", "q")); floor(sqrt(t2)); ceiling(log2(t2 + 1)); trunc(exp(t2) / 2)
#-- math-table2-log-base
t2 <- table(c("a", "b"), c("u", "v")); log(t2, 10); log10(t2 + 9); expm1(t2)
