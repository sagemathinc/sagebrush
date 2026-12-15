#-- array-extent-product-negative
array(0, rep(1000000000, 500))
#-- array-extent-product-too-large
array(0, rep(2, 53))
#-- array-extents-two-missing
array(1:4, c("bad", "worse"))
#-- array-extents-missing-then-negative
array(1, c(NA, -1))
#-- array-extents-both-negative
array(0, c(-1, -1))
#-- array-extent-one-missing
array(1, c(NA, 2))
#-- array-dim-hex-string
dim(array(1:3, "0x2")); dim(array(1:6, c(" 0X3 ", "2")))
#-- array-dim-underscore-string
dim(array(1:3, "1_0"))
#-- array-null-data
array(NULL, 2)
#-- array-empty-data-argument
array(, 2); array(, c(2, 2))
#-- array-empty-slices-print
array(integer(), c(0, 0, 2)); array(double(), c(0, 0, 1, 2)); array(integer(), c(0, 3, 2))
#-- dim-assign-one-argument
`dim<-`(1:2)
#-- dim-assign-three-arguments
`dim<-`(1:2, 2, 3)
#-- dim-assign-negative-before-missing
x <- 1:2; dim(x) <- c(-2, NA)
#-- dim-assign-missing-before-negative
x <- 1:2; dim(x) <- c(NA, -2)
#-- is-array-table
is.array(table(c("a", "b"))); is.array(table(c("a", "b"), c("x", "y"))); is.array(1:3)
#-- array-overflow-then-zero-is-negative-length
r <- tryCatch(length(array(0, c(rep(1e9, 35), 0))), error = function(e) conditionMessage(e)); print(r); r <- tryCatch(length(array(0, c(rep(1e9, 35), 0, NA))), error = function(e) conditionMessage(e)); print(r)
#-- dim-hex-extent-long-exponent
d <- paste0("0x2p", paste(rep("0", 4301), collapse = "")); print(dim(array(1, d))); x <- 1:2; r <- tryCatch({dim(x) <- d; dim(x)}, error = function(e) conditionMessage(e)); print(r)
