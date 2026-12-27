% polyval and conv of single values compute in single at each step,
% so their rounding differs from a double computation rounded once. The
% values are chosen so that the order of the steps shows.
p = single([1 1e-8 -1 1/3]);
show(polyval(p, single(1.0001)))
show(polyval(p, single([0.5 3 -7.25])))
show(polyval(single([3e30 0 0]), single(1e5)))
show(polyval(single([1e8 1 -1e8]), single(1)))
show(polyval(single([1 2]), single(complex(0.1, 0.3))))

a = single([1e8 1 -1e8 1/3]);
b = single([1 1/7 1]);
show(conv(a, b))
show(conv(b, a))
show(conv(single([0.1 0.2 0.3]), single([0.7 0.11])))
show(conv(a, b, 'same'))
show(conv(a, b, 'valid'))
show(conv(single([1e30 1e30]), single([1e10 1e10])))

x = single([0 1 3]);
v = single([1/3 2/3 1e8]);
show(interp1(x, v, single([0.3 0.7 1.9 2.5])))
show(interp1(x, v, single([0.3 1.9]), 'nearest'))
show(interp1(single([0 0.1]), single([0.1 0.3]), single(0.07)))

% orders that tell summations apart
show(conv(single([1 1e8 -1e8]), single([1 1 1])))
show(conv(single([1 1 1]), single([1 1e8 -1e8])))
show(conv(single([1 1e8 -1e8 1 2]), single([1 1 1])))
show(conv(single([1 1e8]), single([1e8 -1e8 1])))
show(interp1(single([1 2 4]), single([1/3 1e-3 7/9]), single([1.1 3.3 3.99])))

% polyval with centring and scaling: x is normalised once, each step single
% when an operand is
show(polyval(single([1 0]), single(3), [], [1 2]))
show(polyval(single([1 0]), 3, [], [1 3]))
show(polyval([1 0], single(3), [], [1 2]))
show(polyval(single([2 1 -1]), single([0.5 4]), [], single([0.25 4])))

% complex values are interpolated in their real and imaginary parts
% separately, so an Inf or NaN in one part leaves the other part as it is
show(interp1([0 2], single(complex([0 Inf], [1 2])), [0.5 1 2]))
show(interp1([0 2], single(complex([1 2], [NaN 0])), [0.5 1.5]))
show(interp1([0 2], single(complex([-3e38 3e38], [1 2])), 4, 'linear', 'extrap'))
show(interp1([0 1e-10], single(complex([0 3e38], [1 2])), 5e-10, 'linear', 'extrap'))
show(interp1([0 2], single(complex([0 Inf], [1 2])), [-1 3], 'linear', 'extrap'))
show(interp1([0 2], single(complex([0 Inf], [1 2])), [-1 3], 'linear', 7))
show(interp1([0 2], complex([0 Inf], [1 2]), [0.5 1 2]))
