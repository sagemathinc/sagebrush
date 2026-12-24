# Rill corpus: var(), sd(), cov() and cor() of long vectors of equal values, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_26.out.json (run.py --regen).
#-- sd-equal-values
x <- rep(0.1, 100000)
c(sd(x), var(x), cov(x, x))
y <- rep(1e6 + 0.1, 50000)
c(sd(y), var(y))
#-- cor-equal-but-one
x <- rep(0.1, 100000); x[1] <- 1.1
sprintf("%.10g", c(cor(x, x), cor(x, -x)))
