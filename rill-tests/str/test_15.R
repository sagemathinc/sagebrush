# Rill corpus: str()'s attribute lines and its character budget (R 4.5.3). A names attribute shows its first 4 names
# at any depth, however short or long; a top-level character vector shows its values within the line's width less
# 5 and less the words before them ("chr [1:n] ", "Named chr [1:n] "). Each case runs in a fresh R session; its
# recorded output is test_15.out.json (run.py --regen).
#-- names-attribute-four
x <- 1:6; names(x) <- c("a", "b", "c", "d", "e", "f"); str(x)
x <- c(alpha = 1, beta = 2, gamma = 3, delta = 4, epsilon = 5); str(x)
x <- c(a = 1, b = 2, c = 3, d = 4); str(x)
x <- c(a = TRUE, b = FALSE, c = NA, d = TRUE, e = FALSE); str(x)
#-- names-attribute-long-names
x <- 1:6
names(x) <- c(paste(rep("y", 40), collapse = ""), "b", paste(rep("z", 30), collapse = ""), "d", "e", "f")
str(x)
str(islands)
str(precip)
#-- named-character-budget
x <- letters; names(x) <- LETTERS; str(x)
str(letters)
x <- c(a = "x", b = "y", c = "z", d = "w", e = "v"); str(x)
#-- character-budget-by-length
str(rep("a", 9)); str(rep("a", 50)); str(rep("a", 500)); str(rep("a", 100000))
str(rep("abcdefgh", 50)); str(rep("abcdefgh", 500))
#-- character-budget-by-width
options(width = 40); str(letters); x <- letters; names(x) <- LETTERS; str(x)
options(width = 120); str(letters); str(rep("a", 500))
#-- nested-names-and-strings
str(list(a = 1, b = c(p = 1, q = 2, r = 3, s = 4, t = 5)))
x <- letters; names(x) <- LETTERS; str(list(k = x))
str(list(a = list(b = letters)))
#-- long-strings-truncated
options(width = 200)
x <- paste(rep("x", 300), collapse = "")
str(c("a", x, "b"))
str(c("a", paste(rep("x", 126), collapse = ""), "b")); str(c("a", paste(rep("x", 127), collapse = ""), "b"))
str(x)
v <- 1:5; names(v) <- rep(x, 5); str(v)
str(list(a = x))
options(width = 80)
str(c("a", x, "b")); str(x)
#-- long-strings-by-display-width
str(c("a", paste(rep("́", 200), collapse = "")))
str(paste(rep("é", 300), collapse = ""))
v <- 1:2; names(v) <- c(paste(rep("é", 300), collapse = ""), "q"); str(v)
#-- long-strings-truncated-wide-characters-fit
x <- paste(rep("界", 64), collapse = "")
options(width = 147); str(c("a", x, "b"))
options(width = 146); str(c("a", x, "b"))
options(width = 153); str(c(a = "a", b = x, c = "b"))
options(width = 152); str(c(a = "a", b = x, c = "b"))
y <- paste(rep("x", 300), collapse = ""); options(width = 148); str(c("a", y, "b")); options(width = 147); str(c("a", y, "b"))
