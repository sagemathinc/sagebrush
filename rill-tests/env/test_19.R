#-- with-1
with(list(a=1), identical(parent.frame(), globalenv()))
#-- with-2
f <- function(d) with(d, {g <- function() parent.frame(); identical(g(), environment())}); f(list(a=1))
#-- with-3
with(list(a=1), {g <- function() get("a", envir=parent.frame()); g()})
#-- with-4
g <- function() get("a", envir=parent.frame()); with(list(a=1), g())
#-- with-5
g <- function() exists("a", envir=parent.frame(), inherits=FALSE); with(list(a=1), g())
#-- with-6
g <- function(e=parent.frame()) ls(e); with(list(a=1,b=2), g())
#-- with-7
g <- function() assign("z", 5, envir=parent.frame()); with(list(a=1), {g(); z})
#-- with-8
g <- function(x) eval(quote(a), parent.frame()); with(list(a=3), g(1))
#-- with-9
f <- function(d) {k <- 7; with(d, get("k", envir=parent.frame()))}; tryCatch(f(list(a=1)), error=function(e) conditionMessage(e))
#-- with-10
f <- function(d) {k <- 7; with(d, exists("k", envir=parent.frame(), inherits=FALSE))}; f(list(a=1))
#-- with-11
f <- function(d) {k <- 7; with(d, ls(parent.frame()))}; f(list(a=1))
#-- with-12
f <- function(d) {k <- 7; with(d, ls(parent.frame(2)))}; f(list(a=1))
#-- with-13
f <- function(d) {k <- 7; with(d, ls(parent.frame(3)))}; f(list(a=1))
#-- with-14
g <- function() parent.frame(); e <- with(list(a=4), g()); e$a
#-- with-15
g <- function() environmentName(parent.frame()); with(NULL, g())
#-- with-16
g <- function() environmentName(parent.frame(2)); with(list(a=1), g())
#-- with-17
g <- function() a; tryCatch(with(list(a=1), g()), error=function(e) conditionMessage(e))
#-- with-18
g <- function() evalq(a, parent.frame()); subset(data.frame(a=1:3), g() > 1)
#-- with-19
g <- function() get("a", parent.frame()); within(data.frame(a=1:2), b <- g()*2)
#-- with-20
g <- function() get("a", parent.frame()); transform(data.frame(a=1:2), b=g()*2)
#-- with-21
g <- function() eval.parent(quote(a)); with(list(a=6), g())
#-- with-22
h <- function() parent.frame(); g <- function() identical(h(), environment()); with(list(a=6), g())
#-- with-23
g <- function() local(parent.frame()); class(with(list(a=6), g()))
#-- with-25
g <- function() eval(quote(a), parent.frame()); f <- function(d) {a <- 9; with(d, g())}; f(list(a=2)); f(list(b=2))
#-- with-26
f <- function(d) {k <- 7; with(d, sapply(1:2, function(i) i * k))}; f(list(a=1))
#-- with-27
g <- function() parent.frame()$a; with(data.frame(a=1:2), g())
#-- with-28
g <- function() {p <- parent.frame(); p$a <- 10; NULL}; with(list(a=1), {g(); a})
#-- with-more-1
g <- function() get("a", parent.frame()); h <- function(x) x * 2; with(list(a=4), h(g()))
#-- with-more-2
g <- function() get("a", parent.frame()); with(list(a=4), sum(g(), g()))
#-- with-more-3
g <- function() get("a", parent.frame()); tryCatch(with(list(b=4), g()), error = function(e) conditionMessage(e))
#-- with-more-4
g <- function(v) eval(substitute(v), parent.frame()); with(data.frame(a=1:3), g(a + 1))
#-- with-more-5
g <- function(e = parent.frame()) e$a; with(list(a = "z"), g())
#-- with-more-6
g <- function(env = parent.frame()) assign("n", 1, envir = env); with(list(n = 5), {g(); n})
#-- with-more-7
n <- 9; g <- function(env = parent.frame()) assign("n", 1, envir = env); with(list(m = 5), {g(); n}); n
#-- with-more-8
g <- function() parent.frame(); identical(with(list(m = 5), g()), globalenv())
#-- with-more-9
g <- function() parent.frame(); identical(parent.env(with(list(m = 5), g())), globalenv())
#-- with-more-10
g <- function() parent.frame(); f <- function() {q <- 3; identical(parent.env(with(list(m = 5), g())), environment())}; f()
#-- with-more-11
g <- function() parent.frame(); identical(with(NULL, g()), globalenv())
#-- with-more-12
g <- function() parent.frame(); f <- function() identical(with(NULL, g()), environment()); f()
#-- with-more-13
g <- function() sort(ls(parent.frame())); f <- function() {q <- 3; with(NULL, g())}; f()
#-- with-more-14
g <- function() eval.parent(quote(a + b)); b <- 10; with(data.frame(a = 1:2), g())
#-- with-more-15
g <- function() {assign("a", 100, envir = parent.frame()); invisible()}; d <- list(a = 1); with(d, {g(); a}); d$a
#-- with-more-16
g <- function() assign("w", 7, envir = parent.frame()); within(data.frame(a = 1:2), g())
#-- with-more-17
g <- function() rm("a", envir = parent.frame()); within(data.frame(a = 1:2, b = 3:4), g())
#-- with-more-18
g <- function() stop("bad"); h <- function() {parent.frame(); g()}; with(list(a = 1), h())
#-- with-more-19
h <- function() {parent.frame(); warning("careful"); 1}; with(list(a = 1), h())
#-- with-more-22
h <- function() {parent.frame(); 1}; with(list(a = 1), {h(); log(-1)})
#-- with-more-23
h <- function() {parent.frame(); invisible(3)}; with(list(a = 1), h())
#-- with-more-24
h <- function() {parent.frame(); 1}; f <- function() {with(list(a = 1), {h(); return(5)}); 6}; f()
#-- with-more-25
h <- function() {parent.frame(); 1}; for (i in 1:3) {with(list(a = 1), {h(); print(i)})}
#-- with-more-26
h <- function() get("i", parent.frame()); for (i in 1:2) print(with(list(a = 1), h()))
#-- with-more-27
g <- function(x) mget(x, envir = parent.frame()); with(data.frame(a = 1:2, b = 3:4), g(c("a", "b")))
#-- with-more-29
glue0 <- function(s) eval(parse(text = s), envir = parent.frame()); with(data.frame(a = 1:3), glue0("mean(a)"))
#-- with-more-30
g <- function() get("a", parent.frame()); with(data.frame(a = 1:2), with(list(b = 2), g() * b))
#-- with-more-31
g <- function() get("b", parent.frame()); with(data.frame(a = 1:2), with(list(b = 2), g() * a))
#-- with-more-32
g <- function() get("a", parent.frame()); sapply(list(list(a = 1), list(a = 2)), function(d) with(d, g()))
#-- with-more-33
g <- function() get("a", parent.frame()); sapply(list(list(a = 1), list(a = 2)), with, g())
#-- with-more-34
g <- function() get("a", parent.frame()); with(data.frame(a = 1:2), sapply(1:2, function(i) g()[i]))
#-- with-more-35
g <- function() ls(parent.frame()); with(data.frame(a = 1:2, b = 1:2), {z <- 1; g()})
#-- with-more-36
g <- function() get("a", parent.frame()); subset(data.frame(a = 1:4, b = 5:8), g() > 2, select = b)
#-- with-more-37
g <- function(n) parent.frame(n); with(list(a = 1), g(1)$a)
#-- with-more-38
g <- function() environmentName(parent.frame(2)); f <- function() with(list(a = 1), g()); f()
#-- with-more-39
h <- function() get("a", parent.frame(2)); g <- function() h(); with(list(a = 8), g())
#-- with-more-40
h <- function() get("a", envir = parent.frame()); g <- function() {a <- "mine"; h()}; with(list(a = 8), g())
#-- with-more-41
h <- function(e) get("a", envir = e); g <- function() h(parent.frame()); with(list(a = 8), g())
#-- with-more-42
g <- function() get("a", parent.frame()); with(list(a = 8), {g <- function() 0; g()})
#-- with-more-43
g <- 5; f <- function() {g <- function() get("a", parent.frame()); with(list(a = 8), g())}; f()
#-- with-more-44
g <- function() get("a", parent.frame()); with(list(a = 8, g = 3), g() + g)
#-- with-more-45
g <- function() get("a", parent.frame()); with(list(a = 8, g = function() 1), g())
#-- with-more-46
g <- function() get("a", parent.frame()); d <- data.frame(a = 1:2); d$b <- with(d, g() * 3); d
#-- with-more-47
g <- function() missing(x); h <- function(x) with(NULL, missing(x)); h()
#-- with-more-48
g <- function() match.arg("me", c("mean", "median")); with(list(a = 1), tryCatch(g(), error = function(e) "err"))
#-- with-more-50
g <- function() {parent.frame(); sys.nframe()}; with(list(a = 1), g())
#-- with-more-52
g <- function(x) {force(parent.frame()); x}; with(list(a = 1), g(a)); with(list(a = 1), g(stop("no")))
#-- with-more-53
g <- function(x) {force(parent.frame()); x}; with(list(a = 1), g(log(-a)))
#-- with-more-54
g <- function(x) {force(parent.frame()); UseMethod("g")}; g.default <- function(x) get("a", parent.frame()); with(list(a = 1), g(1))
#-- with-more-55
g <- function() on.exit(assign("a", 2, envir = e), add = TRUE); k <- function() {e <- parent.frame(); on.exit(assign("a", 2, envir = e)); 0}; with(list(a = 1), {k(); a})
#-- with-more-56
g <- function() get("a", parent.frame()); do.call(with, list(list(a = 3), quote(g())))
#-- with-more-57
g <- function() get("a", parent.frame()); with(list(a = 3), do.call(g, list()))
#-- with-more-58
g <- function() get("a", parent.frame()); with(list(a = 3), do.call("g", list()))
#-- with-more-59
g <- function() get("a", parent.frame()); with(list(a = 3), Recall <- 1)
#-- with-more-60
g <- function() get("a", parent.frame()); with(list(a = 3), tryCatch(g(), error = function(e) 0))
#-- with-more-61
g <- function() get("a", parent.frame()); with(list(a = 3), suppressWarnings(g()))
#-- with-more-62
g <- function() get("a", parent.frame()); with(list(a = 3), g() |> sqrt())
#-- with-more-63
g <- function() get("a", parent.frame()); with(list(a = 3), local(g()))
#-- with-more-64
g <- function() get("a", parent.frame()); with(list(a = 3), local({a <- 4; g()}))
#-- builtin-1
h <- function() parent.frame(); g <- function() identical(h(), environment()); g()
#-- builtin-2
h <- function() parent.frame(); g <- function() {x <- 5; suppressWarnings(h())$x}; g()
#-- builtin-3
h <- function() get("x", parent.frame()); g <- function() {x <- 5; suppressWarnings(h())}; g()
#-- builtin-4
h <- function() get("x", parent.frame()); g <- function() {x <- 5; invisible(h()); sum(h()); length(h()); is.null(h())}; g()
#-- builtin-5
h <- function() get("x", parent.frame()); g <- function() {x <- 5; c(paste(h()), print(h()), rev(h()), mean(h()), max(h()), sort(h()), unique(h()))}; g()
#-- builtin-6
h <- function() get("x", parent.frame()); g <- function() {x <- 5; identical(h(), 5)}; g()
#-- builtin-7
h <- function() get("x", parent.frame()); g <- function() {x <- 5; identical(environment(), 5); identical(h(), 5)}; g()
#-- builtin-9
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame()); g <- function() {y <- 5; h(1)}; g()
#-- builtin-10
h <- function() get("x", parent.frame()); g <- function() {x <- 5; do.call(h, list())}; g()
#-- builtin-11
h <- function() get("x", parent.frame()); g <- function() {x <- 5; do.call("h", list())}; g()
#-- builtin-12
h <- function() get("x", parent.frame()); g <- function() {x <- 5; is.function(h); isTRUE(all.equal(h(), 5))}; g()
#-- builtin-13
h <- function() get("x", parent.frame()); g <- function() {x <- 5; stopifnot(h() == 5); ifelse(h() > 3, "y", "n")}; g()
#-- builtin-14
h <- function() get("x", parent.frame()); g <- function() {x <- 5; switch("a", a = h()); vapply(1:2, function(i) h2(), 1)}; h2 <- function() get("i", parent.frame()); g()
#-- builtin-16
h <- function() get("x", parent.frame()); g <- function() {x <- 5; suppressWarnings({y <- h(); y})}; g()
#-- builtin-17
h <- function(v) eval.parent(substitute(v)); g <- function() {x <- 5; suppressWarnings(h(x + 1))}; g()
#-- builtin-18
h <- function() get("x", parent.frame()); g <- function() {x <- 5; sprintf("%d", as.integer(h()))}; g()
#-- builtin-19
h <- function() get("x", parent.frame()); g <- function() {x <- 5; capture.output(print(h()))}; g()
#-- builtin-20
h <- function() parent.frame(2); g <- function() {x <- 5; with(NULL, h())}; identical(g(), globalenv())
#-- method-1
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); print(x)}; y <- 1; f()
#-- method-2
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); y <- 1; structure(1, class = "foo")
#-- method-3
length.foo <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); length(x)}; y <- 1L; f()
#-- method-4
"[.foo" <- function(x, i) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); x[1]}; y <- 1L; f()
#-- method-5
"+.foo" <- function(e1, e2) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); x + 1}; y <- 1L; f()
#-- method-6
summary.foo <- function(object, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); summary(x)}; y <- 1L; f()
#-- method-7
format.foo <- function(x, ...) as.character(get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); format(x)}; y <- 1L; f()
#-- method-8
mean.foo <- function(x, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); mean(x)}; y <- 1L; f()
#-- method-9
h <- function(x) UseMethod("h"); h.a <- function(x) {y <- 7; NextMethod()}; h.default <- function(x) get("y", parent.frame()); g <- function() {y <- 5; h(structure(1, class = "a"))}; y <- 1; g()
#-- method-10
h <- function(x) UseMethod("h"); h.a <- function(x) {y <- 7; NextMethod()}; h.b <- function(x) get("y", parent.frame()); g <- function() {y <- 5; h(structure(1, class = c("a", "b")))}; y <- 1; g()
#-- method-11
h <- function(x) {y <- 8; UseMethod("h")}; h.default <- function(x) get("y", parent.frame()); g <- function() {y <- 5; h(1)}; y <- 1; g()
#-- method-12
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame(2)); g <- function() {y <- 5; h(1)}; k <- function() {y <- 6; g()}; y <- 1; k()
#-- method-13
h <- function() get("x", parent.frame()); g <- function(e) {x <- 5; do.call(h, list(), envir = e)}; e <- new.env(); assign("x", 77, envir = e); g(e)
#-- method-14
h <- function() get("x", parent.frame()); g <- function() {x <- 5; do.call("do.call", list(h, list()))}; x <- 1; tryCatch(g(), error = function(e) "err")
#-- method-15
h <- function() get("x", parent.frame()); g <- function() {x <- 5; sapply(1, function(i) {x <- 9; h()})}; x <- 1; g()
#-- method-16
h <- function() get("x", parent.frame()); g <- function() {x <- 5; sapply(1, function(i) h())}; x <- 1; g()
#-- method-17
h <- function(i) get("x", parent.frame()); g <- function() {x <- 5; sapply(1, h)}; x <- 1; g()
#-- method-18
h <- function(i) exists("X", envir = parent.frame(), inherits = FALSE); g <- function() {x <- 5; sapply(1, h)}; g()
#-- method-19
h <- function(i) get("x", parent.frame()); g <- function() {x <- 5; do.call(sapply, list(1, h))}; x <- 1; g()
#-- method-20
h <- function(...) get("x", parent.frame()); g <- function() {x <- 5; Reduce(h, 1:3)}; x <- 1; g()
#-- method-21
h <- function(...) get("x", parent.frame()); g <- function() {x <- 5; outer(1:2, 1:2, h)}; x <- 1; tryCatch(g(), error = function(e) "err")
#-- method-22
h <- function() get("x", parent.frame()); g <- function() {x <- 5; suppressWarnings(suppressWarnings(h()))}; x <- 1; g()
#-- method-23
h <- function() get("x", parent.frame()); g <- function(v) {x <- 5; suppressWarnings(v)}; x <- 1; g(h())
#-- method-24
h <- function() get("x", parent.frame()); g <- function(v) {x <- 5; identical(v, 5)}; k <- function() {x <- 6; g(h())}; x <- 1; k()
#-- method-25
h <- function() get("x", parent.frame()); g <- function() {x <- 5; tryCatch(stop("a"), error = function(e) h())}; x <- 1; g()
#-- method-26
h <- function(e) get("x", parent.frame()); g <- function() {x <- 5; tryCatch(stop("a"), error = h)}; x <- 1; g()
#-- method-27
h <- function(e) get("x", parent.frame()); g <- function() {x <- 5; tryCatch(1, finally = print(h()))}; x <- 1; g()
#-- method-28
h <- function(e) get("x", parent.frame()); g <- function() {x <- 5; on.exit(print(h())); 0}; x <- 1; g()
#-- method-29
h <- function(e) get("x", parent.frame()); g <- function() {x <- 5; suppressWarnings((function() h())())}; x <- 1; g()
#-- method-30
g <- function() {x <- 5; suppressWarnings((function() get("x", parent.frame()))())}; x <- 1; g()
#-- method-31
h <- function(e) get("x", parent.frame()); g <- function() {x <- 5; ifelse(h() > 2, h(), 0)}; x <- 1; g()
#-- method-32
h <- function(e) get("x", parent.frame()); g <- function() {x <- 5; do.call(paste, list(quote(h()), "a"))}; x <- 1; g()
#-- method-33
h <- function(v) v; k <- function() get("x", parent.frame()); g <- function() {x <- 5; do.call(h, list(quote(k())))}; x <- 1; g()
#-- method-34
h <- function() get("x", parent.frame()); g <- function() {x <- 5; assign("z", h()); get("z")}; x <- 1; g()
#-- method-35
h <- function() parent.frame(2); g <- function() {x <- 5; suppressWarnings(h())}; k <- function() {x <- 8; get("x", g())}; x <- 1; k()
#-- method-36
h <- function() get("x", parent.frame(2)); g <- function() {x <- 5; do.call(h, list())}; k <- function() {x <- 8; g()}; x <- 1; k()
#-- method-37
h <- function() get("x", parent.frame()); with(NULL, h()); x <- 1; with(NULL, h())
#-- method-38
h <- function() get("x", parent.frame()); x <- 1; with(list(x = 2), with(NULL, h()))
#-- method-39
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame()); with(list(y = 2), h(1))
#-- method-41
h <- function(x, ...) UseMethod("h"); h.default <- function(x, ...) stop("bad ", x); with(list(y = 2), h(y))
#-- method-42
h <- function() get("x", parent.frame()); g <- function() {x <- 5; message(h()); warning(h())}; x <- 1; tryCatch(g(), warning = function(w) conditionMessage(w))
#-- method-43
h <- function() get("x", parent.frame()); g <- function() {x <- 5; stop("v", h())}; x <- 1; tryCatch(g(), error = function(w) conditionMessage(w))
#-- method-44
h <- function() get("x", parent.frame()); g <- function() {x <- 5; bquote(a + .(h()))}; x <- 1; g()
#-- method-46
"h<-" <- function(x, value) {x[1] <- get("y", parent.frame()); x}; g <- function() {y <- 5; z <- 1:3; h(z) <- 2; z}; y <- 1; g()
#-- method-47
h <- function() get("x", parent.frame()); g <- function() {x <- 5; matrix(h(), 2, 2); vapply(1:2, function(j) h() * j, 1)}; h2 <- 1; x <- 1; g()
#-- method-48
h <- function(i) get("x", parent.frame()); g <- function() {x <- 5; Filter(h, 1:3); Map(h, 1)}; x <- 1; g()
#-- method-49
h <- function() get("x", parent.frame()); g <- function() {x <- 5; d <- data.frame(q = 1:2); d$w <- h(); transform(d, v = h())}; x <- 1; g()
#-- method-50
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame()); y <- 1; sapply(1:2, h)
#-- method-51
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame()); y <- 1; g <- function() {y <- 3; do.call(h, list(1))}; g()
#-- method-52
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame()); y <- 1; g <- function() {y <- 3; suppressWarnings(h(1))}; g()
#-- generic-1
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); invisible(sapply(list(x), print))}; y <- 1; f()
#-- generic-2
length.foo <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); sapply(list(x), length)}; y <- 1L; f()
#-- generic-3
as.character.foo <- function(x, ...) as.character(get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); paste(x)}; y <- 1L; f()
#-- generic-4
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); print(list(x))}; y <- 1; f()
#-- generic-5
format.foo <- function(x, ...) as.character(get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); d <- data.frame(a = 1); format(list(x))}; y <- 1L; f()
#-- generic-6
summary.foo <- function(object, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); lapply(list(x), summary)}; y <- 1L; f()
#-- generic-7
"[.foo" <- function(x, i) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1:3, class = "foo"); head(x, 2)}; y <- 1L; f()
#-- generic-8
"[.foo" <- function(x, i) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1:3, class = "foo"); sapply(1:2, function(i) x[i])}; y <- 1L; f()
#-- generic-9
"==.foo" <- function(e1, e2) get("y", parent.frame()); f <- function() {y <- TRUE; x <- structure(1, class = "foo"); if (x == 2) "yes" else "no"}; y <- FALSE; f()
#-- generic-10
"$.foo" <- function(x, name) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(list(a = 1), class = "foo"); x$a}; y <- 1L; f()
#-- generic-11
"$<-.foo" <- function(x, name, value) {cat(get("y", parent.frame()), "\n"); x}; f <- function() {y <- 5L; x <- structure(list(a = 1), class = "foo"); x$a <- 3; 0}; y <- 1L; f()
#-- generic-12
"[<-.foo" <- function(x, i, value) {cat(get("y", parent.frame()), "\n"); x}; f <- function() {y <- 5L; x <- structure(list(a = 1), class = "foo"); x[1] <- 3; 0}; y <- 1L; f()
#-- generic-13
sort.foo <- function(x, decreasing = FALSE, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); sort(x)}; y <- 1L; f()
#-- generic-14
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); do.call(print, list(x))}; y <- 1; f()
#-- generic-15
length.foo <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); do.call(length, list(x))}; y <- 1L; f()
#-- generic-16
length.foo <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); do.call("length", list(x))}; y <- 1L; f()
#-- generic-17
length.foo <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); seq_along(x)}; y <- 1L; f()
#-- generic-18
print.foo <- function(x, ...) {cat(get("y", parent.frame()), "\n"); invisible(x)}; print.bar <- function(x, ...) {y <- 9; NextMethod()}; f <- function() {y <- 5; x <- structure(1, class = c("bar", "foo")); print(x)}; y <- 1; f()
#-- generic-19
rep.foo <- function(x, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); c(rep(x, 2), rev(1:2))}; y <- 1L; f()
#-- generic-20
c.foo <- function(...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); c(x, 2)}; y <- 1L; f()
#-- generic-21
c.foo <- function(...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); Reduce(c, list(x, x))}; y <- 1L; f()
#-- generic-22
unique.foo <- function(x, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); unique(x)}; y <- 1L; f()
#-- generic-23
length.foo <- function(x) get("y", parent.frame()); with(list(y = 4L), length(structure(1, class = "foo")))
#-- generic-24
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); y <- 1; with(list(y = 4L), print(structure(1, class = "foo")))
#-- generic-25
as.character.foo <- function(x, ...) as.character(get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); as.character(x)}; y <- 1L; f()
#-- generic-27
levels.foo <- function(x) as.character(get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); nlevels(x); levels(x)}; y <- 1L; f()
#-- generic-28
levels.foo <- function(x) rep("a", get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); nlevels(x)}; y <- 1L; f()
#-- generic-29
dim.foo <- function(x) rep(get("y", parent.frame()), 2); f <- function() {y <- 5L; x <- structure(1, class = "foo"); c(nrow(x), dim(x))}; y <- 1L; f()
#-- generic-30
as.data.frame.foo <- function(x, ...) data.frame(a = get("y", parent.frame())); f <- function() {y <- 5L; x <- structure(1, class = "foo"); as.data.frame(x)}; y <- 1L; f()
#-- generic-31
print.foo <- function(x, ...) cat(get("y", parent.frame(2)), "\n"); g <- function() {y <- 6; f()}; f <- function() {y <- 5; x <- structure(1, class = "foo"); print(x)}; y <- 1; g()
#-- generic-32
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); suppressWarnings(print(x))}; y <- 1; f()
#-- generic-33
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); capture.output(print(x))}; y <- 1; f()
#-- generic-34
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); capture.output(x)}; y <- 1; f()
#-- generic-35
mean.foo <- function(x, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); tapply(1:2, 1:2, function(i) mean(x))}; y <- 1L; f()
#-- generic-36
mean.foo <- function(x, ...) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); sapply(list(x), mean)}; y <- 1L; f()
#-- generic-37
Ops.foo <- function(e1, e2) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); outer(x, 1:2, "+")}; y <- 1L; tryCatch(f(), error = function(e) "err")
#-- generic-38
Ops.foo <- function(e1, e2) get("y", parent.frame()); f <- function() {y <- 5L; x <- structure(1, class = "foo"); Reduce(`+`, list(x, x))}; y <- 1L; tryCatch(f(), error = function(e) "err")
#-- generic-39
h <- function(x) UseMethod("h"); h.default <- function(x) get("y", parent.frame()); h.a <- function(x) {y <- 3; h.default(x)}; y <- 1; h(structure(1, class = "a"))
#-- generic-40
print.foo <- function(x, ...) print(unclass(x)); print.bar <- function(x) cat(exists("zz", envir = parent.frame(), inherits = FALSE), "\n"); f <- function() {zz <- 1; for (i in 1:2) print(structure(1, class = "bar"))}; f()
#-- generic-41
print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; x <- structure(1, class = "foo"); return(print(x))}; g <- function() {y <- 6; f()}; y <- 1; g()
#-- generic-42
h <- function() get("y", parent.frame()); f <- function() {y <- 5; return(h())}; g <- function() {y <- 6; f()}; y <- 1; g()
#-- generic-43
length.foo <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; return(length(structure(1, class = "foo")))}; g <- function() {y <- 6L; f()}; y <- 1L; g()
#-- generic-44
m <- function(x) UseMethod("m"); m.default <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; return(m(1))}; g <- function() {y <- 6L; f()}; y <- 1L; g()
#-- generic-45
m <- function(x) UseMethod("m"); m.default <- function(x) get("y", parent.frame()); f <- function() {y <- 5L; sapply(1:2, m)}; y <- 1L; f()
#-- generic-46
print.a <- function(x, ...) NextMethod(); print.foo <- function(x, ...) cat(get("y", parent.frame()), "\n"); f <- function() {y <- 5; sapply(list(structure(1, class = c("a", "foo"))), print); 0}; y <- 1; f()
#-- generic-47
conditionMessage.my <- function(c) as.character(get("y", parent.frame())); f <- function() {y <- 5; e <- structure(class = c("my", "error", "condition"), list(message = "m", call = NULL)); conditionMessage(e)}; y <- 1; f()
#-- generic-48
conditionMessage.my <- function(c) as.character(get("y", parent.frame())); f <- function() {y <- 5; e <- structure(class = c("my", "error", "condition"), list(message = "m", call = NULL)); stop(e)}; y <- 1; f()
#-- caller-1
b<-2; g<-function(i) assign("b",1,parent.frame()); invisible(with(NULL,lapply(1,g))); b
#-- caller-2
b<-2; g<-function(i) assign("b",1,parent.frame()); invisible(with(NULL,tryCatch(stop("no"),error=g))); b
#-- caller-3
b<-2; g<-function() assign("b",1,parent.frame()); invisible(lapply(list(g),do.call,args=list())); b
#-- caller-4
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; sapply(list(g),do.call,args=list())}; f(); f2<-function(){b<-5; Map(do.call,list(g),list(list()))[[1]]}; f2(); f3<-function(){b<-5; mapply(do.call,list(g),MoreArgs=list(args=list()))}; f3()
#-- caller-5
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; do.call(do.call,list(g,list()))}; f(); f4<-function(){b<-5; do.call("do.call",list("g",list()))}; f4()
#-- caller-6
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; d<-do.call; d(g,list())}; f(); f5<-function(){b<-5; suppressWarnings(do.call(g,list()))}; f5()
#-- caller-7
g<-function() ls(parent.frame()); d<-list(1); names(d)<-NA_character_; with(d,g())
#-- caller-8
assign("NA",9); g<-function() get("NA",parent.frame()); d<-list(1); names(d)<-NA_character_; with(d,g()); with(d,`NA`); with(list(a=3),`NA`)
#-- caller-9
d<-list(1,2); names(d)<-c(NA,"b"); with(d,b); with(d,`NA`+b); with(d,ls()); eval(quote(`NA`),d); within(list(a=1),b<-a)$b
#-- caller-11
as.vector.foo<-function(...) get("y",parent.frame()); y<-1; x<-structure(1,class="foo"); g<-function() parent.frame()$x; with(list(y=8,x=x),as.vector(g()))
#-- caller-12
unlist.foo<-function(...) get("y",parent.frame()); y<-1; x<-structure(1,class="foo"); f<-function(){y<-5; unlist(x)}; f(); with(list(y=8,x=x),unlist(x))
#-- caller-13
cbind.foo<-function(...) get("y",parent.frame()); rbind.foo<-cbind.foo; y<-1; x<-structure(1,class="foo"); f<-function(){y<-5; c(cbind(x),rbind(1,x))}; f()
#-- caller-15
as.vector.foo<-function(x,...) {assign("y",99,parent.frame()); 1}; y<-1; x<-structure(3,class="foo"); f<-function(){y<-5; as.vector(x); y}; f(); y
#-- caller-16
g<-function() get("b",parent.frame()); b<-2; with(NULL,g()); f<-function(){b<-5; with(NULL,g())}; f(); f2<-function(){b<-6; with(NULL,suppressWarnings(g()))}; f2(); f3<-function(){b<-7; with(NULL,do.call(g,list()))}; f3()
#-- caller-17
g<-function(i) get("b",parent.frame()); b<-2; f<-function(){b<-5; with(NULL,sapply(1,function(i) g(i)))}; f(); with(NULL,with(NULL,g()))
#-- caller-18
g<-function(i) get("b",parent.frame()); b<-2; f<-function(){b<-5; with(list(b=9),lapply(1,g))}; f()
#-- caller-19
b<-2; g<-function(...) assign("b",1,parent.frame()); invisible(with(NULL,Reduce(g,1:2))); b; invisible(with(NULL,Filter(g,1:2))); b; invisible(with(NULL,withCallingHandlers(warning("x"),warning=function(w) {g(); invokeRestart("muffleWarning")}))); b
#-- caller-20
b<-2; g<-function(...) assign("b",1,parent.frame()); invisible(lapply(list(NULL),with,g())); b; f<-function(){b<-3; lapply(list(1),suppressWarnings); b}; f()
#-- caller-21
b<-2; g<-function(...) {assign("b",1,parent.frame()); 1}; invisible(sapply(1,function(i) {b<-4; do.call(g,list()); b})); b; invisible(vapply(list(g),do.call,1,args=list())); b
#-- caller-22
b<-2; g<-function(...) {assign("b",1,parent.frame()); 1}; tryCatch(stop("q"),error=function(e) {b<-4; g(); print(b)}); b; invisible(Reduce(function(a,h) do.call(h,list()),list(1,g))); b; r<-try(do.call(g,list())); b
#-- caller-23
g<-function() get("b",parent.frame()); b<-2; f<-function(q){b<-5; with(NULL,g())}; f(); f1<-function(q){b<-5; with(NULL,lapply(1,function(i) g()))[[1]]}; f1(); f2<-function(){b<-5; tryCatch(with(NULL,g()),error=function(e) 0)}; f2(); f3<-function(){b<-5; tryCatch(do.call(g,list()),finally=1)}; f3()
#-- caller-24
g<-function(x) UseMethod("g"); g.default<-function(x) get("b",parent.frame()); b<-2; f<-function(){b<-5; with(NULL,g(1))}; f(); f1<-function(){b<-5; do.call(g,list(1))}; f1(); f2<-function(){b<-5; do.call("do.call",list("g",list(1)))}; f2()
#-- caller-25
g<-function(x) UseMethod("g"); g.default<-function(x) get("b",parent.frame()); b<-2; f<-function(){b<-5; lapply(list(g),do.call,args=list(1))[[1]]}; f()
#-- caller-26
length.foo<-function(x) get("b",parent.frame()); b<-2L; z<-structure(1,class="foo"); f<-function(){b<-5L; do.call(length,list(z))}; f(); f1<-function(){b<-5L; with(NULL,length(z))}; f1(); f2<-function(){b<-5L; lapply(list(length),do.call,args=list(z))[[1]]}; f2()
#-- caller-27
d<-list(1,2,3); names(d)<-c(NA,"NA","b"); with(d,`NA`); with(d,{rm(`NA`); `NA`}); e<-evalq(environment(),d); get("NA",e); with(d,NA)
#-- caller-29
unlist.foo<-function(...) "m"; as.vector.foo<-function(...) "v"; cbind.foo<-function(...) "c"; x<-structure(list(1),class="foo"); unlist(x); as.vector(x); cbind(x,1); f<-function(){unlist(x)}; f(); sapply(list(x),unlist)
#-- caller-31
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; do.call(function() g(),list())}; f(); f1<-function(h){b<-5; h(g,list())}; f1(do.call); f2<-function(){b<-5; (do.call)(g,list())}; f2(); f3<-function(){b<-5; g|>do.call(list())}; f3()
#-- caller-32
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; sapply(list(g),"do.call",args=list())}; f()
#-- caller-33
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; Reduce(do.call,list(g,list()))}; f()
#-- caller-34
b<-2; g<-function() get("b",parent.frame()); f<-function(){b<-5; outer(1,1,function(i,j) do.call(g,list()))}; f(); f1<-function(){b<-5; tryCatch(stop("a"),error=function(e) do.call(g,list()))}; f1()
#-- caller-35
length.foo<-function(x) get("b",parent.frame()); b<-2L; z<-structure(1,class="foo"); f<-function(){b<-5L; suppressWarnings(length(z))}; f(); f1<-function(){b<-6L; suppressWarnings(do.call(length,list(z)))}; f1(); f2<-function(){b<-7L; do.call("do.call",list("length",list(z)))}; f2()
#-- caller-36
length.foo<-function(x) get("b",parent.frame()); b<-2L; z<-structure(1,class="foo"); f<-function(){b<-5L; sapply(list(z),length)}; f()
#-- caller-37
mean.foo<-function(x,...) get("b",parent.frame()); b<-2L; z<-structure(1,class="foo"); f2<-function(){b<-5L; lapply(list(mean),do.call,args=list(z))[[1]]}; f2(); f<-function(){b<-5L; mean(z)}; f(); f1<-function(){b<-5; with(list(q=1),mean(z))}; f1()
#-- caller-38
mean.foo<-function(x,...) get("b",parent.frame()); b<-2L; z<-structure(1,class="foo"); f<-function(){b<-5L; do.call(mean,list(z))}; f(); f3<-function(){b<-5L; do.call("mean",list(z))}; f3()
#-- caller-39
print.foo<-function(x,...) cat(get("b",parent.frame()),"\n"); b<-2L; z<-structure(1,class="foo"); f<-function(){b<-5L; print(z); do.call(print,list(z)); invisible(lapply(list(z),print))}; f()
#-- caller-40
b <- 2; g <- function(...) assign("b", 1, parent.frame()); invisible(with(list(q = 1), lapply(list(g), do.call, args = list()))); b; f <- function() {b <- 5; with(list(q = 1), do.call(g, list())); b}; f(); b
#-- caller-41
x <- structure(list(1), class = "foo"); unlist.foo <- function(x, ...) UseMethod("k"); k <- function(x, ...) UseMethod("k"); k.foo <- function(x, ...) get("b", parent.frame()); b <- 2; f <- function() {b <- 5; k(x)}; f(); f2 <- function() {b <- 5; unlist(x)}; f2()
