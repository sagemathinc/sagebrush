// Prune(~S) writes into S's own sequence or list: what was read from S before stays as it was
S := [1, 2, 3, 4]; T := S; K := <S, 1>; M := [* S *]; f := func< | S >;
Prune(~S); S; T; K[1]; M[1]; f();
U := S; Prune(~S); Append(~S, 7); S; U;
L := [* 1, "a", [2, 3] *]; N := L; Prune(~L); L; N; Prune(~L); Append(~L, <1, 2>); L; N;
R := [[1], [2, 3], [4]]; Q := R; Prune(~R); Prune(~R[2]); Append(~R[1], 5); R; Q;
for x in S do Prune(~S); x; end for; S;
p := procedure(~A, ~B) Prune(~A); B := A; Prune(~A); end procedure;
A := [1 .. 6]; B := []; p(~A, ~B); A; B;
C := [5, 6]; D := C; Prune(~C); Prune(~C); C; D; Prune(~C); C;
Append(~C, 3); C; Universe(C);
E := [1, 2]; E[5] := 9; F := E; Prune(~E); #E; #F; E;
G := [i : i in [1 .. 3000]]; H := G; while #G gt 2 do Prune(~G); end while; G; #H;
J := Prune(H); #J; #H; Prune(~zz);
W := [* *]; Prune(~W); W;
X := {1 .. 4}; Y := X; Include(~X, 9); Exclude(~X, 2); X; Y;
Include(~X, 1/2); X; Y;
Z := [2 .. 5]; V := Z; Include(~Z, 6); Z; Exclude(~Z, 2); Z; Exclude(~Z, 4); Z; V;
