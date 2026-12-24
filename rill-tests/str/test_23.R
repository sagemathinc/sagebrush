# strrep(): recycling, missing and negative times; regexpr(): missing patterns and texts.

#-- strrep-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(strrep(c("a", "b"), c(1, 2, 3))); q(strrep(c("a", "b", "c"), c(1, 2))); q(strrep("a", 0))
q(strrep(NA, c(-1, 2))); q(strrep(c("a", NA), c(-1, 1))); q(strrep(c(NA, "a"), -1)); q(strrep(character(0), -1))

#-- strrep-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(strrep(list("a", NA_character_, NA, 1L), 2)); q(strrep("a", factor(c("z", "y")))); q(strrep("ab", 2^30))
q(strrep("\u00e9", 2^30)); q(strrep("a", -0.5)); q(strrep("", -1))

#-- strrep-3
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(strrep("a", "x")); q(strrep("a", 3e9)); q(strrep(c(x = "a", y = NA), 1:2)); q(strrep(c(x = "a", y = "b"), 1:3))
q(strrep(character(0), character(0)))

#-- strrep-4
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(strrep(c(x = 1), 2)); q(strrep(factor(c(x = "a")), 2)); q(strrep("", 2147483647)); q(strrep("a", NA))
q(strrep("a", TRUE))

#-- strrep-5
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
L <- function(n, v) { cat(n, ""); v }
q(strrep(times = L("times", 2), x = L("x", "a"))); q(strrep(times = L("times", -1), x = L("x", "a")))

#-- strrep-pairs-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(strrep(c("a", NA, "b"), c(1, -1))); q(strrep(c(NA, "a"), c(-1, 1, -1)))
q(strrep(c("a", "b", "c"), c(1, 1, -1))); q(strrep(c("a", "b"), c(1, 1, 1, -1)))

#-- regexpr-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(regexpr(NA, "a")); q(regexpr(NA_character_, character(0))); q(regexpr(character(0), "a")); q(regexpr(NULL, "a"))
q(regexpr(c("a", NA), "ba")); q(regexpr(c(NA, "a"), "ba"))

#-- regexpr-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(regexpr("a", c("ba", NA, "x"))); q(regexpr("a", c("ba", NA, "x"), fixed = TRUE))
q(regexpr("a.", c("bab", NA, "x"))); q(regexpr("\u00e9", c("b\u00e9", "x"))); q(regexpr("a", c("\u00e9a", "x")))
q(regexpr("a", c("\u00e9a", "x"), fixed = TRUE))

#-- regexpr-3
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(regexpr("a", factor(c("ba", "x", "ba")))); q(regexpr("1", c(21, 3))); q(regexpr("a", c(k = "ba")))
q(regexpr("(a)(b)?", c("xa", "q"), perl = TRUE)); q(regexpr("a", "a", perl = TRUE))

#-- regexpr-4
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(regexpr("A", "a", fixed = TRUE, ignore.case = TRUE, perl = TRUE)); q(regexpr("", c("a", "")))
q(regexpr("a", list("ba", NA)))
