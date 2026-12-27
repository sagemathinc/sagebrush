% interp1 of values so large that their difference, or its quotient by the
% step, leaves the range, though the result is inside it.  Octave 11.1 gives
% Inf for the real part of each (its steps overflow); the exact values are 0
% and half of single(3e38), as below.
show(interp1([0 2], single(complex([-3e38 3e38], [1 2])), 1, 'linear', 'extrap'))
show(interp1([0 1e-10], single(complex([0 3e38], [1 2])), 5e-11, 'linear', 'extrap'))
show(interp1([0 2], single([-3e38 3e38]), 1))
show(interp1([0 2], [-1.5e308 1.5e308], 1))
