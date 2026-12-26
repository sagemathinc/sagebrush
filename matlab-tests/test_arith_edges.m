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
show(r(full(sparse([4 0; 0 9])^(1i))));
show([numel(single(1e6):single(0.3):single(1000002)) numel(single(5000):single(0.001):single(5000.0349)) numel(single(100.1):single(0.1):single(101))]);
y = logspace(0, single(pi), 3); show(y(3) == single(pi));
% matrices without a basis of eigenvectors: the power through the logarithm, exact on a Jordan block; singular ones refused
show(r([1 1; 0 1]^0.3)); show(r([1 1; 0 1]^-1.7)); show(r([1 1e-9; 0 1]^1000000000.5)); show([1 1e-9; 0 1]^0.3 * 1e9);
show(r([1 1; 0 1]^(1i))); show(r(2^[1 1; 0 1])); show(r((-2)^[1 1; 0 1])); show(r([2 1 0; 0 2 1; 0 0 2]^0.7));
show(r([-1 1; 0 -1]^0.3)); show(r([0 0 0; 0 1 1; 0 0 1]^2.5)); show(r(single([1 1; 0 1])^0.5));
A = [5 4 2 1; 0 1 -1 -1; -1 -1 3 0; 1 1 -1 2]; show(norm((A^0.3)^10 - A^3) < 1e-9);
refused(@() [1 1; -1 -1]^0.5); refused(@() [1 1; -1 -1]^0.3); refused(@() 0^[1 1; 0 1]);
% a repeated eigenvalue beside badly scaled ones; complex matrices
show(round([1 1e8 0; 0 2 0; 0 0 1]^0.3 * 1e3)); show(r([1i 0; 0 1]^1i)); show(r(2^[1i 0; 0 1])); show(r([1i 1; 0 1i]^0.5));
B = [1i 2; 3 1]; show(norm((B^0.4)^5 - B^2) < 1e-12);
% negative eigenvalues that rounding moves off the axis: a double one at -4, a Hermitian matrix's; and one truly below it
A = [2 4; -9 -10]; N = A + 4*eye(2);
show(norm(A^0.25 - (1+1i)*(eye(2) - N/16)) < 1e-12); show(norm(A^0.5 - 1i*[0.5 -1; 2.25 3.5]) < 1e-12);
show(norm(A^1i - (-4)^1i*(eye(2) - 1i*N/4)) < 1e-12); show(norm(A^-1.5 * A^1.5 - eye(2)) < 1e-12);
H = [-2 1+1i; 1-1i -2]; show(abs(norm(H^1i) - exp(-pi)) < 1e-14); show(norm(H^0.5 - 1i*sqrtm(-H)) < 1e-12);
B = [1 1 0; 0 1 1; 1 0 1]; B = B*[-4 1 0; 0 -4 1; 0 0 -4]/B; X = sqrtm(B); L = logm(B); show([norm(X*X - B) norm(expm(L) - B)] < 1e-5); show(abs([trace(X) - 6i, trace(L) - log(64) - 3i*pi]) < 1e-4);
X = [1 2i; 3 1]; D = [-1-1e-5i 2]; show(norm((X*diag(D)/X)^0.3 - X*diag(D.^0.3)/X) < 1e-10);
% single ranges of one element; ranges that end just before or after a step
show(single(1):single(0.5):single(1+2^-22)); show(single(1000000):single(1.5):single(1000001.375)); show(1:0.5:1+2^-52);
show([numel(single(4.9):single(0.3):single(5.2)) numel(single(100.1):single(0.1):single(100.95)) numel(single(7.3):single(-0.1):single(5)) numel(single(1000):single(0.001):single(1000.1))]);
% parts of a complex result past the range, and infinite parts, alone and in an array
show(expm1(complex(710, 0.1))); show(sinh(complex([711 -711], 0.1))); show(cosh(complex([711 -711], 0.1)));
show(exp(complex(1410, 1e-305))); show(sinh(complex(711, 5e-324)));
show(tanh(complex(0, Inf))); show(sinh(complex(Inf, Inf))); show(expm1(complex(Inf, Inf))); show(exp(complex([-Inf NaN 1], [Inf 0 0])));
show(sin(complex(0, Inf))); show(cos(complex(0, Inf))); show(sinh(complex(NaN, 0))); show(cos(complex(0, NaN))); show(exp(complex(NaN, 1)));
% classes and counts
show(class(logspace(single(0), pi, 1))); show(logspace(single(0), pi, 1) == single(pi)); show(logspace(0, pi, NaN)); show(size(logspace(0, pi, 0)));
refused(@() eps('uint8')); refused(@() eps('like', int8(1))); show(eps(1, 2)); show(class(eps('like', single(1))));
refused(@() sparse(NaN) & 1); refused(@() or(sparse(NaN), sparse(0))); show(full(sparse([1 0 2]) | sparse([0 0 1])));
show(size(max(3, zeros(0, 3), 'includenan'))); show(size(min(3, zeros(0, 3), 'omitnan'))); show(size(max(1i, zeros(0, 3)))); show(max([1 NaN 2], [], 'includenan'));
refused(@() isprime(2.5)); refused(@() isprime(-3)); refused(@() hypot(true, 1)); refused(@() atan2('a', 1));
function refused(f)
  try
    f(); fprintf('answered\n');
  catch e
    % (the refusal's own identifier, or its words where it has none: not any error)
    if isempty(e.identifier), fprintf('refused: %s\n', e.message); else, fprintf('refused: %s\n', e.identifier); end
  end
end
% fractional powers with eigenvalues near the cut: a double one at -4-0.25i, a normal matrix's pair, a pair beside a double -1
C = {[2 4; -9 -10] - 0.25i*eye(2), [-1 8e-15; -8e-15 -1], blkdiag([0 1; -1 -2], [-1 0.05; -0.05 -1])};
for k = 1:3, P = C{k}^0.5; show([round(real(trace(P))*1e4) round(imag(trace(P))*1e4)]); show(norm(P*P - C{k}) < 1e-9); end
% a double -1 beside -1-1/128 (its pair is further apart than a double one's alone), a reflection with sensitive eigenvalues
% -1 and 1, and its conjugate: powers, sqrtm and logm have the angle pi, by A = X^2 = expm(L) and the traces of the exact X, L
r = 1 + 1/128; C = {[0 0 -r; 1 0 -(1+2*r); 0 1 -(2+r)], [-1-24i 24; 24-2i 1+24i], [-1+24i 24; 24+2i 1-24i]};
warning('off', 'all');
for k = 1:3, A = C{k}; P = {A^0.5, sqrtm(A), logm(A)}; show([norm(P{1}^2 - A) norm(P{2}^2 - A) norm(expm(P{3}) - A)] < 1e-9 * norm(A)); show(round(1e4 * [imag(trace(P{1})) imag(trace(P{2})) imag(trace(P{3}))])); end
warning('on', 'all');
% a pair -1+-1e-7i of its own beside a double -1, and eigenvalues near the cut in matrices of very large and very small
% entries: the traces of the root, the power and the logarithm (its real part has the scale)
C = {blkdiag([-1 1; 0 -1], [-1 1e-7; -1e-7 -1]), 1e200*[-1 .05; -.05 -1], 1e-200*[-1-24i 24; 24-2i 1+24i], 1e-200*[2 4; -9 -10]}; s = [1 1e100 1e-100 1e-100];
warning('off', 'all');
for k = 1:4, A = C{k}; t = [trace(sqrtm(A))/s(k) trace(A^0.5)/s(k)]; show(round(1e4 * [real(t) imag(t) imag(trace(logm(A)))]) + 0); end
warning('on', 'all');
% blocks of A that are independent of each other, in any order, don't disturb each other: a pair -1+-1e-7i or -1+-2^-26i beside
% a double -1, by the entries of the root, the logarithm and the power and by their traces; and entries of very different sizes
q = [3 2 4 1]; B = blkdiag([2 1; -9 -4], [-1 1e-7; -1e-7 -1]); C = {blkdiag([1 1; -4 -3], [-1 1e-7; -1e-7 -1]), B(q, q)};
warning('off', 'all');
for k = 1:2, A = C{k}; X = sqrtm(A); L = logm(A); P = A^0.5; show(round(1e4 * [real(trace(X)) imag(trace(X)) imag(trace(P)) imag(trace(L))]) + 0); show([norm(X*X - A) norm(P*P - A) norm(expm(L) - A)] < 1e-12); end
show(abs([X(1,4) L(1,4) P(1,4)]) < 1e-12);
B = blkdiag([-1 1; 0 -1], [-1 2^-26; -2^-26 -1]); A = B(q, q); X = sqrtm(A); L = logm(A); P = A^0.5; show(abs([X(4,2) + 0.5i, P(4,2) + 0.5i, L(4,2) + 1]) < 1e-9);
for e = [520 660], A = [-1 2^e; -2^-e -1]; show(round(1e10 * [trace(sqrtm(A)) trace(logm(A)) trace(A^0.5)])); end
A = blkdiag([2 0 1i; 0 1 0; -1i 0 2], 2^1000); X = sqrtm(A); L = logm(A); show(abs([X(1,1) - (1 + sqrt(3))/2, L(1,1) - log(3)/2, X(4,4)/2^500 - 1]) < 1e-14);
% a pair coupled to the double -1 beside it: a root and a logarithm that give A back
A = blkdiag([1 1; -4 -3], [-1 1e-7; -1e-7 -1]); A(1,3) = 0.5; A(2,4) = -0.25; X = sqrtm(A); L = logm(A); show([norm(X*X - A) norm(expm(L) - A)] < 1e-12);
warning('on', 'all');
% large entries whose Schur form overflows: small blocks beside them, and matrices of size 3 and 4
B = [3 1; -1 1]; R = [5 1; -1 3] / sqrt(8); G = [log(2)+0.5 0.5; -0.5 log(2)-0.5];
for e = [530 1000], A = blkdiag(2^e*B, B); X = sqrtm(A); L = logm(A); show(max(max(abs([X(3:4,3:4)-R, L(3:4,3:4)-G, X(1:2,1:2)/2^(e/2)-R, X(1:2,3:4), X(3:4,1:2)]))) < 1e-14); end
A = [2^660*B [1 2; 3 4]; zeros(2) B]; X = sqrtm(A); Y = X*X; show([norm(X(3:4,3:4) - R) norm(Y(3:4,3:4) - B)] < 1e-14);
C = {2^664*[3 1 0; -1 1 0; 2 0 5], 2^515*[0 1 0; 0 0 1; -1 -3 -3], 2^800*[4 1 0 2; -1 2 1 0; 0 0 3 1; 1 0 -1 5]}; s = [664 515 800];
warning('off', 'all');
for k = [1 3], A = C{k}; X = sqrtm(A) / 2^(s(k)/2); show(norm(X*X - A/2^s(k)) < 1e-13); end
for k = 1:3, A = C{k}; show(norm(expm(logm(A) - s(k)*log(2)*eye(size(A,1))) - A/2^s(k)) < 1e-9); end
warning('on', 'all');
A = [1+1i 2 3; 4 5-2i 6; 7 8 10]; for e = [510 520 664 1000], X = sqrtm(2^e*A) / 2^(e/2); show(norm(X*X - A) < 1e-13); end
% the flag of logm where only the second of two independent blocks has a negative eigenvalue
warning('off', 'all');
[L, flag] = logm(blkdiag([2 1; 0 3], [-1 1; 0 -1])); show([flag, round(1e4 * imag(trace(L)))]);
warning('on', 'all');
