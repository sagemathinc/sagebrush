# Rill corpus: str()'s long text cut at 128 characters, and its tags' padding (R 4.5.3).  Each case runs in a fresh R
# session; its recorded output is test_52.out.json (run.py --regen).
#-- str-long-number
options(scipen = 999); str(1e200); str(-1e200); str(1e-200); str(1e127); str(1e128)
#-- str-long-numbers-joined
options(scipen = 100); str(c(1e30, 1e31, 1e32, 1e33)); str(c(1e30, 1e31, 1e32, 1e33, 1e34, 1e35)); str(c(1e60, NA, -1e60)); str(c(1e24, 1e24, 1e24, 1e24, 1e24)); str(c(1e24, 1e24, 1e24, 1e24, 1e25, 1))
#-- str-long-number-nested
options(scipen = 999); str(list(a = 1e200, n = c(u = 1e200, v = 1), d = data.frame(x = c(1e200, 1))))
#-- str-long-complex
options(scipen = 999); str(complex(real = 1e70, imaginary = 1e70)); str(complex(real = 1e60, imaginary = 1e60)); str(c(complex(real = 1e60, imaginary = 1e60), 1i, 2i, 3i))
#-- str-long-factor-level
b <- function(n) paste(rep("b", n), collapse = ""); str(factor(b(126))); str(factor(b(127))); str(factor(c("a", b(200), "z")))
#-- str-tags-padded-by-hidden-names
x <- as.list(1:102); names(x) <- c(rep("a", 101), "a_long_name"); str(x)
#-- str-tags-padded-by-hidden-names-nested
x <- list(q = as.list(1:100)); names(x$q) <- c(rep("a", 98), "bb", "ccc"); str(x)
#-- str-tags-padded-by-escapes
x <- list(1, 2); names(x) <- c("a\n", "b"); str(x); names(x) <- c("a\\b", "c\"d"); str(x); names(x) <- c("\t", NA); str(x); str(data.frame(`a\tb` = 1, cc = 2, check.names = FALSE))
