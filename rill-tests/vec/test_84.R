#-- ex2-empty-character-between
max(9, 10, character(0)); max(9, character(0), 10); max(character(0), 9, 10); max(character(0), c(9, 10))
min(9, character(0), 10); min(character(0), 9, 10, 2.5)
#-- ex2-removed-character-between
max(NA_character_, 9, 10, na.rm = TRUE); max(9, NA_character_, 10, na.rm = TRUE); max(9, 10, NA_character_, na.rm = TRUE)
#-- ex2-empty-character-first
min(character(0), 100000L); max(character(0), c(9, 10), 100000L); max(100000L, character(0), 10); max(character(0), 1/3, 100000)
#-- ex2-nan-before-empty-character
max(NaN, character(0)); max(NaN, character(0), 1); max(character(0), NaN, 1); min(10, NaN, character(0), 100); min(character(0), NaN, 100)
#-- ex2-na-rm-before-complex
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(max(1i, na.rm = NA)); f(max(1i, na.rm = "yes")); f(max(1i, na.rm = 1:2))
#-- ex2-list-before-complex
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(max(NA, 1i)); f(max(NA_character_, 1i)); f(max(1i, NA)); f(max(character(0), 1i))
#-- ex2-type-of-na
f <- function(z, ...) cat(typeof(z), z, "\n")
f(max(NA)); f(max(NA, 1.5)); f(max(1.5, NA)); f(max(NA, "a")); f(max("a", NA)); f(max(TRUE)); f(max(TRUE, NA, na.rm = TRUE)); f(max(NA_integer_, 1.5))
#-- ex2-ties-and-zeros
1 / max(-0, 0); 1 / max(0, -0); 1 / min(0, -0); 1 / min(-0, 0); 1 / max(c(0, -0)); 1 / max(0L, -0); 1 / max(-0, 0L)
#-- ex2-numbers-as-text
max("0", 1/3); max("0", 1e5); max("0", 123456789); max("0", 100000L); max("0", 1e-20); max("0", 0.1 + 0.2); max("0", TRUE); max("0", 1e15)
#-- ex2-nan-and-na
f <- function(z, ...) cat(typeof(z), z, "\n")
f(max(NaN, NA)); f(max(NA, NaN)); f(max(c(NaN, NA))); f(max(c(NA, NaN))); f(max(NaN, NA_integer_)); f(max(NaN, "a")); f(max("a", NaN)); f(max("a", NA, NaN))
#-- ex2-na-rm-values
f <- function(z, ...) tryCatch(print(z), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(max(1, NA, na.rm = 1)); f(max(1, NA, na.rm = "T")); f(max(1, NA, na.rm = 0)); f(max(1, NA, na.rm = NULL)); f(max(1, na.rm = TRUE, NA)); f(max(1, NA, na.rm = 0.5))
#-- ex2-empty-arguments
f <- function(z, ...) cat(typeof(z), z, "\n")
f(max()); f(min(NULL)); f(max(integer(0), NULL)); f(max(NULL, "a")); f(max(character(0), numeric(0))); f(min(numeric(0), 3L)); f(max(NA, character(0), na.rm = TRUE)); f(max(NA_integer_, na.rm = TRUE))
#-- ex2-only-numbers-left
min(character(0), 1); max(2.5, character(0)); max(NA_character_, 7L, na.rm = TRUE); min(character(0), 1e5)
#-- text-from-a-character-argument-on
max(character(0), TRUE, FALSE); max(3L, character(0), 20L); min(3L, character(0), 20L); max(character(0), c(1e5, 9e4)); max(character(0), c(9, 100000, 10), 2); max(1e5, character(0), 100000L); min(-1, character(0), -2); max(5, character(0), NaN); max(character(0), 7, NA)
#-- an-integer-beside-an-empty-double
max(numeric(0), 100000L, character(0))
max(100000L, numeric(0), character(0))
max(100000L, character(0), numeric(0))
max(numeric(0), character(0), 100000L)
max(character(0), numeric(0), 100000L)
max(numeric(0), 100000L, "0")
max(100000L, numeric(0), "0")
max("0", numeric(0), 100000L)
max("0", 1, 100000L)
max(NA_real_, 100000L, character(0), na.rm = TRUE)
max(100000L, NA_real_, "0", na.rm = TRUE)
max(1, "0", 100000L)
max(100000L, 1, character(0))
max(logical(0), 100000L, character(0))
max(numeric(0), TRUE, character(0))
max(numeric(0), TRUE, FALSE, "0")
#-- text-after-print
options(scipen = 10, digits = 3); print(1)
min(100000L, numeric(0), character(0), "15"); max(100000L, numeric(0), character(0)); max(character(0), pi); max("0", 1/3)
options(scipen = 0, digits = 7); print("a")
max(100000L, numeric(0), character(0)); max(character(0), pi)
print(pi, digits = 3); max(character(0), pi)
#-- text-after-a-table-list-and-matrix
options(scipen = 3); data.frame(a = 1); cat(max(character(0), 1e5), "\n"); options(scipen = 0); list(1); cat(max(character(0), 1e5), "\n")
options(scipen = 3); matrix(1:2); cat(max(character(0), 1e5), "\n"); options(scipen = 0); factor("a"); cat(max(character(0), 1e5), "\n")
#-- text-the-same-under-both-options
options(digits = 4); cat(max(character(0), 2.5), min("a", 100), "\n"); str(1.5); cat(max(character(0), 2.5), "\n")
#-- text-after-options-refused
options(digits = 3); cat(max(character(0), pi), "\n")
#-- text-after-str
str(1); cat(max(character(0), pi), "\n")
#-- text-after-format
x <- format(c(1.5, pi), digits = 3); cat(max(character(0), pi), "\n")
#-- text-after-cat
o <- function() { options(digits = 7, scipen = 0); print(1); options(digits = 3) }
w <- function() writeLines(max(character(0), pi))
o(); cat("a\n"); w(); o(); cat(); w(); o(); cat(NULL); w(); o(); cat(1.5, "\n"); w()
options(digits = 7); str(1.5); cat("a\n"); w(); x <- format(2.5, digits = 3); cat("a\n"); w(); str(1.5); cat(); w()
options(digits = 3); str(1.5); options(digits = 9); cat("a\n"); w()
#-- text-after-options-and-paste
options(digits = 3); x <- paste(pi); max(character(0), pi)
#-- text-after-options-and-as-character
options(digits = 3); writeLines("a"); writeLines(max(character(0), pi))
#-- text-that-does-not-matter
options(digits = 3); max("a", 1.2345); min("0", 1.2345); max("1.3", 1.2345)
str(1.5); max(c("a", "b"), 1.2345)
#-- text-after-a-cat-that-failed
o <- function() { options(digits = 7, scipen = 0); print(1); options(digits = 3) }
w <- function() writeLines(max(character(0), pi))
o(); r <- tryCatch(suppressWarnings(cat("a\n", file = "/nosuchdir/f")), error = function(e) "failed"); w(); cat(r, "\n"); w()
#-- text-right-after-options
options(digits = 3); x <- c(pi, 1); y <- mean(x) + 1; f <- function(v) if (length(v) > 1) max("0", v); f(x)
options(scipen = 10); max("0", 100000); max("0", 100000)
options(digits = 3, scipen = 0); options(digits = 4); x <- sort(sqrt(c(2, 3))[1:2]); x[2] <- 5; names(x) <- c("a", "b"); cat(max("0", x[["a"]]), "\n"); min("9", x[["a"]])
#-- text-right-after-options-and-what-writes
options(digits = 3); x <- tryCatch(stop("a"), error = function(e) 1); y <- as.character(1.5); max("0", pi)
#-- text-after-options-and-a-loop
options(digits = 3); for (i in 1:2) y <- i; max("3.141", pi)
#-- text-after-options-and-a-loop-that-agrees
options(digits = 3); for (i in 1:2) y <- i; max("9", pi)
#-- text-after-options-and-a-function-called-twice
options(digits = 3); f <- function(x) { if (x > 5) return(0); x + 1 }; y <- f(1); y <- f(1); max("3.141", pi)
#-- text-after-options-and-a-function-that-calls-itself
options(scipen = 10); f <- function(x) if (x < 1) 0 else x + f(x - 1); y <- f(10); min("15", 100000)
