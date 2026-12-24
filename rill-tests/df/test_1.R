# Rill corpus: data frames. Seeded from the R feasibility spike (corpus.R, corpus2.R).
# Each case runs in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- df-1
df <- data.frame(x = 1:3, y = c("a", "b", "c"))
df
#-- df-2
df <- data.frame(name = c("Ann", "Bob"), score = c(90.5, 85))
df$score; nrow(df); ncol(df); names(df)
#-- df-3
df <- data.frame(a = c(1.5, 2.25, 3), b = c(TRUE, FALSE, NA))
df
#-- df-4
df <- data.frame(g = c("x", "y", "x"), v = c(1, 2, 3))
df[df$v > 1, ]
#-- df-5
df <- data.frame(x = 1:5, y = c(2, 4, 6, 8, 10))
summary(df)
#-- df-6
df <- data.frame(x = 1:3)
df$z <- df$x^2
df
#-- df-7
df <- data.frame(x = 1:10)
head(df, 3)
#-- df-8
df <- data.frame(a = 1:2, b = 3:4)
str(df)
#-- df-9
df <- data.frame(x = c(3, 1, 2), y = c("c", "a", "b"))
df[order(df$x), ]
#-- df-10
df <- data.frame(g = c("a", "b", "a"), v = c(1, 5, 3))
aggregate(v ~ g, data = df, FUN = mean)
#-- df-11
head(mtcars)
#-- df-12
mean(mtcars$mpg); table(mtcars$cyl)
#-- df-13
df <- data.frame(x = 1:3, y = 4:6)
colMeans(df); sapply(df, class)
#-- df-14
df <- data.frame(x = c(1, 2), y = c("p", "q"), stringsAsFactors = TRUE)
levels(df$y); df[2, "x"]
#-- df-15
dim(iris); levels(iris$Species)
#-- df-16
with(mtcars, tapply(mpg, cyl, mean))
#-- df-17
subset(data.frame(a = 1:4, b = c(5, 6, 7, 8)), a > 2)
#-- df-18
df <- data.frame(x = c(-1.5, 22.25, 3))
df
#-- names-through-dots-data-frame
f <- function(...) data.frame(...); x <- 1:2; f(x); f(x, y = 2); f(x + 1); f(x, x); f("a"); f(c(1, 2)); f(data.frame(a = 1:2), x)
`my var` <- 3; f(`my var`); data.frame(`my var`)
f <- function(...) g(...); g <- function(...) data.frame(...); f(x); f(x * 2)
f <- function(...) data.frame(..., stringsAsFactors = TRUE); x <- c("a", "b"); str(f(x))
#-- names-through-dots-bind
f <- function(...) cbind(...); x <- 1:2; f(x, y = 2); f(x + 1, x); f(matrix(1:2), x)
f <- function(...) rbind(...); f(x, y = 2); f(x + 1, x)
f <- function(...) g(...); g <- function(...) cbind(...); f(x, x)
f <- function(a, ...) cbind(a, ...); f(x, x)
f <- function(...) { y <- cbind(...); y <- cbind(...); y }; f(x)
lapply(1:2, cbind, x)
#-- names-through-dots-table
f <- function(...) table(...); x <- 1:2; f(x); f(x, y = x); f(x, x + 1); f(x > 1)
f <- function(...) table(..., deparse.level = 2); f(x); f(x > 1)
f <- function(...) table(..., deparse.level = 0); f(x)
