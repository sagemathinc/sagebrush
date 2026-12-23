# Rill corpus: where R 4.5.3's gamma() of a tiny number becomes Inf, to adjacent doubles.  Not in SCOPE.json: Rill refuses
# gamma() nearer 0 than 2.25e-308 (lib/_rill/specfn.py, GAMMA_TINY).
#-- gamma-tiny-bracket
gamma(2.2474362225598545e-308); gamma(2.247436222559854e-308)
#-- gamma-tiny-negative
gamma(-2.2e-308); gamma(-1e-310)
