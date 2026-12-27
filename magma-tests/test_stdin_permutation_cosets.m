// cosets and wreath products
T := Transversal(Sym(3), sub<Sym(3)|(1,2)>); T;
T, m := Transversal(Sym(3), sub<Sym(3)|(1,2)>); m; m(Sym(3)!(1,3)); #RightTransversal(Sym(3),sub<Sym(3)|(1,2)>);
Transversal(Sym(3), Sym(4));
Transversal(Alt(4), Sym(4));
Transversal(Sym(3));
G := Sym(4); Transversal(G, G); Transversal(G, Alt(4)); #Transversal(G, sub<G|>); Transversal(G, sub<G|(1,2,3,4),(1,3)>);
f, I, K := CosetAction(G, sub<G|(1,2,3,4),(1,3)>); #I; #K; f; Degree(I); IsPrimitive(I); IsTransitive(I); Transitivity(I);
f, I, K := CosetAction(G, sub<G|(1,2,3),(1,2)>); Type(f); Domain(f) eq G; Codomain(f) eq I; #Kernel(f); I.1 eq f(G.1); f(G.1*G.2) eq f(G.1)*f(G.2); Image(f) eq I; K; Order(f(G!(1,2,3))); #CosetImage(G, Alt(4)); CosetKernel(G, sub<G|(1,2,3)>);
CosetAction(Sym(3), Alt(4));
CosetAction(Alt(4), Sym(4));
WreathProduct(Sym(2), Sym(3)); WreathProduct(Sym(3), Sym(2)); WreathProduct(CyclicGroup(3), CyclicGroup(2)); #WreathProduct(Sym(3), Sym(3)); WreathProduct(Alt(4), CyclicGroup(3));
WreathProduct(Sym(2), sub<Sym(4)|(1,2)>); WreathProduct(sub<Sym(4)|(1,2)>, Sym(2)); WreathProduct(Sym(3), sub<Sym(3)|>);
W := WreathProduct(Sym(3), Sym(3)); W; IsPrimitive(W); IsTransitive(W); IsSoluble(W);
WreathProduct(3, Sym(2));
