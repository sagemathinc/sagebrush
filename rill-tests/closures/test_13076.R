# User-defined replacement functions, `foo<-` <- function(x, value) ...; foo(x) <- v (#13076).
#-- user-1
`foo<-` <- function(x, value) { x$a <- value; x }; f <- function(z) { foo(z) <- 5; z$a }; f(list(a=1))
#-- user-2
`foo<-` <- function(x, value) { x$a <- value; x }; y <- list(a=1); f <- function() { foo(y) <- 5; y$a }; f(); y$a
#-- user-3
f <- function() { `foo<-` <- function(x, value) x*value; y <- 2; foo(y) <- 5; y }; f()
#-- user-4
`foo<-` <- function(x, value) x*value; y <- 2; f <- function() foo(y) <<- 5; f(); y
#-- user-5
`foo<-` <- function(x, value) x*value; y <- 2; z <- (foo(y) <- 5); z; y
#-- user-6
`foo<-` <- function(x, value) x*value; y <- 2; foo(y) <- 5
#-- user-7
`foo<-` <- function(x, value) invisible(x*value); y <- 2; foo(y) <- 5; y
#-- user-8
`second<-` <- function(x, value) { x[2] <- value; x }; second <- function(x) x[2]; y <- list(a=1:3); second(y$a) <- 9L; y
#-- user-9
`second<-` <- function(x, value) { x[2] <- value; x }; y <- 1:3; names(y) <- c("a","b","c"); second(names(y)) <- "z"; y
#-- user-10
`second<-` <- function(x, value) { x[[2]] <- value; x }; second <- function(x) x[[2]]; y <- list(1:3,4:6); second(y)[2] <- 0L; y
#-- user-11
`second<-` <- function(x, value) { x[[2]] <- value; x }; second <- function(x) x[[2]]; y <- list(1:3,4:6); names(second(y)) <- c("a","b","c"); y
#-- user-12
`foo<-` <- function(x, value) { cat("set\n"); x }; foo <- function(x) { cat("get\n"); x }; y <- 1:3; foo(y)[2] <- 5L; y
#-- user-13
`foo<-` <- function(x, value) { cat("set\n"); value }; foo <- function(x) { cat("get\n"); x }; y <- 1:3; foo(foo(y)) <- 5L; y
#-- user-14
`foo<-` <- function(x, k = 2, value) x*k+value; y <- 1; foo(y) <- 10; y; foo(y, 3) <- 1; y; foo(y, k = 5) <- 0; y
#-- user-15
`foo<-` <- function(x, ..., value) { x[...] <- value; x }; y <- 1:3; foo(y, 2) <- 7L; y
#-- user-16
`foo<-` <- function(x, value, i) { x[i] <- value; x }; y <- 1:3; foo(y, i = 2) <- 7L; y
#-- user-17
`foo<-` <- function(x, value) { value; x }; y <- 1; foo(y) <- {cat("v\n"); 3}; y
#-- user-18
`foo<-` <- function(x, i, value) { cat("in\n"); x[i] <- value; x }; y <- 1:3; foo(y, {cat("i\n"); 2}) <- {cat("v\n"); 9L}; y
#-- user-19
`foo<-` <- function(x, i, value) x; y <- 1; foo(y, stop("never")) <- 3; y
#-- user-20
`foo<-` <- function(x, value) stop("bad"); y <- 1; tryCatch(foo(y) <- 3, error = function(e) conditionMessage(e)); y
#-- user-21
`foo<-` <- function(x, v) x; y <- 1; tryCatch({foo(y) <- 3}, error = function(e) conditionMessage(e))
#-- user-22
`foo<-` <- function(value, x) x*value; y <- 2; foo(y) <- 3; y
#-- user-23
`foo<-` <- function(x, value) nargs(); y <- 2; foo(y) <- 3; y
#-- user-24
`foo<-` <- function(x, value) missing(value); y <- 2; foo(y) <- 3; y
#-- user-25
`foo<-` <- function(x, value) { x <- 100; value }; y <- 2; foo(y) <- 3; y
#-- user-26
`foo<-` <- function(x, value) NULL; y <- 2; foo(y) <- 3; y
#-- user-27
`foo<-` <- function(x, value) return(x+value); y <- 2; foo(y) <- foo(y) <- 1; y
#-- user-28
`foo<-` <- 3; y <- 1; tryCatch({foo(y) <- 3}, error = function(e) conditionMessage(e))
#-- user-29
y <- 1; tryCatch({nofoo(y) <- 3}, error = function(e) conditionMessage(e))
#-- user-30
`foo<-` <- function(x, value) x; tryCatch({foo(nov) <- 3}, error = function(e) conditionMessage(e))
#-- user-31
`foo<-` <- function(x, value) { x$v <- value; x }; d <- data.frame(v=1:2); foo(d) <- c(5,6); d
#-- user-32
`foo<-` <- function(x, value) { x$v <- value; x }; l <- list(d=data.frame(v=1:2)); foo(l$d) <- c(5,6); l$d
#-- user-33
`names<-` <- function(x, value) { cat("mine\n"); x }; y <- 1:2; names(y) <- c("a","b"); y
#-- user-34
`[<-` <- function(x, i, value) { cat("mine\n"); x }; y <- 1:2; y[1] <- 5L; y
#-- user-35
"foo<-" <- function(x, value) x + value; y <- 1; foo(y) = 3; y
#-- user-36
`foo<-` <- function(x, value) x + value; y <- 1:3; for (i in 1:3) foo(y[i]) <- i; y
#-- user-37
`foo<-` <- function(x, value) x + value; y <- 1; y2 <- y; foo(y) <- 3; c(y, y2)
#-- user-38
y <- `foo<-` <- function(x, value) x + value; y <- `foo<-`(1, 5); y; y <- `foo<-`(1, value = 5); y
#-- user-39
`foo<-` <- function(x, value) x + value; y <- 1; foo("y") <- 3; y
#-- user-40
`foo<-` <- function(x, value) { value$b <- x; value }; y <- 1; v <- list(); foo(y) <- v; y; length(v)
#-- user-41
`%foo%<-` <- function(x, y, value) x + y + value; a <- 1; a %foo% 2 <- 4; a
#-- user-42
y <- 1:2; tryCatch({names("y") <- c("a","b")}, error = function(e) conditionMessage(e)); y
#-- user-43
"y" <- 3; y
#-- user-44
f <- function(x, ...) { x[...] <- 0; x }; f(1:3, 2)
#-- user-45
f <- function(x, ...) { x[[...]] <- 0; x }; f(1:3, 2)
#-- user-46
f <- function(x, ...) { x[...] <- 0; x }; f(1:3)
#-- user-47
f <- function(x, ...) { names(x)[...] <- "q"; x }; f(c(a=1,b=2), 2)
#-- user-48
g <- names; y <- c(a=1,b=2); g(y)[2] <- "z"; y
#-- user-49
g <- names; `g<-` <- `names<-`; y <- c(a=1,b=2); g(y)[2] <- "z"; y
#-- user-50
f <- function(x, i) { x[i] <- 0; x }; f(1:3, {cat("i\n"); 2})
#-- user-51
f <- function(x) { names(x) <- "a"; x }; y <- 1; f(y); y
#-- user-52
names <- 5; y <- c(a=1); names(y) <- "q"; y
#-- user-53
`names<-` <- 5; y <- c(a=1); names(y) <- "q"; y
#-- user-54
`foo<-` <- function(x, value) { bar(x) <- value; x }; `bar<-` <- function(x, value) x + value; y <- 1; foo(y) <- 2; y
#-- user-55
`foo<-` <- function(x, value) { if (value > 0) foo(x) <- value - 1; x + 1 }; y <- 0; foo(y) <- 3; y
#-- user-56
f <- function(`foo<-`) { y <- 1; foo(y) <- 3; y }; f(function(x, value) x + value)
#-- user-57
mk <- function(k) function(x, value) x + k * value; `foo<-` <- mk(10); y <- 1; foo(y) <- 3; y
#-- user-58
`foo<-` <- function(x, value) x + value; y <- list(1, 2); foo(y[[2]]) <- 3; y[[2]]
#-- user-59
`foo<-` <- function(x, value) x + value; l <- list(a=list(b=1)); foo(l$a$b) <- 3; l$a$b
#-- user-60
`foo<-` <- function(x, value) { on.exit(cat("bye\n")); x }; y <- 1; foo(y) <- 3
#-- user-61
`foo<-` <- function(x, value) { x$n <- value; x }; stack <- list(n=0); for (i in 1:3) foo(stack) <- i; stack$n
#-- user-62
`foo<-` <- function(x, value) x + value; sapply(1:3, function(y) { foo(y) <- 10; y })
#-- user-63
`foo<-` <- function(x, value) x + value; y <- 1; z <- (foo(y) <- 3); z; y
#-- user-64
`foo<-` <- function(x, value) x + value; y <- 1; f <- function() { foo(y) <<- 3; y }; f(); y
#-- user-65
`foo<-` <- function(x, value) x + value; y <- 1; f <- function() { foo(y) <- 3; y }; f(); y
#-- user-66
`foo<-` <- function(x, value) x + value; tryCatch(foo(nope) <- 3, error = function(e) cat(conditionMessage(e), "\n"))
#-- user-67
`foo<-` <- function(x, value) { if (value > 2) return(0); x }; y <- 1; foo(y) <- 3; y
#-- user-68
`foo<-` <- function(x, value) { y <<- 100; x + value }; y <- 1; foo(y) <- 3; y
#-- user-69
`foo<-` <- function(x, value) { x }; y <- 1; foo(y) <- {cat("rhs\n"); 3}; y
#-- user-70
`foo<-` <- function(x, i, value) { cat("in\n"); i; x }; y <- 1; foo(y, {cat("i\n"); 2}) <- {cat("rhs\n"); 3}
#-- user-71
`foo<-` <- function(x, i, value) { if (missing(i)) "none" else i }; y <- 1; foo(y) <- 3; y
#-- user-72
`foo<-` <- function(x, i, value) { if (missing(i)) "none" else i }; y <- 1; foo(y, ) <- 3; y
#-- user-73
`foo<-` <- function(x, v) x + v; y <- 1; tryCatch(foo(y) <- 3, error = function(e) cat(conditionMessage(e), "\n")); y
#-- user-74
`foo<-` <- function(value, x) x * 10 + value; y <- 1; foo(y) <- 3; y
#-- user-75
`foo<-` <- function(x, value) { names(x) <- value; x }; y <- 1:2; foo(y) <- c("a", "b"); y
#-- user-76
`foo<-` <- function(x, value) { x[value > 1] <- value[value > 1]; x }; y <- c(0, 0); foo(y) <- c(1, 5); y
#-- user-77
`foo<-` <- function(x, value) x + value; y <- 1:3; foo(y[2]) <- 10; y
#-- user-78
foo <- function(x) x[1]; `foo<-` <- function(x, value) { x[1] <- value; x }; y <- 1:3; foo(y) <- 10L; y; names(foo(y)) <- "a"; y
#-- user-79
foo <- function(x) x[1:2]; `foo<-` <- function(x, value) { x[1:2] <- value; x }; y <- 1:3; foo(y)[2] <- 10L; y
#-- user-80
foo <- function(x) { cat("get\n"); x[1:2] }; `foo<-` <- function(x, value) { cat("set\n"); x[1:2] <- value; x }; y <- 1:3; foo(y)[{cat("i\n"); 2}] <- 10L; y
#-- user-81
f <- function(n) { `foo<-` <- function(x, value) x + n; y <- 1; foo(y) <- 0; y }; f(5); f(7)
#-- user-82
`foo<-` <- function(x, value) { x$count <- x$count + value; x }; s <- list(count = 1, b = "k"); foo(s) <- 4; str(s)
#-- user-83
`foo<-` <- function(x, value) { x[["k"]] <- value; x }; s <- list(); foo(s) <- NULL; length(s); foo(s) <- 1; length(s)
#-- user-84
`foo<-` <- function(x, value) { x[value] <- "hit"; x }; df <- data.frame(a = c("p", "q")); foo(df$a) <- 2; df
#-- user-85
`foo<-` <- function(x, col, value) { x[[col]] <- value; x }; df <- data.frame(a = 1:2); foo(df, "b") <- 3:4; df
#-- user-86
`foo<-` <- function(x, value) x + value; `foo<-`(1, 2); `foo<-`(1, value = 5)
#-- user-87
`foo<-` <- function(x, value) x; y <- 1; for (i in 1:3000) foo(y) <- i; y
#-- user-88
`foo<-` <- function(x, value) { y <- value; y + x }; y <- 1; foo(y) <- 3; y
#-- user-89
`foo<-` <- function(x, value) tryCatch(stop("q"), error = function(e) x + value); y <- 1; foo(y) <- 3; y
#-- user-90
f <- function(x) { `foo<-` <- function(o, value) o + value + x; x2 <- 10; foo(x2) <- 1; x2 }; sapply(1:3, f)
#-- user-91
`foo<-` <- function(x, value) invisible(x + value); y <- 1; foo(y) <- 3; y
#-- user-92
`levels<-` <- function(x, value) "mine"; f <- factor("a"); levels(f) <- "b"; f
#-- user-93
`dim<-` <- function(x, value) "mine"; m <- 1:4; dim(m) <- c(2, 2); m
#-- user-94
rm(list = ls()); `foo<-` <- function(x, value) x + value; y <- 1; foo(y) <- 1; ls(); 
#-- user-95
`foo<-` <- sum; y <- 1; tryCatch(foo(y) <- 3, error = function(e) cat(conditionMessage(e), "\n")); y
#-- user-96
`foo<-` <- pmax; y <- 1; foo(y) <- 3; y
#-- user-97
`foo<-` <- function(x, value) foo2(x, value); foo2 <- function(a, b) a - b; y <- 1; foo(y) <- 3; y
#-- user-98
`foo<-` <- function(x, ..., value) length(list(...)); y <- 1; foo(y, 1, 2, k = 3) <- 3; y
#-- user-99
`foo<-` <- function(x, value) nargs(); y <- 1; foo(y) <- 3; y
