#-- order-result-type
typeof(order(c(2L, 1L, 2L), decreasing = TRUE))
typeof(order(integer(0)))
#-- quoted-formals
quote(function(`a b` = 1, `if`) `a b`)
#-- public-round-trip
deparse(parse(text = "x + 1", keep.source = FALSE)[[1]])
#-- digits17-third
x <- 1/3
format(x, digits = 17)
as.numeric(format(x, digits = 17)) == x
#-- digits17-extremes
x <- c(5e-324, 2.2250738585072014e-308, 1.7976931348623157e308)
format(x, digits = 17)
as.numeric(format(x, digits = 17)) == x
#-- digits-option
options(digits = 17)
format(1/3)
#-- c-tagged-missing-and-empty
x <- 1:3
names(x) <- c("x", "", NA_character_)
names(c(a = x, y = 10))
names(c(x, y = 10))
#-- c-tagged-single-empty
x <- 1
names(x) <- ""
names(c(a = x))
#-- recycled-both-ways
x <- c(3L, 6L)
y <- 1:6
x + y
y + x
length(numeric(0) + y)
#-- sort-order-rev
x <- c(a = 2L, b = 1L, c = 2L, d = -1L)
sort(x)
order(x)
x[order(x)]
rev(rev(x))
