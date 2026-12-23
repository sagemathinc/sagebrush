# Rill corpus: the text of the parts of calls, expression vectors and lists of calls, operators given other than two
# arguments, an empty statement in braces, and parts added to and removed from a function definition.  Recorded on R 4.5.3.
#-- text-call-parts
as.character(quote(f(2L, 1:3, c(a = 1L), 1e5, 100000L, 0.1, TRUE, NA, NULL, "s", 1i, -2L)))
z <- call("f", c(a = 1, b = 2), 1:3, c(2L, 5L), NA_character_, NA_integer_, c(NA, 1L), c("a", NA), c(k = "a"), character(0)); as.character(z); as.character(as.call(list(as.name("f"), c(a = 1))))
as.character(quote(`a b`(`+`, `if`, g(`a b`, 2L), x$`a b`, `a b` = 3L))); as.character(quote(a + 2L)); as.character(y ~ x + 2L)
as.character(call("f", list(1L, k = 2L), list(a = c(u = 1)), call("g", 1:2, c(a = 1L))))
#-- text-paste-call
z <- quote(f(x, 2L, k = c(1L, 2L), "a")); paste(z); paste0(z, "|"); paste(z, collapse = " "); paste(list(z, 1L)); paste(z[-1], 1:3)
paste(quote(if (a) 1L else 2L)); paste(quote({x; 2L})); paste(quote(x[1L]))
#-- text-lapply-call
z <- quote(f(x, 2L, `a b`, g(3L))); sapply(z, as.character); unlist(lapply(as.list(z), as.character)); sapply(as.list(z), deparse); sapply(z, function(p) paste(p, collapse = "/"))
#-- text-expression-parts
as.character(expression(a, `a b`, 2L, f(1L), "s", `+`)); as.character(expression(k = 2L, x + 2L)); as.character(expression(g(k = c(a = 1L))))
z <- expression(1); z[[1]] <- c(a = 1L); as.character(z); z[[1]] <- c(k = "a"); as.character(z); z[[1]] <- c(a = 1, b = 2); as.character(z); z[[1]] <- NA_character_; as.character(z)
paste(expression(a + 1L, `a b`)); sapply(expression(a + 1L, 2L), as.character)
#-- text-list-of-calls
as.character(list(quote(a), quote(`a b`), quote(`+`), quote(f(2L, k = "s")), 2L, 1:3, c(a = 1L), ~ x + 1L))
as.character(list(call("f", c(a = 1L), 1:2), expression(a, k = 2L))); as.character(list(quote({a; 1L})))
#-- text-function-definition
r <- as.character(quote(f(function(x, y = 2L) x + 1L))); nchar(r); as.character(quote(function(x) x)[[3]]); nchar(as.character(list(quote(function(a = 1L) 2L))))
#-- text-long-call
z <- as.call(c(as.name("f"), rep(list(quote(alpha + 10L)), 60))); r <- as.character(call("g", z)); nchar(r); length(strsplit(r[2], "\n")[[1]]); nchar(strsplit(r[2], "\n")[[1]]); identical(as.character(list(z)), r[2])
#-- text-call-without-function
z <- quote(f(1L, `a b`, k = c(1L, 2L))); z[[1]] <- NULL; as.character(z); paste(z); as.character(list(z)); as.character(as.expression(z)); length(as.expression(z))
#-- operator-count-changed-call
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
for (q in expression(a + b, a - b, a * b, a / b, a^b, a %% b, a %/% b, a == b, a != b, a < b, a > b, a <= b, a >= b, a & b, a | b, a %in% b)) { q[[4]] <- 3; cat(m(eval(q, list(a = 1, b = 2))), "\n") }
for (q in expression(a + b, a - b, a * b, a / b, a^b, a %% b, a %/% b, a == b, a != b, a < b, a > b, a <= b, a >= b, a & b, a | b, a %in% b)) { q[[3]] <- NULL; cat(m(eval(q, list(a = 1, b = 2))), "\n") }
for (n in c("+", "-", "*", "^", "%%", "==", "<", "&", "|", "%in%")) cat(m(eval(as.call(list(as.name(n))))), "\n")
z <- quote(a + b); z$k <- 5; m(eval(z, list(a = 1, b = 2)))
#-- operator-count-called
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`+`(1, 2, 3)); m(`*`(2)); m(`<`(1)); m(`&`(TRUE)); m(`|`(TRUE, FALSE, TRUE)); m(`+`()); m(`==`(1, 2, 3)); `+`(5); `-`(a = 5); `+`(a = 1, b = 2)
m(do.call("+", list(1, 2, 3))); m(do.call("<", list(1))); m(sapply(1:2, `+`, 1, 2)); m(lapply(1:2, `*`)); m(outer(1:2, 1:2, `<`, 1)); m(outer(1:2, 1:2, "&", 1)); m(mapply(`-`, 1:2, 3:4, 5:6))
f <- function(...) `+`(...); m(f(1, 2, 3)); f(1); f(1, 2); g <- `/`; m(g(1, 2, 3)); m(`*`("a")); m(`^`(1i)); m(`/`(NULL)); m(`%%`(quote(a)))
m(`+`(cat("a "), cat("b "), cat("c ")))
#-- operator-count-in
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`%in%`(1)); m(`%in%`(1, 2, 3)); m(`%in%`(1, 2, 3, 4)); m(`%in%`(1, 2, a = 3)); m(`%in%`()); m(`%in%`(cat("a"), 1, 2)); `%in%`(table = 1:2, x = 5:1); `%in%`(1:3, x = 2); m(`%in%`(table = 1))
#-- operator-count-methods
Ops.k <- function(e1, e2) if (missing(e2)) paste("one", .Generic) else paste("two", .Generic); x <- structure(1, class = "k")
`*`(x); `<`(x); -x; `&`(x); x * 2
#-- brace-empty-statement
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`{`(1, )); m(`{`(, 1)); m(`{`(cat("a "), , cat("b "))); z <- quote({a; b}); z[[3]] <- quote(expr = ); m(eval(z, list(a = cat("a "), b = 2))); z[[2]] <- z[[3]]; m(eval(z)); m(`&&`(, TRUE)); {1; 2}
#-- function-definition-part-added
z <- quote(function(a) 1); z$nn <- TRUE; names(z); length(z); f <- eval(z); f(2); sapply(z, class)
z <- quote(function(a, b = 2L) a + b); z[["k"]] <- quote(u); names(z); all.names(z); all.vars(z); z[[6]] <- 4; length(z); eval(z)(3); z$k <- NULL; length(z)
z <- quote(function(a) 1); z[5] <- list(9); length(z); z[[5]]; is.null(z[[4]]); identical(z, quote(function(a) 1)); z <- quote(function(a) 1); names(z) <- c("", "u", "v", ""); names(z); eval(z)(2)
#-- function-definition-part-removed
z <- quote(function(a) a + 1); z[[4]] <- NULL; length(z); eval(z)(2); identical(z, quote(function(a) a + 1)); y <- quote(function(a) a + 1)[1:3]; length(y); identical(y, z)
z <- as.call(list(as.name("function"), NULL, 7)); length(z); eval(z)(); z <- as.call(c(as.list(z), list(NULL))); length(z); z <- quote(function(a) 1); z[[3]] <- NULL; length(z); is.null(eval(z)(1))
#-- call-part-past-end
z <- quote(f(1)); z[4] <- list(quote(b)); z; length(z); z <- quote(f(1)); z[c(FALSE, FALSE, TRUE)] <- list(3); z; z <- quote(f()); z[c(TRUE, FALSE)] <- list(quote(m)); z
z <- expression(a); z[4] <- list(quote(b)); z; z <- expression(a); z[c(FALSE, TRUE)] <- list(2); z; z <- quote(f(k = 1)); z[4] <- list(2); names(z)
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); m({z <- quote(f(1)); z[[5]] <- NULL}); m({z <- formals(function(a = 1) 1); z[[3]] <- NULL})
#-- expression-part-type
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m({z <- expression(a); z[[1]] <- list(1)}); m({z <- expression(a); z[[1]] <- new.env()}); m({z <- expression(a); z[[1]] <- function(x) 1})
#-- call-without-function-list-part
z <- quote(list(a = 1, 2)); z[[1]] <- NULL; z[[2]] <- list(1, k = 2:3); z
#-- replacement-value-missing
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`[<-`(1:3)); m(`[<-`(list(1, 2))); m(`[<-`(NULL)); m(do.call("[<-", list(quote(f(a)), quote = TRUE)[1])); m(`[[<-`(quote(f(a)))); m(`[[<-`(expression(a))); m(`$`(NULL, 1)); m(`$`(1:3, 2))
#-- empty-argument-attribute
is.null(attr(quote(expr = ), "x")); is.null(attr(quote(a), "x")); is.null(attr(NULL, "names"))
#-- unused-argument-integer
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
f <- function() 1; m(f(2L)); m(f(c(2L, 3L), k = 1L:2L)); m(f(-1L, "a")); m(do.call(f, list(c(a = 2L)))); m(f(g(1L, `a b`)))
#-- names-of-call-value-missing
m <- function(x) tryCatch({ x; "value" }, error = function(e) "error")
m(`names<-`(quote(f(a)))); m(`names<-`(1:3)); m(`names<-`(list(1))); m(`names<-`()); m(`$<-`(quote(f(a)))); m(`$<-`(list(1)))
#-- arithmetic-count-classed
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(`+`(as.Date("2020-01-01"), 1, 2)); m(`<`(data.frame(a = 1), 1, 2)); m(`*`(as.difftime(1, units = "secs"), 1, 2))
#-- call-without-function-in-nested-list
z <- quote(f(1L)); z[[1]] <- NULL; as.character(list(list(z)))
#-- call-without-function-text
h <- function(...) substitute(...()); z <- h(a, b + 1L); paste(z); paste0(z, "x"); paste(z, collapse = "+"); paste(h(a, k = "s")); as.character(z); length(as.expression(z)); as.character(as.expression(h(a, k = 2L)))
z <- quote(f(a, b)); z[[1]] <- NULL; paste(z, 1:2); sapply(z, deparse); mapply(function(p) class(p), z); lapply(h(a, k = 2), class)
z <- quote(f(1L, 2.5)); z[[1]] <- NULL; as.numeric(z); as.integer(z); as.logical(z); paste(z)
#-- call-without-function-conversions
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e)); z <- quote(f(a, b + 1)); z[[1]] <- NULL; k <- quote(f(x = 1)); k[[1]] <- NULL
m(as.numeric(z)); m(as.logical(z)); m(get("a", z)); m(exists("a", z)); m(list2env(z)); m(get("x", k)); m(exists("x", k)); m(list2env(k)); m(as.environment(k)); m(assign("x", 1, k))
#-- operator-count-none
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
z <- quote(-a); z[[2]] <- NULL; m(eval(z)); m(eval(call("-"))); m(`-`()); m(`*`()); m(do.call("-", list())); z <- quote(!a); z[[2]] <- NULL; m(eval(z)); m(`/`(3)); m(`^`(3)); m(`%%`(1)); m(sapply(1:3, "*")); m(`==`(2)); m(`<`(1, 2, 3))
#-- expression-part-list-by-name
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m({x <- expression(a, b = c); x[["b"]] <- list(1)}); m({x <- expression(a, b); x[[5]] <- list(1)}); x <- expression(a, b = c); x$b <- list(1, 2); x; x$q <- list(3); typeof(x); length(x)
#-- names-na-kept
z <- c(list(a = quote(q))[c(1, 5)], quote(m(1))); names(z); z[2]; names(c(expression(a = 1, 2), list(a = 1)[3])); names(as.expression(list(a = 1)[c(1, 5)]))
z <- as.list(quote(f(1)(x))); names(z)[1] <- "nw"; z <- as.call(z); names(z); unlist(lapply(z, is.name))
#-- call-without-function-other-functions
h <- function(...) substitute(...()); unlist(h(a, b))
