# Rill corpus: replacing by an NA name or "NA", and min() and max() of strings and complex values (R 4.5.3).  Each case
# runs in a fresh R session; its recorded output is test_71.out.json (run.py --regen).
#-- subassign2-na-name
x <- c(1, 2); names(x) <- c("a", NA); x[["NA"]] <- 3; x; x["NA"] <- 4; x; names(x); x[["NA"]] <- 5; x; f <- factor(c("u", "v")); names(f) <- c("a", NA); f[["NA"]] <- "u"; f
#-- subassign-na-name
x <- c(a = 1); x[[NA_character_]] <- 5; x; x[NA_character_] <- 6; x; x[c("a", NA, "b")] <- 0; x; is.na(names(x)); y <- 1:2; y[[NA_character_]] <- 3L; y
#-- max-string-complex
z <- 1i; max("a", z)
#-- min-empty-string-complex
f <- function(z) min(character(0), z); f(1i)
