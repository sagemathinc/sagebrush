# Rill corpus: return(), break, next and on.exit() in an argument R evaluates among a data frame's columns (a formula's
# subset =, a model's variable, with()), and lm() with arguments read there.  Recorded on R 4.5.3.
#-- subset-return-xtabs
f <- function() { r <- xtabs(~ cyl, mtcars, subset = return(mpg > 20)); cat("after\n"); r }
f()
#-- subset-return-xtabs-top-level
xtabs(~ cyl, mtcars, subset = { if (TRUE) return(mpg > 20); TRUE })
#-- subset-return-xtabs-caller
g <- function(s) { r <- xtabs(~ cyl, mtcars, subset = s); 5 }
f <- function() { g(return("k")); 6 }
f()
#-- subset-return-boxplot
f <- function() { r <- boxplot(mpg ~ cyl, mtcars, subset = return(cyl > 4), plot = FALSE); r$n }
f()
#-- subset-break-xtabs
for (i in 1:2) { r <- tryCatch(xtabs(~ cyl, mtcars, subset = { break }), error = function(e) cat(conditionMessage(e), "\n")); cat(i, "\n") }
#-- subset-next-xtabs-function
f <- function() { for (i in 1:2) { r <- tryCatch(xtabs(~ cyl, mtcars, subset = { next }), error = function(e) cat(conditionMessage(e), "\n")); cat(i, "\n") }; 7 }
f()
#-- subset-break-boxplot
f <- function() { for (i in 1:2) { r <- tryCatch(boxplot(mpg ~ cyl, mtcars, subset = { break }, plot = FALSE), error = function(e) cat(conditionMessage(e), "\n")); cat(i, "\n") }; 7 }
f()
