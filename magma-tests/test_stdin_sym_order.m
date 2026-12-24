// Iteration over Sym(n) visits its elements in Magma's order.
for i in Sym(3) do print i; end for;
for n in [1..5] do
  print [x : x in Sym(n)];
end for;
L := [Eltseq(x) : x in Sym(6)];
print L[[2..720 by 37]];
L := [x : x in Sym(7)];
print L[[1, 2, 7, 8, 100, 1000, 2500, 5039, 5040]];
G := Sym(4); L := [x : x in G];
print [Index(L, c) : c in [G!(1, 2), G!(1, 3), G!(2, 3), G!(3, 4), G!(1, 2, 3, 4)]];
print &cat[Sprint(x) : x in Sym(3)];
x := Sym(5)!(1, 3)(2, 5, 4);
Eltseq(x); Eltseq(Identity(Sym(4))); Universe(Eltseq(x)); Eltseq(DihedralGroup(4).1);
s := Eltseq(Identity(Sym(1)));
Remove(~s, 1);
print Universe(s);
s[1] := 1/2;
print s;
