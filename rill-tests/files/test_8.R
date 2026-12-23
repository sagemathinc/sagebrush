# The longest name tempfile() makes: R's own part of it has not always the same length, so no case is within 6 bytes of the limit.
#-- longest-name
f <- function(p, d = "/t", e = "") tryCatch({x <- tempfile(p, d, e); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(strrep("a", 4070)); f(strrep("a", 4090)); f("a", strrep("d", 4070)); f("a", strrep("d", 4090)); f(strrep("a", 4000), "/t", strrep("b", 70)); f(strrep("a", 4000), "/t", strrep("b", 90))
#-- longest-name-bytes
f <- function(p, d = "/t", e = "") tryCatch({x <- tempfile(p, d, e); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(strrep("\u00e9", 2035)); f(strrep("\u00e9", 2045)); f(strrep("\U1F600", 1017)); f(strrep("\U1F600", 1023))
#-- gl-long
gl(2, 3e9, 3); gl(2, 1000, 3)
