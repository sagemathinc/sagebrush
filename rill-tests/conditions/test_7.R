# What reaches tryCatch(), withCallingHandlers() and withRestarts() through `...`, finally when a handler's own
# expression stops or leaves, a missing restart name, and the user's own conditionMessage() and conditionCall() methods
# (R 4.5.3).

#-- dots-missing-argument
tryCatch({
  f <- function(...) tryCatch(..., error = function(e) "E")
  g <- function(x) f(x, mine = function(e) 2)
  cat(g(), "\n")
  w <- function(...) withCallingHandlers(..., error = function(e) cat("G\n"))
  m <- function(x) w(x, mine = function(e) cat("M\n"))
  m()
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- dots-unnamed-handler
tryCatch({
  f <- function(...) tryCatch(..., error = function(e) "E")
  cat(f(stop("x"), function(e) 2), f(1, function(e) 2), f(stop("x"), 3), "\n")
  r <- function(...) withRestarts(..., r = function() 2)
  cat(r(invokeRestart("r"), function() 3), "\n")
  w <- function(...) withCallingHandlers(..., error = function(e) cat("G\n"))
  w(stop("x"), function(e) cat("H\n"))
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- only-unnamed-handlers
tryCatch({
  try1 <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
  try1(tryCatch(cat("body\n"), function(e) 2))
  try1(tryCatch(1, cat("one\n"), cat("two\n"), finally = cat("fin\n")))
  try1(withCallingHandlers(cat("body\n"), function(e) 2))
  f <- function(...) tryCatch(1, ...)
  try1(f(function(e) 2))
  cat(withRestarts(length(computeRestarts()), function() 1), "\n")
  cat(withRestarts(invokeRestart(""), r = function() 1, function() 2), "\n")
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- dots-empty-argument
tryCatch({
  f <- function(...) tryCatch(..., error = function(e) "E")
  tryCatch(f(1, ), error = function(e) cat(conditionMessage(e), inherits(e, "missingArgError"), "\n"))
  f(, stop("x"))
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- finally-handler-stops
tryCatch({
  x <- 0
  tryCatch(tryCatch(1, error = stop("bad"), finally = x <- 7), error = function(e) cat(conditionMessage(e), "\n"))
  cat(x, "\n")
  f <- function(...) tryCatch(1, ...)
  tryCatch(f(error = stop("bad"), finally = cat("fin\n")), error = function(e) cat(conditionMessage(e), "\n"))
  tryCatch(1, error = stop("a"), finally = stop("b"))
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- finally-handler-leaves
tryCatch({
  x <- 0
  f <- function() { on.exit(cat("exit\n")); tryCatch(1, error = return(5), finally = x <<- 7) }
  cat(f(), x, "\n")
  g <- function() tryCatch(1, error = return(5), finally = return(6))
  cat(g(), "\n")
  h <- function() { for (i in 1:3) tryCatch(1, error = if (i < 3) next else break, finally = cat("fin", i, "\n")); i }
  cat(h(), "\n")
  cat(withRestarts(tryCatch(1, error = invokeRestart("r"), finally = cat("fin\n")), r = function() 7), "\n")
  cat(callCC(function(k) tryCatch(1, error = k(3), finally = cat("fin\n"))), "\n")
  f <- function() tryCatch(1, error = { warning("w"); 1 }, finally = cat("fin\n"))
  tryCatch(f(), warning = function(w) cat(conditionMessage(w), "\n"))
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- finally-handler-frames
tryCatch({
  f <- function() tryCatch(cat(sys.nframe() - n, "\n"), error = { cat(sys.nframe() - n, "\n"); 1 },
                           finally = cat(sys.nframe() - n, "\n"))
  n <- sys.nframe()
  f()
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- restart-missing-name
tryCatch({
  try1 <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
  try1(withRestarts(invokeRestart(NA), "NA" = function() 9))
  try1(withRestarts(invokeRestart(NA_character_), "NA" = function() 9))
  try1(withRestarts(invokeRestart(character(0)), r = function() 9))
  try1(invokeRestart(NULL))
  try1(withRestarts(invokeRestart(NA, cat("late\n")), r = function() 9))
  cat(withRestarts(invokeRestart("NA"), "NA" = function() 9), withRestarts(invokeRestart(TRUE), "TRUE" = function() 8), "\n")
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- restart-not-a-function
tryCatch({
  tryCatch(withRestarts(cat("body\n"), r = 3), error = function(e) cat(conditionMessage(e), "\n"))
  withRestarts(1, r = NULL)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- signal-asks-message
tryCatch({
  e <- structure(class = c("mine", "condition"), list(message = "a", call = NULL))
  conditionMessage.mine <- function(c) { cat("message\n"); "custom" }
  signalCondition(e)
  cat(tryCatch(signalCondition(e), mine = function(c) c$message), "\n")
  conditionMessage.mine <- function(c) stop("bad")
  tryCatch(signalCondition(e), mine = function(c) 1)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- signal-asks-call
tryCatch({
  e <- structure(class = c("mine", "condition"), list(message = "a", call = NULL))
  asked <- 0
  conditionCall.mine <- function(c) { asked <<- asked + 1; NULL }
  signalCondition(e)
  tryCatch(signalCondition(e), mine = function(c) cat("H\n"))
  cat(asked, "\n")
  conditionCall.mine <- function(c) stop("no call")
  tryCatch(signalCondition(e), mine = function(c) 1)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- as-character-asks-methods
tryCatch({
  e <- errorCondition("a", class = "mine")
  conditionMessage.mine <- function(c) { cat("message\n"); "custom" }
  cat(as.character(e), paste0(e, "b"), "\n")
  conditionCall.mine <- function(c) { cat("call\n"); quote(zz(1)) }
  cat(identical(as.character(e), "Error in zz(1): custom\n"), "\n")
  conditionMessage.mine <- function(c) stop("bad")
  as.character(e)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- stop-asks-methods
tryCatch({
  e <- errorCondition("a", class = "mine", call = quote(h(1)))
  conditionMessage.mine <- function(c) { cat("message\n"); paste0("[", NextMethod(), "]") }
  conditionCall.mine <- function(c) { cat("call\n"); quote(zz(1)) }
  tryCatch(stop(e), mine = function(c) cat(c$message, "\n"))
  tryCatch(stop(e), mine = function(c) cat(conditionMessage(c), "\n"))
  conditionCall.mine <- function(c) stop("no call")
  tryCatch(stop(e), mine = function(c) 1)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- warning-asks-methods
tryCatch({
  e <- warningCondition("a", class = "mine")
  conditionMessage.mine <- function(c) { cat("message\n"); "custom" }
  r <- withCallingHandlers(warning(e), warning = function(w) { cat("H\n"); invokeRestart("muffleWarning") })
  cat(r, "\n")
  conditionCall.mine <- function(c) stop("no call")
  tryCatch(warning(e), warning = function(w) 1)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- message-asks-methods
tryCatch({
  conditionMessage.message <- function(c) { cat("asked\n"); paste0("<", c$message) }
  message("a")
  tryCatch(message("a"), message = function(m) cat("H\n"))
  withCallingHandlers(message("a"), message = function(m) cat("H\n"))
  conditionCall.message <- function(c) stop("no call")
  message("b")
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- try-asks-methods
tryCatch({
  e <- errorCondition("b", class = "mine", call = quote(h(1)))
  conditionMessage.mine <- function(c) { cat("message\n"); "custom" }
  conditionCall.mine <- function(c) { cat("call\n"); NULL }
  r <- try(stop(e), silent = TRUE)
  cat(inherits(r, "try-error"), "\n")
  r <- try(signalCondition(e), silent = TRUE)
  cat(inherits(r, "try-error"), "\n")
  conditionMessage.simpleError <- function(c) { cat("asked\n"); "own" }
  r <- try(stop("a"), silent = TRUE)
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- methods-of-error
tryCatch({
  conditionMessage.error <- function(c) "error's"
  cat(conditionMessage(simpleError("a")), "\n")
  tryCatch(stop("a"), error = function(e) cat(conditionMessage(e), "\n"))
  tryCatch(1 + "a", error = function(e) cat(conditionMessage(e), "\n"))
  conditionMessage.simpleError <- function(c) paste("simple", NextMethod())
  cat(conditionMessage(simpleError("a")), conditionMessage(errorCondition("a", class = "mine")), conditionMessage(simpleWarning("w")), "\n")
  conditionMessage.missingArgError <- function(c) "missing"
  f <- function(x) log(x)
  f()
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- methods-where-found
tryCatch({
  f <- function() {
    conditionMessage.mine <- function(c) { cat("local\n"); "local" }
    e <- structure(class = c("mine", "condition"), list(message = "a", call = NULL))
    signalCondition(e)
    tryCatch(stop(e), mine = function(c) cat("H\n"))
    cat(as.character(e))
    cat(conditionMessage(e), "\n")
  }
  f()
  conditionMessage.condition <- function(c) "condition's"
  cat(conditionMessage(simpleCondition("a")), "\n")
  message("b")
}, error = function(e) cat(conditionMessage(e), "\n"))

#-- hist-of-named-values
tryCatch({
  h <- do.call(hist, list(c(a = 1, b = 2), plot = FALSE))
  cat(h$breaks, h$counts, h$mids, "\n")
  cat(do.call("hist", list(c(a = 1, b = 2), plot = FALSE))$xname, "\n")
}, error = function(e) cat(conditionMessage(e), "\n"))
