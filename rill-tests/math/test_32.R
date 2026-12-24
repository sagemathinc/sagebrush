# Rill corpus: round() and signif() at numbers whose next digit is a 5 (R 4.5.3): which neighbour is taken where the double
# is a little below or above the text, and in an exact tie. The comments of lib/_rill/mathfn.py name these cases.
# Each case runs in a fresh R session; its recorded output is test_32.out.json (run.py --regen).
#-- round-near-tie-above
c(round(1.05, 1), round(0.1565, 3), round(5.45, 1), round(3.225, 2))
#-- round-near-tie-below
c(round(6.55, 1), round(0.955, 2), round(5.215, 2), round(0.0615, 3))
#-- round-not-by-text
c(round(0.15, 1), round(0.35, 1), round(8.65, 1), round(2.675, 2))
#-- round-beside-a-decimal
c(round(1.1 * 3, 1) == 3.3, round(412.09999999999997, 2) == 412.1, round(0.1 + 0.2, 1) == 0.3, round(7.079000000000001, 4) == 7.079)
#-- round-exact-tie
c(round(0.125, 2), round(0.375, 2), round(2.5, 0), round(3.5, 0), round(-0.125, 2), round(0.0625, 3), round(0.1875, 3))
#-- round-no-tie
c(round(0.1251, 2), round(0.1249, 2), round(0.3751, 2), round(0.3749, 2))
#-- round-power-of-ten
c(round(1250, -2), round(1350, -2), round(1251, -2), round(-1250, -2), round(45, -1))
#-- round-limit-in--43
x <- c(0x1.abe19f58df1b4p-43, 0x1.10645d4519cdep-43, 0x1.c21b609ea3d0ep-43, 0x1.97524d615e872p-43)
cat(sprintf("%a", round(x, 27)), sep = "\n")
#-- round-limit-in--14
x <- c(0x1.b804d83d71ec4p-14, 0x1.e0f9e02c674a2p-14, 0x1.b6d1309938300p-14, 0x1.ebcd1f4da9736p-14)
cat(sprintf("%a", round(x, 19)), sep = "\n")
#-- round-limit-in--3
x <- c(0x1.e0fd67cbb2564p-3, 0x1.18f2c40125fbcp-3, 0x1.22cedaefd615cp-3, 0x1.378c74c84161dp-3)
cat(sprintf("%a", round(x, 15)), sep = "\n")
#-- round-limit-in-0
x <- c(0x1.f729b4d5815cap+0, 0x1.6fa84dd8ed57ep+0, 0x1.a06c05bb5e020p+0, 0x1.4d100d8d7a0c7p+0)
cat(sprintf("%a", round(x, 14)), sep = "\n")
#-- round-limit-in-3
x <- c(0x1.81daad1aabd83p+3, 0x1.62c821925e64ep+3, 0x1.59d54511175f6p+3, 0x1.95c76aad0adc8p+3)
cat(sprintf("%a", round(x, 13)), sep = "\n")
#-- round-limit-in-10
x <- c(0x1.db3d1148f32f6p+10, 0x1.fdb17f5362df0p+10, 0x1.abd8953642126p+10, 0x1.29c0e5965b0fap+10)
cat(sprintf("%a", round(x, 11)), sep = "\n")
#-- round-limit-in-31
x <- c(0x1.b6bcb654f9f2ap+31, 0x1.360c49744156ap+31, 0x1.d4e441df9e494p+31, 0x1.92d304288bf5ap+31)
cat(sprintf("%a", round(x, 5)), sep = "\n")
#-- round-limit-in-46
x <- c(91049502141129.3, 0x1.c4cf8b8d494bep+46, 0x1.df6da8e3ce2b8p+46, 0x1.0b500a335c10bp+46)
cat(sprintf("%a", round(x, 1)), sep = "\n")
#-- round-limit-out--43
x <- c(0x1.e58b7c7b931b5p-43, 0x1.60b6cbac0e589p-43, 0x1.75dd67dbd626cp-43, 0x1.852380cc5bb14p-43)
cat(sprintf("%a", round(x, 28)), sep = "\n")
#-- round-limit-out--14
x <- c(0x1.f0cc8df9f7e81p-14, 0x1.81cc8268ae7eap-14, 8.73530000873372e-05, 0x1.b8665176e65edp-14)
cat(sprintf("%a", round(x, 20)), sep = "\n")
#-- round-limit-out--3
x <- c(0x1.8c65f06ad855cp-3, 0x1.02eee0b93a8b4p-3, 0x1.6a4b399f993d2p-3, 0x1.947899aa1377ap-3)
cat(sprintf("%a", round(x, 16)), sep = "\n")
#-- round-limit-out-0
x <- c(0x1.05222fac0c6c7p+0, 0x1.9da4ef12dac08p+0, 0x1.a1d6956443bc2p+0, 0x1.0f616fb445e6ap+0)
cat(sprintf("%a", round(x, 15)), sep = "\n")
#-- round-limit-out-3
x <- c(0x1.a0996d4aa36ffp+3, 0x1.775c302b4b163p+3, 0x1.ade562bd5ad68p+3, 0x1.5a427c337bd02p+3)
cat(sprintf("%a", round(x, 14)), sep = "\n")
#-- round-limit-out-10
x <- c(0x1.ad0faac0ae19ep+10, 0x1.f69b31cbd032cp+10, 0x1.40498cb418532p+10, 0x1.74d0df298e6dbp+10)
cat(sprintf("%a", round(x, 12)), sep = "\n")
#-- round-limit-out-31
x <- c(0x1.5e80dffb00becp+31, 0x1.987aa6a873cffp+31, 0x1.4ce746593193cp+31, 0x1.608d94835b1bfp+31)
cat(sprintf("%a", round(x, 6)), sep = "\n")
#-- round-limit-out-46
x <- c(0x1.2ff91355b2b27p+46, 0x1.6f6b8434c9060p+46, 0x1.b2b47ae31acebp+46, 0x1.1a124c133921dp+46)
cat(sprintf("%a", round(x, 2)), sep = "\n")
#-- round-whole
x <- c(0x1.0000000000002p+50, 0x1.0000000000006p+50, 0x1.0000000000001p+51, 0.5, 1.5, 2.5, -0.5, 1e+300)
cat(sprintf("%a", round(x, 0)), sep = "\n")
#-- round-whole-1
x <- c(0x1.0000000000002p+50, 0x1.0000000000005p+50)
cat(sprintf("%a", round(x, 1)), sep = "\n")
#-- signif-near-tie-above
c(signif(0.45, 1), signif(6.65, 2), signif(8.685, 3), signif(905.45, 4))
#-- signif-near-tie-below
c(signif(0.35, 1), signif(6.35, 2), signif(1.575, 3), signif(672.55, 4))
#-- signif-exact-tie
c(signif(0.125, 2), signif(0.375, 2), signif(2.5, 1), signif(3.5, 1), signif(-0.125, 2), signif(45, 1), signif(55, 1), signif(1250, 2))
#-- signif-no-tie
c(signif(0.1251, 2), signif(0.1249, 2), signif(1251, 2), signif(1249, 2))
#-- round-far-decimal
c(round(1e39, -24) == 1e39, round(7e-32, 33) == 7e-32, round(7e-32, 32) == 7e-32)
c(round(5.4e30, -30) / 5e30, round(1.2345678901235e35, -23) / 1.234567890124e35)
round(1.1e-200, 200)
#-- round-past-308
round(1e-310, 323) == 1e-310
round(1e-310, 309)
round(1e-320, 330) == 1e-320
#-- round-negative-digits-bits
sprintf("%.17g", round(-394782.2, -5))
sprintf("%.17g", round(4.410190842185e18, -18))
sprintf("%.17g", round(5.332282217982626e22, -22))
#-- round-fractional-digits
round(1500000000000000.5, 0.2) == 1500000000000000.5
round(1500000000000000.5, -0.5) == 1500000000000000.5
round(1500000000000000.5, 0) == 1500000000000000.5
round(2.5, c(0.2, -0.2, 0.49, 0.5))
round(1e308, -308.1)
round(1e308, -308)
round(0x1.52d02c7e14af7p+75, -23)
#-- round-largest-doubles
x <- c(1e308, 1.4e308, 1.4999999999999998e308, 1.5e308, 1.5000000000000002e308, 1.6e308, 1.7499999999999998e308, 1.75e308, 1.7500000000000001e308, 1.79e308, 1.795e308, .Machine$double.xmax)
round(x, -308); round(-x, -308)
round(x, -307); round(-x, -307)
round(x, -306); round(-x, -306)
round(x / 2, -308)
