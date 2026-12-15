# A user's own binding of a name R evaluates as an ordinary function, though Rill evaluates it as syntax: R calls
# the user's function (return, quote, switch, `(`, `{`, if, for, while, repeat, function, <-, =, <<-, &&, ||, ~,
# break, next), and skips a binding that isn't a function, as it does for any call.
#-- return-global
return <- function(x) 42; f <- function() { return(1); 2 }; f()
#-- return-local
f <- function() { return <- function(x) 42; return(1); 2 }; f()
#-- quote-global
quote <- function(x) 'mine'; quote(a)
#-- quote-local
f <- function() { quote <- function(x) x + 1; a <- 1; quote(a) }; f()
#-- switch-global
switch <- function(...) 'mine'; switch('a', a = 1)
#-- switch-local
f <- function(x) { switch <- function(x, ...) toupper(x); switch(x, a = 1) }; f('a')
#-- paren
`(` <- function(x) 'mine'; (1)
#-- brace
`{` <- function(...) 'mine'; { 1 }
#-- if
`if` <- function(...) 'mine'; if (TRUE) 1
#-- for
`for` <- function(...) 'mine'; for (i in 1) 2
#-- while
`while` <- function(...) 'mine'; while (FALSE) 2
#-- repeat
`repeat` <- function(...) 'mine'; f <- function() repeat return(3); f()
#-- function
`function` <- function(...) 'mine'; f <- function(x) x; f
#-- assign-arrow
`<-` <- function(a, b) cat('mine\n'); x <- 1
#-- superassign
`<<-` <- function(a, b) cat('mine\n'); x <<- 1
#-- andand
`&&` <- function(a, b) 'mine'; TRUE && FALSE
#-- oror
`||` <- function(a, b) 'mine'; TRUE || FALSE
#-- tilde
`~` <- function(...) 'mine'; y ~ x
#-- break
`break` <- function() cat('mine\n'); for (i in 1:2) { break; cat(i, '\n') }
#-- next
`next` <- function() cat('mine\n'); for (i in 1:2) { next; cat(i, '\n') }
#-- assign-equals
`=` <- function(a, b) cat('mine\n'); x = 1
#-- quote-formal-function
f <- function(quote) quote(a); f(function(x) 'mine')
#-- switch-builtin-binding
switch <- toupper; switch('a')
#-- return-local-closure-chain
g <- function() { return <- function(x) x * 10; h <- function() { return(2); 3 }; h() }; g()
#-- return-nonfunction-global
return <- 5; f <- function() return(1); f()
#-- return-nonfunction-local
f <- function() { return <- 5; return(1); 2 }; f()
#-- quote-nonfunction
quote <- 1; quote(a)
#-- quote-nonfunction-local
f <- function() { quote <- 'x'; quote(a) }; f()
#-- switch-nonfunction
switch <- 'a'; switch('b', a = 1, b = 2)
#-- if-nonfunction
`if` <- 3; if (TRUE) 1 else 2
#-- brace-nonfunction
`{` <- NULL; { 1; 2 }
#-- paren-nonfunction
`(` <- 'p'; (1 + 2)
#-- assign-nonfunction
`<-` <- 7; x <- 2; x
#-- andand-nonfunction
`&&` <- FALSE; TRUE && TRUE
#-- function-nonfunction
`function` <- list(); f <- function(x) x + 1; f(1)
#-- for-nonfunction
`for` <- 1:3; s <- 0; for (i in 1:3) s <- s + i; s
#-- quote-formal-nonfunction
f <- function(quote) quote(a); f(1)
#-- quote-formal-missing
f <- function(quote) quote(a); f()
#-- return-formal-default-nonfunction
f <- function(return = 2) return(1); f()
#-- return-rebound-then-removed
return <- function(x) 42; rm(return); f <- function() { return(1); 2 }; f()
#-- quote-shadow-outside-scope
g <- function() { quote <- function(x) 'mine'; 1 }; g(); quote(a)
#-- bracket-user
`[` <- function(x, i) 'mine'; c(1, 2)[1]
#-- dollar-user
`$` <- function(x, name) 'mine'; list(a = 1)$a
#-- missing-user
missing <- function(x) 'mine'; f <- function(a) missing(a); f()
#-- recall-user
Recall <- function(...) 'mine'; f <- function(n) Recall(n - 1); f(3)
#-- on-exit-user
on.exit <- function(...) cat('mine\n'); f <- function() { on.exit(cat('exit\n')); 1 }; f()
#-- invisible-user
invisible <- function(x) 'mine'; invisible(1)
