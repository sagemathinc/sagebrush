#-- tab7-label-na
as.table(matrix("a", dimnames = list(NA_character_, "z")))
as.table(matrix(c("a", NA), 2, dimnames = list(c(NA, "b"), NA_character_)))
as.table(matrix(c("a", "b"), 2, dimnames = list(g = c(NA, "b"), h = NA_character_)))
print(as.table(matrix(NA_character_, dimnames = list(NA_character_, "z"))), na.print = "-")
as.table(array(c("a", "b"), c(1, 1, 2), dimnames = list(NA_character_, "", c(NA, "b"))))
#-- tab7-label-repeated
as.table(matrix(1:4, 2, dimnames = list(c("a", "a"), c("", "b"))))
as.table(matrix(c("a", NA), 2, dimnames = list(c("", "b"), "")))
#-- tab7-width
print(as.table(matrix(letters[1:5], 1)), width = 10)
print(summary(data.frame(a = 1:3, b = 2:4)), width = 20)
print(as.table(matrix(1:5, 1)), width = 10)
#-- tab7-direct
`dimnames<-`(matrix(1), list("a", "b"))
`dimnames<-`(x = matrix(1), x = list("a", "b"))
`dimnames<-`(value = matrix(1), value = list("a", "b"))
`dimnames<-`(foo = matrix(1), x = list("a", "b"))
#-- tab7-direct-error
`dimnames<-`(value = list("a", "b"), x = matrix(1))
#-- tab7-direct-error-null
`dimnames<-`(value = NULL, x = matrix(1))
#-- tab7-direct-error-called
f <- function(x) `dimnames<-`(x, list("a"))
f(1)
#-- tab7-direct-error-docall-refused
do.call("dimnames<-", list(value = list("a", "b"), x = matrix(1)))
#-- tab7-other-argument
Summary.table <- function(..., na.rm = FALSE) 100
sum(1, table(1))
mean.table <- function(x, ...) 99
mean(1:3, na.rm = table(1))
Ops.table <- function(e1, e2) 99
mean(1:3, na.rm = table(1))
#-- tab7-unused-methods
anyNA.table <- function(x, ...) 99
mean(table(c(1, 1, 2)))
names.table <- function(x) "n"
order(table(c(1, 1, 2)))
Ops.table <- function(e1, e2) 99
mean(table(c(1, 1, 2)), na.rm = TRUE)
seq(table(c("a", "b", "a")))
as.vector.table <- function(x, ...) 99
outer(table(g = c("a", "b", "a")), 1, "+")
#-- tab7-local-methods
f <- function(t) { as.character.table <- function(x, ...) "hi"; paste(t) }
f(table(1:3))
f <- function(t) { length.table <- function(x) 9L; mean(t) }
f(table(1:3))
f <- function(t) { xtfrm.table <- function(x) 3:1; order(t) }
f(table(1:3))
f <- function(t) { dim.table <- function(x) NULL; print(t) }
f(table(1:3))
f <- function(t) { as.vector.table <- function(x, mode) 1; outer(t, 1:2) }
f(table(1:3))
#-- tab7-local-primitive-refused
f <- function(t) { length.table <- function(x) 9L; seq_along(t) }
f(table(1:3))
#-- tab7-as-numeric-table
as.numeric.table <- function(x, ...) 99
as.numeric(table(1))
#-- tab7-own-as-double-refused
as.double.table <- function(x, ...) 99
as.numeric(table(1))
#-- tab7-own-match-refused
as.character.table <- function(x, ...) "hi"
match("hi", as.table(1))
#-- tab7-own-in-refused
as.character.table <- function(x, ...) "hi"
"hi" %in% as.table(1)
#-- tab7-own-outer-refused
as.vector.table <- function(x, ...) c(7, 9)
as.table(1:2) %o% 1
#-- tab7-own-outer-rep-refused
rep.table <- function(x, ...) 99
outer(as.table(1:2), 1, "+")
#-- tab7-own-math-refused
Math.table <- function(x, ...) 99
sin(as.table(1))
#-- tab7-own-prop-refused
Ops.table <- function(e1, e2) 99
prop.table(as.table(1:2))
#-- tab7-own-order-refused
xtfrm.table <- function(x) 3:1
order(as.table(1:3))
#-- tab7-own-table-refused
as.character.table <- function(x, ...) c("u", "v")
table(as.table(1:2))
#-- tab7-own-pretty-refused
pretty.table <- function(x, ...) 99
pretty(as.table(1:2))
#-- tab7-own-print-dim-refused
dim.table <- function(x) NULL
print(as.table(1:2))
