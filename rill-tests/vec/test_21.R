# Rill corpus: lengths() (R-80 family #10). Each case runs in a fresh R session; its recorded output is
# test_21.out.json (run.py --regen).
#-- lengths-1
lengths(list(1:3, "a", NULL, list(1, 2)))
lengths(list(a = 1:2, b = letters))
lengths(list(a = 1:2, b = 3), use.names = FALSE)
lengths(list(a = 1, 2))
lengths(list())
lengths(NULL)
typeof(lengths(list(1)))
#-- lengths-2
lengths(1:4)
lengths(c(x = 1, y = 2))
lengths(letters[1:3])
lengths(matrix(1:4, 2))
lengths(data.frame(a = 1:3, b = 4:6))
lengths(list(data.frame(a = 1:2, b = 1:2), factor(1:3)))
#-- lengths-3
lengths(list(c("a", "b", "c"), c("d", "e")))
x <- list(a = 1:5, b = c("u", "v"), c = list(1, 2, 3))
lengths(x)
sum(lengths(x))
#-- lengths-4
lengths(list(1:2), use.names = NA)
#-- lengths-5
lengths(mean)
#-- lengths-6
m <- matrix(1, dimnames = list("r", "c"))
lengths(m)
lengths(m, use.names = FALSE)
rownames(lengths(m, use.names = FALSE))
#-- lengths-7
x <- list(1)
lengths(use.names = {x <- list(1:3); FALSE}, x = x)
lengths.factor <- 1
lengths(factor(1:2))
length.factor <- NULL
lengths(list(factor(1:2)))
#-- lengths-8
lengths.default <- function(x, ...) 42L
lengths(1:2)
lengths(list(a = 1:2, b = 3))
