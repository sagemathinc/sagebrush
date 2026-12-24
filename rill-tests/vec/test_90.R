# The mean of doubles: the exact mean, rounded once (design/rill.md section 14), and steps of sum(), sort() and seq()
# that show in the last digit or in the sign of a zero.
#-- mean-cancelling
print(mean(c(1e19, 1, -1e19)), digits = 17)
#-- mean-trim-cancelling
print(mean(c(1e19, 1, -1e19, 1e25, -1e25), trim = 0.2), digits = 17)
#-- mean-cancelling-integer
print(mean(c(1L, 2147483647L, -2147483647L)), digits = 17)
#-- mean-cancelling-small
print(mean(c(1, 1e-16, -1)), digits = 17)
#-- mean-plain
print(mean(c(0.1, 0.2, 0.4)), digits = 17); print(mean(c(1.7e308, 1.7e308)), digits = 17); mean(c(Inf, 1)); print(mean(c(0.1, 0.7), trim = 0.5), digits = 17)
print(mean(c(0.3 + 0.1i, 0.1 + 0.7i, 1.1 - 2.3i)), digits = 17)
#-- mean-long-equal
x <- rep(0.1, 100000); mean(x) == 0.1; x <- rep(1e6 + 0.1, 50000); mean(x) - x[1]
#-- mean-long-prices
x <- rep(c(19.99, 5.49), 20000); print(mean(x), digits = 17); print(mean(x, trim = 0.1), digits = 17); print(mean(complex(real = x, imaginary = 0.1)), digits = 17)
#-- mean-long-centred
x <- seq(0.01, 1000, by = 0.01); print(mean(x), digits = 17); print(mean(x - mean(x)), digits = 17)
#-- mean-limits
m <- 2^-1074; sprintf("%a", c(mean(c(m, 0)), mean(c(m, m, 0)), mean(c(3 * m, 0)), 1 / mean(c(-m, 0, 0)), mean(c(2^-1022, m))))
b <- 1.7976931348623157e308; sprintf("%a", c(mean(c(b, b)), mean(c(b, b, -b)), mean(rep(1e308, 1000)), mean(c(-b, -b))))
c(mean(c(Inf, b, b)), mean(c(b, b, -Inf)), mean(c(Inf, -Inf)), mean(c(b, b, NaN)), mean(c(b, b, Inf, -Inf)), mean(numeric(0)))
1 / c(mean(-0), mean(c(-0, -0)), mean(c(1, -1)), mean(c(-0, -0, -0, -0), trim = 0.2), median(c(-0, -0)))
sprintf("%a", c(mean(c(1, 1 + 2^-52)), mean(c(1 + 2^-52, 1 + 2^-51))))
#-- mean-limits-cancelling
b <- 1.7976931348623157e308; mean(c(b, b, -b, -b, 3)); mean(c(1e300, 1, 1e-300, -1e300))
#-- mean-last-digit
x <- c(1.199854242356127, -0.8562228027877036, 1.169555060672444, -0.9098357399519987, -0.7837571869889348,
  -0.4865935037170361, -0.5759002318005783, -0.14042780494201518, 0.7025158010512021, 0.6809906221643255)
print(mean(x), digits = 17)
#-- mean-trim-last-digit
x <- c(0.132814470627907, 1.0424368249537517, -2.0757060029781833, -0.1646487659622701, -0.5626878298826107,
  -0.21257675860458658, -0.2230220023428458, 0.24910851661686692, 0.11786102569922374, 0.1223870167560693,
  0.6647018763729396, -0.5816076612049644, -1.2346884007578611, 0.6498979667816114, -0.4389445692690109,
  -2.287826355385669, 0.5751687972936503, 0.33580574900575005, -0.6078454458857216, -0.28087201918509097,
  -1.2743471891250897, 0.9512901825938195, 0.20215008529169226, -0.015555800764436295, -1.6217601298752697,
  0.055746094151837365, 1.496802075591603, 0.31443723656720374, 0.8092221810724576, 0.3151914386154135,
  -0.5968290908991499, -0.1535807243412133, 0.9291469042343345, 1.7912840744480778, 0.4000489161590166,
  1.0147822060260663, 0.8711107802658075, 0.17059537011256284, 0.18345764067530165, 0.1058330634405803,
  0.6982498377758806, -1.3794577827037453, 1.7178916957715875, -0.45880885941516575, 1.9486173387219246,
  -0.8699841444713406, 0.6130810845474897, -0.5114080253580416, -0.9623941245545252, 1.5693697490035663,
  -0.8020922796900635, 0.5192646553850322, -1.6372621975493062, 1.184038020989719, -0.4095991885322214,
  -1.16868868806862, 0.6794191297825675, 2.1141434746634364, 0.0666584373464556, -0.6876251709564677,
  -0.5660962688576056, -1.2044917452653237, -0.1364207497876893, 0.503830461755563, 0.9336404681898206,
  0.19078825594325616, 0.03349331493677832, -0.3558223654236304, -0.19436005932832334, -0.6520420473825699,
  -0.31807972209152635, 0.11262321194651831, -1.052219315120625, 0.31978010230950976, -1.039997055931613,
  -0.458158511595825, -0.3111382388957229, -0.4474395326170588, -0.24862680039398677, -0.6060791581012133,
  -0.1959353574787012, -1.3375146204816553, 0.6768146373935383, -0.36738710027286037, -0.5165772962680629,
  0.6309378762577447, 2.9228073237807206, 0.8335652272830667, 0.9941803691906462, -0.5445886429384985,
  1.9264330281975717, 1.7300213237828435, 1.5200842885344943, -0.8997968111977606, 1.1313435930725984,
  -1.961761504512492, -0.019055434861654848, -1.2863441647864156, -0.15046527708892038, -0.5172213242452006)
print(mean(x, trim = 0.1), digits = 17)
#-- mean-missing
mean(c(1, NA, 3)); mean(c(1, NA, 3), na.rm = TRUE); mean(c(NaN, 1, NA)); mean(c(1e308, NaN, 1e308), na.rm = TRUE); mean(c(NA, Inf)); mean(c(Inf, NaN)); mean(NA); mean(c(NA_real_, NaN), na.rm = TRUE)
#-- mean-overflowing-sum
mean(c(1e308, 1e308)); mean(c(-1e308, -1e308, -1e308)); median(c(1e308, 1.5e308)); mean(c(1e308, 1.2e308, 1.4e308, 1.6e308), trim = 0.25); mean(c(1e308, 1e308) + 1i)
#-- mean-integers
print(mean(c(1L, 2L, 4L)), digits = 17); mean(c(1L, NA)); mean(c(1L, NA), na.rm = TRUE); print(mean(rep(2147483647L, 3)), digits = 17)
print(mean(c(TRUE, FALSE, TRUE)), digits = 17); print(mean(c(1L, 2L, 4L, 9L, 11L), trim = 0.2), digits = 17); summary(c(1L, 2L, 4L))
#-- sum-complex-extended
z <- complex(real = c(1, rep(2^-60, 8), 2^-53), imaginary = c(1e19, 1, -1e19, rep(0, 7)))
s <- sum(z); (Re(s) - 1) * 2^52; Im(s); Reduce(`+`, Re(z)) - 1
#-- sort-complex-lengths
f <- function(n, m) { r <- sort(c(1i, complex(real = c(rep(0, n - m), rep(-0, m)), imaginary = 0))); paste(ifelse(1 / Re(r) < 0, "-", "+"), collapse = "") }
for (n in c(6, 7, 8, 21, 22, 23)) print(c(f(n, 1), f(n, 3)))
#-- seq-length-integer-end
sprintf("%.17g", seq(FALSE, 7L, length.out = 50)[c(30, 40, 49)]); sprintf("%.17g", seq(0L, 1L, length.out = 11)[c(4, 7, 8)]); sprintf("%.17g", seq(0L, 1.1, length.out = 12)[c(4, 7, 8)])
#-- mean-largest-double
b <- 1.7976931348623157e308
c(mean(b), mean(c(b, b)), mean(c(b, b, b)), mean(rep(b, 6)), mean(rep(b, 7)), mean(rep(b, 8)))
#-- mean-overflow-cancelling
b <- 1.7976931348623157e308
mean(c(b, b, 1, -b, -b))
#-- mean-in-summary
summary(c(1e19, 1, -1e19))
summary(data.frame(x = c(1e19, 1, -1e19)))
#-- mean-in-median
print(median(c(1.2810473911972924, 1.110494075168278e-16)), digits = 17)
print(quantile(c(1.2810473911972924, 1.110494075168278e-16), 0.5, type = 2), digits = 17)
print(Re(median(complex(real = c(1.2810473911972924, 1.110494075168278e-16), imaginary = 1:2))), digits = 17)
#-- mean-integer-long
print(mean(c(rep(13L, 202), rep(12L, 4948))), digits = 17)
print(mean(rep(c(TRUE, FALSE, TRUE), c(202, 4948, 37))), digits = 17)
