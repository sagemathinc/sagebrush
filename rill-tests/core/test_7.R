# Rill corpus: a statement's several warnings, as R 4.5.3 reports them: up to ten numbered under "Warning
# messages:", more than ten counted, 50 or more as "50 or more"; numbered lines wrap 4 columns sooner than a lone
# warning. Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- two-call-less
as.numeric("x") + as.numeric("y")
#-- two-with-calls
x <- c(1, 2); (x:3) + (x:4)
#-- mixed-three
as.integer("a") + as.integer("b") + c(1, 2) + c(1, 2, 3)
#-- colon-both-long
c(1, 2):c(3, 4)
#-- numbered-no-wrap-boundary
vvvvvvv <- c(1, 2); as.numeric("q") + (vvvvvvv:3)
#-- numbered-wrap-boundary
vvvvvvvv <- c(1, 2); as.numeric("q") + (vvvvvvvv:3)
#-- ten-numbered
x <- c(1, 2); as.numeric("a") + (x:3) + as.numeric("b") + (x:4) + as.numeric("c") + as.numeric("d") + as.numeric("e") + as.numeric("f") + as.numeric("g") + as.numeric("h")
#-- eleven-counted
as.numeric("a") + as.numeric("b") + as.numeric("c") + as.numeric("d") + as.numeric("e") + as.numeric("f") + as.numeric("g") + as.numeric("h") + as.numeric("i") + as.numeric("j") + as.numeric("k")
#-- after-error-two
{as.integer("a"); as.integer("b"); 1 + "x"}
#-- one-still-singular
as.numeric("x")
#-- numbered-wide-wraps
猫猫猫猫 <- c(1, 2); {as.numeric("x"); 猫猫猫猫:3; 0L}
#-- numbered-wide-fits
猫猫猫 <- c(1, 2); {as.numeric("x"); 猫猫猫:3; 0L}
#-- exactly-ten-numbered
x <- 1e20 %% rep(1, 10)
#-- exactly-eleven-counted
x <- 1e20 %% rep(1, 11)
#-- forty-nine-counted
x <- 1e20 %% rep(1, 49)
#-- exactly-fifty
x <- 1e20 %% rep(1, 50)
