# Rill corpus: names and operators of calls, second part, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_25.out.json (run.py --regen).
#-- matmul-operands
# (%*% is one of R's own operators, as %/% is: %in% and %o% are written as a user's are)
s <- function(...) cat(deparse(...), "\n")
s(call("^", 2, call("%*%"))); s(call("^", call("%*%"), 2)); s(call("^", 2, call("%*%", 1, 3, 4))); s(call("-", call("%*%"))); s(call("%*%", 2, call("%*%"))); s(call("^", 2, call("%o%"))); s(call("^", 2, call("%/%")))
#-- matmul-one-operand
s <- function(...) cat(deparse(...), "\n")
s(call("%*%", 1)); s(call("^", 2, call("%*%", 1))); s(call("^", call("%*%", 1), 2)); s(call("%*%", call("%*%", 1))); s(call("%*%", call("+", 1, 2))); s(call("[", call("%*%", 1), 2)); s(call("%*%", x = 1)); s(call("%*%", call("%in%")))
#-- matmul-named-operands
s <- function(...) cat(deparse(...), "\n")
s(call("%*%", 1, y = 3)); s(call("^", 2, call("%*%", 1, y = 3))); s(call("%in%", 2, call("%*%", 1, y = 3)))
#-- matmul-in-list
D <- function(...) cat(deparse(...), sep = "\n")
D(list(quote(`%*%`(1, y = 2)))); D(list(quote(1 %*% 2))); D(list(quote("%*%"()))); D(list(quote("%*%"(1, 2, 3))))
#-- matmul-if
deparse(quote(`%*%`(if (a) b else c))); deparse(quote(`%*%`(if (a) b else c, 2, 3))); deparse(quote({ `%*%`(if (a) b else c) }))
#-- as-data-frame-empty-name
r <- function(x) row.names(as.data.frame(x))
x <- 1; names(x) <- ""; r(x); row.names(data.frame(x)); row.names(as.data.frame(x, row.names = "q")); as.data.frame(x); x <- "a"; names(x) <- ""; r(x); x <- TRUE; names(x) <- ""; r(x); x <- factor("a"); names(x) <- ""; r(x); x <- 1:2; names(x) <- c("", ""); r(x)
x <- 1; names(x) <- ""; row.names(as.data.frame(list(k = x))); row.names(cbind(data.frame(z = 1), x)); row.names(data.frame(k = x, b = c(b = 2)))
#-- expand-grid-empty-names
n <- function(x) names(x)
s <- "p"; names(s) <- ""; n(expand.grid(k = s)$k); n(expand.grid(k = s, stringsAsFactors = FALSE)$k); s <- c("p", "q"); names(s) <- c("", ""); g <- expand.grid(k = s, j = 1:2); n(g$k); n(g$j); g$k
s <- 1:2; names(s) <- c("", ""); n(expand.grid(k = s, j = 1:2)$k); s <- factor(c("p", "q")); names(s) <- c("", ""); n(expand.grid(k = s)$k)
#-- names-too-long
L <- function(n) strrep("a", n); q <- quote(f(x)); names(q) <- L(10000); nchar(names(q)); q <- quote(f(x)); names(q) <- L(10001)
#-- names-too-long-kinds
L <- function(n) strrep("a", n); P <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
q <- quote(f(x)); P({ names(q) <- list(L(10001)); 1 }); P({ names(q) <- c("", L(10001)); 1 }); P({ names(q) <- strrep("\u00e9", 5001); 1 }); P({ names(q) <- strrep("\u00e9", 5000); nchar(names(q)) }); h <- formals(function(a, b) 1); P({ names(h) <- c(L(10001), "b"); 1 }); q <- expression(a, b); P({ names(q) <- c(L(10001), ""); nchar(names(q)) })
q <- quote(f(x)); P({ q[[L(10001)]] <- 1; 1 }); z <- list(as.name("f"), 1); names(z) <- c("", L(10001)); P(length(as.call(z))); names(z) <- c(L(10001), ""); P(length(as.call(z)))
#-- names-too-long-part
q <- quote(f(x)); q[[strrep("a", 10001)]] <- 1
#-- str-call-wide
# (cut to 128 columns, not characters)
str(quote(f(界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界)))
str(quote(f(界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界)))
str(quote(f(界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界)))
str(quote(f(a界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界)))
str(quote(界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界))
str(quote(界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界界))
str(quote(f(éééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééééé)))
