# deparse(): its limits, operators, brackets, names and line breaks, each just inside and just outside; parse(text =)'s
# two lines; break and next from a function called in a loop.
#-- deparse-width-60-default
for (n in 54:57) cat(n, length(deparse(call(strrep("f", n), quote(aa), quote(b)))), "")
#-- deparse-width-60-not-allowed
g <- function(n) suppressWarnings(length(deparse(call(strrep("f", n), quote(aa), quote(b)), 10)))
for (n in 54:57) cat(n, g(n), "")
#-- deparse-width-limits
g <- function(k) tryCatch({ deparse(quote(x), width.cutoff = k); "allowed" }, warning = function(w) conditionMessage(w))
for (k in c(19, 20, 500, 501)) cat(k, g(k), "\n")
#-- deparse1-width-500
g <- function(n) grepl("|", deparse1(call(strrep("f", n), quote(aa), quote(b)), collapse = "|"), fixed = TRUE)
for (n in 494:497) cat(n, g(n), "")
#-- deparse-width-in-bytes
nchar(deparse(rep("\u00e9", 20))); nchar(deparse(rep("ab", 20))); nchar(deparse(rep("e", 20)))
#-- parse-error-two-lines
g <- function(s) tryCatch(parse(text = s), error = function(e) cat(conditionMessage(e), "\n"))
g("a\nb\nc\nd e"); g("a\nd e"); g("d e")
#-- deparse-comparison-of-comparison
for (o in c("==", "<", ">", "<=", ">=", "!=")) print(c(deparse(call(o, call(o, quote(a), quote(b)), quote(c))), deparse(call(o, quote(a), call(o, quote(b), quote(c))))))
#-- deparse-groups-to-the-left
for (o in c("||", "|", "&&", "&", ":", "+", "*")) print(c(deparse(call(o, call(o, quote(a), quote(b)), quote(c))), deparse(call(o, quote(a), call(o, quote(b), quote(c))))))
#-- deparse-dollar-and-colons
deparse(call("::", quote(a$b), quote(c))); deparse(call("$", quote(a::b), quote(c))); deparse(quote(a:::b)); deparse(quote(a:::b + 1))
#-- deparse-lone-comparison
for (o in c(">", ">=", "<=", "==", "!=", "&&", "||", "<", "&", "|", "*")) print(deparse(call(o, quote(b))))
#-- deparse-syntax-without-parts
deparse(call("<<-")); deparse(call("(")); deparse(call("=")); deparse(call("!"))
#-- deparse-if-followed
deparse(call("+", call("+", quote(a), quote(if (b) c)), quote(z))); deparse(call("+", quote(a), quote(if (b) c)))
#-- deparse-not-followed
deparse(call("+", call("+", quote(a), quote(!b)), quote(z))); deparse(call("+", quote(a), quote(!b)))
#-- deparse-function-called
identical(deparse(as.call(list(quote(function(x) x), 1))), "(function(x) x)(1)"); identical(deparse(as.call(list(quote(f), 1))), "f(1)")
#-- deparse-break-called
deparse(as.call(list(quote(break), 1))); deparse(as.call(list(quote(next), 1))); deparse(quote(break))
#-- deparse-dollar-string
deparse(call("$", quote(x), "ab")); deparse(call("$", quote(x), "a b"))
#-- deparse-one-named-element
v <- c(1, 2); names(v) <- c(strrep("a", 18), strrep("b", 23)); length(deparse(v[2], 20)); length(deparse(v, 20))
#-- deparse-list-breaks-first
nchar(deparse(call(strrep("f", 19), list(1, 2)), 20)); nchar(deparse(call("f", list(1, 2)), 20))
#-- deparse-names-empty
x <- c(1, 5); names(x) <- c("", ""); identical(deparse(x), "structure(c(1, 5), names = c(\"\", \"\"))"); names(x) <- c("a", ""); identical(deparse(x), "c(a = 1, 5)")
#-- deparse-names-na
x <- c(1, 5); names(x) <- c("a", NA); identical(deparse(x), "structure(c(1, 5), names = c(\"a\", NA))"); names(x) <- c("a", "b"); identical(deparse(x), "c(a = 1, b = 5)")
#-- deparse-backtick-in-a-name
deparse(as.name("a`b"), backtick = TRUE); deparse(call("+", as.name("a`b"), 1))
#-- deparse-indents-once
nchar(deparse(call("f", as.name(strrep("a", 23)), as.name(strrep("b", 23)), as.name(strrep("c", 23))), 20))
#-- deparse-complex-with-na
deparse(complex(real = NA, imaginary = 1.5)); deparse(complex(real = 1, imaginary = 1.5))
#-- bquote-in-formals
identical(deparse(bquote(function(x = .(1 + 1)) x)), "function(x = 2) x")
#-- loop-break-from-outside-evalq
g <- function() evalq(break, parent.frame())
for (i in 1:3) { evalq(1); cat(i, ""); g() }
cat("after\n")
#-- loop-break-from-outside-source
g <- function() evalq(break, parent.frame())
for (i in 1:3) { if (FALSE) source("x"); cat(i, ""); g() }
cat("after\n")
#-- loop-break-from-outside-other-call
g <- function() evalq(break, parent.frame())
for (i in 1:3) { identity(1); cat(i, ""); g() }
cat("after\n")
#-- call-part-added-past-the-end
x <- quote(f(a)); x[[4]] <- 1; x; length(x); is.null(x[[3]])
#-- call-parts-replaced
x <- quote(f(a, b, c)); x[2:3] <- list(1, 2); x; x[2:3] <- list(7); x
#-- cat-name
cat(quote(a), as.name("b c"), 1, "\n")
#-- cat-empty-expression-between
cat("a", expression(), "b", sep = "-"); cat("\n"); cat("a", "", "b", sep = "-"); cat("\n")
