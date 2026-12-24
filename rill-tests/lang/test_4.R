#-- values
x <- 2; eval(quote(x + 1)); eval(5); eval("a"); eval(NULL); eval(as.name("x")); eval(quote(x <- 3)); x
#-- expression-last
eval(expression(1, 2, 3)); eval(expression(x <- 1, x + 1)); eval(expression()); eval(expression(x, y), list(x = 1, y = 2))
#-- expression-visible
eval(expression(1, invisible(2))); eval(expression(invisible(1), 2)); eval(expression(1, y <- 2)); y
#-- visible
eval(quote(invisible(3))); eval(quote((invisible(3)))); eval(quote({1; invisible(2)})); eval(quote(if (FALSE) 1)); x <- eval(quote(invisible(3))); x
#-- parse-text
eval(parse(text = "x <- 1; x + 1")); eval(parse(text = "")); eval(parse(text = c("a <- 2", "b <- a * 3", "b"))); eval(parse(text = "f <- function(a) a^2\nf(4)")); f(5)
#-- nested
eval(eval(quote(quote(1 + 2)))); eval(quote(eval(quote(1 + 2)))); eval(quote(eval(quote(a + b), list(b = 2))), list(a = 1))
#-- substitute-frame
f <- function(d, e) eval(substitute(e), d, parent.frame()); k <- 10; f(list(a = 1, b = 2), a + b + k); g <- function() { k <- 5; f(data.frame(a = 1:3), a * k) }; g()
#-- substitute-own-scope
f <- function(d, e) { k <- 100; eval(substitute(e), d) }; k <- 1; f(list(a = 1), a + k)
#-- subset-like
df <- data.frame(x = 1:4); mysub <- function(d, cond) { r <- eval(substitute(cond), d, parent.frame()); d[r, , drop = FALSE] }; mysub(df, x > 2)
#-- with-like
df <- data.frame(x = 1:4); mywith <- function(d, e) eval(substitute(e), d, enclos = parent.frame()); f <- function() { k <- 2; mywith(df, mean(x) * k) }; f()
#-- environment
e <- new.env(); assign("x", 5, envir = e); eval(quote(x * 2), e); eval(quote(y <- x + 1), e); get("y", envir = e); exists("y")
#-- list-assign-lost
l <- list(a = 1); eval(quote(a <- 5), l); l$a; exists("a"); eval(quote({b <- a + 1; b * 2}), list(a = 3)); exists("b")
#-- data-frame-assign-lost
d <- data.frame(a = 1:3); eval(quote(a <- a * 2L), d); d; eval(quote({ a <- a * 2L; data.frame(a) }), d)
#-- null-envir
h <- function() { x <- 7; eval(quote(x), NULL) }; x <- 3; h(); eval(quote(y <- 1), NULL); y
#-- superassign
x <- 0; h <- function() { x <- 1; eval(quote(x <<- 9), list(x = 5)); x }; h(); x; eval(quote(x <<- 2), list(a = 1)); x
#-- local-assign
x <- 0; h <- function() { x <- 1; eval(quote(x <- 9)); x }; h(); x; x <- 1:3; h <- function() { eval(quote(x[2] <- 10L)); x }; h(); x
#-- closure-keeps-data
fn <- eval(quote(function(z) z + a), list(a = 10)); fn(1); a <- 3; fn(1); counter <- eval(quote(function() { n <<- n + 1; n }), list(n = 0)); counter(); counter()
#-- names-order
eval(quote({ z <- 1; y <- 2; names(environment()) }), list(b = 1, a = 2, c = 3)); eval(quote(ls()), list(b = 1, a = 2))
#-- repeated-and-unnamed
eval(quote(a), list(a = 1, a = 2)); eval(quote(c), list(1, 2, c = 3)); eval(quote(c(1, 2)), list(c = 3)); eval(quote(f(2)), list(f = function(x) x * 10))
#-- enclos
e <- new.env(); assign("y", 2, envir = e); eval(quote(x + y), list(x = 1), e); eval(quote(y), globalenv(), e)
#-- frame-number
x <- 1; h <- function() { x <- 2; k <- function() { x <- 3; c(eval(quote(x), 0), eval(quote(x), 1), eval(quote(x), 2), eval(quote(x), -1), eval(quote(x), -2)) }; k() }; h()
#-- frame-number-far
h <- function() { x <- 2; eval(quote(x), 9) }; h()
#-- argument-order
eval(enclos = {cat("n "); globalenv()}, envir = {cat("v "); list()}, {cat("e "); quote(cat("run\n"))}); evalq(cat("run\n"), {cat("v "); list()}, {cat("n "); globalenv()})
#-- envir-character
eval(quote(x), "a")
#-- envir-logical
eval(quote(x), TRUE)
#-- envir-two-numbers
eval(quote(x), c(1, 2))
#-- envir-na
eval(quote(x), NA_integer_)
#-- envir-symbol
eval(quote(1), quote(a))
#-- enclos-list
eval(quote(x + y), list(x = 1), enclos = list(y = 2))
#-- expr-missing
eval()
#-- unused-argument
eval(quote(a), list(a = 1), globalenv(), 5)
#-- missing-variable
eval(quote(nosuch))
#-- missing-variable-list
h <- function() eval(quote(nosuch), list(a = 1)); h()
#-- missing-variable-argument
h <- function() eval(nosuch); h()
#-- missing-variable-inner
g <- function(x) x; h <- function() eval(quote(g(nosuch))); h()
#-- missing-function
eval(quote(nofun(1)))
#-- missing-formal
h <- function(x) eval(quote(x)); h()
#-- stop
h <- function(e) eval(e); h(quote(stop("boom")))
#-- stop-argument
h <- function() eval(1, stop("x")); h()
#-- stop-alias
e <- eval; e(quote(stop("a")))
#-- stop-deep
f1 <- function() eval(quote(f2())); f2 <- function() eval(quote(f3())); f3 <- function() eval(quote(stop("deep"))); f1()
#-- primitive-error
eval(quote(1 + "a"), list(a = 1))
#-- warning
h <- function() { warning("one"); eval(quote(warning("two"))); eval(quote(log(-1))); eval(quote(as.integer("a"))) }; h()
#-- caught
tryCatch(eval(quote(stop("boom"))), error = function(e) conditionMessage(e)); eval(quote(tryCatch(stop("b"), error = function(e) paste("got", conditionMessage(e))))); r <- try(eval(parse(text = "1 + 'a'")), silent = TRUE); cat(r)
#-- return
h <- function() { eval(quote(return(1))); 2 }; h(); eval(quote({return(5); 6})); h <- function() { x <- eval(quote({return(1); 3}), list(a = 1)); x + 10 }; h(); eval(quote(return(invisible(1))))
#-- return-promise
h <- function(x) { eval(quote(x)); 7 }; k <- function() { h(return(3)); 4 }; k()
#-- break-next
h <- function() { for (i in 1:3) eval(quote(break)); i }; h(); h <- function() { for (i in 1:3) { eval(quote(next)); print(i) }; i }; h(); for (i in 1:3) eval(quote({ cat(i, ""); if (i == 2) break })); i
#-- break-other-environment
h <- function() { for (i in 1:3) eval(quote(break), list(a = 1)); i }; h()
#-- break-no-loop
h <- function(e) eval(e); for (i in 1:3) h(quote(break))
#-- break-in-sequence
h <- function() for (i in 1:3) for (j in eval(quote(break))) 0; h()
#-- loop-inside
h <- function() { repeat { eval(quote({ for (j in 1:3) if (j == 2) break; print(j) })); break }; 4 }; h(); s <- 0; i <- 0; eval(quote(while (TRUE) { i <- i + 1; if (i > 1000) break; if (i %% 2 == 0) next; s <- s + i })); s
#-- on-exit
h <- function() { on.exit(cat("h\n")); eval(quote({on.exit(cat("bye\n")); cat("body\n"); 1})); cat("after\n") }; h(); eval(quote({on.exit(cat(a, "bye\n")); cat("body\n"); 1}), list(a = 1))
#-- on-exit-error
eval(quote({on.exit(cat("bye\n")); stop("x")}))
#-- on-exit-jumps
eval(quote({ on.exit(return(9)); 1 })); h <- function() { for (i in 1:3) eval(quote({ on.exit(cat("bye ")); next })); i }; h()
#-- parent-frame
k <- function() parent.frame(); h <- function() { e <- new.env(); c(identical(eval(quote(k())), environment()), identical(eval(quote(k()), e), e)) }; h(); names(eval(quote(k()), list(a = 1, b = 2)))
#-- environment-in-eval
h <- function() { e <- environment(); c(identical(eval(quote(environment())), e), identical(eval(quote(parent.env(environment())), list(a = 1)), e)) }; h()
#-- match-call
h <- function(x) identical(eval(quote(match.call())), quote(h(x = 1))); h(1)
#-- missing
h <- function(x) eval(quote(missing(x))); h(); h(1); eval(quote(missing(a)), list(a = 1))
#-- missing-not-argument
h <- function(x) eval(quote(missing(x)), list(a = 1)); h()
#-- recall
h <- function(n) if (n <= 0) 0 else n + eval(quote(Recall(n - 1))); h(3)
#-- promises
delayedAssign("z", {cat("forced\n"); 4}); eval(quote(z)); eval(quote(z)); h <- function(x) eval(quote(x)); h({cat("forced\n"); 4}); a <- 3; h2 <- function(x) eval(x); h2(quote(a + 1))
#-- dots
h <- function(...) eval(quote(sum(...))); h(1, 2, 3); h <- function(...) eval(...); a <- 5; h(quote(a)); h(quote(a), list(a = 6))
#-- evalq
x <- 1; e <- new.env(); assign("x", 5, envir = e); evalq(x + 1, e); evalq(x + 1); evalq(y <- 2, list(x = 3)); evalq(a + x, list(x = 3), list2env(list(a = 1))); h <- function() { x <- 1; k <- function() { evalq(x <- 7, parent.frame()); x }; k(); x }; h()
#-- evalq-error
h <- function() evalq(nosuch); h()
#-- evalq-missing
evalq()
#-- eval-parent
h <- function() { x <- 1; k <- function(e) eval.parent(substitute(e)); k(x + 1) }; x <- 100; h(); h <- function() { x <- 1; k <- function() eval.parent(quote(x <- 7)); k(); x }; h(); x
#-- eval-parent-n
x <- 0; h <- function() { x <- 1; j <- function() { x <- 2; k <- function() eval.parent(quote(x), 2); k() }; j() }; h()
#-- eval-parent-swap
swap <- function(a, b) { t1 <- substitute(a); t2 <- substitute(b); eval.parent(substitute({ tmp <- x; x <- y; y <- tmp }, list(x = t1, y = t2))) }; p <- 1; q <- 2; swap(p, q); p; q
#-- apply
sapply(list(quote(1 + 1), quote(2 * 3)), eval); sapply(expression(a + 1, a * 2), eval, list(a = 5)); lapply(1:2, function(i) eval(quote(i * k), list(k = 10)))
#-- constructed-calls
cl <- call("sum", 1, NA, na.rm = TRUE); eval(cl); cl[[1]] <- as.name("max"); eval(cl); eval(bquote(.(5) + x), list(x = 2)); body2 <- function(f) eval(body(f), list(x = 10)); body2(function(x) x + 1)
#-- in-local
local({ x <- 5; f <- function() eval(quote(x <- 7), parent.frame()); f(); x }); local({ eval(quote(return(3))); 4 }); eval(quote(local({ b <- a; b + 1 })), list(a = 1))
#-- deep
f <- function(n) if (n == 0) "done" else eval(quote(f(n - 1)), list(n = n)); f(100); x <- 1; for (i in 1:300) x <- call("eval", x); eval(x)
#-- infinite-recursion
f <- function() eval.parent(quote(f())); f()
#-- infinite-recursion-caught
f <- function(n) eval(quote(f(n + 1))); tryCatch(f(1), error = function(e) cat("deep\n")); x <- quote(substitute(a, eval(x))); tryCatch(eval(x), error = function(e) cat("deep\n")); eval(quote(1 + 1))
#-- syntax-shadowed
`{` <- function(...) "mine"; eval(expression(1, 2)); eval(quote({ 1 }))
