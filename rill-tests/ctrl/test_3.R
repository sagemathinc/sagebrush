#-- seq-break-closure-repeat
repeat {for (j in sprintf("%s", break)) 0}; 9L
#-- seq-break-closure-for
for (i in 1:3) { for (j in paste(break)) 0 }; i
#-- seq-next-builtin-while
i <- 0; while (i < 3) { i <- i + 1; for (j in c(next)) 0 }; i
#-- seq-break-builtin-repeat
repeat { for (j in c(break)) 0 }; 9
#-- seq-break-binary-op
for (i in 1:3) { for (j in 1 - break) 0 }; i
#-- seq-break-andand
for (i in 1:3) { for (j in TRUE && break) 0 }; i
#-- seq-break-subset
for (i in 1:3) { x <- 1:2; for (j in x[[break]]) 0 }; i
#-- seq-break-dollar
for (i in 1:3) { for (j in (break)$a) 0 }; i
#-- seq-break-paren-builtin
for (i in 1:3) { for (j in (c(break))) 0 }; i
#-- seq-break-if-builtin
for (i in 1:3) { for (j in if (TRUE) c(break)) 0 }; i
#-- seq-break-math-of-builtin
for (i in 1:3) { for (j in sqrt(c(break))) 0 }; i
#-- seq-break-builtin-of-math
for (i in 1:3) { for (j in c(sqrt(break))) 0 }; i
#-- seq-break-closure-of-builtin
for (i in 1:3) { for (j in paste(c(break))) 0 }; i
#-- seq-break-closure-of-math
for (i in 1:3) { for (j in rev(sqrt(break))) 0 }; i
#-- seq-break-round
for (i in 1:3) { for (j in round(break)) 0 }; i
#-- seq-next-signif
for (i in 1:3) { for (j in signif(next)) 0 }; i
#-- seq-break-rep-second
for (i in 1:3) { for (j in rep(1, break)) 0 }; i
#-- seq-break-round-of-builtin
for (i in 1:3) { for (j in round(c(break))) 0 }; i
#-- seq-break-builtin-of-round
for (i in 1:3) { for (j in c(round(break))) 0 }; i
#-- seq-break-closure-of-round
for (i in 1:3) { for (j in paste(round(break))) 0 }; i
#-- seq-break-log-named
for (i in 1:3) { for (j in log(x = break)) 0 }; i
#-- seq-break-log-base-named
for (i in 1:3) { for (j in log(break, base = 2)) 0 }; i
#-- seq-break-log-second
for (i in 1:3) { for (j in log(1, break)) 0 }; i
#-- seq-break-nested-for
for (i in 1:3) { for (j in 1:2) for (k in c(break)) 0 }; i
#-- seq-next-nested-for-sequence
for (i in 1:2) { for (j in sqrt(1:2)) for (k in c(next)) 0 }; i
#-- seq-break-for-in-sequence
for (i in 1:3) { for (j in for (k in c(break)) 0) 0 }; i
#-- seq-break-builtin-of-sequence
for (i in 1:3) { c(for (k in break) 0) }; i
#-- seq-break-round-of-sequence
for (i in 1:3) round(for (k in c(break)) 0); i
#-- seq-break-closure-of-sequence
for (i in 1:3) paste(for (k in break) 0); i
#-- seq-break-closure-past-loop
paste(for (i in 1:3) for (j in c(break)) 0)
#-- seq-break-closure-past-loop-round
paste(for (i in 1:3) for (j in round(break)) 0)
#-- seq-next-round-top
for (j in round(next)) 0
#-- seq-break-closure-top
paste(for (k in c(break)) 0)
#-- seq-break-bare
for (i in 1:3) { for (j in break) 0 }; i
#-- seq-next-bare
for (i in 1:3) { for (j in next) 0 }; i
#-- seq-break-brace
for (i in 1:3) { for (j in {1; break}) 0 }; i
#-- seq-break-if-condition
for (i in 1:3) { for (j in if (break) 1) 0 }; i
#-- seq-break-switch
for (i in 1:3) { for (j in switch(1, break)) 0 }; i
#-- seq-break-assign
for (i in 1:3) { x <- 1; for (j in (x[1] <- break)) 0 }; i
#-- seq-break-unary
for (i in 1:3) { for (j in -break) 0 }; i
#-- seq-break-not
for (i in 1:3) { for (j in !break) 0 }; i
#-- seq-break-math
for (i in 1:3) { for (j in ceiling(break)) 0 }; i
#-- seq-next-math-named
for (i in 1:3) { for (j in exp(x = next)) 0 }; i
#-- seq-break-log-positional
for (i in 1:3) { for (j in log(break, 2)) 0 }; i
#-- seq-break-seq-len
for (i in 1:3) { for (j in seq_len(length.out = break)) 0 }; i
#-- seq-break-repeat-math
repeat { for (j in floor(break)) 0 }; 9
#-- while-condition-builtin
for (i in 1:3) { while (c(break)) 0 }; i
#-- while-condition-closure
for (i in 1:3) { while (paste(break) == "a") 0 }; i
#-- seq-break-replacement-index
x <- 1:2; for (i in 1:3) { for (j in (x[break] <- 1)) 0 }; i
#-- seq-next-replacement-index
x <- 1:2; for (i in 1:3) { for (j in (x[next] <- 1)) 0 }; i
#-- seq-break-replacement-double-bracket
x <- list(1); for (i in 1:3) { for (j in (x[[break]] <- 1)) 0 }; i
#-- seq-break-replacement-names-index
x <- c(a = 1); for (i in 1:3) { for (j in (names(x)[break] <- "b")) 0 }; i
#-- seq-break-replacement-math-index
x <- 1:2; for (i in 1:3) { for (j in (x[sqrt(break)] <- 1)) 0 }; i
#-- seq-break-replacement-second-index
x <- matrix(1:4, 2); for (i in 1:3) { for (j in (x[1, break] <- 1)) 0 }; i
#-- seq-break-replacement-value
x <- 1:2; for (i in 1:3) { for (j in (x[1] <- break)) 0 }; i
#-- seq-next-replacement-value
x <- 1:2; for (i in 1:3) { for (j in (x[1] <- next)) 0 }; i
#-- seq-break-replacement-names-value
x <- c(a = 1); for (i in 1:3) { for (j in (names(x)[1] <- break)) 0 }; i
#-- body-break-replacement-index
x <- 1:2; for (i in 1:3) { x[break] <- 1 }; i
#-- seq-break-replacement-value-math
x <- 1:2; for (i in 1:3) { for (j in (x[1] <- sqrt(break))) 0 }; i
#-- seq-break-replacement-value-builtin
x <- 1:2; for (i in 1:3) { for (j in (x[1] <- c(break))) 0 }; i
#-- seq-break-replacement-index-top
x <- 1:2; for (j in (x[break] <- 1)) 0
#-- seq-next-replacement-double-bracket
x <- 1:2; for (i in 1:3) { for (j in (x[[next]] <- 1)) 0 }; i
#-- seq-next-replacement-second-index
x <- 1:2; for (i in 1:3) { for (j in (x[1, next] <- 1)) 0 }; i
#-- seq-break-replacement-builtin-index
x <- 1:2; for (i in 1:3) { for (j in (x[c(break)] <- 1)) 0 }; i
#-- seq-break-replacement-closure-index
x <- 1:2; for (i in 1:3) { for (j in (x[paste(break)] <- 1)) 0 }; i
