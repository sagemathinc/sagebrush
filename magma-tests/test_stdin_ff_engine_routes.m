// Over a prime field, products, divisions and eliminations past the Python
// loops' work bound take the engine's nmod_poly and nmod_mat routes
F:=GF(101);
M:=Matrix(F,128,128,[i eq j select 1 else 0 : j in [1..128], i in [1..128]]);
Determinant(M); Rank(M); Dimension(Kernel(M));
E:=EchelonForm(M); E eq M;
c:=CharacteristicPolynomial(M); Degree(c); Coefficient(c,0); Coefficient(c,127);
P<x>:=PolynomialRing(F);
f:=x^1024+1; g:=x^1024+3; h:=f*g;
Degree(h); Coefficient(h,1024); Coefficient(h,0);
q:=(x^2048+5*x^7+100) div (x^1024+x+2);
Degree(q); Coefficient(q,0); Coefficient(q,1023);
r:=(x^2048+5*x^7+100) mod (x^1024+x+2);
Degree(r); Coefficient(r,0); Coefficient(r,1023);
q*(x^1024+x+2)+r eq x^2048+5*x^7+100;
k:=(x^3+x+1)^700; Degree(k); Coefficient(k,1000);
B:=Matrix(F,200,200,[i mod 7: i in [1..40000]]);
C:=B*B; Rank(C); C[3,5]; Rank(B); Determinant(B+1);
A:=Matrix(F,150,40,[(i*i+3) mod 101: i in [1..6000]]);
A2:=Matrix(F,120,40,[(i*i*i+i) mod 101: i in [1..4800]]);
D:=A*Transpose(A2); Nrows(D), Ncols(D), D[1,1], D[150,7]; Rank(D);
K:=Kernel(D); Dimension(K);
G:=GF(2^61-1); Q<y>:=PolynomialRing(G);
u:=(y^1100+y+5)*(y^1100+7); Degree(u); Coefficient(u,1100);
u div (y^1100+7) eq y^1100+y+5;
// (a power whose longest operand, its last square, is within the engine's length: f^3 of degree 32769)
P<x> := PolynomialRing(F);
f := x^10923 + x + 1; g := f^3; Degree(g), Coefficient(g, 10925), Coefficient(g, 0);
h := (x^8000 + 2)^4; Degree(h), Coefficient(h, 16000);
// (a power 0 is 1, whatever the polynomial, over a prime field and GF(9))
(x+1)^0; e := 0; (x^3 + x + 1)^e;
K<w> := GF(9); Q<y> := PolynomialRing(K); (y + w)^0;
