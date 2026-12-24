# curve(), plot(), lines(), points() and matplot(): which argument an error names, and the limits of curve()'s
# arguments. Each step has a case on both sides.
#-- curve-missing-end
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(curve(sin, 0, 1)); e(curve(sin, 0, NA)); e(curve(sin, NA, 1)); e(curve(sin, NA, NA)); e(curve(sin, NA, NaN)); e(curve(sin, 0, NaN))
e(curve(sin, 0, Inf)); e(curve(sin, Inf, NA)); e(curve(sin, -Inf, 1))
#-- curve-number-of-points
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(curve(sin, 0, 1, n = 1)); e(curve(sin, 0, 1, n = -1)); e(curve(sin, 0, 1, n = -1.5)); e(curve(sin, 0, 1, n = -2)); e(curve(sin, 0, 1, n = NA))
#-- curve-length-of-result
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(curve(1:3 + 0 * x[1], 0, 1, n = 2)); e(curve(1:3 + 0 * x[1], 0, 1, n = 3)); e(curve(1:3 + 0 * x[1], 0, 1, n = 4))
f <- function(x) 1:2; e(curve(f, 0, 1, n = 1)); e(curve(f, 0, 1, n = 2)); e(curve(f, 0, 1, n = 3))
#-- curve-length-of-result-header
curve(1:3 + 0 * x[1], 0, 1, n = 4)
#-- curve-type-n-value
print(curve(x^2, 0.5, 1, n = 3, type = "n")); print(curve(x^2, 0.5, 1, n = 3))
print(curve(sin, 0.5, 1, n = 3, type = "n"))
#-- plot-type-before-colour
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(plot(1:3, type = "z", col = "nocolor")); e(plot(1:3, type = "l", col = "nocolor")); e(plot(1:3, type = "z", col = "red")); e(plot(1:3, type = "l", col = "red"))
#-- curve-type-before-colour
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(curve(sin, 0, 1, type = "z", col = "nocolor")); e(curve(sin, 0, 1, type = "l", col = "nocolor")); e(curve(sin, 0, 1, type = "z", col = "red"))
plot(1:3)
e(curve(sin, 0, 1, type = "z", col = "nocolor", add = TRUE)); e(curve(sin, 0, 1, type = "l", col = "nocolor", add = TRUE)); e(curve(sin, 0, 1, type = "l", col = "red", add = TRUE))
#-- lines-points-type-before-colour
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
plot(1:3)
e(lines(1:3, type = "z", col = "nocolor")); e(lines(1:3, type = "p", col = "nocolor")); e(points(1:3, type = "z", col = "nocolor")); e(points(1:3, type = "l", col = "nocolor"))
#-- plot-x-limits-before-y-limits
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(plot(1:3, xlim = c(NA, 1), ylim = c(NA, 1))); e(plot(1:3, xlim = c(1, 2), ylim = c(NA, 1))); e(plot(1:3, xlim = c(NA, 1), ylim = c(1, 2))); e(plot(1:3, xlim = c(1, 2), ylim = c(1, 2)))
#-- curve-x-limits-before-y-limits
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(curve(sin, 0, 1, xlim = c(0, Inf), ylim = c(NA, 1))); e(curve(sin, 0, 1, xlim = c(0, 1), ylim = c(NA, 1))); e(curve(sin, 0, 1, xlim = c(0, 1), ylim = c(0, 1)))
#-- plot-lengths-before-type
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(plot(1:3, 1:2, type = "z")); e(plot(1:3, 1:3, type = "z")); e(plot(1:3, 1:2)); e(plot(1:3, 1:3))
#-- matlines-rows-before-missing-plot
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(matlines(1:3, matrix(1:4, 2))); e(matlines(1:3, 1:3)); e(matpoints(1:3, matrix(1:4, 2))); e(matpoints(1:3, 1:3))
matplot(1:3, 1:3); e(matlines(1:3, matrix(1:4, 2))); e(matlines(1:3, 1:3)); e(matpoints(1:3, 1:3))
#-- matplot-type-before-colour
e <- function(x) tryCatch({ x; cat("drawn\n") }, error = function(err) cat("error:", conditionMessage(err), "\n"))
e(matplot(1:3, type = "z", col = "nocolor")); e(matplot(1:3, type = "l", col = "nocolor")); e(matplot(1:3, type = "z", col = "red")); e(matplot(1:3, type = "l", col = "red"))
e(matlines(1:3, type = "z", col = "nocolor")); e(matlines(1:3, type = "l", col = "nocolor")); e(matpoints(1:3, type = "z", col = "nocolor"))
