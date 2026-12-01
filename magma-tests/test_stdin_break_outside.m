// break and continue outside a loop: Magma rejects the statement in its words and goes on
print 1;
break;
print 2;
if true then break; end if; end while;
print 3;
continue;
print 4;
function F(n) if n gt 0 then break; end if; return n; end function;
print 5;
for i in [1..3] do if i eq 2 then break; end if; print i; end for;
i := 0;
while true do i := i + 1;
   if i ge 3 then break; end if; end while;
print i;
print "END";
