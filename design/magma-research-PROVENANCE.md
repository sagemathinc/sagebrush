# Magma research scripts

Signatures of MinimalModel, BadPrimes, DerivedGroup from the public Magma Handbook, sections as numbered 1545, 1567, 705, read Dec 31, 2026. No text or example taken. No external program source consulted.

The curve operations delegate to Sagebrush's EllipticCurve_rational_field in lib/_sage_modular.py. Only the global model over Q is available. The maps are explicitly refused. DerivedGroup uses the existing DerivedSubgroup implementation on permutation groups. Messages and examples are our own.

PolynomialRing with explicit lex order uses the same _magma_mpoly.ring as the default order. Public Handbook §§1313–1314 for the order name. No ordering or elimination algorithm added.

HammingCode uses lib/_sage_coding.py. The public Handbook §1971 supplied the signature. The printed description is our own and makes no assumption about the order of parity columns.

WeightDistribution pairs nonzero counts from the shared weight_distribution method with their indices. Public Handbook §1977 for the return type. The shared Hamming code method uses [V. Tonchev, coding theory lectures, p. 40, Theorem 11.1](https://pages.mtu.edu/~tonchev/Coding-Theory-Tohoku-June-09.pdf#page=40) on the dual. A nonzero linear form has a hyperplane as kernel, leaving (q^r - q^(r-1))/(q-1) projective points outside it. Differentiating the resulting polynomial gives the recurrence in the code. The other term is the binomial expansion from the zero word.

Basis of a full new cuspidal space uses Sagebrush dimensions and Newforms. Public Handbook §1699 for the interface. In dimension one the normalized integral eigenform generates the integral lattice because its first coefficient is one. Higher dimension needs an independently verified integral basis.

qExpansion keeps Sagebrush’s existing precision convention and coefficients and returns a power series using _magma_series. The default precision and error messages are our own.
