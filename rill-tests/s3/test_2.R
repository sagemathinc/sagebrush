# Rill corpus: S3 dispatch, second part: a method's visibility, the arguments a generic evaluates and rejects before it calls the method, replacement methods and the user's own replacement functions, deep recursion, the frames of a method's error, and print's arguments for a list's elements.  Each case runs in a fresh R session.
#-- c-null-and-function
x <- structure(1, class = "foo"); r <- NULL; for (i in 1:2) r <- c(r, x); r; c(x, NULL); c(NULL, x); c(NULL, 1, structure(1:3, my = 1)); c(NULL, structure(c(a = 1), class = "foo"))
c.foo <- function(...) "mine"; c(x, NULL); c(NULL, x); c(x, sum)
#-- replacement-method-calls-itself
"[<-.foo" <- function(x, i, value) { x[i] <- value; x }; f <- structure(1, class = "foo"); tryCatch({ f[1] <- 2; "no error" }, error = function(e) "caught")
"$<-.foo" <- function(x, name, value) { x$name <- value; x }; tryCatch({ f$a <- 2; "no error" }, error = function(e) "caught"); "names<-.foo" <- function(x, value) { names(x) <- value; x }; tryCatch({ names(f) <- "a"; "no error" }, error = function(e) "caught"); unclass(f)
#-- replacement-method-deep
"[<-.foo" <- function(x, i, value) { if (value > 0) x[i] <- value - 1; x }; f <- structure(1, class = "foo"); f[1] <- 300; unclass(f)
#-- replacement-method-in-a-target
"[.foo" <- function(x, i) { cat("get", i, "\n"); unclass(x)[i] }; "[<-.foo" <- function(x, i, value) { cat("set", i, value, "\n"); y <- unclass(x); y[i] <- value; structure(y, class = "foo") }; f <- structure(1:4, class = "foo"); f[2:3][2] <- 9L; unclass(f); names.foo <- function(x) { cat("names\n"); c("p", "q", "r", "s") }; "names<-.foo" <- function(x, value) { cat("names<-", value, "\n"); x }; names(f)[2] <- "z"
"$.foo" <- function(x, name) { cat("$", name, "\n"); 1:3 }; "$<-.foo" <- function(x, name, value) { cat("$<-", name, value, "\n"); x }; f$ab[2] <- 7L
#-- replacement-method-lazy-index
"[<-.foo" <- function(x, i, value) { cat("in\n"); x }; f <- structure(1, class = "foo"); f[{ cat("i\n"); 1 }] <- { cat("v\n"); 2 }; f[stop("never")] <- 1; "[<-.foo" <- function(x, i, value) { cat("in\n"); i; x }; f[{ cat("i\n"); 1 }] <- { cat("v\n"); 2 }
#-- print-deep-tree
print.node <- function(x, ...) { cat("n\n"); if (length(x$kids)) print(x$kids); invisible(x) }; mk <- function(d) structure(list(kids = if (d > 0) list(mk(d - 1))), class = "node"); mk(150)
#-- visible-extract
"[.foo" <- function(x, i) { r <- unclass(x)[i] }; structure(5:7, class = "foo")[2]; "[[.foo" <- function(x, i) invisible(3); structure(5:7, class = "foo")[[2]]; "$.foo" <- function(x, name) cat("no", name, "\n"); structure(list(), class = "foo")$zap; h <- function(x) x[2]; h(structure(5:7, class = "foo"))
#-- visible-operators
"+.foo" <- function(e1, e2) { r <- unclass(e1) + unclass(e2); class(r) <- "foo" }; structure(1, class = "foo") + structure(2, class = "foo"); Ops.bar <- function(e1, e2) invisible(8); b <- structure(1, class = "bar"); b == 1; -b; Math.bar <- function(x, ...) invisible(9); abs(b); round(b); cumsum(b); Summary.bar <- function(..., na.rm) invisible(10); max(b); range(b)
#-- visible-primitives
f <- structure(1, class = "foo"); length.foo <- names.foo <- dim.foo <- rep.foo <- is.na.foo <- is.numeric.foo <- as.character.foo <- c.foo <- unlist.foo <- as.vector.foo <- cbind.foo <- function(...) invisible(4); c(f); length(f); names(f); dim(f); rep(f, 2); is.na(f); is.numeric(f); as.character(f); unlist(f); as.vector(f); cbind(f)
#-- visible-functions
f <- structure(1, class = "foo"); mean.foo <- summary.foo <- format.foo <- unique.foo <- seq.foo <- levels.foo <- rev.foo <- t.foo <- function(...) invisible(4); mean(f); summary(f); format(f); unique(f); seq(f); levels(f); rev(f); t(f); y <- mean(f); y; (mean(f))
#-- print-method-after-an-error
print.foo <- function(x, ...) { cat("m\n"); NextMethod() }; x <- structure(1, class = "foo"); r <- tryCatch(print(x, digits = "a"), error = function(e) "err"); r; x; x
#-- lazy-generics
f <- structure(1, class = "foo"); mean.foo <- summary.foo <- print.foo <- unique.foo <- function(x, ...) "never"; mean(f, stop("lazy")); summary(f, stop("lazy")); y <- print(f, stop("lazy")); y; unique(f, stop("lazy")); mean.foo <- function(x, y, z) { cat("in\n"); z; y }; mean(f, { cat("y\n"); 1 }, { cat("z\n"); 2 })
rep.foo <- function(x, ...) "never"; rep(f, stop("lazy")); months.foo <- function(x, abbreviate) "never"; months(f, stop("lazy")); cbind.foo <- function(...) "never"; cbind(f, stop("lazy"))
#-- eager-primitives
f <- structure(1, class = "foo"); c.foo <- "+.foo" <- round.foo <- max.foo <- as.character.foo <- as.vector.foo <- function(...) { cat("in\n"); 1 }; c(f, { cat("arg\n"); 2 }); f + { cat("arg\n"); 2 }; round(f, { cat("arg\n"); 2 }); max(f, { cat("arg\n"); 2 }); as.character(f, { cat("arg\n"); 2 }); as.vector(f, { cat("arg\n"); "list" })
c(f, stop("forced"))
#-- dispatch-argument
f <- structure(1, class = "foo"); mean.foo <- function(x, ...) "M"; mean(trim = stop("lazy"), x = f); mean(z = f); summary.foo <- function(object, ...) "S"; summary(2, object = f); summary(obj = f); rep.foo <- function(x, ...) "R"; rep(f, times = 2); seq.foo <- function(...) "Q"; seq(to = f); round.foo <- function(x, digits) digits; round(digits = 2, x = f); max.foo <- function(..., na.rm) na.rm; max(na.rm = TRUE, f); log.foo <- function(x, base) base; log(base = 2, x = f)
#-- dispatch-argument-first
mean.foo <- function(x, ...) 1; mean(trim = { cat("t\n"); 0 }, x = { cat("x\n"); 1:3 })
#-- arguments-the-generic-adds
f <- structure(1:2, class = "foo"); Summary.foo <- function(..., na.rm) { cat(.Generic, nargs(), missing(na.rm), na.rm, length(list(...)), "\n"); 1 }; max(f); max(f, na.rm = TRUE); max(na.rm = TRUE, f); sum(f, 1); range(f); signif.foo <- function(x, digits) { cat(nargs(), missing(digits), digits, "\n"); 1 }; signif(f); signif(f, 3); signif(digits = 3, x = f)
as.vector.foo <- function(x, mode) { cat(nargs(), missing(mode), mode, "\n"); 1 }; as.vector(f); as.vector(mode = "list", x = f); unlist.foo <- function(x, recursive, use.names) { cat(nargs(), recursive, use.names, "\n"); 1 }; unlist(f); unlist(f, use.names = FALSE)
#-- generic-rejects-length
length.foo <- function(x, y = 2) y; f <- structure(1, class = "foo"); length(f); length(f, 3)
#-- generic-rejects-rev
rev.foo <- function(x, deep = FALSE) deep; f <- structure(1, class = "foo"); rev(f); rev(f, TRUE)
#-- generic-rejects-more
f <- structure(1, class = "foo"); abs.foo <- names.foo <- t.foo <- levels.foo <- signif.foo <- log.foo <- months.foo <- as.vector.foo <- unlist.foo <- function(...) "method"; g <- function(e) conditionMessage(e); tryCatch(abs(f, 2), error = g); tryCatch(names(f, 2), error = g); tryCatch(t(f, 2), error = g); tryCatch(levels(f, a = 2), error = g); tryCatch(signif(f, 1, 2), error = g); tryCatch(log(f, 1, 2), error = g); tryCatch(months(f, zork = 3), error = g); tryCatch(as.vector(f, zork = 3), error = g); tryCatch(unlist(f, 1, 2, 3), error = g); tryCatch(length(zork = f), error = g); tryCatch(rev(zork = f), error = g)
#-- generic-passes-on
f <- structure(1, class = "foo"); mean.foo <- print.foo <- unique.foo <- round.foo <- as.character.foo <- trunc.foo <- sum.foo <- function(x, ...) nargs(); mean(f, 1, zork = 2); unique(f, 1, 2, 3, 4); round(f, 1, 2, 3); as.character(f, 1, 2); trunc(f, 1); sum(f, 1, 2); y <- print(f, 1, 2, 3, 4, 5); y
#-- nargs-empty-index
"[<-.foo" <- function(x, i, j, value) { cat(nargs(), missing(i), missing(j), "\n"); x }; f <- structure(1, class = "foo"); f[] <- 3; f[1] <- 3; f[1, ] <- 3; f[, ] <- 3; f[, 1] <- 2; "[[<-.foo" <- function(x, i, value) { cat(nargs(), missing(i), "\n"); x }; f[[]] <- 3; w2 <- function(x, ...) { x[...] <- 1; x }; y <- w2(f); y <- w2(f, 2)
w <- function(x, ...) x[...]; "[.foo" <- function(x, i, j) { cat(nargs(), missing(i), "\n"); 1 }; w(f); w(f, 1); w(f, ); f[]; f[, ]; f[1, ]
#-- calls-mean
mean.foo <- function(x, ...) stop("e"); mean(structure(1, class = "foo"))
#-- calls-print
print.foo <- function(x, ...) stop("e"); f <- function(z) print(z); f(structure(1, class = "foo"))
#-- calls-autoprint
print.foo <- function(x, ...) stop("e"); structure(1, class = "foo")
#-- calls-autoprint-list
print.foo <- function(x, ...) stop("e"); list(structure(1, class = "foo"))
#-- calls-print-list
print.foo <- function(x, ...) stop("e"); print(list(1, structure(1, class = "foo")), digits = 1 + 2)
#-- calls-print-list-nextmethod
print.foo <- function(x, ...) stop("e"); f <- structure(1, class = "foo"); print.bar <- function(x, ...) NextMethod(); structure(list(1, f), class = "bar")
#-- calls-dollar-assign
"$<-.foo" <- function(x, name, value) stop("no"); f <- structure(list(), class = "foo"); f$a <- 3
#-- calls-index-in-a-target
"[.foo" <- function(x, i) stop("no"); w <- function(f) { f[1][2] <- 3; f }; w(structure(1, class = "foo"))
#-- calls-primitive
length.foo <- function(x) stop("e"); w <- function(o) length(o) + 1; w(structure(1, class = "foo"))
#-- calls-operator
"+.foo" <- function(e1, e2) stop("e"); w <- function(o) o + 1; w(structure(1, class = "foo"))
#-- calls-summary-group
Summary.foo <- function(..., na.rm) stop("e"); f <- structure(1:2, class = "foo"); w <- function(o) max(o, 3); w(f)
#-- calls-summary-named
max.foo <- function(..., na.rm) stop("e"); max(structure(c(a = 1.5, b = 2), class = "foo"), na.rm = TRUE)
#-- calls-round
round.foo <- function(x, digits) stop("e"); f <- structure(1.5, class = "foo"); round(f, digits = 1 + 1)
#-- calls-unlist
unlist.foo <- function(x, ...) stop("e"); unlist(structure(list(1), class = "foo"))
#-- calls-cbind
cbind.foo <- function(...) stop("e"); w <- function(f) cbind(f, a = 3); w(structure(1, class = "foo"))
#-- calls-lapply-print
print.foo <- function(x, ...) stop("e"); lapply(list(structure(1, class = "foo")), print)
#-- calls-sapply-length
length.foo <- function(x) stop("e"); sapply(list(structure(1, class = "foo")), length)
#-- calls-do-call
print.foo <- function(x, ...) stop("e"); do.call(print, list(structure(1, class = "foo")))
#-- calls-do-call-name
mean.foo <- function(x, ...) stop("e"); do.call("mean", list(structure(1:3, class = "foo"), 3))
#-- calls-alias
print.foo <- function(x, ...) stop("e"); p <- print; f <- structure(1, class = "foo"); p(f)
#-- calls-dots
mean.foo <- function(x, ...) stop("e"); w <- function(...) mean(...); w(structure(1, class = "foo"), 2)
#-- calls-unused-argument
mean.foo <- function(x) 1; f <- structure(1, class = "foo"); mean(f, 3)
#-- calls-unused-value
"$<-.foo" <- function(x, name) 1; f <- structure(list(), class = "foo"); f$a <- 3
#-- calls-nextmethod
mean.foo <- function(x, ...) NextMethod(); mean.bar <- function(x, ...) stop("e"); f <- structure(1, class = c("foo", "bar")); mean(f, 2)
#-- calls-nextmethod-index
"[[.foo" <- function(x, i) NextMethod(); f <- structure(list(1), class = "foo"); f[[4]]
#-- calls-warnings
mean.foo <- function(x, ...) { warning("w"); 1 }; f <- structure(1, class = "foo"); mean(f); y <- sapply(list(f), mean); print.foo <- function(x, ...) warning("p"); f
#-- print-list-options
print.foo <- function(x, digits = 3, ...) cat("d", digits, names(list(...)), "\n"); f <- structure(1, class = "foo"); print(list(f), digits = 6); print(list(f)); list(f); print(list(a = list(f)), digits = 6, width = 70); print(x = list(f), dig = 6); print(list(f), 5)
#-- print-list-options-default
print(list(1/3, structure(2/3, class = "b2"), structure(list(1/3), class = "b3")), digits = 3); print.foo <- function(x, ...) cat(names(list(...)), "\n"); print(structure(list(1/3, structure(1, class = "foo")), class = "b3"), digits = 3)
#-- usemethod-no-generic
g <- function(x) UseMethod(); g(1)
#-- replacement-function
"p<-" <- function(x, value) x + value; y <- 1; p(y) <- 2; y; r <- (p(y) <- 5); r; y; p(y) <- 1; "q<-" <- function(x, k = 10, value) { cat(nargs(), missing(k), k, "\n"); x[1] <- value; x }; y <- 1:3; q(y) <- 9; q(y, 2) <- 8; q(y, k = 3) <- 7; q(y[2]) <- 100; y; q(names(y)) <- "n"; y
"v<-" <- function(value, x) { print(x); value }; y <- 1; v(y) <- 3; y; "d<-" <- function(x, ..., value) { cat(nargs(), length(list(...)), "\n"); x }; d(y, 2, 3) <- 4; w <- function(...) { y <- 1; d(y, ...) <- 5; y }; w(); w(1, 2)
#-- replacement-generic
"area<-" <- function(x, value) UseMethod("area<-"); "area<-.sq" <- function(x, value) { cat("sq\n"); structure(sqrt(value), class = "sq") }; "area<-.default" <- function(x, value) value; s <- structure(1, class = "sq"); area(s) <- 16; unclass(s); y <- 1; area(y) <- 5; y
"cl<-" <- function(x, value) UseMethod("cl<-"); "cl<-.a" <- function(x, value) { cat("a\n"); NextMethod() }; "cl<-.b" <- function(x, value) { attr(x, "k") <- value; x }; y <- structure(1, class = c("a", "b")); cl(y) <- "foo"; attributes(y)
#-- replacement-function-nested
second <- function(x) { cat("get\n"); x[2] }; "second<-" <- function(x, value) { cat("set\n"); x[2] <- value; x }; "p<-" <- function(x, value) { cat("p\n"); value * 10 }; y <- 1:3; p(second(y)) <- 4; y; second(y)[1] <- 7; y; names(y) <- c("a", "b", "c"); names(second(y)) <- "z"; y
df <- data.frame(a = 1:3, b = 4:6); p(df$a) <- 7:9; df; df$b[2] <- 0L; df; names(df)[1] <- "q"; df
#-- replacement-function-order
"p<-" <- function(x, i, value) { cat("body\n"); i; x }; y <- 1; p(y, { cat("i\n"); 1 }) <- { cat("v\n"); 2 }; "p<-" <- function(x, i, value) { cat("body\n"); x }; p(y[{ cat("k\n"); 1 }], stop("lazy")) <- 5
"p<-" <- function(x, i, value) { i; x }; p(y, stop("lazy")) <- 1
#-- replacement-function-scope
g <- function() { "q<-" <- function(x, value) value; y <- 1; q(y) <- 7; h <- function() q(y) <<- 9; h(); y }; g(); z <- 3; "p<-" <- function(x, value) x * value; k <- function() { p(z) <<- 4; z }; k(); k2 <- function() { p(z) <- 2; z }; k2(); z; sapply(1:2, function(i) { p(z) <- i; z })
y <- 1; p <- 5; p(y) <- 3; y; "p<-" <- `names<-`; p(y) <- "a"; y; "names<-" <- function(x, value) { cat("mine\n"); x }; names(y) <- "b"; y; "[<-" <- function(x, i, value) { cat("index\n"); x }; y[1] <- 5; y
#-- replacement-function-recursion
"p<-" <- function(x, value) { if (value > 0) p(x) <- value - 1; x + 1 }; y <- 0; p(y) <- 200; y; "p<-" <- function(x, value) { p(x) <- value; x }; tryCatch({ p(y) <- 1; "no error" }, error = function(e) "caught"); y
#-- replacement-function-error
"p<-" <- function(x, value) stop("bad"); f <- function() { y <- 1; p(y[1]) <- 1:3 }; f()
#-- replacement-function-no-method
"p<-" <- function(x, value) UseMethod("p<-"); y <- 1; p(y) <- 6
#-- replacement-function-getter-error
second <- function(x) stop("g"); "second<-" <- function(x, value) x; y <- 1:3; second(y)[1] <- 4
#-- replacement-function-no-getter
"p<-" <- function(x, value) x; y <- 1:3; p(y)[1] <- 4
#-- replacement-function-none
y <- 1:3; nosuch(y[{ cat("i\n"); 1 }]) <- { cat("v\n"); 4 }
#-- replacement-function-no-value
"p<-" <- function(x, v) x; y <- 1; p(y) <- 3
#-- replacement-function-match-call
"p<-" <- function(x, k, value) { on.exit(cat("bye\n")); m <- match.call(); print(length(m)); print(m[[3]]); x }; y <- 1; p(y, 2) <- 3
#-- replacement-of-a-string
y <- 1; names("y") <- "a"
