# test_permgroup_order: differences from Sage 10.10

Every line of test_permgroup_order.out is Sage 10.10's output of this file. The groups in it show for which ones the order is Sage's: those given by one generator, soluble groups that move at most 100 points, and the others when they move no point past the 100th.

Sage lists the rest by another rule, which isn't known, among them `DihedralGroup(101)`, `PermutationGroup([(100,101,102,103,104),(100,101)])` and most abelian groups on more than 100 points. Sagebrush lists every element of these too, in an order of its own.
