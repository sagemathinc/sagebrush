# test_ff_embed: recorded deviations from Sage 10.10

Only texts of errors differ; the types are Sage's.

- No map between two finite fields: Sagebrush names both fields, "no natural map from Finite Field in a of size 2^2 to Finite Field in b of size 2^4". Sage writes "unable to coerce from a finite field other than the prime subfield".
- An element outside the smaller field (`bad descent`): "z4 does not lie in the subfield Finite Field in z2 of size 2^2". Sage prints the internal map it tried, on four lines.
