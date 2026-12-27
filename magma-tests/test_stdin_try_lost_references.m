// a rethrow after a quantifier without a witness: the caller's variable has no value
procedure Lookup(~x,S)
    if not exists(x){i:i in S|i gt 0} then error "not found"; end if;
end procedure;
procedure Search(~y,S)
    try Lookup(~y,S); catch e error e; end try;
end procedure;
v:=3;
try Search(~v,[-1,0]); catch e
    print assigned v;
    if assigned v then print v; end if;
end try;
procedure S2(~y,S)
    try Lookup(~y,S); catch e print assigned y; end try;
end procedure;
v:=3; S2(~v,[-1]); assigned v;
v:=3; try S2(~v,[-1]); error "u"; catch e print assigned v; end try;
procedure S3(~y,S) try Lookup(~y,S); catch e y := 7; error e; end try; end procedure;
v:=3; try S3(~v,[-1]); catch e print assigned v; end try;
v;
procedure S4(~y,S) try Lookup(~y,S); catch e print 1; end try; error "later"; end procedure;
v:=3; try S4(~v,[-1]); catch e print assigned v; end try;
procedure S5(~y,S) try S4(~y,S); catch e error "again"; end try; end procedure;
v:=3; try S5(~v,[-1]); catch e print assigned v; end try;
procedure S6(~y) delete y; error "gone"; end procedure;
v:=3; try S6(~v); catch e print assigned v; end try;
procedure S7(~y) try S6(~y); catch e error e; end try; end procedure;
v:=3; try S7(~v); catch e print assigned v; end try;
procedure W(~x) ok:=exists(x){i:i in [1]|false}; error "z"; end procedure;
procedure T(~a,~b) try W(~a); catch e print assigned b; end try; end procedure;
v:=3; T(~v,~v);
v:=3; try T(~v,~v); catch e print assigned v; end try;
procedure T2(~a,~b) try W(~a); catch e print assigned a, assigned b; end try; error "k";
end procedure;
v:=3; try T2(~v,~v); catch e print assigned v; end try;
function F() try error "x"; catch e for e,j in assigned e select [5] else [1] do print e,j; end for;
  end try; return 0; end function; F();
try error "x"; catch e for e,j in assigned e select [5] else [1] do print e,j; end for;
end try;
function F() try error "x"; catch e for i,e in assigned e select [5] else [1] do print i,e; end for;
  end try; return 0; end function; F();
function F() try error "x"; catch e for i in assigned e select [5] else [1] do print i; end for;
  end try; return 0; end function; F();
assigned v;
assigned v;
assigned v;
function F() try error "x"; catch e for e,j in [e] do print 1; end for;
  end try; return 0; end function; F();
function F() try error "x"; catch e for j,e in [e] do print 1; end for;
  end try; return 0; end function; F();
function F() try error "x"; catch e e := 4; for i,e in assigned e select [5] else [1] do print i,e; end for;
  print e; end try; return 0; end function; F();
procedure S8(~y,S) for k in [1,2] do try print assigned y; Lookup(~y,S); catch e print k; end try; end for; error "end"; end procedure;
v:=3; try S8(~v,[-1]); catch e print assigned v; end try;
procedure S9(~y,~z,S) try Lookup(~y,S); catch e z := 8; print y; end try; error "end"; end procedure;
v:=3; try S9(~v,~v,[-1]); catch e print assigned v; end try; v;
