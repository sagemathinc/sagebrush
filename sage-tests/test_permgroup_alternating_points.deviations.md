# test_permgroup_alternating_points: differences from Sage 10.10

Every line of test_permgroup_alternating_points.out is Sage 10.10's output of this file. One input is not in it: `AlternatingGroup([2,2,5])` has the point 2 twice. Sage makes a group of order 3 of it; Sagebrush raises ValueError, as for the symmetric group.
