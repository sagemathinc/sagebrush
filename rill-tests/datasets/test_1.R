# Dataset names on the search path, before data frame values are available in Rill.
# Pending data frame support: dim(mtcars), names(mtcars), mtcars$mpg[1:5],
# sum(mtcars$wt), levels(iris$Species), row.names(mtcars)[1:3].

#-- dataset_global_shadow
mtcars <- c(local = 42)
names(mtcars)
mtcars

#-- dataset_binding_locked
mtcars <- 7
mtcars <<- 8
