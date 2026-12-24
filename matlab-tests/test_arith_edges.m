% Matrix powers with a complex exponent and of a scalar, infinite powers, & and | of NaN, atan2 and hypot,
% logspace to pi, max with an empty array, functions of complex values with infinite parts, single ranges.
% (By the documentation's rules; Octave agrees but for negative numbers to an infinite power, rounding, and
% atan2 and hypot of integers, which it answers and the pages don't list.)
r = @(x) round(x * 1e10) / 1e10 + 0;
show(r([2 0; 0 3]^(1i)));
show(r([1 2; 3 4]^(1+2i)));
show(r(2^[1 2; 3 4]));
show(r(2^[0 1; -1 0]));
show(r((-2)^[1 2; 2 1]));
show(r([1 2; 3 4]^0.5));
show([1 2; 3 4]^complex(2, 0));
show([0.5^Inf 2^-Inf 0^Inf 0^-Inf 2^Inf (-0.5)^Inf (-2)^Inf 1^Inf NaN^Inf]);
show(0.5.^[1 Inf]);
show(r(logspace(0, pi, 3)));
v = logspace(0, pi, 5); show(v(end) == pi);
show(logspace(1, 3, 3));
show(hypot(3+4i, 0));
show(r(hypot([3+4i 1], [12 1i])));
show(max(3, zeros(0, 3)));
show(max([], 3));
show(min([4 2], [], 2));
show(tan(complex(Inf, 1)));
show(sinh(complex(-Inf, 1)));
show(cosh(complex(-800, 0.5)));
show(tanh(complex(Inf, 1)));
show(expm1(complex(-Inf, 1)));
show(sinh(1e200+1e200i));
show(numel(single(0):single(0.1):1));
show(numel(single(5):single(-0.1):1));
show(single(0):single(0.25):1.1);
show(eps(single(5)));
refused(@() 1 & NaN);
refused(@() and(0, NaN));
refused(@() NaN | 1);
refused(@() atan2(int8(5), 7));
refused(@() hypot(int8(100), int8(100)));
refused(@() eps(int8(5)));
refused(@() isprime(NaN));
refused(@() isprime(1+2i));
show([1 1; 0 1]^0.5);
show(r([3 1; -1 1]^0.5 / sqrt(2)));
show(r([1 1; 0 1]^-1.5));
show([eye(2)^0.5 (4*eye(2))^0.5 zeros(2)^0.5]);
show(r([2 0 0; 0 2 0; 0 0 5]^0.5));
show(r(real(ones(3)^0.5) * sqrt(3)));
show(r([2 1 1; 1 2 1; 1 1 2]^0.5));
refused(@() [1 1; 0 1]^0.3);
refused(@() [0 1; 0 0]^0.5);
show([(-0)^-1 (-0)^-2 0^-1 (-0)^-0.5]);
refused(@() max([1 2 3], []));
try
  [X, Y, Z] = meshgrid(1:2, 1:3); fprintf('answered\n');
catch
  fprintf('refused\n');
end
% badly scaled but independent eigenvectors; a defective matrix; a sparse matrix; single ranges near their end
show(round([1 1e8; 0 2]^0.5)); show(round([1 1e4; 0 1.001]^0.5)); show(round(2^[1 1e8; 0 2]));
refused(@() [1 1; 0 1]^0.3);
show(r(full(sparse([4 0; 0 9])^(1i))));
show([numel(single(1e6):single(0.3):single(1000002)) numel(single(5000):single(0.001):single(5000.0349)) numel(single(100.1):single(0.1):single(101))]);
y = logspace(0, single(pi), 3); show(y(3) == single(pi));
function refused(f)
  try
    f(); fprintf('answered\n');
  catch
    fprintf('refused\n');
  end
end
