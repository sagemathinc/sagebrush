// continue in a repeat loop goes on with the until condition, which can end the loop
c := 0;
repeat c +:= 1; if true then continue; end if; until c ge 3 or c gt 20;
c;
c := 0;
repeat c +:= 1; if c eq 2 then continue; end if; if c eq 4 then break; end if; print c; until c ge 9;
print "end", c;
nonneg := function(L)
  i := 0; s := 0;
  repeat
    i +:= 1;
    if L[i] lt 0 then continue; end if;
    s +:= L[i];
  until i eq #L;
  return s;
end function;
nonneg([1, -2, 3, -4]);
// a continue of a loop inside, or of one around
c := 0;
repeat
  c +:= 1;
  for k in [1..3] do if k eq 2 then continue; end if; print c, k; end for;
  if c eq 2 then continue; end if;
until c ge 2 or c gt 9;
for j in [1..2] do
  c := 0;
  repeat c +:= 1; if c eq 2 then continue j; end if; print j, c; until c ge 4;
end for;
// a repeat in a repeat, each with its own
c := 0;
repeat
  c +:= 1;
  repeat c +:= 1; if IsOdd(c) then continue; end if; c +:= 1; until c gt 5 or c gt 60;
  if c lt 9 then continue; end if;
until c ge 6 or c gt 70;
c;
// one in a case, and a function made in the loop, called by the condition
c := 0;
repeat
  c +:= 1;
  case c: when 2: continue; when 3: print "three"; else print c; end case;
until c ge 2 or c gt 9;
f := function(m)
  c := 0;
  repeat c +:= 1; g := func< x | x + c >; if c lt 3 then continue; end if; print g(1); until g(c) gt m;
  return c;
end function;
f(3), f(9);
// an error in the condition, reached by the continue
c := 0;
repeat c +:= 1; if c gt 0 then continue; end if; until 1/(c - 2) gt 5;
c;
