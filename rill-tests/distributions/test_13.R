#-- d13-tie-near-one-side
# (tails next to a midpoint, none on it: the first is 9 * 2^-106 above)
qbinom(0.5625 - 2^-51, 2, 0.75 + 3 * 2^-53, lower.tail = FALSE); qbinom(0.56250001117587101, 2, 0.24999999254942007); qpois(2^-53 - 17 * 2^-106, 2^-53 - 2^-106, lower.tail = FALSE)
#-- d13-tie-other-side
# (above, below, for an upper tail and for a lower one: 2^-87 to 2^-99 of the tail away)
qbinom(0x1.f4000000003e5p-12, 3, 0x1.40000000000d8p-4, lower.tail = FALSE); qbinom(0x1.5c00000000023p-2, 2, 0x1.8000000000038p-3, lower.tail = FALSE)
qbinom(0x1.440000000009fp-6, 4, 0x1.3ffffffffffeap-1); qbinom(0x1.a7bfffffffff5p-2, 2, 0x1.8800000000008p-1)
#-- d13-tie-even
# (exactly on it: the even neighbour is p less its allowance in the first line, the double below in the second)
qbinom(0x1.0b81cb36b46f2p-3, 4, 0x1.ab28p-1); qbinom(0x1.1e3709ad396b1p-3, 2, 0x1.dae098ep-1)
qbinom(0x1.5fd283f8d25d2p-3, 2, 0x1.a86bbacp-2, lower.tail = FALSE); qbinom(0x1.5ffb6ee7d6396p-1, 6, 0x1.e1p-1, lower.tail = FALSE); qbinom(0x1.e349dc083269ep-3, 4, 0x1.1bb8p-1)
#-- d13-tie-inexact
qbinom(0.641, 1, 0.35900000000000115); qbinom(0.50098842463434734, 2, 0.70780535787343979, lower.tail = FALSE)
#-- d13-subnormal-tie
qbinom(2^-1074, 215, 2^-5, lower.tail = FALSE); qbinom(2^-1074, 5, 2^-215, lower.tail = FALSE); qbinom(2^-1074, 215, 1 - 2^-5)
#-- d13-subnormal-pois
qpois(61 * 2^-1074, 11 * 2^-537, lower.tail = FALSE)
#-- d13-subnormal-beside
# (2^-20 below and above the midpoint 2^-1075)
v <- c(-1, 1) * 2^-20; qpois(2^-1074, 2^-537 * (1 + v), lower.tail = FALSE); qbinom(2^-1074, 5, 2^-215 * (1 + v), lower.tail = FALSE); qbinom(2^-1074, 215, 1 - 2^-5 * (1 + v))
