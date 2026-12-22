# Rill corpus: the elementary mathematical functions of a table (first-hour fh-005, fh-006, fh-069 on table()'s
# counts): the result is double and keeps the table's dim, dimnames and class.  Each case runs in a fresh R session;
# its recorded output is test_2.out.json (run.py --regen).
#-- math-table-sqrt-exp-log
t1 <- table(c("a", "b", "b", "c", "c", "c"))
sqrt(t1)
exp(t1)
expm1(t1)
log(t1)
log10(t1)
log2(t1)
log1p(t1)
#-- math-table-log-base
t1 <- table(c("a", "b", "b", "c", "c", "c"))
log(t1, 2)
log(t1, base = 10)
#-- math-table-rounding
t1 <- table(c("a", "b", "b", "c", "c", "c"))
floor(t1)
ceiling(t1)
trunc(t1)
round(t1)
signif(t1)
#-- math-table-round-digits
x <- c("a", "b", "b", "c", "c", "c")
round(sqrt(table(x)), 2)
signif(exp(table(x)), 3)
round(log(table(x)), 1)
#-- math-table-named-factor
x <- c("a", "b", "b", "c", "c", "c")
sqrt(table(x))
#-- math-table-numeric-levels
round(sqrt(table(c(1.5, 2.5, 2.5))), 1)
#-- math-table-types
t1 <- table(c("a", "b", "b", "c", "c", "c"))
typeof(t1)
typeof(sqrt(t1))
typeof(floor(t1))
typeof(round(t1))
class(round(t1, 1))
names(log(t1))
#-- math-table-empty
sqrt(table(character(0)))
#-- math-table-two-way-attributes
x <- c("a", "b", "b", "c", "c", "c")
y <- c("u", "v", "u", "v", "u", "v")
t2 <- table(x, y)
s <- sqrt(t2)
typeof(s)
class(s)
dim(s)
attr(s, "dimnames")
as.numeric(s)
#-- math-table-two-way-values
x <- c("a", "b", "b", "c", "c", "c")
y <- c("u", "v", "u", "v", "u", "v")
t2 <- table(x, y)
as.numeric(log(t2))
as.numeric(round(log2(t2), 1))
as.numeric(signif(exp(t2), 2))
as.numeric(floor(log1p(t2)))
class(ceiling(t2))
dim(trunc(t2))
