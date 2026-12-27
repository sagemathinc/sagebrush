// What a function returns, takes and calls is its own: no other variable changes with it, and a saved recursive
// function goes on calling itself.
function F(:x:=[0]) x[1]:=2; return x; end function; S:=[1]; T:=F(:x:=S); S, T;
f:=func<s|2,s>; S:=[1]; S[1],T:=f(S); S[1],T[1];
for k in [1,2] do f:=function(n) if n eq 0 then return k; end if; return $$(0); end function; if k eq 1 then g:=f; end if; end for; g(0),g(1);
S:=[1]; b:=exists(t){x:i in [1]|true where x is S}; t[1]:=9; S;
f := function(S : T := []) T[1] := 9; return T; end function;
U := [1,2]; 1, f(1 : T := U); 2, U;
g := function(S) S[1] := 9; return S; end function; 3, g(U), U;
h := function(S) S[1] := 7; return S, S; end function; S := [[1,2],[3,4]]; S[1], T := h(S[1]); 4, S, T; S[1][1] := 100; 5, T; T[2] := 50; 6, S;
for k in [1,2] do f:=func<n|n eq 0 select k else $$(0)>; if k eq 1 then g:=f; end if; end for; g(0),g(1);
G:=[**]; for k in [1..3] do p:=procedure(n,~r) if n eq 0 then r:=k; else $$(n-1,~r); end if; end procedure; Append(~G,p); end for; r:=0; G[1](2,~r); r; G[3](2,~r); r;
mk:=function(k) h:=function(n) if n eq 0 then return k; end if; return $$(n-1); end function; return h; end function; a:=mk(5); b:=mk(6); a(3),b(3);
L:=[**]; for k in [1..3] do function fac(n) if n le 1 then return k; end if; return n*fac(n-1); end function; Append(~L,fac); end for; L[1](4); L[2](4); L[3](4);
F:=function(n) h:=function(m) if m eq 0 then return n; end if; return $$(m-1); end function; if n eq 0 then return [h(2)]; end if; return [h(1)] cat $$(n-1); end function; F(3);
procedure P(~x,~y) y:=x; end procedure; S:=[[1],[2]]; T:=0; P(~S[1],~T); T[1]:=9; S,T; S[1][1]:=7; T;
f:=function(S) return S,S,S; end function; S:=[1,2];
S[1],T,U:=f(S);
f:=function(S) return 5,S,S; end function; S:=[1,2]; S[1],T,U:=f(S); S,T,U; T[1]:=0; U,S;
S[1],S[2]:=f([3,4]);
S;
f:=function(S) return 5,6,S; end function; S:=[1,2]; S[1],S[2],T:=f(S); S,T; _,S[1],T:=f(S); S,T;
S:=[1]; b:=forall(t){x:i in [1]|false where x is S}; t[1]:=9; S; S:=[<1,2>]; b:=exists(u,v){x : x in S}; u:=5; S; u,v;
h:=function(x:c:={@1@},d:=c) Include(~c,x); return c,d; end function; C:={@7@}; h(1:c:=C); C; h(2:d:=C); C; h(3);
q:=func<:x:=[0]|x>; S:=[1]; T:=q(:x:=S); T[1]:=2; S; W:=[S]; T:=q(:x:=W); T[1][1]:=5; W;
procedure P(~a) for x in [1], y in [2] do a:=x; error "stop"; end for; end procedure; u:=0;
P(~u);
u;
