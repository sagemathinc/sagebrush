# Rill corpus: attributes (plan80 family 4, part 1): structure, attr<-, attributes, attributes<-, class<-, oldClass, unclass and is.object, and print.default's attr(,"name") lines.  Each case runs in a fresh R session.
#-- structure-attr
x <- structure(1:3, myattr = "k"); x
#-- structure-dim-names
structure(1:4, dim = c(2, 2)); structure(1:3, .Names = c("a", "b", "c"))
#-- structure-class
structure(1:3, class = "foo")
#-- structure-names-note-class
structure(c(a = 1, b = 2), note = "hi", class = "bar")
#-- structure-order
s <- structure(1:3, b = 2, a = 1, names = c("x", "y", "z")); attributes(s); names(attributes(s))
#-- structure-list-class
structure(list(a = 1), class = "rec")
#-- structure-null-removes
x <- structure(1:3, myattr = "k"); structure(1:3, class = NULL); structure(x, myattr = NULL)
#-- attr-assign
y <- 1:3; attr(y, "u") <- "a"; y; attr(y, "u"); attr(y, "u") <- NULL; y; attributes(y)
#-- class-assign
z <- 1:3; class(z) <- "foo"; class(z); inherits(z, "foo"); unclass(z); oldClass(z); oldClass(1:3); is.object(z); is.object(1)
#-- attributes-assign
w <- c(a = 1); attributes(w) <- list(myx = 5, names = "q"); w; attributes(w); attributes(w) <- NULL; w
#-- attributes-builtin
attributes(1:3); attributes(matrix(1:4, 2)); attributes(factor("a"))
#-- unclass-factor
unclass(factor(c("a", "b")))
#-- user-class-reaches
y <- structure(1:3, class = "foo"); length(y); typeof(y); is.numeric(y); for (i in y) print(i); f <- function(v) v; f(y)
#-- user-class-list
z <- structure(list(a = 1, b = "q"), class = "rec"); z$a; z[["b"]]; length(z); names(z)
#-- oldclass-assign
v <- 1:2; oldClass(v) <- "bar"; v; oldClass(v) <- NULL; v
