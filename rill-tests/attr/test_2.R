# Rill corpus: [, [[ and c() of values with attributes or a class of the user's own (plan80 family 4, part 2): R's default methods see only names (and dim, dimnames for [ and [[), dropping every other attribute and the class.  Each case runs in a fresh R session.
#-- subset-user-attrs
x <- structure(c(a = 1, b = 2, c = 3), myattr = "k", class = "foo"); x[2:3]; x["a"]; x[[2]]; x[-1]
#-- c-user-attrs
x <- structure(c(a = 1, b = 2, c = 3), myattr = "k", class = "foo"); c(x, 4); c(x, x); c(1, x)
#-- c-user-matrix
m <- structure(matrix(1:4, 2), tag = "t"); c(m)
#-- subset-user-list
l <- structure(list(a = 1, b = "q"), class = "rec", note = 2); l["a"]; l[2]; l[["b"]]
#-- subset-user-class-only
y <- structure(1:3, class = "foo"); y[2]; c(y); length(y[2:3])
#-- subset-index-class-method
i <- structure(2L, class = "foo"); `[.foo` <- function(...) 99; (11:13)[i]
#-- user-method-any-binding
x <- structure(1:3, class = "foo"); c.foo <- rev; c(x)
#-- user-method-named-argument
x <- structure(1.6, class = "foo"); print.foo <- function(x, digits, ...) cat("foo", digits, "\n"); print(digits = 0, x = x)
#-- user-method-before-its-index
x <- structure(1:3, class = "foo"); `[.foo` <- function(x, ...) 42; x[no.such.name]
#-- empty-index-keeps-attributes
x <- structure(1:3, tag = "t", class = "foo"); attr(x[], "tag")
#-- c-date-then-user-class
x <- structure(1, class = "foo"); c(as.Date(0), x)
#-- c-date-then-user-attribute
y <- structure(2, tag = "t"); c(as.Date(0), y); c(1, y)
#-- c-user-class-not-first
x <- structure(1, class = "foo"); c.foo <- function(...) 99; c(1, x)
