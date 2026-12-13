# Rill corpus: data frames, A3 (tests review: an ambiguous partial name with $, [[ past the last column).
# Each case runs in a fresh R session; its recorded output is test_7.out.json (run.py --regen).
#-- df-dollar-ambiguous
d <- data.frame(ab = 1, ac = 2); d$a; d$ab; d$ac
#-- df-double-bracket-past-end
data.frame(a = 1:3, b = 4:6)[[3]]
