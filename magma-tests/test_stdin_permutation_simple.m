// which permutation groups are simple: actions that are intransitive, imprimitive and primitive
IsSimple(Alt(9)); IsSimple(Alt(8)); IsSimple(Alt(12)); IsSimple(Alt(100));
M11 := sub<Sym(11) | (1,2,3,4,5,6,7,8,9,10,11), (3,7,11,8)(4,10,5,6)>; #M11; IsSimple(M11); IsPrimitive(M11); Transitivity(M11);
M12 := sub<Sym(12) | (1,2,3,4,5,6,7,8,9,10,11), (3,7,11,8)(4,10,5,6), (1,12)(2,11)(3,6)(4,8)(5,9)(7,10)>; #M12; IsSimple(M12);
L27 := sub<Sym(8) | (3,6,7)(4,5,8), (1,8,2)(4,5,6)>; #L27; IsSimple(L27);
L28 := sub<Sym(9) | (3,5,6,7,9,8,4), (1,3,2)(4,7,8)(5,6,9)>; #L28; IsSimple(L28);
L29 := sub<Sym(10) | (3,9,7,8)(4,10,5,6), (1,8,2)(3,4,5)(6,10,7)>; #L29; IsSimple(L29);
A8 := sub<Sym(8) | (1,2)(3,4)(5,6)(7,8), (1,3)(2,4)(5,7)(6,8), (1,5)(2,6)(3,7)(4,8), (2,3,5)(4,7,6), (3,5)(4,6)>; #A8; IsPrimitive(A8); IsPerfect(A8); IsSimple(A8);
D := DirectProduct(Alt(5),Alt(5)); IsSimple(D); IsPerfect(D);
H := sub<D | D.1*D.3, D.2*D.4>; #H; IsSimple(H);
W := WreathProduct(Alt(5),Alt(5)); #W; IsPerfect(W); IsSimple(W);
f, I, K := CosetAction(D, H); #I; Degree(I); IsPrimitive(I); IsSimple(I);
f, I, K := CosetAction(Alt(6), sub<Alt(6)|(1,2,3),(4,5,6)>); #I; Degree(I); IsPrimitive(I); IsSimple(I); IsPerfect(I);
f, I, K := CosetAction(Alt(5), sub<Alt(5)|>); #I; Degree(I); IsRegular(I); IsSimple(I);
f, I, K := CosetAction(M11, Stabilizer(M11,1)); #I; Transitivity(I); IsSimple(I);
IsSimple(sub<Sym(8) | (1,2,3),(3,4,5),(6,7,8)>);
