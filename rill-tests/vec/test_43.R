# Rill corpus: seq()'s rounding without by, its order of checks and storage; rep() and rep_len() of a first argument that isn't x, and names.
# Each case runs in a fresh R session; its recorded output is test_43.out.json (run.py --regen).
#-- seq-length-rounding
seq(0.3, length.out = 3)[2] == 1.3
sprintf("%.17g", seq(0.1, length.out = 5))
sprintf("%.17g", seq(2.8, length.out = 9))
sprintf("%.17g", seq(to = -8.6, length.out = 10))
sprintf("%.17g", seq(2^53, length.out = 4))
#-- seq-length-signed-zero
1/seq(-0, length.out = 3)
1/seq(to = -0, length.out = 1)
seq(5, along.with = 1:3)[2]
seq(0.3, along.with = 1:3)[2] == 1.3
#-- seq-end-before-by
seq(Inf, by = "2", length.out = 3)
#-- seq-end-before-by-to
seq(to = NA, by = c(1, 2), length.out = 3)
#-- seq-length-and-along
typeof(seq(length.out = 3, along.with = 1:3))
typeof(seq(length.out = 2L, along.with = 1:3))
typeof(seq(length.out = "a", along.with = 1:3))
#-- rep-dispatch-first
rep(times = 2, x = factor(c("u", "v")))
rep(times = 2, x = as.Date("2020-01-01"))
rep(each = 2, x = factor(c(k = "u", l = "v")))
rep(times = 2, x = as.Date(5) - as.Date(3))
rep(length.out = 3, x = factor("b"))
#-- rep-len-empty-to-names
names(rep_len(c(a = 1)[0], 2))
rep_len(c(a = "x")[0], 3)
