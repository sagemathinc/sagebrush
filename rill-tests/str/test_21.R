# format()'s and sprintf()'s numbers at a limit, and str()'s three digits.
#-- near-kept
for (v in c(0x1.7ca437cf9c81fp-21, 0x1.ba5e353f7ced2p-2, 0x1.ba813fffffff9p+26, 0x1.7c0a0a0000006p+29, 0x1.fa40000000008p+14, 0x1.3ccccccccccd2p+5, 0x1.7c28f5c28f5bdp+1, 0x1.3c740448b6eb2p-27, 0x1.f9db22d0e560cp-3, 0x1.3ccccccccccc8p+2, 0x1.f95f000000008p+20, 0x1.faac0328a96bfp-17)) str(c(v, 4.56, 7.89, 1.11, 2.22, 3.33, 4.44, 5.55, 6.66, 7.77, 8.88, 9.99))
#-- near-past
for (v in c(0x1.3b307a0000005p+29, 0x1.f8a89dc374dfdp-23, 0x1.b9e0000000007p+12, 0x1.7ae147ae147b4p+1, 0x1.3b69629a290bep-15, 0x1.f900000000008p+9, 0x1.b93fffffffff9p+12, 0x1.f7e7ffffffff8p+16, 0x1.f8a89dc374dfdp-23, 0x1.7acca80000006p+26, 0x1.797fffffffffap+11, 0x1.3a92a30553266p-10)) str(c(v, 4.56, 7.89, 1.11, 2.22, 3.33, 4.44, 5.55, 6.66, 7.77, 8.88, 9.99))
#-- near-ends
f <- function(v) str(c(v, 4.56, 7.89, 1.11, 2.22, 3.33, 4.44, 5.55, 6.66, 7.77, 8.88, 9.99)); f(1e10); f(9.99e9); f(1e-10); f(1.01e-10); f(1e-9); f(0); f(NA); f(1.234)
#-- scientific-number
format(c(1, 12345, 1e10), scientific = 9999); format(12345, scientific = -9); format(12345, scientific = -100); format(12345, scientific = -2147483647L); format(1e300, scientific = 294); nchar(format(1e300, scientific = 296)); format(1e10, scientific = 9999.5)
#-- scientific-past-9999
x <- c(1, 12345, 1e10, 1e-20); for (p in c(9999, 10000, 1e5, 1e6, -9, -1e5)) print(format(x, scientific = p)); format(1e300, scientific = 1e5) == format(1e300, scientific = FALSE); format(100000L, scientific = 1e5); format("a", scientific = 20000); format(TRUE, scientific = 20000)
#-- c-conversions
sprintf("%f %e %g", 0.5, 2.5, 0.0001); sprintf("%.0f", c(0.5, 1.5, 2.5, 3.5)); sprintf("%.2f", c(0.125, 0.375, 1.005)); sprintf("%.0e", c(2.5, 3.5, 25)); sprintf("%.1g", c(0.25, 0.35, 0.95))
#-- c-conversions-long
sprintf("%.30f", 0.1); sprintf("%.25e", 1e23); sprintf("%.20g", 1e-5); sprintf("%g", c(1e-4, 9.9999e-5, 999999, 1e6, 999999.5))
#-- alternate-g
sprintf("%#g", c(999999.5, 999999, 1e5, 100000.5, 99999.95)); sprintf("%#.3g", c(999.5, 999, 99.95, 1000, 0.9995)); sprintf("%#.2g", c(99.5, 99, 9.95, 0.00009995))
#-- alternate-g-few
sprintf("%#.1g", c(9.5, 9, 0.95, 95)); sprintf("%#.6g", 999999.5); sprintf("%#G", 999999.5); sprintf("%#.10g", 9999999999.5)
#-- hex-digits
sprintf("%.0a", c(1.5, 1.25, 1.75, 0.5, 2.5, 3.5)); sprintf("%.1a", c(1 + 1/32, 1 + 3/32, 1 + 1/32 + 2^-20, 1 + 5/32)); sprintf("%.2a", c(1 + 2^-9, 1 + 3 * 2^-9, 1 + 2^-9 + 2^-30))
#-- hex-digits-more
sprintf("%.1a", c(1.96875, 2^-1074, 2^-1023 * 1.0625)); sprintf("%.13a", 1/3); sprintf("%.14a", 1/3); sprintf("%a", c(0, -0.0, 1, 1/3)); sprintf("%#.0a", 1)
#-- field-999
format(c(1, 10), width = 998) == format(c(1, 10), width = 999); nchar(format(c(1, 10), width = c(998))); nchar(format(1L, width = 999)); nchar(format(1L, width = 1000)); nchar(format("a", width = 1001)); nchar(format(1L, width = 1e6))
