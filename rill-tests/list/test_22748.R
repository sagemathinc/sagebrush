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
