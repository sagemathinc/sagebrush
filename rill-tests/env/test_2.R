# Rill corpus: with(data, expr) (first-hour fh-053).  Each case runs in a fresh R session; its recorded output is
# test_2.out.json (run.py --regen).
#-- with-dataset
with(mtcars, mean(mpg[am == 1]))
with(mtcars, sum(cyl == 4))
with(mtcars, head(mpg))
#-- with-data-frame
df <- data.frame(x = 1:3, y = c(2, 4, 6))
with(df, x + y)
with(df, sum(x * y))
#-- with-hides-global
df <- data.frame(x = 1:3)
x <- 100
y <- 10
with(df, x)
with(df, x + y)
x
#-- with-list
with(list(a = 1, b = 2), a + b)
with(list(a = 1, a = 2), a)
with(list(a = 1, 2), a)
with(list(f = factor(c("a", "b"))), levels(f))
#-- with-null-and-empty
with(NULL, 1 + 1)
with(list(), 3)
#-- with-function-still-found
with(list(sum = 3), sum(1:4))
with(list(sum = 3), sum)
#-- with-named-arguments
with(data = mtcars, expr = mean(hp))
with(mtcars, mpg[1:3], 1)
#-- with-braces
with(mtcars, {a <- mpg * 2; max(a)})
#-- with-assignment-stays-inside
df <- data.frame(x = 1:3)
with(df, z <- 5)
r <- with(df, z <- 5)
r
with(list(a = 1), (w <- a + 1))
#-- with-assignment-not-global
with(list(a = 1), b <- a)
b
#-- with-assignment-shadows
x <- 1
with(list(a = 5), x <- a)
x
#-- with-replacement-stays-inside
df <- data.frame(x = 1:3)
with(df, x[2] <- 9)
df
d <- list(a = 1)
with(d, a <- 2)
d$a
#-- with-superassign
with(list(a = 1), a <<- 5)
a
#-- with-invisible
with(mtcars, invisible(1))
v <- with(mtcars, invisible(2))
v
#-- with-nested
with(list(a = 1), with(list(b = 2), a + b))
with(list(a = 1), with(list(a = 2), a))
#-- with-data-refers-to-itself
df <- data.frame(x = 1:3)
with(df, df$x)
with(df, nrow(df))
#-- with-object-not-found
df <- data.frame(x = 1:3)
with(df, nosuch)
#-- with-object-not-found-in-primitive
with(list(a = 1), c(nosuch))
#-- with-object-not-found-in-generic
with(list(a = 1), mean(nosuch))
#-- with-object-not-found-in-median
with(list(a = 1), median(c(1, nosuch)))
#-- with-error-in-primitive
df <- data.frame(x = 1:3)
with(df, x + "a")
#-- with-error-with-method-frames
with(list(a = 1), seq(1, 2, by = -1))
#-- with-function-not-found
with(list(a = 1), nosuch(1))
#-- with-warning-names-eval
with(list(a = 1), as.integer("x"))
#-- with-warning-own-call
with(list(a = 2147483647L), a + 1L)
#-- with-warning-generic
with(list(a = 1), mean("a"))
#-- with-data-character
with("a", 1)
#-- with-data-logical
with(TRUE, 1)
#-- with-data-numbers
with(1:3, 1)
#-- with-data-empty-numeric
with(numeric(0), 1)
#-- with-no-expr
with(mtcars)
#-- with-no-arguments
with()
#-- with-ls
with(mtcars, ls())
x <- 1
with(list(a = 1, .b = 2), ls())
with(list(a = 1, .b = 2), ls(all.names = TRUE))
with(list(a = 1), {b <- 2; ls()})
with(list(a = 1, 2), ls())
#-- with-exists
x <- 1
with(list(a = 1), exists("a"))
with(list(a = 1), exists("a", inherits = FALSE))
with(list(a = 1), exists("x"))
with(list(a = 1), exists("x", inherits = FALSE))
with(list(a = 1), exists("sum", inherits = FALSE))
#-- with-rm
with(list(a = 1), {rm(a); exists("a")})
with(list(a = 1), rm(list = "a"))
with(mtcars, rm(mpg))
mtcars$mpg[1]
#-- with-rm-global-not-found
x <- 1
with(list(a = 1), rm(x))
x
#-- with-for-loop-variable-stays-inside
with(list(a = 1), {for (i in 1:2) a <- a + i; a})
exists("i")
#-- with-break-without-loop
for (i in 1:3) with(list(a = i), if (a == 2) break)
#-- with-expr-matching
with(list(x = 1), 999, expr = x)
with(list(x = 1), ex = x)
with(list(x = 1), x, 999)
with(list(x = 1), 999, ex = x)
with(list(x = 1), e = x)
with(list(x = 1), expr = x, 999)
with(expr = x, list(x = 1))
with(list(x = 1), expr = x, ex = 2)
with(list(x = 1), e = x, expr = 3)
#-- with-expr-matched-twice
with(list(x = 1), expr = x, expr = 2)
#-- with-expr-partial-matched-twice
with(list(x = 1), ex = x, e = 2)
