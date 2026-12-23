# Rill corpus: arithmetic, the unary operators of NULL.
# Each case runs in a fresh R session; its recorded output is test_31.out.json (run.py --regen).
#-- unary-minus-null
-NULL
#-- unary-plus-null
x <- c(); +x
#-- unary-minus-null-in-function
f <- function(x) 1 - -x; f(NULL)
