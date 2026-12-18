// Where a frame's error is said, and what it shows (#1739, review of #5585): a parameter deleted in the body is
// <unassigned>; a func< >'s error is said in its own body, an intrinsic's at its "(" there; a function inside a
// list or tuple prints as Magma's summary. (A loop's condition and a refused keyword: test/magma/call-frames.ts.)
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
k := func< x | x >;
function g2(y) return 1 div 0; end function;
g2([* k *]);
g2(<k, 1>);
procedure p(~v) v := 1; end procedure;
g2([* p *]);
print [* k, p *];
print k;
print "done";
