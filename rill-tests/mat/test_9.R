#-- dimnames-unset
x <- matrix(c(1L,2L,3L,4L),2)+1L; dim(x); dimnames(x)
dimnames(matrix(integer(0),0,3)+1L)
dimnames(is.na(matrix(c(1,NA,NaN,Inf),2)))
#-- dimnames-set
dimnames(matrix(1:4, 2, dimnames = list(c("a","b"), c("c","d"))))
dimnames(matrix(1:4, 2, dimnames = list(NULL, c("c","d"))))
dimnames(matrix(1:4, 2, dimnames = list(c("a","b"), NULL)))
d <- dimnames(matrix(1:4, 2, dimnames = list(c("a","b"), c("c","d")))); d[[1]]; names(d)
dimnames(t(matrix(1:4, 2, dimnames = list(c("a","b"), c("c","d")))))
dimnames(cbind(a = 1:2, b = 3:4))
dimnames(rbind(a = 1:2, b = 3:4))
#-- dimnames-table
dimnames(table(c("a","b","a")))
dimnames(table(x = c(1,2,2), y = c("u","v","v")))
t <- table(c("a","b","a")); dimnames(t)[[1]]
#-- dimnames-data-frame
dimnames(data.frame(a = 1:2, b = 3:4))
dimnames(data.frame(a = 1:2, row.names = c("r1","r2")))
#-- dimnames-none
dimnames(1:3)
dimnames(c(a = 1, b = 2))
dimnames(NULL)
dimnames(list(1, 2))
dimnames(factor(c("a","b")))
dimnames(sum)
f <- function(x) x; dimnames(f)
dimnames("a")
#-- dimnames-arity
dimnames()
#-- dimnames-arity-two
dimnames(1, 2)
#-- dimnames-named-arg
dimnames(x = matrix(1:4, 2))
#-- dimnames-language-and-environment
dimnames(quote(x))
dimnames(quote(x + 1))
dimnames(y ~ x)
dimnames(environment())
#-- dimnames-inside-with
with(list(), dimnames(undefined))
#-- dimnames-inside-with-value
with(list(m = matrix(1:4, 2, dimnames = list(c("a","b"), NULL))), dimnames(m))
#-- print-wrap-named-elements
m <- matrix(1.234567 + 1:36, 3, dimnames = list(c("cat", "d", "e"), rep("column", 12)))
names(m) <- letters[1:26]
print(m, digits = 3)
#-- print-wrap-exact-width-dimnames
for (rl in c("c", "ca", "cat", "catt")) print(matrix(1.234567 + 1:36, 3, dimnames = list(c(rl, "d", "e"), rep("column", 12))), digits = 3)
#-- print-wrap-exact-width-index-labels
print(matrix(1:15, 1), width = 85); print(matrix(1:15, 1), width = 86); print(matrix(integer(), 0, 15), width = 85)
#-- print-wrap-exact-width-options
options(width = 60); print(matrix(1:60, 3)); print(matrix(c(1.5, 2.25), 1, 20)); options(width = 47); print(matrix(c("a", "bb"), 2, 12))
#-- row-labels-sized-for-nr-plus-one
print(matrix(1L, 9, 2)); print(matrix(1L, 9, 2), width = 15); print(matrix(1L, 8, 2), width = 15)
#-- row-labels-nine-rows-default-width-wrap
print(matrix(1:6, 9, 14))
#-- row-labels-ninety-nine-rows
print(matrix(1L, 99, 1)); print(array(1:18, c(9, 1, 2)))
