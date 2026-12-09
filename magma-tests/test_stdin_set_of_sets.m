// sets of sets: their size, equality, membership and a one-element set print as Magma's (a larger one is refused)
S := { {1,2}, {3,4}, {1,3} };
T := { {3,4}, {1,3}, {1,2} };
print #S, S eq T, {1,3} in S, {2,3} in S;
{ {1,2} };
print #{ { x, y } : x, y in [1..4] | x lt y };
print { 1, 2 } in { { x, y } : x, y in [1..3] };
print {* {1,2}, {1,2} *};
print "END";
