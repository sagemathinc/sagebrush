# The order the text functions force their arguments in, and arithmetic on match vectors.

#-- text-argument-order
s <- function(n, v) { cat(n, ""); v }
z <- grepl(s("p", "a"), s("x", "a"), s("ic", FALSE), s("perl", FALSE), s("fx", TRUE), s("ub", FALSE)); cat("\n")
z <- grep(s("p", "a"), s("x", "a"), s("ic", FALSE), s("perl", FALSE), s("v", FALSE), s("fx", TRUE), s("ub", FALSE), s("inv", FALSE)); cat("\n")
z <- sub(s("p", "a"), s("r", "b"), s("x", "a"), s("ic", FALSE), s("perl", FALSE), s("fx", TRUE), s("ub", FALSE)); cat("\n")
z <- gsub(s("p", "a"), s("r", "b"), s("x", "a"), s("ic", FALSE), s("perl", FALSE), s("fx", TRUE), s("ub", FALSE)); cat("\n")
z <- regexpr(s("p", "a"), s("t", "a"), s("ic", FALSE), s("perl", FALSE), s("fx", TRUE), s("ub", FALSE)); cat("\n")
z <- gregexpr(s("p", "a"), s("t", "a"), s("ic", FALSE), s("perl", FALSE), s("fx", TRUE), s("ub", FALSE)); cat("\n")
z <- strsplit(s("x", "a"), s("sp", "a"), s("fx", TRUE), s("perl", FALSE), s("ub", FALSE)); cat("\n")
z <- strsplit(split = s("sp", "a"), x = s("x", "a")); cat("\n")
z <- chartr(s("o", "a"), s("n", "b"), s("x", "a")); cat("\n")
z <- strrep(times = s("t", 2), x = s("x", "a")); cat("\n"); z <- strtoi(base = s("b", 10L), x = s("x", "1")); cat("\n")
z <- regmatches(m = s("m", regexpr("a", "a")), x = s("x", "a"), invert = s("i", FALSE)); cat("\n")
z <- gsub(fixed = s("fx", TRUE), x = s("x", "a"), replacement = s("r", "b"), pattern = s("p", "a")); cat("\n")

#-- text-argument-order-missing-object
e <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
e(grepl(nopat, notxt))
e(gsub(nopat, norep, notxt))
e(grep(nopat, notxt))
e(strsplit(notxt, nosplit))

#-- match-vector-arithmetic
r0 <- regexpr("a", character(0)); r0 + 1; 1 + r0; -r0; r0 * r0
a <- regexpr("\u00e9", "caf\u00e9"); b <- regexpr("c", "cat"); a + b; b + a; b - b; c(1, 2) + b; b > a
