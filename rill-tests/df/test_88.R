# Rill corpus: the order of attributes after within() of a variable set to NULL. Each case runs in a fresh R session; its
# recorded output is test_88.out.json (run.py --regen).
#-- within-1
h <- head(iris[c(1,5)],2)
A <- function(x) names(attributes(x))
A(within(h,b <- NULL))
#-- within-2
d <- data.frame(a=1:2)
A <- function(x) names(attributes(x))
A(within(d,b <- NULL))
#-- within-3
d <- data.frame(a=1:2)
s <- d[2:1,,drop=FALSE]
A <- function(x) names(attributes(x))
A(within(s,b <- NULL))
#-- within-4
h <- head(iris[c(1,5)],2)
d <- data.frame(a=1:2)
A <- function(x) names(attributes(x))
A(within(h,{b <- 1; rm(b)}))
A(within(d,{b <- 1; rm(b)}))
#-- within-5
h <- head(iris[c(1,5)],2)
d <- data.frame(a=1:2)
A <- function(x) names(attributes(x))
A(within(d[1],b <- NULL))
A(within(iris[1:5],b <- NULL))
A(within(h,Species <- NULL))
A(within(h,z <- 1))
A(within(iris[1:5],Species <- NULL))
#-- within-6
h <- head(iris[c(1,5)],2)
A <- function(x) names(attributes(x))
A(within(iris[1:5],{}))
A(within(h,{b <- NULL; Species <- NULL}))
A(within(h,{b <- NULL; z <- 1}))
#-- within-7
h <- head(iris[c(1,5)],2)
d <- data.frame(a=1:2)
A <- function(x) names(attributes(x))
A(within(h,b <- NULL))
h$b <- NULL
A(h)
d$b <- NULL
A(d)
#-- within-8
h <- head(iris[c(1,5)],2)
A <- function(x) names(attributes(x))
A(transform(h,b=NULL))
A(transform(h))
A(transform(iris[1:5]))
#-- within-9
h <- head(iris[c(1,5)],2)
A <- function(x) names(attributes(x))
h["b"] <- NULL
A(h)
#-- within-10
h <- head(iris[c(1,5)],2)
A <- function(x) names(attributes(x))
h[["b"]] <- NULL
A(h)
#-- within-11
A <- function(x) names(attributes(x))
j <- iris[c(1,5)]
j[["b"]] <- NULL
A(j)
j <- iris[c(1,5)]
j$b <- NULL
A(j)
j <- iris[c(1,5)]
j["b"] <- NULL
A(j)
#-- within-12
h <- head(iris[c(1,5)],2)
d <- data.frame(a=1:2)
A <- function(x) names(attributes(x))
A(within(d,{y <- 1; b <- NULL; rm(a)}))
A(within(h,{y <- 1; b <- NULL; rm(Species)}))
A(within(h,{y <- NULL; b <- 2; b <- NULL}))
A(within(d,{y <- NULL; q <- 3}))
#-- within-13
h <- head(iris[c(1,5)],2)
d <- data.frame(a=1:2)
s <- d[2:1,,drop=FALSE]
A <- function(x) names(attributes(x))
A(h)
A(iris[c(1,5)])
A(head(iris,2))
A(head(d,1))
A(d)
A(s)
A(within(h,1))
A(within(d,1))
A(within(s,1))
