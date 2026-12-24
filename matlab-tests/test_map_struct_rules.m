% containers.Map: complex values, keys of the map's KeyType, Count's class, methods by the dot, a map kept in a
% field or a cell; one value assigned to a field of several elements; error and cell2struct refusals.
% (By the pages; Octave agrees but for its messages and cell2struct with a repeated name.)
m = containers.Map('a', 1+2i); show(m('a'));
m = containers.Map('KeyType', 'char', 'ValueType', 'double'); m('a') = 3+4i; show(m('a')); m('a') = 5; show(m('a'));
m = containers.Map('KeyType', 'single', 'ValueType', 'any');
m(0.1) = 300; show(isKey(m, single(0.1))); m(single(0.1)) = 4; show(m.Count);
m = containers.Map('KeyType', 'int32', 'ValueType', 'any'); m(1.5) = 300; show(isKey(m, 2)); show(m(2));
m = containers.Map({'a', 'b'}, [1 2]);
show([isobject(m) isa(m, 'handle')]); show(m.Count); show(m.Count / 4); show(zeros(1, m.Count));
for k = 1:m.Count, show(k); end
k = m.keys; show(k{2}); v = m.values(); show(v{1}); show(m.isKey('a')); show(m.isKey({'a', 'c'}));
m.remove('b'); show(m.length());
% a map in a field or a cell: the map changes, not the field
s.m = containers.Map(1, 1); h = s.m; s.m(1) = 5; s.m(2) = 6; show(h(1)); show(h.Count);
t.m = containers.Map('b', 1); t.m('zz') = 6; show(t.m('zz'));
c = {containers.Map(1, 1)}; c{1}(2) = 5; show(c{1}.Count);
w.a.m = containers.Map('k', {struct('x', 1)}); w.a.m('j') = 2; q = w.a.m('k'); show(q.x); show(w.a.m.Count);
% one element, or a comma-separated list in brackets
s = struct('a', 1); s(:).a = 7; show(s.a); s(true).a = 8; show(s.a); s(2).a = 5; show(size(s));
s = struct('a', {1, 2, 3}); [s(1:2).a] = deal(7); show([s.a]);
s = struct('a', {1, 2; 3, 4}); s(2, 1).a = 9; s(end).a = 8; show([s.a]); s(end+1, 1).a = 6; show(size(s));
q = []; q(2).b.c = 5; show(size(q)); show(q(2).b.c);
s = struct('a', 1);
try, s(1:3).a = 5; fprintf('answered\n'); catch, fprintf('refused\n'); end
try, s([]).a = 5; fprintf('answered\n'); catch, fprintf('refused\n'); end
s = struct('a', {1, 2});
try, s(3:4).a = 1; fprintf('answered\n'); catch, fprintf('refused\n'); end
try, s(:).a = 1; fprintf('answered\n'); catch, fprintf('refused\n'); end
show(size(s));
try, error(); fprintf('answered\n'); catch, fprintf('refused\n'); end
try, error(''); fprintf('no error\n'); catch, fprintf('refused\n'); end
try, x = cell2struct({1; 2}, {'a', 'a'}, 1); fprintf('answered\n'); catch, fprintf('refused\n'); end
% a method's arguments by the dot; the class of numeric keys; a colon as text; a colon on a new variable
m = containers.Map({'a', 'b'}, [1 2]); v = m.values({'b'}); show(v{1});
try, m.values(1), fprintf('answered\n'); catch, fprintf('refused\n'); end
m = containers.Map(single([0.1 0.2]), [5 6]); show(m.KeyType); show(m(0.1));
s = struct('a', {1, 2, 3}); try, s(':').a = 9; fprintf('answered\n'); catch, fprintf('refused\n'); end, show(size(s));
clear q, q(:).a = 5; show(q.a);
