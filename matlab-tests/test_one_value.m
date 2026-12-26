% A comma-separated list of several values where one value is needed: refused
% (MathWorks' page "Comma-Separated Lists"; Octave for the operators).
s = struct('a', {1, 2}); c = {5, 2}; one = {5}; t = struct('a', 3);
refused(@() s.a + 1); refused(@() 1 + c{:}); refused(@() c{1:2} - 1); refused(@() -c{:}); refused(@() ~s.a);
refused(@() c{:}'); refused(@() c{:}.'); refused(@() 1:c{:}); refused(@() c{:}:3); refused(@() 1:c{:}:9); refused(@() c{:}^2);
refused(@() c{:} & 1); refused(@() c{:} && 1); refused(@() s.('a') == 1); refused(@() 1 + 2 + 3 + s.a);
try, if s.a == 1, disp('taken'); end, catch e, disp(e.message); end
try, if c{:}, disp('taken'); end, catch e, disp(e.message); end
try, if ~s.a, disp('taken'); end, catch e, disp(e.message); end
try, if s.a & true, disp('taken'); end, catch e, disp(e.message); end
try, while c{:}, disp('taken'); break; end, catch e, disp(e.message); end
try, for k = c{:}, disp(k); end, catch e, disp(e.message); end
try, for k = 1:c{:}, disp(k); end, catch e, disp(e.message); end
try, switch c{:}, case 5, disp('taken'); end, catch e, disp(e.message); end
try, switch 5, case c{:}, disp('taken'); end, catch e, disp(e.message); end
% one value, or a list where lists go, is as before
disp(one{:} + 1); disp(t.a + 1); disp(c{end}^2); disp(-t.('a')); disp([c{:}] + 1); disp([s.a]'); disp(max(c{:}) + 1);
for k = [c{:}], disp(k); end
for k = one{:}, disp(k); end
for k = c, disp(class(k)); end
switch one{:}, case 5, disp('five'); end
switch 'b', case {'a', 'b'}, disp('either'); end
x = c{:}; disp(x);
if t.a & one{:}, disp('both'); end
function refused(f)
  try, disp(f()); catch e, disp(e.message); end
end
