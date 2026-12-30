% Binning with given edges: discretize.  Octave has none of these; the
% expected values follow by hand from the rule for the edges.  (Automatic
% edges follow Sagebrush's own rules, and are tested in test/matlab.test.ts.)
Y = discretize([0.5 3 7 7.5 12 -1 9 4.2], 0:3:12)
Y = discretize([2 5 6 9 10 14 17], [2 6 9 14 15], 'IncludedEdge', 'right')
Z = discretize([2 5 6 9 10 14 17], [2 6 9 14 15])
X = [5 30 55 80 100 1 26];
Y = discretize(X, 0:25:100, 25:25:100)
