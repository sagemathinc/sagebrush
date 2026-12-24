# Rill corpus: functions made from a call with more than three parts, and calls lengthened past their end.  Recorded on
# R 4.5.3.
#-- function-call-fourth-part
z <- quote(function(x, y = 2) x + y); z[[4]] <- 1; f <- eval(z)
f(3); f(3, 4); sapply(1:3, f); length(z); is.function(f); class(f)
body(f); names(formals(f)); length(formals(f))
for (v in list("a string", quote(g(1)), list(1, 2), c(1, 2), TRUE)) { z[[4]] <- v; print(eval(z)(4)) }
z[[5]] <- quote(g(1)); eval(z)(5)
f <- function(n) { z <- quote(function() n); z[[4]] <- "part"; eval(z) }; f(7)()
#-- call-lengthened
z <- quote(f(a)); z[5] <- 1; z; length(z); z[[8]] <- quote(b); z
z <- quote(f(a = 1)); z[4:5] <- list(2, quote(x)); z; names(z)
z <- expression(a); z[3] <- 1; z; z[[5]] <- 2; length(z)
z <- quote(f(a)); z[1000] <- 1; length(z); z[[1000]]; is.null(z[[500]])
