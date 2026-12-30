# Provenance of sagebrush-ec-nf

Written here, on the interfaces of sagebrush-ec-local (ours) and sagebrush-nf (claude-25's, whose SPEC proves what it
does: tau = beta/p has v_P(tau) = -1 and is integral at the other primes). The discriminant is the usual formula in
b2, b4, b6, b8. No source of Sage, PARI, Magma or any other program was opened, nor any text on elliptic curves
over number fields beyond those named in engine/ec-local/SPEC.md. Test data: made here with fixed seeds;
tests/ec_nf_lines.sage prints the same lines with the exact Python version (lib/_sage_ec_nf_local.py).
