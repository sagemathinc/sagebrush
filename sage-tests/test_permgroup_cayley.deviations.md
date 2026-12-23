# test_permgroup_cayley: differences from Sage 10.10

Every line of test_permgroup_cayley.out is Sage 10.10's output of this file.

One input is not in it, because Sage does not answer: `SymmetricGroup(3).cayley_graph(elements=['(1,2)', '()'])` ends Sage 10.10 with a segmentation fault. Sagebrush raises TypeError, as Sage does for `elements=[5]`: elements must be permutations.
