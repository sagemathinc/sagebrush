# Rill corpus: `[[` with a logical, negative, infinite, NA, complex, empty or longer subscript, on vectors, matrices and lists.
# Each case runs in a fresh R session; its recorded output is test_41.out.json (run.py --regen).
#-- elt-true
1[[TRUE]]
c(a = 1)[[TRUE]]
c("a", "b")[[TRUE]]
list(1, 2)[[TRUE]]
(1i)[[TRUE]]
c(1, 2)[[TRUE, exact = FALSE]]
#-- elt-true-callback
sapply(list(1:3, 4:6), "[[", TRUE)
#-- elt-true-empty
integer(0)[[TRUE]]
#-- elt-true-empty-list
list()[[TRUE]]
#-- elt-false
c(1, 2, 3)[[FALSE]]
#-- elt-false-list
list(1, 2)[[FALSE]]
#-- elt-false-in-function
f <- function(x, i) x[[i]]
f(1:3, FALSE)
#-- elt-false-caught
tryCatch(c(1, 2)[[FALSE]], error = function(e) conditionMessage(e))
#-- elt-negative-of-two
c(1, 2)[[-1]]
c(1, 2)[[-1L]]
c(a = 1, b = 2)[[-2L]]
c(1, 2)[[-1.5]]
list(1, 2)[[-1]]
list(a = 1, b = 2)[[-2L]]
matrix(1:2, 1)[[-1]]
#-- elt-negative-real
c(1, 2, 3)[[-1]]
#-- elt-negative-int
c(1, 2, 3)[[-1L]]
#-- elt-negative-int-one
c(1)[[-1L]]
#-- elt-negative-past
c(1, 2)[[-3L]]
#-- elt-negative-list
list(1, 2, 3)[[-1]]
#-- elt-negative-empty
integer(0)[[-1L]]
#-- elt-negative-inf
c(1, 2)[[-Inf]]
#-- elt-inf
c(1, 2)[[Inf]]
#-- elt-inf-na-list
list(1, 2)[[Inf]]
list(a = 1)[[NA_character_]]
list()[[Inf]]
#-- elt-na-name
{ x <- c(1, 2); names(x) <- c(NA, "b"); x[[NA_character_]] }
#-- elt-complex
c(1, 2)[[1+0i]]
#-- elt-complex-list
list(1, 2)[[1+0i]]
#-- elt-complex-constant
1i[[character(0)]]
#-- elt-empty
1[[logical(0)]]
#-- elt-null
c(1, 2)[[NULL]]
#-- elt-empty-list
list(1, 2)[[character(0)]]
#-- elt-several
c(1, 2)[[c(TRUE, FALSE)]]
#-- elt-several-int
c(1, 2, 3)[[1:3]]
#-- elt-several-names
c(1, 2)[[c("a", "b")]]
#-- elt-matrix
matrix(1:4, 2)[[TRUE]]
matrix(1:4, 2)[[3]]
matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))[[3]]
#-- elt-matrix-past
matrix(1:4, 2)[[5]]
#-- elt-matrix-name
matrix(1:4, 2, dimnames = list(c("a", "b"), NULL))[["a"]]
#-- elt-matrix-negative
matrix(1:4, 2)[[-1]]
