# Rill corpus: setNames() (R-80 family #10). Each case runs in a fresh R session; its recorded output is
# test_10.out.json (run.py --regen).
#-- setnames-1
setNames(1:3, c("foo", "bar", "baz"))
setNames(0:8, 0:8)
setNames(c(a = 1, b = 2), NULL)
setNames(1:3, c("a", "b"))
d <- setNames(1:3, c("a", "b", "c"))
d[["b"]]
names(setNames(letters[1:2], c("x", "y")))
#-- setnames-2
setNames(, c("a", "b"))
setNames(nm = c("First", "2nd"))
setNames(, -4:1)
setNames(, c(FALSE, NA, TRUE))
#-- setnames-3
setNames(list(1, "a"), c("x", "y"))
setNames(data.frame(a = 1, b = 2), c("x", "y"))
setNames(factor(c("u", "v")), c("p", "q"))
x <- c(2, 4, 8)
setNames(x, paste0("pi^", 1:3))
#-- setnames-4
setNames(1:2, c("a", "b", "c"))
#-- setnames-5
set.seed(42)
setNames(runif(1), runif(1))[[1]]
x <- 1
setNames(x, {x <- 2; "n"})[[1]]
tryCatch(setNames(1, ), error = function(e) 42)
#-- setnames-6
setNames(1, )
