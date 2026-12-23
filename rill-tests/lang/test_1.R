# substitute() and deparse(): promise expressions, ..., environments and lists, line breaking, vectors, calls.
#-- substitute-argument
f <- function(x) substitute(x); f(a + b * 2); f(1); f("s"); f(quote(z)); class(f(a)); class(f(a + b))
#-- substitute-after-force
f <- function(x) { y <- x; substitute(x) }; a <- 1; f(a + 2)
#-- substitute-after-reassigned
f <- function(x) { x <- 5; substitute(x) }; f(a + b)
#-- substitute-through-two-functions
g <- function(y) substitute(y); f <- function(x) g(x * 2); f(a + b)
#-- substitute-through-three-functions
h <- function(z) deparse(substitute(z)); g <- function(y) h(y); f <- function(x) g(x); f(a + b)
#-- substitute-default-argument
f <- function(x, y = x + 1) substitute(y); f(3); f(3, w)
#-- substitute-missing-argument
f <- function(x) { r <- substitute(x); r == "" }; f()
#-- substitute-local-variable
f <- function(x) { n <- 10; substitute(x + n) }; f(p); f(p * q)
#-- substitute-top-level
x <- 5; substitute(x + 1); substitute(x)
#-- substitute-list
substitute(a + b * f(a), list(a = 1, b = quote(z)))
substitute(x + y, list(x = c(1, 2), y = "s"))
#-- substitute-list-function-name
substitute(f(x), list(f = quote(g))); substitute(f(x), list(f = as.name("h"), x = 1:3))
#-- substitute-environment
e <- new.env(); assign("a", quote(p * q), envir = e); substitute(a + b, e)
#-- substitute-dots
f <- function(...) substitute(list(...)); f(a, b = c + d, 3); f(); f(a, , b)
#-- substitute-dots-names
f <- function(...) names(substitute(list(...))); f(a, b = c + d); f(a, 2)
#-- substitute-dots-each
f <- function(...) sapply(substitute(list(...))[-1], deparse); f(a, b * 2, z = c(1, 2)); f(x = a, b + 1)
#-- substitute-dots-alone
f <- function(...) substitute(...); f(a + b, c); f(a); f()
#-- substitute-dots-forwarded
g <- function(...) substitute(c(...)); f <- function(...) g(1, ...); f(a + b, k = 3)
#-- substitute-formals-inside-function
f <- function(x) substitute(function(y, z = x) y + x); deparse(f(a + b)) == "function(y, z = x) y + (a + b)"
#-- substitute-inside-lapply
f <- function(x) substitute(x); lapply(1:2, f)
#-- substitute-do-call
f <- function(x) substitute(x); do.call(f, list(1:3)); do.call(f, list(quote(a + b))); do.call("f", list(quote(a)), quote = TRUE)
#-- substitute-label
f <- function(x, label = deparse(substitute(x))) label; f(rate[1:3] / total); f(mtcars$mpg)
#-- deparse-operators
deparse(quote((a + b) * c)); deparse(quote(-(-a))); deparse(quote(!a & b)); deparse(quote(a %in% b)); deparse(quote(a %% b)); deparse(quote(a:b)); deparse(quote(a^b^c)); deparse(quote(x$y[[1]][2, ])); deparse(quote(x@y)); deparse(quote(a::b)); deparse(quote(~ a + b)); deparse(quote(y ~ x | z))
#-- deparse-parentheses-added
deparse(quote(`*`(a + b, c))); deparse(quote(`-`(a, b - c))); deparse(quote(`^`(-a, 2))); deparse(quote(`$`(a + b, c))); deparse(quote(`+`(if (a) b, c))); deparse(quote(`^`(a^b, c))); deparse(quote(`!`(a)(b)))
#-- deparse-call-of-call
deparse(quote(f(x)(y))); deparse(quote(f(x)(y)(z))); deparse(quote((a + b)(c)(d))); deparse(quote(a$b(c)(d)))
#-- deparse-operator-arity
deparse(quote(`+`(a, b, c))); deparse(quote(`*`(a))); deparse(quote(`<-`(a))); deparse(quote(`<-`(a, b, c))); deparse(quote(`!`(a, b))); deparse(quote(`%o%`(1, y = 2))); deparse(quote(`%%`(1, y = 2))); deparse(quote(`if`())); deparse(quote(`for`())); deparse(quote(`[`()))
#-- deparse-names-backticks
deparse(quote(`a b` + `if`)); deparse(quote(f(`x y` = 1, `if` = 2))); deparse(as.name("a b")); deparse(c(`a b` = 1, c = 2)); deparse(c(`a b` = 1), backtick = TRUE); deparse(list(`x y` = 1)); deparse(quote(`a b`), backtick = FALSE)
#-- deparse-control-flow
deparse(quote(if (a) b else c)); deparse(quote(for (i in x) f(i))); deparse(quote(while (a) b)); deparse(quote(repeat x)); deparse(quote(x <- y)); deparse(quote(f(x = (y = 2))))
#-- deparse-braces
deparse(quote({ a; if (b) c else d; if (e) { f } else { g } }))
#-- deparse-nested-braces-indent
f <- function(x) deparse(substitute(x)); f({ { { { { { a } } } } } })
#-- deparse-long-call
f <- function(x) deparse(substitute(x)); identical(f(some_function(first_argument, second_argument, third_argument, fourth_argument, fifth)), c("some_function(first_argument, second_argument, third_argument, ", "    fourth_argument, fifth)"))
#-- deparse-long-operators
f <- function(x) deparse(substitute(x)); f(aaaaaaaaaaaaaa + bbbbbbbbbbbbbbbbbbb + cccccccccccccccc + ddddddddddddddd + eeeeeeeeeeeee); f(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb$ccccccccccccccccccc)
#-- deparse-width-cutoff
cl <- quote(f(aaaa, bbbb, cccc, dddd, eeee, g(ffff, gggg, hhhh), iiii)); identical(deparse(cl, width.cutoff = 20), c("f(aaaa, bbbb, cccc, dddd, ", "    eeee, g(ffff, gggg, ", "        hhhh), iiii)")); identical(deparse(cl, 30), c("f(aaaa, bbbb, cccc, dddd, eeee, ", "    g(ffff, gggg, hhhh), iiii)")); identical(deparse(cl, 500), "f(aaaa, bbbb, cccc, dddd, eeee, g(ffff, gggg, hhhh), iiii)")
#-- deparse-width-cutoff-invalid
deparse(quote(x), width.cutoff = 10)
#-- deparse-nlines
cl <- quote(f(aaaa, bbbb, cccc, dddd, eeee, ffff)); identical(deparse(cl, width.cutoff = 20, nlines = 1), "f(aaaa, bbbb, cccc, dddd, "); identical(deparse(cl, width.cutoff = 20, nlines = 2), c("f(aaaa, bbbb, cccc, dddd, ", "    eeee, ffff)")); identical(deparse(cl, width.cutoff = 20, nlines = 0), c("f(aaaa, bbbb, cccc, dddd, ", "    eeee, ffff)"))
#-- deparse-numbers
deparse(1); deparse(1L); deparse(c(1.5, 2)); deparse(1:10); deparse(c(1, 2, 3)); deparse(c(1L, 3L)); deparse(3:1); deparse(1/3); deparse(1e5); deparse(100000L); deparse(1e-20); deparse(123456789); deparse(pi); deparse(-1); deparse(c(1, NaN, NA, Inf))
#-- deparse-missing-values
deparse(NA); deparse(NA_integer_); deparse(NA_real_); deparse(NA_character_); deparse(c(1L, NA)); deparse(c("a", NA)); deparse(c(NA, 1.5))
#-- deparse-strings
deparse("a"); deparse("it's"); deparse('say "x"'); deparse("a\\b\n\t"); deparse(c("a", "b")); deparse("\u00e9")
#-- deparse-other-types
same <- function(x, text) identical(deparse(x), text)
same(TRUE, "TRUE"); same(NULL, "NULL"); same(1+2i, "1+2i"); same(c(1i, NA), "c(0+1i, complex(real=NA, imaginary=0))"); same(character(0), "character(0)"); same(integer(0), "integer(0)"); same(list(), "list()"); same(logical(0), "logical(0)")
#-- deparse-names-and-lists
same <- function(x, text) identical(deparse(x), text)
same(c(a = 1, b = 2), "c(a = 1, b = 2)"); same(c(a = 1L, b = 2L), "structure(1:2, names = c(\"a\", \"b\"))"); same(list(1, b = "x", c = list(2, NULL)), "list(1, b = \"x\", c = list(2, NULL))"); same(list(a = quote(x + y), quote(z)), "list(a = x + y, z)")
#-- deparse-attributes
same <- function(x, text) identical(deparse(x), text)
same(matrix(1:4, 2), "structure(1:4, dim = c(2L, 2L))"); same(factor(c("a", "b")), "structure(1:2, levels = c(\"a\", \"b\"), class = \"factor\")"); same(matrix(1:2, 1, dimnames = list(NULL, c("a", "b"))), "structure(1:2, dim = 1:2, dimnames = list(NULL, c(\"a\", \"b\")))")
#-- deparse-long-vector
deparse(c("aaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbb", "cccccccccccccccc", "dddddddddddddddd")); deparse(c(0.5, 1:25))
#-- deparse-long-list
v <- list(x = c(3.14159265358979, 0.00001, 1e5), 0:13, y = c(1.5, 2.25, 3.125), z = "a string"); deparse(v)
#-- deparse-vector-in-call
v <- c("aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd"); deparse(substitute(f(first, v, second), list(v = v)))
#-- deparse-list-in-call
v <- list(1:16, n = c(4.5, 43, 81)); deparse(substitute(x1 * v, list(v = v)), width.cutoff = 20)
#-- deparse1-joins
deparse1(quote(f(aaaa, bbbb)), width.cutoff = 20); deparse1(quote(a + b)); f <- function(x) deparse1(substitute(x), collapse = "|", width.cutoff = 20); identical(f(g(aaaaaaaa, bbbbbbbb, cccccccc)), "g(aaaaaaaa, bbbbbbbb, |    cccccccc)")
#-- deparse-paste
f <- function(x) paste("the argument is", deparse(substitute(x))); f(a[i] + 1)
#-- deparse-shared-parts
cl <- quote(x); for (i in 1:60) cl <- call("f", cl, cl); deparse(cl, nlines = 1)
#-- deparse-deep-call
cl <- quote(x); for (i in 1:3000) cl <- call("f", cl); length(deparse(cl)); nchar(deparse(cl, nlines = 1))
