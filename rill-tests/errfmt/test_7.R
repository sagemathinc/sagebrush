# Rill corpus: the call R names when an error or warning arises while a builtin's `...` arguments, forwarded from a
# closure's own `...`, are forced: the call as written (mean(...)), never the expanded promises.  Each case runs in a
# fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- dots-forward-mean
f <- function(...) mean(...); f(stop("x"))
#-- dots-forward-sum
f <- function(...) sum(...); f(stop("x"))
#-- dots-forward-paste
f <- function(...) paste(...); f(stop("x"))
#-- dots-forward-lapply
f <- function(...) lapply(...); f(stop("x"), function(i) i)
#-- dots-forward-lapply-fun
f <- function(...) lapply(1:2, ...); f(function(i) stop("x"))
#-- dots-forward-alias
f <- function(...) { m <- mean; m(...) }; f(stop("x"))
#-- dots-forward-nested
g <- function(...) mean(...); f <- function(...) g(...); f(stop("x"))
#-- dots-forward-coercion-warning
f <- function(...) as.integer(...); f("a")
#-- dots-forward-mean-warning
f <- function(...) mean(...); f("a")
#-- dots-forward-ok
f <- function(...) mean(...); f(1:4)
