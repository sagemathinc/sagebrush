#-- object-without-names-3
tryCatch(is.environment(setNames(new.env(), NULL)), error = function(e) paste("error:", conditionMessage(e)))
#-- object-without-names-4
tryCatch(is.function(setNames(function(...) 1, NULL)), error = function(e) paste("error:", conditionMessage(e)))
#-- object-without-names-6
tryCatch(is.function(setNames(sum, NULL)), error = function(e) paste("error:", conditionMessage(e)))
#-- object-without-names-7
tryCatch(setNames(quote(x), NULL), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-1
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(10, 20))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-2
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(0.1 + 0.2, 1/3))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-3
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(1e5, 100000L))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-4
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(100000L, 1L))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-5
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(1e15, 1e-5))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-6
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(TRUE, FALSE))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-7
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, c(1i, 2))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-8
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, as.raw(1:2))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-9
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, factor(c("z", "y")))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-10
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, as.Date(c("2020-01-01", "2020-01-02")))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-11
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, as.POSIXct(c(0, 60), tz = "UTC"))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-12
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, as.POSIXlt(c("2020-01-01", "2020-01-02"), tz = "UTC"))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-13
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, as.difftime(c(1, 2), units = "mins"))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-14
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, list("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-15
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, list("a", 2))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-16
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, list("a", c("b", "c")))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-17
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, list("a", 1:3))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-18
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, list("a", NULL))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-19
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, expression(a, b + c))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-20
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, pairlist("a", "b"))), error = function(e) paste("error:", conditionMessage(e)))
#-- nm-types-21
see <- function(x, ...) { print(x); print(typeof(x)); print(names(x)); print(names(attributes(x))) }
tryCatch(see(setNames(1:2, data.frame(p = "a", q = "b"))), error = function(e) paste("error:", conditionMessage(e)))
