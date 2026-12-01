# What other builtins make of a table (R 4.5.3): names come from the levels; builtins not yet checked on a
# table refuse it.
#-- tabop-names
tt <- table(c("b", "a", "b"))
names(tt)
length(tt)
dim(tt)
#-- tabop-names-two-way
tt <- table(c(1, 2, 2), c("u", "v", "v"))
names(tt)
length(tt)
dim(tt)
#-- tabop-sum
tt <- table(c("b", "a", "b"))
sum(tt)
max(tt)
min(tt)
mean(tt)
#-- tabop-which-max
tt <- table(c("b", "a", "b"))
which.max(tt)
which.min(tt)
names(which.max(tt))
#-- tabop-which-max-dataset
names(which.max(table(mtcars$cyl)))
#-- tabop-type-tests
tt <- table(c("b", "a", "b"))
is.numeric(tt)
is.integer(tt)
is.vector(tt)
class(tt)
inherits(tt, "table")
typeof(tt)
#-- tabop-as-numeric
tt <- table(c("b", "a", "b"))
as.numeric(tt)
as.integer(tt)
as.character(tt)
#-- tabop-paste
tt <- table(c("b", "a", "b"))
paste(names(tt), tt)
#-- tabop-unique-order
tt <- table(c("b", "a", "b", "c"))
order(tt)
unique(tt)
seq_along(tt)
#-- tabop-cat
cat(table(c("b", "a", "b")), "\n")
#-- tabop-refused-rev
rev(table(c("b", "a", "b")))
#-- tabop-refused-sort
sort(table(c("b", "a", "b")), decreasing = TRUE)
#-- tabop-refused-index
table(c("b", "a", "b"))[["a"]]
#-- tabop-refused-arith
table(c("b", "a", "b")) / 3
#-- tabop-refused-cumsum
cumsum(table(c("b", "a", "b")))
