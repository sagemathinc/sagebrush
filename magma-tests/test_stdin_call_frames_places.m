// Where a frame's error is said, and what it shows (#1739, review of #5585): a parameter deleted in the body is
// <unassigned>; a func< >'s error is said in its own body; a while's or repeat's condition at the loop; a call
// whose keywords are refused never starts (no frame); a function inside a list prints as Magma's summary.
function f(x) delete x; return 1 div 0; end function;
f(2);
print "after delete";
f2 := func< x | Factorization(x) >;
f2("bad");
function h(s)
  y := 2;
  return 1 + Factorization(s);
end function;
h("q");
function g(b)
  while b do
    b := 3;
  end while;
  return 0;
end function;
g(true);
function g3(b)
  repeat
    b := 3;
  until b;
  return 0;
end function;
g3(true);
k := func< x | x >;
k(3 : Bogus := 1);
function g2(y) return 1 div 0; end function;
g2([* k *]);
g2(<k, 1>);
procedure p(~v) v := 1; end procedure;
g2([* p *]);
print [* k, p *];
print k;
print "done";
