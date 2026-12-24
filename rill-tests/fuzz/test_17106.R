# sum() and the row and column sums of NaN with an NA that arithmetic made (R 4.5.3). ?NaN: which of NaN and NA comes out
# "is not guaranteed and may depend on the R platform".

#-- fuzz-17106-literal-na
print(sum(c(NaN, NA_real_))); print(sum(c(NA_real_, NaN))); print(is.na(sum(c(NaN, 1, NA) * 2)))
#-- fuzz-17106-computed-na
x <- c(NaN, 1, NA) * 2
print(sum(x)); print(rowSums(matrix(x, 1))); print(colSums(matrix(x, 3)))
