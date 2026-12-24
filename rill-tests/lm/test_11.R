# Rill corpus: lm()'s subset =, weights = and offset = that name a column of data, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_11.out.json (run.py --regen).
#-- lm11-subset-column
lm(mpg ~ wt, mtcars, subset = cyl == 4)
#-- lm11-weights-column
lm(mpg ~ wt, mtcars, weights = hp)
#-- lm11-offset-column
lm(mpg ~ wt, mtcars, offset = hp / 100)
#-- lm11-subset-position
lm(mpg ~ wt, mtcars, cyl %in% c(4, 6))
#-- lm11-weights-in-function
f <- function(d) lm(mpg ~ wt, d, weights = 1 / hp)$rank; f(mtcars)
#-- lm11-subset-shadowed
# (the column comes before a variable of the same name)
cyl <- 1:3; lm(mpg ~ wt, mtcars, subset = cyl == 4)$df.residual
#-- lm11-absent
# (an object that is nowhere is R's error, and so is the argument's own; the formula's variables are read first)
e <- function(v) tryCatch(v, error = conditionMessage)
e(lm(mpg ~ wt, mtcars, subset = zzz == 4)); e(lm(mpg ~ wt, mtcars, weights = zzz)); e(lm(mpg ~ wt, mtcars, offset = zzz)); e(lm(zzz ~ wt, mtcars, subset = cyl == 4)); e(lm(mpg ~ wt, mtcars, subset = cyl == 4, weights = zzz)); e(lm(weights = zzz))
f <- function(d, w) lm(mpg ~ wt, d, weights = w); e(f(mtcars)); g <- function(d, ...) lm(mpg ~ wt, data = d, ...); e(g(mtcars, weights = hp))
#-- lm11-read-order
e <- function(v) tryCatch(v, error = conditionMessage)
e(lm(mpg ~ wt, mtcars, subset = stop("s"), offset = stop("o"), weights = stop("w"))); e(lm(mpg ~ wt, mtcars, subset = stop("s"), offset = stop("o"))); e(lm(mpg ~ wt, mtcars, subset = stop("s")))
