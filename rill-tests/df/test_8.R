# Rill corpus: data frames, A3 (the dim family at the re-merge: dim, nrow and ncol of matrices, arrays, vectors and frames).
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- dim-matrix
m <- matrix(1:6, 2); dim(m); nrow(m); ncol(m)
#-- dim-matrix-empty
m <- matrix(numeric(0), 0, 3); dim(m); nrow(m); ncol(m)
#-- dim-array
a <- array(1:24, c(2, 3, 4)); dim(a); nrow(a); ncol(a)
#-- dim-vector
dim(1:3); nrow(1:3); ncol(1:3)
#-- dim-dimnames
m <- matrix(1:4, 2, dimnames = list(c("a", "b"), c("u", "v"))); dim(m); nrow(m); ncol(m)
#-- dim-1d-array
a <- array(1:3); dim(a); nrow(a); ncol(a)
#-- dim-df
dim(data.frame(a = 1:2, b = 3:4)); nrow(data.frame(a = 1:2)); dim(NULL); nrow(NULL)
#-- dim-list
dim(list(1, 2)); nrow(list(1))
