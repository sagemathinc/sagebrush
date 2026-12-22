# prop.table() and arithmetic on a table (R 4.5.3): the result stays a table; two-way tables of doubles print.
#-- tabarith-prop-one-way
t1 <- table(c("b", "a", "b", "c", "c", "c"))
prop.table(t1)
proportions(t1)
#-- tabarith-prop-two-way
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2)
prop.table(t2, 1)
prop.table(t2, 2)
prop.table(t2, 1L)
#-- tabarith-prop-both-margins
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2, c(1, 2))
#-- tabarith-prop-one-way-margin
t1 <- table(c("b", "a", "b", "c", "c", "c"))
prop.table(t1, 1)
#-- tabarith-prop-dataset
x <- table(mtcars$cyl, mtcars$gear)
prop.table(x, 1)
prop.table(x, 2) * 100
#-- tabarith-prop-vector
prop.table(c(1, 3))
prop.table(c(a = 1, b = 3))
#-- tabarith-prop-zero
t1 <- table(c("b", "a", "b", "c", "c", "c"))
prop.table(t1 * 0)
#-- tabarith-prop-class
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
class(prop.table(t2))
dim(prop.table(t2))
typeof(prop.table(t2))
#-- tabarith-scalar
t1 <- table(c("b", "a", "b", "c", "c", "c"))
t1 / 3
t1 - 1
2 / t1
t1 %% 2
t1 ^ 2
t1 %/% 2
t1 / 0
#-- tabarith-unary
t1 <- table(c("b", "a", "b", "c", "c", "c"))
-t1
class(-t1)
#-- tabarith-two-way
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
t2 / 3
t2 * 2L
t2 + t2
t2 / 7
#-- tabarith-class
t1 <- table(c("b", "a", "b", "c", "c", "c"))
class(t1 / 2)
dim(t1 + t1)
names(t1 * 2)
typeof(t1 * 2L)
tt <- table(a = c(1, 2))
2 * tt
#-- tabarith-vector
t1 <- table(c("b", "a", "b", "c", "c", "c"))
t1 + c(1, 2, 3)
t1 * c(a = 1, b = 2, c = 3)
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
t2 + 1:6
t2 + 1:3
#-- tabarith-double-print
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
t2 * c(1.5, 2.25, 1, 100, 200, 300)
t2 * c(1e-8, 1, 1, 1e6, 1, 1)
t2 * c(-1.5, 2, 1, 100, 2, 3)
t2 * c(123456.5, 1, 1, 1, 1, 1)
t3 <- table(c("x", "y", "x"), c(1, 1, 2))
t3 / sum(t3) * 100
#-- tabarith-na-cells
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
t2 * c(1.5, NA, 1, 100, NaN, 300)
t1 <- table(c("b", "a", "b", "c", "c", "c"))
t1 * NA
t1 * NaN
t1 * c(NA, 1, 2)
t1 * c(NaN, 1, 2)
t1 * c(NA_real_, 1.5, 2)
t2 * NA
t2 * c(NA, 1, 1, 1, 1, 1)
t2 * c(NaN, 1, 1, 1, 1, 1)
#-- tabarith-non-conformable
t1 <- table(c("b", "a", "b", "c", "c", "c"))
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
t1 + t2
#-- tabarith-refused-longer
t1 <- table(c("b", "a", "b", "c", "c", "c"))
t1 + 1:6
#-- tabarith-margin-past-dims
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2, 3)
#-- tabarith-prop-extended-total
prop.table(c(1e16, 1, -1e16))
t <- table(c("a", "b", "c"))
prop.table(t * c(1e16, 1, -1e16))
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2 * c(1e16, 1, -1e16, 1, 1, 1), 2)
proportions(c(1e16, 1, -1e16))
#-- tabarith-margin-nan
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2, NaN)
#-- tabarith-margin-inf
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2, Inf)
#-- tabarith-margin-na
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
prop.table(t2, NA)
#-- tabarith-margin-one-way
t1 <- table(c("b", "a"))
prop.table(t1, 2)
#-- tabarith-empty-column
t <- table(c("a", "b"), factor(c("m", "m"), levels = c("m", "n")))
prop.table(t, 2)
t <- table(c("a", "b"), factor(c("m", "m"), levels = c("m", "n", "o")))
prop.table(t, 2)
t2 <- table(c(1, 2, 2, 3), c("u", "v", "v", "u"))
t2 * c(NA, NA, NA, 1, 1, 1)
t2 * c(NA, NA, NA, 1, 100, 1)
t2 * c(NaN, NaN, NaN, 1.5, 1, 1)
t2 * c(NA, NA, 1, NA, NA, NA)
#-- table-class-without-dim-arith
x <- c(a = 1L, b = 2L, c = 3L)
class(x) <- "table"
y <- x * 2
y
attributes(y)
-x
x + x
