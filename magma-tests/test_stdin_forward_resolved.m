// which forward a value resolves is asked when the program runs
function K(b)
  if b then forward f; end if;
  f := 5; return f;
end function;
K(false);
K(true);
function D() forward f; delete f; f := 5; return f; end function; D();
forward t; delete t; t := 5; t;
function B(flag)
  forward t; g := func<n|t(n)>;
  if flag then function t(n) return n; end function;
  else t := func<n|n+1>; end if;
  return g(1);
end function;
B(true); B(false);
// the first program resolves it, a later one is an ordinary value
function L()
  forward f; h := func<n|f(n)>; f := func<n|n+1>;
  function f(n) return n+10; end function;
  return h(1), f(1);
end function;
L();
function L()
  forward f; h := func<n|f(n)>; f := func<n|n>; f := 7; return h(2), f;
end function;
L();
function L()
  for i in [1..2] do forward f; f := func<n|n*i>; end for; return f(3);
end function;
L();
// passed by reference it may stay as it is, or get any value
procedure P(~x) end procedure; forward u; P(~u); assigned u; u;
procedure P(~x) x := 5; end procedure; forward u; P(~u); u;
// a program taken from another forward resolves it, an unresolved one not
forward a, b; get := func<|a>; function a(n) return n+1; end function;
get()(1); b := get(); b(1);
forward a, b; b := a; b;
forward c; c := c; c;
forward R; R<x> := PolynomialRing(Integers()); R;
forward e; e, g := Quotrem(7, 2); e;
// a procedure is no function
procedure q(n : k := 2) print n, k; end procedure;
(q(1 : k := 3)); (q(1)); ((q(1)));
p := procedure(n) print n; end procedure;
p(2 : bad := 0); print p(3);
procedure Q(n) print n; end procedure;
if false then function Q(n) return n; end function; end if; print Q(6);
