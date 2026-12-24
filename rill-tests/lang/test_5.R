# What a review of the language functions found: deparse's one-line ifs, pairlists and `=`, for over an empty element,
# expression vectors' $<-, bquote's splices, calls' [[-1]] and names, chained comparisons, pipes, numbers.
#-- if-in-list-in-braces
quote({ list(if (a) b else c) }); quote({ x <- c(1, if (a) 2); if (a) 3 }); y ~ { c(if (a) b else d) }
#-- if-in-list-braced-branches
quote({ y <- list(a = if (p) { 1 } else if (q) { 2 } else 3) })
#-- if-in-list-nested
quote({ list(run = function(x) { c(1); if (a) b }, g(if (d) e)) }); quote({ g({ list(if (a) b); if (a) b }, c(1), if (d) e) })
#-- if-in-other-calls
n <- function(e) length(deparse(e)); n(quote({ sum(if (a) b) })); n(quote({ quote(if (a) b) })); n(quote({ paste(if (a) b) })); n(quote({ base::c(if (a) b) })); n(quote({ c(1)[if (a) b] })); n(quote({ `+`(1, if (a) b, 3) })); n(quote({ `%o%`(if (a) b) })); n(quote({ list(if (a) b)$x })); n(quote({ (if (a) b)(c(if (a) b)) }))
#-- if-in-list-function-printed
f <- function(x) { y <- list(a = if (x) 1 else 2, "k"); if (x) y }; f; body(f); cat(deparse(f), sep = "\n")
#-- for-over-formals
f <- function(x, y = 2, ...) 1; i <- 0; for (d in formals(f)) i <- i + 1; i; for (d in formals(f)) if (missing(d)) cat("required\n") else print(d)
#-- for-over-formals-in-function
f <- function(x, y = 2) 1; g <- function() { for (d in formals(f)) { if (missing(d)) { cat("none\n"); next }; print(d) }; 7 }; g()
#-- for-over-empty-elements
i <- 0; for (d in alist(y = 2, x = , z = 3)) i <- i + 1; i; d; for (e in as.list(quote(x[1, ]))) cat("part\n")
#-- for-empty-element-used
f <- function(a, b = 2) 1; for (d in formals(f)) x <- d
#-- missing-at-top-level
x <- 1; missing(x); x <- quote(expr = ); missing(x)
#-- expression-equals
parse(text = "x = 5"); identical(deparse(parse(text = c("a = 1", "b = 2"))), "expression(a = 1, b = 2)"); parse(text = "a = b = 5")
#-- expression-equals-named
x <- expression(k = 1, (a = 1)); x[[1]] <- quote(`=`(b, 2)); x; identical(deparse(list(quote(`=`(b, 2)))), "list(b = 2)"); call("f", quote(`=`(b, 2)))
#-- formals-deparse
f <- function(x, y = 2) 1; identical(deparse(formals(f)), "as.pairlist(alist(x = , y = 2))"); g <- function(x = 1, y = "a") 1; identical(deparse(formals(g)), "pairlist(x = 1, y = \"a\")"); identical(deparse(list(formals(f))), "list(as.pairlist(alist(x = , y = 2)))")
#-- formals-deparse-call-part
identical(as.character(quote(function(x) x)), c("function", "as.pairlist(alist(x = ))", "x", "NULL")); identical(deparse(as.list(quote(function(x, y = 2) x))[[2]]), "as.pairlist(alist(x = , y = 2))")
#-- formals-deparse-one-line
f <- function(first_long_argument_name, second_long_argument_name = 10, third_long_argument = "abc", fourth = NULL) 1; nchar(deparse(formals(f))); nchar(deparse(formals(f), width.cutoff = 20))
#-- formals-deparse-names
f <- function(`a b` = 1, `if` = 2, x = 3) 1; substr(deparse(formals(f)), 10, 40); identical(deparse(formals(f), backtick = TRUE), "pairlist(`a b` = 1, `if` = 2, x = 3)")
#-- formals-part-is-list
f <- function(x, y = 2) 1; a <- formals(f)["y"]; class(a); a; is.pairlist(formals(f)[-1])
#-- expression-dollar-assign
x <- expression(a = 1, b = 2); x$a <- 5; class(x); x; x$b <- quote(z + 1); x; x$a <- NULL; x; x$zz <- NULL; class(x)
#-- expression-dollar-assign-new
x <- expression(a, b); x$k <- 1; class(x); x <- expression(abc = 1); x$ab <- 2; names(x); class(x)
#-- chained-comparison
1 < 2 < 3
#-- chained-comparison-mixed
x <- 1:3
x[1 == 2 != 5]
#-- chained-comparison-lines
f(1 < 2 +
3 >= 4)
#-- chained-comparison-parse
for (s in c("a < b >= c", "f(a == b == c)", "!a < b < c", "{ a > b\n > c }", "(a < b) < c", "a < (b < c)", "a < !b < c", "a < b && c < d", "a < -b < c", "a < b\nc < d")) cat(tryCatch(length(parse(text = s)), error = function(e) conditionMessage(e)), "\n")
#-- chained-comparison-parse-error
parse(text = "a < b < c")
#-- bquote-splice-other
m <- function(e) conditionMessage(e); tryCatch(bquote(f(..(NULL), 1), splice = TRUE), error = m); tryCatch(bquote(f(..(quote(a + b))), splice = TRUE), error = m); tryCatch(bquote(f(..(quote(a))), splice = TRUE), error = m); tryCatch(bquote(f(..(factor("a"))), splice = TRUE), error = m); tryCatch(bquote(f(..(matrix(1:4, 2))), splice = TRUE), error = m); tryCatch(bquote(f(..(function(x) x)), splice = TRUE), error = m)
#-- bquote-splice-empty
bquote(f(..(list()), 1), splice = TRUE); bquote(f(..(character(0)), ..(c(a = TRUE))), splice = TRUE)
#-- number-hex-overflow
0x1p1024; tryCatch(parse(text = "0x1p5000")[[1]], error = function(e) "caught"); 0x1p99999999999999999999999; 0x1p-99999999999999999999999; 0x0p99999; -0x1p2000
#-- number-hex-long
z <- function(...) parse(text = paste0(...))[[1]]; f <- paste(rep("f", 5000), collapse = ""); n <- paste(rep("9", 5000), collapse = ""); z("0x", f); z("0x", f, "p1"); z("0x1p", n); z("0x1p-", n); z("0x1p", n, "i"); z(n); z("1e", n); z("1e-", n); z("1e", n, "i")
#-- number-hex-suffix
0x1p2L; 0x1.8p2L; 0x1p40L; 0x1p2000L; 0x1p2i; 0x10i; 1.5e+400L; 1e400L; 0x1.8p1
#-- number-hex-digits
0xFFFFFFFFFFFFFFFFFFFF; 0x1.fffffffffffff8p0 == 2; 0x20000000000003 == 2^53 + 4; 0x.1p4; 0x123456789012345678901234567890p-60
#-- number-not-ascii-digits
for (s in c("\u00b2", "1e\u00b2", ".\u00b2", "1\u00b2L", "x\u00b2", "1\u0663", "0x\u0663", "0x1p\u0663")) cat(tryCatch(length(parse(text = s)), error = function(e) conditionMessage(e)), "\n")
#-- number-not-ascii-name
a٣ <- 4; a٣; ٣ <- 2; ٣ + 1; quote(`a²`)
#-- number-malformed
for (s in c("1ex", "0xg", "0x1p+x", "1e+ 2", "0x", "1e")) cat(tryCatch(parse(text = s), error = function(e) conditionMessage(e)), "\n")
#-- number-malformed-top
1ex
#-- empty-statements
{ ; }; { ; 1; ; 2 ; }; quote({ ; a ; ; b }); f <- function() {; 3 }; f(); length(parse(text = "{\n;\na\n;\n}"))
#-- empty-statement-top
;1
#-- empty-statement-error
{ ; ) }
#-- pipe-parenthesis
x |> (y)
#-- pipe-not
x |> !f(y)
#-- pipe-next
x |> next
#-- pipe-refused
for (s in c("x |> -y", "x |> { y }", "x |> if (a) b", "x |> f(y)$z", "x |> f(y)[1]", "x |> a::b", "x |> return()", "x |> `+`(2)", "x |> `[`(2)", "x |> \"if\"(b)", "x |> function(y) y", "x |> ~y", "x |>\n (y)")) cat(tryCatch(length(parse(text = s)), error = function(e) conditionMessage(e)), "\n")
#-- pipe-accepted
quote(x |> f(y)); quote(x |> (f)(y)); quote(x |> a$b()); quote(x |> `%in%`(b)); quote(x |> f() * 2); quote(x |> `[`(a = _)); quote(x |> `-`(a = _)); quote(x |> _$a[1]); quote(x |> quote())
#-- pipe-placeholder-first
for (s in c("x |> (_)", "x |> -_", "x |> `(`(a = _, b = _)")) cat(tryCatch(length(parse(text = s)), error = function(e) conditionMessage(e)), "\n")
#-- pipe-error-in-parse
f <- function() parse(text = "x |> (y)"); tryCatch(f(), error = function(e) cat(conditionMessage(e), "\n"))
#-- pipe-error-in-parse-value
parse(text = "x |> 5")
#-- as-call-first-name
x <- as.call(list(f = quote(g), a = 1)); names(x); x; as.list(x); names(as.call(list(f = quote(g), 1))); names(as.call(expression(f = g, a = 1)))
#-- call-index-negative
quote(f(x))[[-1]]; quote(f(x))[[-2]]; quote(f(x))[[-1L]]; quote(f(x))[[-2L]]; (~x)[[-1]]
#-- call-index-negative-more
quote(f(x, y))[[-1]]
#-- call-index-negative-integer
m <- function(e) conditionMessage(e); tryCatch(quote(f(x, y))[[-1L]], error = m); tryCatch(quote(f(x))[[-3L]], error = m); tryCatch(quote(f())[[-1L]], error = m); tryCatch(quote(f())[[-1]], error = m); tryCatch(quote(f(x))[[-3]], error = m)
