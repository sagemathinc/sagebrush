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
