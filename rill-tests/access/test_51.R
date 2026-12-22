# Rill corpus: `[[` by TRUE or FALSE, and R's errors for no subscript and for several (R 4.5.3).  Each case runs in a
# fresh R session; its recorded output is test_51.out.json (run.py --regen).
#-- bracket2-true-inexact
c(1, 2)[[TRUE, exact = FALSE]]; c(3, 4)[[TRUE]]; list(5, 6)[[TRUE, exact = TRUE]]; c(a = "x")[[TRUE]]
#-- bracket2-false
c(1, 2)[[FALSE]]
#-- bracket2-true-of-empty
integer(0)[[TRUE]]
#-- bracket2-logical-none
1[[logical(0)]]
#-- bracket2-none-in-function
f <- function(x, i) x[[i]]; f(list(a = 1), character(0))
#-- bracket2-null
c(1, 2)[[NULL]]
#-- bracket2-logical-two
c(1, 2)[[c(TRUE, FALSE)]]
#-- bracket2-names-two
c(a = 1, b = 2)[[c("a", "b"), exact = FALSE]]
#-- bracket2-numbers-two
f <- function(x) x[[c(NA, 9)]]; f(1)
