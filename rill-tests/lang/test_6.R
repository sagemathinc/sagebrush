#-- sapply-eval-function
f1 <- function(x) x + 1
k <- 9
sapply(expression(f1(1), f1(k)), eval)
h <- function() { k <- 1; sapply(expression(f1(k)), eval) }
h()
#-- sapply-eval-parent-frame
h <- function(d, e) eval(substitute(e), d, parent.frame())
k <- 5
lapply(expression(h(list(a = 1), a + k)), eval)
h <- function(e) eval.parent(substitute(e))
sapply(expression(h(k + 1), h(mean(c(k, 1)))), eval)
h <- function() identical(parent.frame(), globalenv())
sapply(expression(h()), eval)
h <- function() eval(quote(z9 <<- 3), list(a = 1), parent.frame())
r <- sapply(expression(h()), eval)
z9
#-- return-loop-parse
eval(parse(text = "for (i in 1:3) if (i == 2) return(i)\n'end'"))
i
#-- return-loop-evalq
evalq({ s <- 0; for (i in 1:10) { s <- s + i; if (s > 5) return(s) }; -1 })
s
#-- return-loop-top
for (i in 1:3) return(i)
i
x <- for (i in 1:3) return(i)
x
i <- 0
while (i < 3) { i <- i + 1; if (i == 2) return(i) }
i
repeat return(5)
i
#-- return-loop-nested
for (k in 1:2) { for (i in 1:3) return(7); print(k) }
c(i, k)
eval(quote({ for (k in 1:2) { for (i in 1:3) return(7); print(k) }; 9 }))
c(i, k)
#-- return-loop-global
f <- function() { eval(quote(for (j in 1:3) return(j)), globalenv()); 5 }
f()
j
h <- function(e) { eval.parent(e); 6 }
h(quote(for (j in 2:3) return(j)))
j
x <- eval(quote(for (i in 1:3) return(i)))
x
#-- return-loop-other-env
f <- function() { for (i in 1:3) return(i); 9 }
f()
f <- function() { eval(quote({ for (i in 1:3) return(i); 9 })) }
f()
eval(quote({ for (i in 1:3) return(i); 9 }), list(a = 1))
local({ for (i in 1:3) return(i); 9 })
with(list(a = 1), { for (i in 1:3) return(a); 9 })
#-- return-loop-value
for (i in 1:3) { x <- 1:3; x[[i]] <- return(i) }
i
for (i in 1:3) sum(return(i))
i
for (i in return(3)) 1
i
while (return(FALSE)) 1
for (i in 1:3) match(return(i), 1)
i
#-- return-loop-promise
f1 <- function(x) x
f1({ for (i in 1:3) return(i); 5 })
i
tryCatch({ for (i in 1:3) return(i); 5 }, error = function(e) 6)
for (i in 1:3) tryCatch(return(i), error = function(e) cat(conditionMessage(e), "\n"))
i
eval(quote({ for (i in 1:3) f1(return(i)); 4 }))
for (i in 1:3) f1(return(i))
#-- return-loop-eval
eval(quote({ for (i in 1:3) { eval(1); return(i) }; 4 }))
for (i in 1:3) eval(quote(return(i)))
i
for (i in 1:3) { eval(1); return(i) }
#-- return-top
return({ cat("a\n"); 3 })
#-- return-top-error
return(stop("s"))
#-- return-argument
f1 <- function(x) x
f2 <- function(y) f1(y)
f2(return(3))
#-- return-with
with(list(a = 1), return(a))
eval(quote({ with(list(a = 1), return(a)); 9 }))
f <- function() { x <- bquote(b + .(return(3))); x }
f()
#-- unless-next
unless <- function(cond, e) { if (!cond) eval(substitute(e), parent.frame()) }
for (i in 1:4) { unless(i != 3, next); print(i) }
for (i in 1:4) { unless(i != 3, break); print(i) }
i
#-- unless-next-function
unless <- function(cond, e) { if (!cond) eval(substitute(e), parent.frame()) }
f <- function() { for (i in 1:4) { unless(i != 3, next); print(i) }; i }
f()
f <- function() { i <- 0; while (i < 5) { i <- i + 1; unless(i != 3, break) }; i }
f()
f <- function() { i <- 0; repeat { i <- i + 1; unless(i < 3, break) }; i }
f()
#-- helper-no-context
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
for (i in 1:3) g()
#-- helper-no-context-function
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
f <- function() { for (i in 1:3) g(); i }
f()
#-- helper-context
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
id <- function(x) 1
for (i in 1:3) { eval(1); g() }
i
for (i in 1:3) { if (i == 5) id(break); g() }
i
f <- function() { for (i in 1:3) { if (i == 5) x <- break; n(); print(i) }; i }
f()
for (i in 1:3) eval(quote(g()))
i
#-- helper-context-not
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
for (i in 1:3) { eval.parent(1); if (i == 5) break; for (j in 1) eval(1); g() }
#-- helper-context-outer
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
for (i in 1:3) { eval(1); for (j in 1:3) g(); cat("after\n") }
c(i, j)
for (i in 1:3) { eval(1); for (j in 1:3) n(); cat("after\n") }
c(i, j)
for (i in 1:2) { for (j in 1:3) { eval(1); g() }; cat("after", i, "\n") }
#-- helper-eval-env
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
eval(quote({ for (i in 1:3) g(); i }), list(a = 1))
f <- function() { eval(quote(for (i in 1:3) g())); i }
f()
evalq({ for (i in 1:3) g(); i }, new.env())
local({ for (i in 1:3) g(); i })
h <- function(e) eval(substitute(e), parent.frame())
f <- function() { h(for (i in 1:3) g()); i }
f()
f <- function() { on.exit(for (i in 1:3) { g() }); on.exit(print(i), add = TRUE); 1 }
f()
#-- helper-eval-global
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
eval(quote({ for (i in 1:3) g(); i }))
#-- helper-quote
h <- function(e) eval(e, parent.frame())
for (i in 1:3) { eval(1); h(quote(break)) }
i
h <- function(e) eval.parent(e)
for (i in 1:3) { eval(1); h(quote(break)) }
i
f <- function() { p <- environment(); for (i in 1:3) eval(quote(eval(quote(break), p)), list(a = 1)); i }
f()
f <- function() { for (i in 1:3) eval(quote(break), list(a = 1)); i }
f()
#-- helper-global
g <- function() evalq(next, globalenv())
g()
#-- helper-promise
id <- function(x) x
f <- function() { for (i in 1:3) { id(break) }; i }
f()
f <- function(b = break) { for (i in 1:3) { eval(1); b }; i }
f()
f <- function(b = break) { for (i in 1:3) b; i }
f()
#-- helper-trycatch
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
for (i in 1:3) { eval(1); tryCatch(g(), error = function(e) cat("E\n")) }
i
for (i in 1:3) tryCatch(g(), error = function(e) cat("E\n"))
i
h <- function() { on.exit(cat("exit\n")); g2() }
g2 <- function() evalq(break, parent.frame(2))
for (i in 1:3) { eval(1); h() }
i
#-- helper-sequence
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
for (i in 1:3) { eval(1); for (j in g()) 1 }
i
for (i in 1:3) { eval(1); for (j in c(break)) 1 }
i
eval(quote({ for (i in 1:3) for (j in eval(quote(break))) 0; i }), list(a = 1))
#-- helper-sequence-not
g <- function() evalq(break, parent.frame())
n <- function() evalq(next, parent.frame())
for (i in 1:3) for (j in g()) 1
#-- deep-substitute
f <- function(n) if (n == 0) quote(x) else substitute(1 + a, list(a = f(n - 1)))
length(all.names(f(400)))
#-- deep-sums
f <- function(n) if (n == 0) 0 else 1 + colSums(matrix(f(n - 1), 1, 1))
f(400)
f <- function(n) if (n == 0) 0 else 1 + rowMeans(matrix(f(n - 1), 1, 1))
f(400)
#-- deep-local
f <- function(n) if (n == 0) new.env() else { local(1, envir = f(n - 1)); new.env() }
is.environment(f(400))
f <- function(n) if (n == 0) globalenv() else { delayedAssign("q", 1, f(n - 1)); globalenv() }
is.environment(f(400))
f <- function(n) if (n == 0) list(a = 1) else { e <- list2env(f(n - 1)); list(a = n) }
f(400)$a
#-- deep-aggregate
f <- function(n) if (n == 0) 1 else aggregate(1, by = list(f(n - 1)), FUN = sum)[[2]]
f(90)
#-- deep-replace
h <- function(n, p) { if (n > 0) p[1] <- 2; p }
f <- function(n) if (n == 0) 1 else h(n, f(n - 1))
f(250)
#-- sums-forcing
f <- function() rowSums(matrix(1), na.rm = stop("a"))
tryCatch(f(), error = function(e) conditionMessage(e))
for (i in 1:3) substitute(a, break)
i
for (i in 1:3) colSums(break)
i
f <- function() { colSums(return(3)); 4 }
f()
f <- function() { substitute(a, return(3)); 4 }
f()
for (i in 1:3) local(1, envir = break)
i
f()
#-- sums-error
f <- function() rowSums(matrix(1), na.rm = stop("a"))
f()
#-- substitute-warning
f <- function() substitute(a, list(a = as.integer("z")))
f()
