% corrcoef with a constant variable.  The expected output follows MathWorks' page of corrcoef: "If any random variable
% is constant, its correlation with all other variables is undefined and the respective row and column value is NaN"
% (so its own diagonal entry too).  Octave gives 1 there.
show(corrcoef([1 2 3 4]', [5 5 5 5]'))
show(corrcoef([1 5; 2 5; 4 5]))
show(corrcoef([5 1 3; 5 2 2; 5 3 1]))
