# Dataset names on the search path: a global binding shadows a dataset, and the dataset binding itself is locked.

#-- dataset_global_shadow
mtcars <- c(local = 42)
names(mtcars)
mtcars

#-- dataset_binding_locked
mtcars <- 7
mtcars <<- 8
