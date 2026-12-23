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
#-- dim-given-drops-dimnames
x <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)); attributes(structure(x, dim = c(1, 4))); attributes(structure(x, dim = c(2, 2), k = 1))
attributes(structure(x, k = 1)); attributes(structure(x, dim = c(2, 2), dimnames = list(NULL, c("u", "v"))))
#-- dimnames-of-no-names-are-null
x <- matrix(integer(), 0, 1); attr(x, "dimnames") <- list(character(), "k"); attributes(x); is.null(dimnames(x)[[1]])
attributes(structure(matrix(1:2, 1), dimnames = list(character(), c("a", "b"))))
#-- attributes-named-na
x <- 1; a <- list(2); names(a) <- NA_character_; attributes(x) <- a; names(attributes(x))
#-- error-attributes-unnamed
x <- 1; attributes(x) <- list(2)
#-- error-attributes-one-unnamed
x <- 1; attributes(x) <- list(2, a = 1)
#-- error-attributes-dim-twice
x <- 1:2; attributes(x) <- list(dim = 3, dim = c(2, 1))
#-- attr-assign-argument-order
attributes(`attr<-`(1, value = 42, which = "tag")); attributes(`attr<-`(x = 1, value = 42, which = "tag")); attributes(`attr<-`(1, "tag", 42))
#-- attr-assign-x-not-first
`attr<-`(value = 42, which = "tag", x = 1)
#-- class-of-r-socket
structure(list(socket = 1L, port = 123L), class = "socket")
#-- method-among-data
with(list(length.foo = sum), length(structure(1:3, class = "foo")))
#-- method-is-a-builtin
length.foo <- sum; length(structure(1:3, class = "foo"))
#-- structure-dimnames-before-dim
x <- matrix(1:2, 1); is.null(dimnames(structure(x, dimnames = list("r", NULL), dim = c(1, 2)))); structure(1:4, dimnames = list(c("a", "b"), NULL), dim = c(2, 2)); x <- matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)); structure(x, dimnames = list(NULL, c("u", "v")), dim = c(2, 2)); structure(x, dim = c(1, 4), dimnames = list("r", NULL)); structure(x, names = letters[1:4], dim = c(2, 2))
#-- structure-own-dimnames-dropped
m <- matrix(1:4, 2, dimnames = list(c("x", "y"), NULL)); rownames(structure(m, dim = c(2, 2))); dim(structure(m, dim = c(1, 4))); m <- matrix(numeric(), 0, 2); attr(m, "dimnames") <- list(character(), NULL); is.null(rownames(m))
#-- attr-assign-partial-names
x <- 1; attr(x, wh = "tag") <- 2; attr(x, "tag"); `attr<-`(1, "tag", val = 3); `attr<-`(1, val = "a", w = "b"); `attr<-`(1, v = 3, "tag")
#-- attr-assign-later-x
y <- `attr<-`(1, which = "tag", x = 42); y
