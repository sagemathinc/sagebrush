# Rill corpus: a data frame's [[ with a one-cell matrix.
# Each case runs in a fresh R session; its recorded output is test_22748.out.json (run.py --regen).
#-- p000
print(data.frame(a=1)[[matrix(1)]])
#-- p001
data.frame(a=1,b=2)[[matrix(2)]]
#-- p003
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(data.frame(a=1,b=2)[[matrix(3)]])
#-- p004
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(data.frame(a=1,b=2)[[matrix("c")]])
#-- p010
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(data.frame(a=1,b=2)[[matrix(-1)]])
#-- p011
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(data.frame(a=1,b=2)[[matrix(NA)]])
#-- p018
data.frame(a=1,b=2)[[matrix(1.9)]]
#-- cell00
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:2,b=3:4)[[matrix(1)]])
k(data.frame(a=1:2,b=3:4)[[matrix(2L)]])
k(data.frame(a=1:2,b=3:4)[[matrix(3)]])
k(data.frame(a=1:2,b=3:4)[[matrix(4L)]])
k(data.frame(a=1:2,b=3:4)[[matrix(5)]])
k(data.frame(a=1:2,b=3:4)[[matrix(-1)]])
k(data.frame(a=1:2,b=3:4)[[matrix(-1L)]])
k(data.frame(a=1:2,b=3:4)[[matrix(-2L)]])
#-- cell01
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:2,b=3:4)[[matrix(-3)]])
k(data.frame(a=1:2,b=3:4)[[matrix(0)]])
k(data.frame(a=1:2,b=3:4)[[matrix(0L)]])
k(data.frame(a=1:2,b=3:4)[[matrix(NA)]])
k(data.frame(a=1:2,b=3:4)[[matrix(TRUE)]])
k(data.frame(a=1:2,b=3:4)[[matrix(FALSE)]])
k(data.frame(a=1:2,b=3:4)[[matrix("a")]])
k(data.frame(a=1:2,b=3:4)[[matrix("1")]])
#-- cell02
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:2,b=3:4)[[matrix(1.9)]])
k(data.frame(a=1:2,b=3:4)[[matrix(Inf)]])
k(data.frame(a=1:2,b=3:4)[[matrix(NaN)]])
k(data.frame(a=1:2,b=3:4)[[matrix(NA_integer_)]])
k(data.frame(a=1:2,b=3:4)[[matrix(NA_character_)]])
k(data.frame(a=1:2,b=3:4)[[matrix(-Inf)]])
k(data.frame(a=1)[[matrix(1)]])
k(data.frame(a=1)[[matrix(2L)]])
#-- cell03
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1)[[matrix(3)]])
k(data.frame(a=1)[[matrix(4L)]])
k(data.frame(a=1)[[matrix(5)]])
k(data.frame(a=1)[[matrix(-1)]])
k(data.frame(a=1)[[matrix(-1L)]])
k(data.frame(a=1)[[matrix(-2L)]])
k(data.frame(a=1)[[matrix(-3)]])
k(data.frame(a=1)[[matrix(0)]])
#-- cell04
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1)[[matrix(0L)]])
k(data.frame(a=1)[[matrix(NA)]])
k(data.frame(a=1)[[matrix(TRUE)]])
k(data.frame(a=1)[[matrix(FALSE)]])
k(data.frame(a=1)[[matrix("a")]])
k(data.frame(a=1)[[matrix("1")]])
k(data.frame(a=1)[[matrix(1.9)]])
k(data.frame(a=1)[[matrix(Inf)]])
#-- cell05
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1)[[matrix(NaN)]])
k(data.frame(a=1)[[matrix(NA_integer_)]])
k(data.frame(a=1)[[matrix(NA_character_)]])
k(data.frame(a=1)[[matrix(-Inf)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(1)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(2L)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(3)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(4L)]])
#-- cell06
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(5)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(-1)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(-1L)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(-2L)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(-3)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(0)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(0L)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(NA)]])
#-- cell07
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(TRUE)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(FALSE)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix("a")]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix("1")]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(1.9)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(Inf)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(NaN)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(NA_integer_)]])
#-- cell08
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(NA_character_)]])
k(data.frame(a=1:3,b=c(1.5,NA,2))[[matrix(-Inf)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(1)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(2L)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(3)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(4L)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(5)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(-1)]])
#-- cell09
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(-1L)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(-2L)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(-3)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(0)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(0L)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(NA)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(TRUE)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(FALSE)]])
#-- cell10
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix("a")]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix("1")]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(1.9)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(Inf)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(NaN)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(NA_integer_)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(NA_character_)]])
k(data.frame(a=c(TRUE,NA),b=1:2)[[matrix(-Inf)]])
#-- cell11
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(1)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(2L)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(3)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(4L)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(5)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(-1)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(-1L)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(-2L)]])
#-- cell12
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(-3)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(0)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(0L)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(NA)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(TRUE)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(FALSE)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix("a")]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix("1")]])
#-- cell13
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(1.9)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(Inf)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(NaN)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(NA_integer_)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(NA_character_)]])
k(data.frame(a=c("p","q"),b=c("r",NA))[[matrix(-Inf)]])
k(data.frame(a=1:2)[[matrix(1)]])
k(data.frame(a=1:2)[[matrix(2L)]])
#-- cell14
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:2)[[matrix(3)]])
k(data.frame(a=1:2)[[matrix(4L)]])
k(data.frame(a=1:2)[[matrix(5)]])
k(data.frame(a=1:2)[[matrix(-1)]])
k(data.frame(a=1:2)[[matrix(-1L)]])
k(data.frame(a=1:2)[[matrix(-2L)]])
k(data.frame(a=1:2)[[matrix(-3)]])
k(data.frame(a=1:2)[[matrix(0)]])
#-- cell15
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:2)[[matrix(0L)]])
k(data.frame(a=1:2)[[matrix(NA)]])
k(data.frame(a=1:2)[[matrix(TRUE)]])
k(data.frame(a=1:2)[[matrix(FALSE)]])
k(data.frame(a=1:2)[[matrix("a")]])
k(data.frame(a=1:2)[[matrix("1")]])
k(data.frame(a=1:2)[[matrix(1.9)]])
k(data.frame(a=1:2)[[matrix(Inf)]])
#-- cell16
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=1:2)[[matrix(NaN)]])
k(data.frame(a=1:2)[[matrix(NA_integer_)]])
k(data.frame(a=1:2)[[matrix(NA_character_)]])
k(data.frame(a=1:2)[[matrix(-Inf)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(1)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(2L)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(3)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(4L)]])
#-- cell17
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(TRUE,FALSE))[[matrix(5)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(-1)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(-1L)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(-2L)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(-3)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(0)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(0L)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(NA)]])
#-- cell18
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(TRUE,FALSE))[[matrix(TRUE)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(FALSE)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix("a")]])
k(data.frame(a=c(TRUE,FALSE))[[matrix("1")]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(1.9)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(Inf)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(NaN)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(NA_integer_)]])
#-- cell19
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(TRUE,FALSE))[[matrix(NA_character_)]])
k(data.frame(a=c(TRUE,FALSE))[[matrix(-Inf)]])
k(data.frame(a=c(x=1,y=2))[[matrix(1)]])
k(data.frame(a=c(x=1,y=2))[[matrix(2L)]])
k(data.frame(a=c(x=1,y=2))[[matrix(3)]])
k(data.frame(a=c(x=1,y=2))[[matrix(4L)]])
k(data.frame(a=c(x=1,y=2))[[matrix(5)]])
k(data.frame(a=c(x=1,y=2))[[matrix(-1)]])
#-- cell20
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(x=1,y=2))[[matrix(-1L)]])
k(data.frame(a=c(x=1,y=2))[[matrix(-2L)]])
k(data.frame(a=c(x=1,y=2))[[matrix(-3)]])
k(data.frame(a=c(x=1,y=2))[[matrix(0)]])
k(data.frame(a=c(x=1,y=2))[[matrix(0L)]])
k(data.frame(a=c(x=1,y=2))[[matrix(NA)]])
k(data.frame(a=c(x=1,y=2))[[matrix(TRUE)]])
k(data.frame(a=c(x=1,y=2))[[matrix(FALSE)]])
#-- cell21
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(data.frame(a=c(x=1,y=2))[[matrix("a")]])
k(data.frame(a=c(x=1,y=2))[[matrix("1")]])
k(data.frame(a=c(x=1,y=2))[[matrix(1.9)]])
k(data.frame(a=c(x=1,y=2))[[matrix(Inf)]])
k(data.frame(a=c(x=1,y=2))[[matrix(NaN)]])
k(data.frame(a=c(x=1,y=2))[[matrix(NA_integer_)]])
k(data.frame(a=c(x=1,y=2))[[matrix(NA_character_)]])
k(data.frame(a=c(x=1,y=2))[[matrix(-Inf)]])
