# Rill corpus: S3 dispatch (plan80 family 4, part 3): UseMethod() and NextMethod() for the user's own generics, and the builtins that call a user's method.  Each case runs in a fresh R session.
#-- usemethod-basic
area <- function(s, ...) UseMethod("area"); area.default <- function(s, ...) "default"; area.sq <- function(s, k = 1, ...) s$w^2 * k
a <- structure(list(w = 3), class = "sq"); area(a); area(a, k = 2); area(5); area(s = a)
#-- usemethod-implicit-class
g <- function(x) UseMethod("g"); g.integer <- function(x) "int"; g.numeric <- function(x) "num"; g.matrix <- function(x) "mat"; g.function <- function(x) "fun"; g.character <- function(x) "chr"; g.NULL <- function(x) "null"; g.list <- function(x) "list"; g.data.frame <- function(x) "df"; g.factor <- function(x) "fac"
g(1L); g(1); g(matrix(1:4, 2)); g("a"); g(NULL); g(list()); g(data.frame(a = 1)); g(factor("a")); g(sum)
g(TRUE)
#-- usemethod-no-method
g <- function(x) UseMethod("g"); g(matrix(1, 1))
#-- usemethod-replaces-the-generic
h <- function(x, y) { x <- 99; z <- 5; UseMethod("h"); cat("never\n") }; h.default <- function(x, y) { cat(missing(y), exists("z", inherits = FALSE), "\n"); x }; h(1)
k <- function(x) UseMethod("k"); k.default <- function(x) { x; x }; k({cat("once\n"); 4})
v <- function(x) { on.exit(cat("exit\n")); cat("pre\n"); UseMethod("v") }; v.default <- function(x) { cat("in\n"); invisible(x) }; v(3); y <- v(3); y
#-- usemethod-object
f1 <- function(x) { x <- structure(1, class = "b"); UseMethod("f1") }; f1.a <- function(x) "a"; f1.b <- function(x) class(x); f1.default <- function(x) "d"; f1(structure(1, class = "a")); f1(1); f1()
f2 <- function(x, y) UseMethod("f2", y); f2.a <- function(x, y) "a"; f2.default <- function(x, y) "d"; f2(1, structure(1, class = "a")); f2(structure(1, class = "a"), 1)
f3 <- function(...) UseMethod("f3"); f3.a <- function(...) length(list(...)); f3.default <- function(...) "d"; f3(structure(1, class = "a"), 2); f3()
f4 <- function() UseMethod("f4"); f4.default <- function() "d4"; f4()
f1.a <- 5; f1(structure(1, class = c("a", "b")))
#-- usemethod-lookup-from-the-caller
mk <- function() { gg <- function(x) UseMethod("gg"); gg.a <- function(x) "inner"; gg }; G <- mk(); w <- function() { gg.a <- function(x) "caller"; G(structure(1, class = "a")) }; w()
G(structure(1, class = "a"))
#-- usemethod-top-level
UseMethod("e1")
#-- method-error-names-the-method
e1 <- function(x) UseMethod("e1"); e1.a <- function(x) stop("boo"); e1(structure(1, class = "a"))
#-- nextmethod-chain
p <- function(x, ...) UseMethod("p"); p.a <- function(x, ...) { cat("a\n"); NextMethod() }; p.b <- function(x, ...) { cat("b\n"); NextMethod() }; p.default <- function(x, ...) { cat("def", class(x), .Generic, "\n"); invisible(7) }
p(structure(1, class = c("a", "b"))); print(p(structure(1, class = "b")))
p.k <- function(x, ...) { cat("k", .Generic, .Class, "\n"); NextMethod() }; p(structure(5, class = c("j", "k", "l", "a")))
#-- nextmethod-arguments
q1 <- function(x, n = 1, ...) UseMethod("q1"); q1.a <- function(x, n = 2, ...) { n <- 50; NextMethod(n = 9, extra = 3) }; q1.default <- function(x, n = 1, ...) { cat(n, names(list(...)), "\n") }; q1(structure(1, class = "a")); q1(structure(1, class = "a"), 4)
n1 <- function(x, ...) UseMethod("n1"); n1.a <- function(x, ...) { x <- 100; NextMethod() }; n1.default <- function(x, ...) { cat(unclass(x)[1], length(list(...)), "\n") }; n1(structure(1, class = "a"), 8, 9); n1.b <- function(x, ...) NextMethod("n1", x, 77); n1(structure(2, class = "b"), 8)
n4 <- function(x, a = 1, b = 2) UseMethod("n4"); n4.p <- function(x, a = 1, b = 2) NextMethod(b = 5); n4.default <- function(x, a = 1, b = 2) cat(a, b, missing(a), "\n"); n4(structure(1, class = "p")); n4(structure(1, class = "p"), b = 3)
n4(structure(1, class = "p"), 7, 3)
#-- nextmethod-none
n2 <- function(x) UseMethod("n2"); n2.a <- function(x) NextMethod(); n2(structure(1, class = "a"))
#-- nextmethod-builtin
print.q <- function(x, ...) { cat("Q: "); NextMethod() }; structure(3, class = "q"); "[.q" <- function(x, i) { r <- NextMethod(); class(r) <- class(x); r }; structure(1:3, class = "q")[2]
#-- print-method
f <- structure(1:2, class = "foo"); print.foo <- function(x, n = 2, ...) { cat("<foo", n, nargs(), ">\n"); invisible(x) }; f; print(f); print(f, n = 5); print(x = f); y <- print(f); g <- function() f; g(); (f); if (TRUE) f; invisible(f); for (i in 1:2) print(f)
list(a = f, b = 2); list(f)
#-- print-ignores-format-methods
f <- structure(1:2, class = "foo"); format.foo <- function(x, ...) "FMT"; toString.foo <- function(x, ...) "TS"; f; list(f)
#-- extract-methods
f <- structure(1:2, class = "foo"); "[.foo" <- function(x, i, ...) { cat("sub", missing(i), nargs(), "\n"); if (missing(i)) "all" else unclass(x)[i] }; f[2]; f[]; f[[1]]; "[[.foo" <- function(x, i) "dbl"; f[[1]]; "$.foo" <- function(x, name) name; f$abc; h <- "q"; f$h
#-- replacement-methods
f <- structure(1:2, class = "foo"); "$<-.foo" <- function(x, name, value) { cat("set", name, value, "\n"); x }; f$a <- 3; "[<-.foo" <- function(x, i, value) { cat("sub<-", i, value, "\n"); x }; f[2] <- 9; "names<-.foo" <- function(x, value) { cat("nm\n"); x }; names(f) <- c("a", "b"); unclass(f)
#-- ops-methods
f <- structure(1:2, class = "foo"); "+.foo" <- function(e1, e2) { cat("plus", nargs(), missing(e2), class(e1), class(e2), "\n"); 1 }; f + 1; 1 + f; f + f
Ops.bar <- function(e1, e2) { cat(.Generic, nargs(), "\n"); get(.Generic)(unclass(e1), unclass(e2)) }; k <- structure(4, class = "bar"); k * 2; k < 3; k == 4
"-.neg" <- function(e1, e2) if (missing(e2)) "neg" else "sub"; -structure(1, class = "neg")
#-- math-summary-groups
k <- structure(4, class = "bar"); Math.bar <- function(x, ...) { cat("Math", .Generic, "\n"); get(.Generic)(unclass(x), ...) }; sqrt(k); round(k, 1); abs(k); cumsum(k); Summary.bar <- function(..., na.rm = FALSE) { cat("Summary", .Generic, "\n"); 7 }; max(k); range(k); sum(k, 1)
#-- other-generics
f <- structure(1:2, class = "foo"); summary.foo <- function(object, ...) structure(list(n = length(unclass(object))), class = "summary.foo"); print.summary.foo <- function(x, ...) cat("n =", x$n, "\n"); summary(f); s <- summary(f); s; s$n; length.foo <- function(x) 10L; length(f); mean.foo <- function(x, ...) "m"; mean(f); as.character.foo <- function(x, ...) c("p", "q"); as.character(f); c.foo <- function(...) nargs(); c(f, 1); c(1, f); unique.foo <- function(x, ...) "u"; unique(f); t.foo <- function(x) "t"; t(f)
#-- nargs-of-forwarded-and-empty
f <- function(...) nargs(); g <- function(...) f(...); g(); g(1, 2); g(1, x = 3); h <- function(x, i, j) nargs(); h(1, ); h(1, , 2); r <- function(n, a) { if (n == 0) nargs() else Recall(n - 1) }; r(1, 2)
#-- user-default-methods
f <- structure(1:3, class = "foo"); c.default <- function(...) "D"; c(f); length.default <- function(x) 99L; length(f); "[.default" <- function(x, i) "sub"; f[2]; print.default <- function(x, ...) cat("DEF\n"); print(f); f; c(1, 2)
#-- usemethod-omitted-first-argument
f <- function(x = 1) UseMethod("f"); f.numeric <- function(x = 1) "numeric"; f.default <- function(x = 1) "default"; f(); f(2); f("a"); f.NULL <- function(x = 1) "NULL"; f(); f(x = 3)
f <- function(x = 1, y = 2) UseMethod("f"); f.numeric <- function(...) "numeric"; f.character <- function(...) "character"; f.default <- function(...) "default"; f(y = "a"); f(); f(, "a"); f(y = "a", x = 3); f("a", 3); f(y = 3, "a")
f <- function(x = 1, y = 2, z = 3) UseMethod("f"); f(z = "a"); f(z = "a", y = 1); f(y = 1, z = "a"); f <- function(..., x = 1) UseMethod("f"); f(); f(x = "a", 1); f(1, x = "a"); f <- function(x = 1, ...) UseMethod("f"); f(z = "a"); f(z = "a", 2)
f <- function(x = {cat("X\n"); 1}, y = 2) UseMethod("f"); f(); f(y = {cat("Y\n"); "a"}); f <- function(x = 1, y = 2) { x <- "a"; y <- "b"; UseMethod("f") }; f(y = 3); f(); f <- function(x = 1) UseMethod("f", x); f()
f.name <- function(...) "name"; f <- function(x = 1, y = 2) UseMethod("f"); f(, 2); f(y = ); g <- function(...) f(...); g(); g(y = "a"); lapply(list("a"), f, x = 1); lapply(list("a"), f, y = 1)
#-- usemethod-omitted-no-method
h <- function(x = 1, y) UseMethod("h"); tryCatch(h(), error = function(e) conditionMessage(e)); tryCatch(h(, 1), error = function(e) conditionMessage(e)); h()
#-- nextmethod-from-group-method
x <- structure(1:3, class = c("foo", "bar")); Summary.bar <- function(..., na.rm = FALSE) 99; Summary.foo <- function(..., na.rm = FALSE) NextMethod(); sum(x); max.bar <- function(..., na.rm = FALSE) 98; max.foo <- function(..., na.rm = FALSE) NextMethod(); max(x)
x <- structure(1:3, class = c("foo", "bar")); Ops.bar <- function(e1, e2) 99; Ops.foo <- function(e1, e2) NextMethod(); x + 1
#-- nextmethod-from-own-method-skips-groups
x <- structure(1:3, class = c("foo", "bar")); Summary.bar <- function(..., na.rm = FALSE) 99; sum.foo <- function(..., na.rm = FALSE) NextMethod(); sum(x)
#-- recall-nargs
f <- function(n, ...) if (n == 0) nargs() else Recall(n - 1, "foo", "bar"); f(1)
#-- group-variable
Ops.foo <- function(e1, e2) .Group; 1 + structure(2, class = "foo")
#-- method-variable
Ops.foo <- function(e1, e2) .Method; 1 + structure(2, class = "foo")
