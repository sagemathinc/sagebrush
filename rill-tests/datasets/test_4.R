#-- data-order-of-arguments
f <- function(v, w) { cat(w, ""); v }
r <- data(verbose = f(FALSE, "verbose"), envir = f(globalenv(), "envir"), overwrite = f(TRUE, "overwrite"), package = f("datasets", "package"), list = f("cars", "list"), lib.loc = f(NULL, "lib.loc")); r
tryCatch(data(package = stop("p"), list = stop("l")), error = function(e) conditionMessage(e))
r <- data(verbose = f(FALSE, "verbose"), envir = f(globalenv(), "envir"), overwrite = f(TRUE, "overwrite"), cars, lib.loc = f(NULL, "lib.loc")); r
r <- data(verbose = f(FALSE, "verbose"), envir = f(globalenv(), "envir"), overwrite = f(TRUE, "overwrite"), cars, package = f(NULL, "package")); r
tryCatch(data(cars, verbose = stop("v"), envir = stop("e"), overwrite = stop("o")), error = function(e) conditionMessage(e))
#-- data-list-names
r <- data(list = c(x = "cars")); r; exists("cars", globalenv(), inherits = FALSE)
r <- data(women, list = c(x = "cars", y = "iris")); r
r <- data(women, list = "cars"); r
r <- data(list = structure(c("cars", "women"), class = "k")); r
r <- data(list = matrix(c("cars", "women"), 1)); r
#-- data-list-other-types
m <- function(e) tryCatch(print(e), error = function(e) cat("E:", conditionMessage(e), "\n"))
m(data(list = 1)); m(data(list = factor("cars"))); m(data(list = list("cars"))); m(data(list = NULL)); m(data(list = 1, package = stop("p")))
