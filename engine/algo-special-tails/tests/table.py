"""The five quantiles in values.rs: roots of mpmath's own incomplete beta and gamma functions, 40 digits."""
import mpmath as m

m.mp.dps = 40
h = m.mpf(1) / 2
p975 = 1 - m.mpf(0.975)  # the float's own value
print("norm_ppf(0.975)", m.nstr(m.findroot(lambda z: m.erfc(z / m.sqrt(2)) / 2 - p975, 1.96), 17))
print("norm_isf(1e-10)", m.nstr(m.findroot(lambda z: m.log(m.erfc(z / m.sqrt(2)) / 2 / m.mpf(1e-10)), 6.36), 17))
print("chi2_isf(0.05, 1)", m.nstr(m.findroot(lambda x: m.gammainc(h, x / 2, m.inf, regularized=True) - m.mpf(0.05), 3.84), 17))
print("t_ppf(0.975, 10)", m.nstr(m.findroot(lambda t: m.betainc(5, h, 0, 10 / (10 + t * t), regularized=True) / 2 - p975, 2.228), 17))
print("f_isf(0.05, 5, 10)", m.nstr(m.findroot(lambda f: m.betainc(5, 2.5, 0, 10 / (10 + 5 * f), regularized=True) - m.mpf(0.05), 3.33), 17))
