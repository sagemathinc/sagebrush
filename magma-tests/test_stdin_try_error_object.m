// an error object's place and calls, the lines short enough for Magma to print them whole
g := function(x) return x/0; end function;
h := function(y) return g(y); end function;
try h(3); catch e "P:", e`Position; "T:", e`Traceback; "O:", e`Object; e; end try;
try Factorization("a"); catch e e; print e; #Sprint(e); end try;
q := procedure(x) error Error(x); end procedure;
try q(3); catch e e`Position; assigned e`Traceback; e; end try;
q(4);
try error Error("abc"); catch e e; e`Object; end try;
try error Error(5); catch e e; Type(e`Object); end try;
e := Error("p"); assigned e`Position;
e`Position;
e := Error([1, 2]); e;
e eq 1;
{e};
e cmpeq e; e cmpne 1; e in [e];
e`foo := 5;
e`Object;
try error "u"; catch e e`Traceback; end try;
w := procedure(~x) x := 5; x := x/0; end procedure;
y := 1; w(~y); y;
w(~zz); zz;
p := procedure(~a) Append(~a, 1); a[1] := a[9]; end procedure;
x := [5]; p(~x); x;
y := [[1], [2]]; p(~y[1]); y;
q := procedure(~b) b := [4]; p(~b); end procedure;
q(~x); x;
q2 := function(n) c := [n]; p(~c); return c; end function;
q2(3);
s := function(n) c := [n]; try p(~c); catch e c[1] := 0; end try; return c; end function;
s(3);
f := function(x)
  try
    y := 10 div x;
  catch err
    print "caught:", err`Object;
    return -1;
  end try;
  return y;
end function;
f(2); f(0);
for i in [0..2] do
  try
    print 1/i;
  catch e
    print "bad", i;
  end try;
end for;
for i in [1..2] do
  try i := 5; catch e 1; end try;
end for;
for i in [0..2] do
  try print 1/i; catch e continue; end try;
end for;
try x := 1; end try;
try catch e 1; end try;
try 1; catch e end try;
try catch := 5;
G := Sym(4); try G!(1,2,9); catch e "no cycle"; end try;
(1,2);
i := 7;
try for i in [1..3] do error i; end for; catch e e`Object, i; end try; i;
