# library(), require() and suppressPackageStartupMessages() with condition handlers around them or inside.
#-- library-missing-caught
tryCatch(library(nopkg), error = function(e) conditionMessage(e)); tryCatch(library(nopkg), error = function(e) class(e))
tryCatch(library(nopkg), packageNotFoundError = function(e) "not found")
#-- library-invalid-caught
tryCatch(library(""), error = function(e) c(class(e), conditionMessage(e)))
tryCatch(library(c("a", "b"), character.only = TRUE), error = function(e) c(class(e), conditionMessage(e)))
#-- library-missing-calling-then-try
v <- try(withCallingHandlers(library(nopkg), error = function(e) cat("saw", conditionMessage(e), "\n")), silent = TRUE)
class(v); cat(v)
#-- library-missing-try
f <- function(p) { try(library(p, character.only = TRUE)); "after" }; f("nopkg")
#-- library-missing-uncaught-calling
withCallingHandlers(library(nopkg), error = function(e) cat("saw it\n"))
#-- library-missing-finally-and-on-exit
f <- function() { on.exit(cat("exit\n")); library(nopkg); 1 }
tryCatch(f(), error = function(e) cat("handler\n"), finally = cat("finally\n"))
#-- require-missing-warning-caught
tryCatch(require(nopkg), warning = function(w) c(class(w), conditionMessage(w)))
tryCatch(require(nopkg, quietly = TRUE), warning = function(w) "warned")
#-- require-missing-warning-muffled
print(withCallingHandlers(require(nopkg), warning = function(w) { cat("W", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }))
#-- require-missing-warning-seen
x <- withCallingHandlers(require(nopkg), warning = function(w) cat("W\n")); x
#-- require-missing-suppressed
if (!suppressWarnings(require(nopkg))) cat("none\n"); suppressWarnings(library(nopkg, logical.return = TRUE))
#-- require-missing-both-suppressed
print(suppressWarnings(suppressPackageStartupMessages(require(nopkg)))); suppressPackageStartupMessages(suppressWarnings(require(nopkg)))
#-- require-missing-handler-fails
tryCatch(withCallingHandlers(require(nopkg), warning = function(w) stop("mine")), error = function(e) conditionMessage(e))
#-- require-missing-no-error
print(withCallingHandlers(require(nopkg), error = function(e) cat("E\n")))
#-- require-missing-no-error-to-leave-for
print(tryCatch(require(nopkg), error = function(e) "left"))
#-- require-invalid-no-error-outside
print(withCallingHandlers(require("", character.only = TRUE), error = function(e) cat("E\n"))); tryCatch(require(""), error = function(e) "left")
#-- require-several-caught
tryCatch(require(c("a", "b"), character.only = TRUE), error = function(e) conditionMessage(e))
#-- library-logical-return-warning-caught
tryCatch(library(nopkg, logical.return = TRUE), warning = function(w) c(class(w), conditionMessage(w)))
#-- library-logical-return-error-stays
tryCatch(library(dplyr, logical.return = stop("a")), error = function(e) conditionMessage(e)); search()[2]
#-- conflicts-error-caught
tryCatch(library(dplyr, warn.conflicts = stop("a")), error = function(e) conditionMessage(e)); search()[2]
#-- conflicts-error-calling-sees-it-attached
at <- function() cat(search()[2], "\n")
tryCatch(withCallingHandlers(library(dplyr, warn.conflicts = stop("a")), error = function(e) at()), error = function(e) at())
#-- conflicts-error-try
try(library(dplyr, warn.conflicts = stop("a"))); search()[2]
#-- conflicts-error-on-exit-order
w <- function() { on.exit(cat("at exit:", search()[2], "\n")); stop("x") }
print(require(dplyr, warn.conflicts = w())); search()[2]
#-- conflicts-error-require-not-seen-outside
print(withCallingHandlers(require(dplyr, warn.conflicts = stop("a")), error = function(e) cat("E\n"))); search()[2]
print(tryCatch(require(dplyr, warn.conflicts = stop("a")), error = function(e) "left"))
#-- conflicts-warning-left
tryCatch(library(dplyr, warn.conflicts = {warning("w"); FALSE}), warning = function(w) conditionMessage(w)); search()[2]
tryCatch(require(dplyr, warn.conflicts = {warning("w"); FALSE}), warning = function(w) conditionMessage(w)); search()[2]
#-- conflicts-warning-muffled
withCallingHandlers(library(dplyr, warn.conflicts = {warning("w"); FALSE}), warning = function(w) { cat("W\n"); invokeRestart("muffleWarning") })
search()[2]
#-- conflicts-restart
withRestarts(library(dplyr, warn.conflicts = invokeRestart("mine", 3)), mine = function(x) x); search()[2]
withRestarts(require(dplyr, warn.conflicts = invokeRestart("mine", 4)), mine = function(x) x); search()[2]
#-- conflicts-return
f <- function() tryCatch(library(dplyr, warn.conflicts = return("ret")), error = function(e) "err", finally = cat(search()[2], "\n")); f()
f <- function() withCallingHandlers(require(dplyr, warn.conflicts = return("ret")), error = function(e) "err"); f(); search()[2]
#-- conflicts-break
for (i in 1:2) { cat(i, "\n"); tryCatch(library(dplyr, warn.conflicts = break), error = function(e) cat("err\n")) }; search()[2]
#-- conflicts-break-require
for (i in 1:2) { cat(i, "\n"); withCallingHandlers(require(dplyr, warn.conflicts = break), error = function(e) cat("err\n")) }; search()[2]
#-- conflicts-handlers-inside
library(dplyr, warn.conflicts = tryCatch(stop("a"), error = function(e) FALSE)); search()[2]
#-- conflicts-signalled-error
own <- structure(class = c("own", "error", "condition"), list(message = "obj", call = NULL))
print(require(dplyr, warn.conflicts = { signalCondition(own); FALSE })); print(require(dplyr, warn.conflicts = stop(own))); search()[2]
#-- conflicts-own-condition-left
s <- structure(class = c("own", "condition"), list(message = "obj", call = NULL))
tryCatch(require(dplyr, warn.conflicts = { signalCondition(s); FALSE }), own = function(e) "own"); search()[2]
#-- failed-own-method
conditionMessage.simpleError <- function(c) "mine"
print(require(dplyr, warn.conflicts = stop("x"))); print(require("", character.only = TRUE)); print(require(factor("dplyr"), character.only = TRUE))
#-- failed-with-warnings-before
print(require(dplyr, quietly = FALSE, warn.conflicts = { warning("w", call. = FALSE); stop("x") }))
#-- conflicts-frames
d <- function() { cat("frame", sys.nframe(), "\n"); FALSE }; require(dplyr, warn.conflicts = d())
#-- suppress-startup-handlers-outside
withCallingHandlers(suppressPackageStartupMessages(library(dplyr)), message = function(m) cat("M\n")); search()[2]
#-- suppress-startup-exit-outside
tryCatch({ suppressPackageStartupMessages(require(dplyr)); 1 }, message = function(m) "left"); search()[2]
#-- suppress-startup-error-caught
tryCatch(suppressPackageStartupMessages(library(nopkg)), error = function(e) conditionMessage(e)); require(nopkg)
#-- suppress-startup-try
try(suppressPackageStartupMessages(stop("a")), silent = TRUE); library(dplyr)
#-- suppress-startup-return
f <- function() tryCatch(suppressPackageStartupMessages(return(5)), error = function(e) 1); f(); library(dplyr)
#-- suppress-startup-plain-message
tryCatch(suppressPackageStartupMessages(message("hi")), message = function(m) conditionMessage(m))
#-- suppress-startup-library-in-a-handler-outside
withCallingHandlers(suppressPackageStartupMessages(warning("w", call. = FALSE)), warning = function(w) library(dplyr)); search()[2]
#-- suppress-startup-library-in-a-handler-inside
suppressPackageStartupMessages(withCallingHandlers(warning("w", call. = FALSE), warning = function(w) library(dplyr))); search()[2]
#-- suppress-startup-library-after-leaving
tryCatch(suppressPackageStartupMessages(warning("w")), warning = function(w) library(dplyr)); search()[2]
#-- suppress-startup-library-after-leaving-inside
suppressPackageStartupMessages(tryCatch(warning("w"), warning = function(w) library(dplyr))); search()[2]
#-- suppress-startup-twice
suppressPackageStartupMessages(withCallingHandlers(suppressPackageStartupMessages(warning("w", call. = FALSE)), warning = function(w) library(dplyr)))
#-- suppress-startup-on-exit
f <- function() { on.exit(library(dplyr)); 1 }; suppressPackageStartupMessages(f()); search()[2]
#-- other-handlers-around
tryCatch({ library(dplyr); 1 }, warning = function(w) "w", error = function(e) "e")
#-- message-handler-nothing-to-say
tryCatch({ library(tibble); library(dplyr, warn.conflicts = FALSE); require(dplyr); search()[2:3] }, message = function(m) "left")
#-- library-package-expression-fails
tryCatch(library(stop("p"), character.only = TRUE), error = function(e) conditionMessage(e))
tryCatch(require(stop("p"), character.only = TRUE), error = function(e) conditionMessage(e))
#-- own-startup-plain
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
suppressPackageStartupMessages({ message(st); cat("goes on\n") }); suppressPackageStartupMessages(message(st)); print(suppressPackageStartupMessages(message(st))); message(st)
#-- own-startup-without-message
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage")
suppressPackageStartupMessages({ message(st); cat("goes on\n") }); message(st)
#-- own-startup-class-later
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
suppressPackageStartupMessages({ message(mk("message", "packageStartupMessage")); cat("goes on\n") })
#-- own-startup-calling-inside
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
h <- function(m) cat("M\n")
suppressPackageStartupMessages(withCallingHandlers({ message(st); cat("goes on\n") }, message = h))
#-- own-startup-calling-inside-its-class
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage")
h <- function(m) cat("M\n")
suppressPackageStartupMessages(withCallingHandlers({ message(st); cat("goes on\n") }, packageStartupMessage = h))
#-- own-startup-calling-outside
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
h <- function(m) cat("M\n")
withCallingHandlers(suppressPackageStartupMessages({ message(st); cat("goes on\n") }), message = h, condition = h)
#-- own-startup-exiting
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
suppressPackageStartupMessages(tryCatch({ message(st); 1 }, message = function(m) "left"))
tryCatch({ suppressPackageStartupMessages(message(st)); 1 }, message = function(m) "left")
#-- own-startup-other-handlers
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
suppressPackageStartupMessages(tryCatch(suppressWarnings({ message(st); cat("goes on\n") }), error = function(e) 1, warning = function(e) 2))
#-- own-startup-function
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
f <- function(x) { on.exit(cat("exit\n")); message(x); cat("in f\n"); 7 }
suppressPackageStartupMessages(f(st)); suppressPackageStartupMessages(sapply(1:2, function(i) f(st)))
#-- own-startup-in-a-handler
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
withCallingHandlers(suppressPackageStartupMessages(warning("w", call. = FALSE)), warning = function(w) message(st))
suppressPackageStartupMessages(withCallingHandlers(warning("v", call. = FALSE), warning = function(w) message(st)))
#-- own-startup-twice
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
suppressPackageStartupMessages(suppressPackageStartupMessages(message(st))); suppressPackageStartupMessages(1); message(st)
#-- own-startup-signal
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
suppressPackageStartupMessages({ x <- signalCondition(st); cat("goes on\n"); x })
#-- own-startup-signal-without-message
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage")
h <- function(m) cat("M\n")
withCallingHandlers(suppressPackageStartupMessages({ signalCondition(st); cat("goes on\n") }), packageStartupMessage = h)
#-- own-startup-signal-handlers
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
h <- function(m) cat("M\n")
suppressPackageStartupMessages(withCallingHandlers({ signalCondition(st); 5 }, message = h))
suppressPackageStartupMessages(tryCatch({ signalCondition(st); 5 }, message = function(m) "left"))
tryCatch(suppressPackageStartupMessages({ signalCondition(st); 5 }), message = function(m) "left")
#-- own-startup-signal-in-a-message-handler
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
suppressPackageStartupMessages(withCallingHandlers(message("hi"), message = function(m) signalCondition(st)))
#-- own-startup-warning
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
w <- mk("packageStartupMessage", "warning")
withCallingHandlers(suppressPackageStartupMessages({ warning(w); cat("goes on\n") }), warning = function(w) { cat("W\n"); invokeRestart("muffleWarning") })
#-- own-startup-warning-reported
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
w <- mk("packageStartupMessage", "warning"); suppressPackageStartupMessages({ warning(w); cat("goes on\n") })
#-- own-startup-error
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
tryCatch(suppressPackageStartupMessages({ stop(mk("packageStartupMessage", "error")); 1 }), error = function(e) "left")
#-- own-startup-own-method
mk <- function(...) structure(class = c(..., "condition"), list(message = "own\n", call = NULL))
st <- mk("packageStartupMessage", "simpleMessage", "message")
conditionMessage.packageStartupMessage <- function(c) { cat("asked\n"); "x\n" }; suppressPackageStartupMessages(message(st))
