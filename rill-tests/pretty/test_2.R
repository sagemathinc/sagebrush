# Rill corpus: pretty() and .pretty() at the edges of the double range, for ranges narrow for their values, and nclass.Sturges() beside the powers of 2, as R 4.5.3 gives them (pretty.py).
#-- narrow-ranges
for (x in list(c(6.840771, 6.840771 * (1 + 2^-37)), c(-0.0442, -0.0442 * (1 - 2^-41)), c(1e9 + 0.5, 1e9 + 0.5 + 2^-20), c(3, 3 + 2^-44), c(3, 3 + 2^-46), c(3, 3 + 2^-48), c(123.456, 123.456 * (1 + 2^-47)), c(7, 7 + 2^-47), c(7, 7 + 2^-49), c(1, 1 + 2^-49), c(1, 1 + 2^-50))) {
  q <- .pretty(x, bounds = FALSE)
  cat(sprintf("%a", c(q$ns, q$nu, q$unit)), "|", sprintf("%a", pretty(x)), "\n") }
#-- narrow-ranges-graphics
for (x in list(c(3, 3 + 2^-44), c(3, 3 + 2^-47), c(123.456, 123.456 * (1 + 2^-47)), c(-7 - 2^-46, -7))) for (n in c(1, 5, 20)) {
  q <- .pretty(x, n = n, min.n = 1, shrink.sml = 0.25, high.u.bias = 0.8, u5.bias = 1.7, f.min = 1.125, eps.correct = 2, bounds = FALSE)
  cat(sprintf("%a", c(q$ns, q$nu, q$unit)), "\n") }
#-- count-near-2-51
q <- .pretty(c(5, 5), n = 5, min.n = 1, shrink.sml = 1e-15, bounds = FALSE); cat(sprintf("%a", c(q$ns, q$nu, q$unit)), "\n")
q <- .pretty(c(7, 7), n = 5, min.n = 1, shrink.sml = 1e-15, bounds = FALSE); cat(sprintf("%a", c(q$ns, q$nu, q$unit)), "\n")
#-- large-values
for (x in list(c(0, 1.7e250), c(-3e280, 1e281), c(2.5e300, 2.6e300), c(0, 2.5e306), c(-2.5e306, 2.5e306), c(2.5e306, 2.5e306), c(1e306, 2.5e306)))
  for (n in c(1, 5, 12)) cat(sprintf("%.17g", pretty(x, n = n)), "\n")
#-- small-values
for (x in list(c(0, 1.7e-250), c(-3e-280, 1e-281), c(2.5e-300, 2.6e-300), c(0, 2.5e-306), c(-2.5e-306, 2.5e-306), c(2.5e-306, 2.5e-306), c(1e-309, 7e-309)))
  for (n in c(1, 5, 12)) cat(sprintf("%.17g", pretty(x, n = n)), "\n")
#-- cell-warning-three-digits
pretty(c(1, 2.4691357), f.min = 1e308)
pretty(c(1, 2.4691357), f.min = 1.234567e308)
#-- sturges
for (n in c(0, 1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, 1023, 1024, 1025, 65535, 65536, 65537)) cat(n, nclass.Sturges(seq_len(n)), "\n")
#-- eps-correct-zero-end-small
for (s in c(1e-250, 1e-290, 3e-297)) for (e in 1:2) {
  print(pretty(c(0, 3.157 * s), eps.correct = e), digits = 15)
  print(pretty(c(-3 * s, 0), eps.correct = e), digits = 15)
}
#-- eps-correct-zero-end-tiny
for (e in 1:2) {
  print(pretty(c(0, 3.157e-300), eps.correct = e), digits = 15)
  print(pretty(c(0, 2.3e-308), eps.correct = e), digits = 15)
}
#-- f-min-underflows
sprintf("%.17g", pretty(c(0, 1e-308), f.min = 2^-50))
sprintf("%.17g", pretty(c(0, 1e-308), f.min = 2^-53))
sprintf("%.17g", pretty(c(0, 1e-308), f.min = 1e-20))
sprintf("%.17g", pretty(c(0, 2.5e-323), f.min = 1e-20))
sprintf("%.17g", pretty(c(0, 1e-308), f.min = NULL))
#-- cell-underflows
pretty(c(0, 1e-323), f.min = 1e308)
sprintf("%.17g", pretty(c(0, 1e-323)))
#-- shrink-sml-only-for-a-small-range
pretty(1:3, shrink.sml = 1e307)
pretty(5, shrink.sml = 1e300)
#-- values-near-the-largest-double
pretty(c(0, 1e307))
pretty(c(0, 1e308))
pretty(1e308)
pretty(c(-5e307, 5e307))
#-- a-point-among-the-smallest-doubles-refused
sprintf("%.17g", pretty(c(1.354414914108594e-309, 1.354414914108594e-309)))
#-- a-break-past-the-largest-double-refused
sprintf("%.17g", pretty(c(0, 1.7e308)))
#-- a-range-wider-than-the-largest-double-refused
pretty(c(-1.7e308, 1e308))
