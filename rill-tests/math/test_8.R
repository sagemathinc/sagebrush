# Rill corpus: the limits of gamma()'s range and choose()'s tolerance (lib/_rill/specfn.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- gamma-zero-bracket
gamma(c(-170.56749727266123, -170.5674972726612)) == 0
#-- gamma-zero-value
sprintf("%.10e", gamma(-170.5674972726612)); 1 / gamma(-170.56749727266123); 1 / gamma(-171.5)
#-- gamma-zero-near-poles
gamma(c(-171 + 2^-12, -171 - 2^-12, -172 + 2^-12, -500.5, -1e10 - 0.5)); gamma(-170 - 2^-12)
#-- gamma-zero-factorial
factorial(-171.7); factorial(-171.5)
#-- gamma-max-bracket
is.finite(gamma(c(171.61447887182297, 171.614478871823))); gamma(171.61447887182297)
#-- gamma-tiny-finite
gamma(c(2.2500000000000003e-308, 2.3e-308, -2.2500000000000003e-308))
#-- choose-tolerance-n
n <- c(1.0000000009999999, 1.0000000010000001, 5.0000000049999995, 5.0000000050000004, 4.9999999950000005, 4.9999999949999996, 1000.000001, 1000.0000010000001)
choose(n, 1) == round(n)
#-- choose-tolerance-k
k <- c(1e-9, 1.0000000000000003e-09, 2.0000000019999997, 2.0000000020000002, 20.000000019999998, 20.000000020000002)
choose(1e+06, k)
#-- choose-factors
choose(Inf, 28:29); choose(Inf, 30:31)
