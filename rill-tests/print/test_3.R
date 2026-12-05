#-- names-escaped-integer
x <- 1:4; names(x) <- c("\n", "a\tb", "\\", "\r"); print(x)
#-- names-escaped-double-na
y <- c(1.5, NA); names(y) <- c("\n\n", NA); y
#-- names-escaped-character
z <- c("p", "q"); names(z) <- c("\001", "é"); z
#-- names-escaped-logical
l <- c(TRUE, NA); names(l) <- c("\t", "\"q\""); l
#-- names-escaped-factor
f <- factor(c("a", "b")); names(f) <- c("\n", "b"); f
#-- names-escaped-names-vector
x <- 1:2; names(x) <- c("\n", "\\"); names(x)
