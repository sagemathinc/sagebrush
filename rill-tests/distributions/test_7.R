#-- d7-pnorm-inf-sd
v <- c(-Inf, -1, 0, 2, Inf); for (m in v) print(pnorm(v, m, Inf)); for (m in v) print(pnorm(v, m, Inf, lower.tail = FALSE))
#-- d7-pnorm-inf-sd-log
v <- c(-Inf, -1, 0, 2, Inf); for (m in v) print(pnorm(v, m, Inf, log.p = TRUE)); for (m in v) print(pnorm(v, m, Inf, FALSE, TRUE))
#-- d7-pnorm-inf-zero-signs
1 / pnorm(Inf, 0, Inf, log.p = TRUE); 1 / pnorm(-Inf, 0, Inf, FALSE, TRUE); 1 / pnorm(-Inf, 0, Inf); pnorm(Inf, 0, -Inf)
#-- d7-pnorm-difference-overflows
pnorm(1e308, -1e308, Inf); pnorm(-1e308, 1e308, Inf); pnorm(1.5e308, -1.5e308, 1e308); pnorm(1e308, -1e308, Inf, FALSE, TRUE); pnorm(8e307, -8e307, 1e308)
#-- d7-exp-negative-zero-rate
pexp(1, -0); pexp(c(-1, 0, Inf), -0, lower.tail = FALSE); pexp(1, -0, log.p = TRUE); dexp(c(-1, 0, 1), -0); qexp(c(0, 0.5, 1), -0)
#-- d7-exp-zero-rate
pexp(c(-1, 0, 1), 0); dexp(c(-1, 0, 1), 0); qexp(c(0, 0.5), 0); pexp(c(-1, 0), -Inf)
#-- d7-near-one-quarter-lower
# (one trial: P(X > 0) is prob, 2^-30 u beside 1 - p + 16 u + 1/4 u for odd p, + 3/4 u for even p, u = 2^-53)
u <- 2^-53; e <- 2^-30; qbinom(1 - u, 1, (17.25 + c(-e, e)) * u); qbinom(1 - 2 * u, 1, (18.75 + c(-e, e)) * u)
#-- d7-near-one-quarter-lower-farther
u <- 2^-53; e <- 2^-30; qbinom(1 - 1001 * u, 1, (1017.25 + c(-e, e)) * u); qbinom(1 - 1000 * u, 1, (1016.75 + c(-e, e)) * u)
#-- d7-near-one-quarter-upper
# (two trials: P(X = 0) is (j u)^2, just below and above 1.25 u, 2.75 u; and 985.25 u, 984.75 u with the allowance)
u <- 2^-53; q <- function(t) floor(sqrt(t / u)) + 0:1; qbinom(1 - u, 2, 1 - q(1.25) * u, lower.tail = FALSE); qbinom(1 - 2 * u, 2, 1 - q(2.75) * u, lower.tail = FALSE)
qbinom(1 - 1001 * u, 2, 1 - q(985.25) * u, lower.tail = FALSE); qbinom(1 - 1000 * u, 2, 1 - q(984.75) * u, lower.tail = FALSE)
#-- d7-near-one-sizes
k <- c(1, 2, 5, 6, 64, 65, 300, 4001); for (n in c(1e4, 1e8, 1e15)) { print(qbinom(1 - k * 2^-53, n, 0.3), digits = 16); print(qbinom(1 - k * 2^-53, n, 0.3, lower.tail = FALSE), digits = 16) }
#-- d7-near-one-midpoint-half
# (for 1 - p past 1/4 one rounding is left, to even)
u <- 2^-53; p <- 0.6 / (1 - 2^-49); k <- 1 - p * (1 - 2^-49); qbinom(p, 1, k + (-2:2) * u / 2)
#-- d7-near-one-pois
# (P(X > 0) = 1 - exp(-lambda) is lambda here to 2^-48 of itself: qpois has the limit at 1/2 u)
u <- 2^-53; qpois(1 - u, c(17.499, 17.501) * u); qpois(1 - 2 * u, c(18.499, 18.501) * u); qpois(1 - c(1, 2, 64, 65) * u, 500); qpois(1 - c(1, 2, 64, 65) * u, 500, lower.tail = FALSE)
#-- d7-qpois-upper-inexact
qpois(0.9999999999999902, 1993.4923275601636, lower.tail = FALSE)
#-- d7-zero-sign-upper-centre
1 / qpois(c(0.18421914794767016, 0.1842191479476702), 0.001163755664462751, lower.tail = FALSE); 1 / qpois(c(0.217749546646187, 0.21774954664618704), 0.005820511134056831, lower.tail = FALSE)
#-- d7-zero-sign-upper-centre-log
1 / qpois(c(-0.8720237330477304, -0.8720237330477303), 0.09561409036666893, FALSE, TRUE); 1 / qpois(c(-0.09981167433430956, -0.09981167433430954), 1.46875, FALSE, TRUE)
#-- d7-zero-sign-complement-twice
1 / qpois(c(-0.16956738164681628, -0.16956738164681626), 1.3785190863746084e-05, FALSE, TRUE); 1 / qpois(c(-1.8408102108912858, -1.8408102108912856), 2.135711488433077e-09, FALSE, TRUE)
#-- d7-zero-sign-root-order
1 / qbinom(c(0.5423990478612082, 0.5423990478612083), 6, 0.03344136311825113, lower.tail = FALSE); 1 / qbinom(c(1.6966953624023445e-14, 1.6966953624023448e-14), 11, 0.14276082845894336)
1 / qbinom(c(0.21148606938235598, 0.211486069382356), 21601, 3.5027423233553125e-05); 1 / qbinom(c(0.05585940180317552, 0.05585940180317553), 115460318, 2.8331920739923756e-10)
#-- d7-subnormal-p
# (P is exactly 2^-1075 beside p = 2^-1074)
qbinom(2^-1074, 25, 1 - 2^-43); qbinom(2^-1074, 43, 1 - 2^-25); qbinom(2^-1074, 25, 2^-43, lower.tail = FALSE); qbinom(2^-1074, 43, 2^-25, lower.tail = FALSE)
#-- d7-tie-near-one
# (one trial, P(X > 0) exactly on the limit, where pbinom gives it exactly: an odd p less its allowance is reached, an even one isn't)
odd <- c(0.9999999999999832, 0.9999838740874193, 0.8429182265733022); t <- c(1.8568480086855743e-14, 1.6125912582515278e-05, 0.1570817734266993); pbinom(0, 1, t, lower.tail = FALSE) == t; qbinom(odd, 1, t)
even <- c(0.9999999999999574, 0.9999999324282682, 0.8264399458868225); t <- c(4.449218771185315e-14, 6.757173362514912e-08, 0.17356005411317907); pbinom(0, 1, t, lower.tail = FALSE) == t; qbinom(even, 1, t)
#-- d7-tie-midpoint
# (the same at the midpoint: to the even neighbour)
odd <- c(0.6705654340723959, 0.5859199160774169); t <- c(0.3294345659276054, 0.41408008392258416); pbinom(0, 1, t, lower.tail = FALSE) == t; qbinom(odd, 1, t)
even <- c(0.6298201782675588, 0.5258055209792021); t <- c(0.3701798217324424, 0.47419447902079886); pbinom(0, 1, t, lower.tail = FALSE) == t; qbinom(even, 1, t)
#-- d7-two-roundings-to-an-eighth
# (P(X > 0) at 3/8 u and 5/8 u past 1 - p less its allowance, between the limits of one rounding and of two; from 1 - p = 1/8 on
# no double P(X > 0) lies between them)
p <- c(0.99999999989871213, 0.99999999990005983, 0.99999899348725751, 0.99999900118982976, 0.99898961077459614, 0.99900343974235339, 0.97985435860696901, 0.97995710786760137, 0.93926770228036249, 0.94056274946934759, 0.89878653876155479, 0.89862287070081537, 0.88195295395748108, 0.87935238950980621)
t <- c(1.0128971272838072e-10, 9.9941985243212628e-11, 1.0065127443309452e-06, 9.988101720564968e-07, 0.0010103892254057084, 0.00099656025764842393, 0.020145641393032834, 0.020042892132400444, 0.060732297719639242, 0.059437250530654115, 0.10121346123844684, 0.10137712929918623, 0.11804704604252055, 0.12064761049019539)
qbinom(p, 1, t)
