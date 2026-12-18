# Rill corpus: the header R writes for an error in a method (seq.default, quantile.default, median.default,
# diff.default) or in do.call reached through a closure's forwarded `...`: the call as written, under the method's
# name (seq.default(...)), never the expanded promises (#16660).  Each case runs in a fresh R session; its recorded
# output is test_8.out.json (run.py --regen).
#-- forwarded-seq
f <- function(...) seq(...); f(1, 3, -1)
#-- forwarded-quantile
f <- function(...) quantile(...); f(1:4, 2)
#-- forwarded-median
f <- function(...) median(...); f(factor("a"))
#-- forwarded-diff
f <- function(...) diff(...); f(1:3, lag = 0)
#-- forwarded-do-call
g <- function(x) x; f <- function(...) do.call(...); f("g", 1)
#-- direct-seq
seq(1, 3, -1)
#-- direct-quantile
quantile(1:4, 2)
#-- direct-median
median(factor("a"))
#-- direct-diff
diff(1:3, lag = 0)
#-- forwarded-ok
f <- function(...) seq(...); f(1, 3); g <- function(...) diff(...); g(c(1, 4, 9))
#-- forwarded-missing-x-quantile
f <- function(...) quantile(...); f(probs = 0.5)
#-- forwarded-missing-x-median-named
f <- function(...) median(...); f(na.rm = TRUE)
#-- forwarded-missing-x-median-empty
f <- function(...) median(...); f()
#-- direct-missing-x-quantile
quantile(probs = 0.5)
