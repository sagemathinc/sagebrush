# Rill corpus: capture.output() and kronecker() with errors, warnings, messages and jumps in what they evaluate.
#-- capture-message
x <- capture.output(message("m"), print(1)); x
#-- capture-error-caught
x <- tryCatch(capture.output(print(1), stop("in co")), error = function(e, ...) conditionMessage(e)); x
#-- capture-warning-muffled
x <- withCallingHandlers(capture.output({ print(1); warning("w"); print(2) }), warning = function(w, ...) { cat("W", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }); x
#-- capture-message-muffled
x <- withCallingHandlers(capture.output({ print(1); message("mm"); print(2) }), message = function(m, ...) { cat("M", conditionMessage(m)); invokeRestart("muffleMessage") }); x
#-- capture-warning-caught
x <- tryCatch(capture.output(warning("w2"), print(3)), warning = function(w, ...) conditionMessage(w)); x
#-- capture-trycatch-finally
x <- capture.output(tryCatch(stop("e"), error = function(e, ...) cat("got", conditionMessage(e), "\n"), finally = cat("fin\n"))); x
#-- capture-try-silent
x <- capture.output(try(stop("e2"), silent = TRUE)); x
#-- capture-on-exit
x <- capture.output({ f <- function() { on.exit(cat("ex\n")); cat("body\n"); invisible(1) }; f() }); x
#-- capture-next
cat("still\n"); for (i in 1:2) { x <- capture.output({ cat(i); if (i == 1) next }); cat("i", i, x, "\n") }
#-- capture-return
f <- function() { x <- capture.output({ cat("lost\n"); return("ret") }); "no" }; f()
#-- capture-eval-do-call
eval(quote(capture.output(print(7)))); do.call("capture.output", list(quote(print(8))))
#-- kronecker-error-first
tryCatch(kronecker(stop("a"), 1), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- kronecker-error-second
tryCatch(kronecker(1, stop("b")), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- kronecker-error-operator
tryCatch(stop("a") %x% 1, error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- kronecker-calling-inside
withCallingHandlers(tryCatch(kronecker(stop("a"), 1), error = function(e, ...) cat("T", conditionMessage(e), "\n")), error = function(e, ...) cat("C", conditionMessage(e), "\n"))
#-- kronecker-calling-outside
tryCatch(withCallingHandlers(kronecker(stop("a"), 1), error = function(e, ...) cat("C", conditionMessage(e), "\n")), error = function(e, ...) cat("T", conditionMessage(e), "\n"))
#-- kronecker-return
f <- function() { kronecker(return(5), 1); 6 }; f()
#-- kronecker-break
for (i in 1:2) { kronecker(break, 1) }; i
#-- kronecker-warning
tryCatch(kronecker(warning("w"), 1), warning = function(w, ...) cat(conditionMessage(w), "\n"))
#-- kronecker-own-condition
tryCatch(kronecker(stop(structure(class = c("mine", "error", "condition"), list(message = "own", call = NULL))), 1), mine = function(e, ...) "mine", error = function(e, ...) cat("E", conditionMessage(e), "\n"))
#-- kronecker-on-exit
f <- function() { on.exit(cat("bye\n")); stop("deep") }; tryCatch(kronecker(f(), 1), error = function(e, ...) cat(conditionMessage(e), "\n"))
