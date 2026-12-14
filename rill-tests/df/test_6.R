# Rill corpus: data frames, A3 (third review: fractional column subscripts take their sign after truncation).
# Each case runs in a fresh R session; its recorded output is test_6.out.json (run.py --regen).
#-- df-columns-fraction-negative
d <- data.frame(a = 1:2, b = 3:4); d[c(-0.5, 1)]; d[c(-0.999, 1)]
#-- df-columns-fraction-positive
d <- data.frame(a = 1:2, b = 3:4); d[c(-1, 0.5)]; d[c(-0.5, 0.5)]
#-- df-columns-fraction-zeros
d <- data.frame(a = 1:2, b = 3:4); d[c(-0.5, 0)]; d[c(-0.5, -1)]; d[c(0.5)]
#-- df-columns-fraction-inf
d <- data.frame(a = 1:2, b = 3:4); d[c(-0.5, Inf)]
#-- df-columns-mixed-signs
d <- data.frame(a = 1:2, b = 3:4); d[c(-1, 1)]
