% Classes and sizes kept by nchoosek, find, unique and the functions of a sparse matrix; hist by columns; the
% structure of integer and N-d arrays; arguments refused (gcd, lcm, find, circshift, fftshift).
% Octave gives the same but for values on a bin's edge, a matrix's bin centers (a row on hist's page, a column in
% Octave), ranges past realmax, some arguments refused here, find(x, 0) and unique([])'s index vectors (their pages).
S = sparse([0 2; 1 0]);
x = sortrows(S); show(issparse(x)); show(full(x));
x = repelem(S, 1, 2); show(issparse(x)); show(full(x));
x = fftshift(sparse([0 2 1])); show(issparse(x)); show(full(x));
x = ifftshift(sparse([0 2 1])); show(issparse(x)); show(full(x));
[lo, hi] = bounds(S); show([issparse(lo) issparse(hi)]); show(full(hi));
% combinations keep the class
show(nchoosek([1+2i 2 3], 2));
show(nchoosek('abc', 2));
show(nchoosek([true false], 1));
show(nchoosek(int8([1 2 3]), 2));
show(nchoosek(single([1 2 3 4]), 3));
show(nchoosek([1 2 3], 5));
% hist: each column apart; Inf and -Inf in the outer bins
show(hist([1 2; 3 4; 5 9], 4));
[n, c] = hist([1 2; 3 4; 5 9], 4); show(n); show(c);
[n, c] = hist([1 3 3 9], 4); show(n); show(c);
show(hist([1 -Inf Inf 2.5]));
show(hist([1 NaN 2 2 7], [1 2 6]));
% find's values keep their class when there are none
[i, j, v] = find(int8([0 0])); show(i); show(v);
[i, j, v] = find([true false]); show(j); show(v);
% unique([]): index vectors are columns
[c, ia, ic] = unique([]); show(c); show(ia); show(ic);
% structure of integer matrices and of N-d arrays
A = int8([1 5; 0 2]);
show([isdiag(A) istriu(A) istril(A) isbanded(A, 0, 1) issymmetric(A) ishermitian(A + A')]);
show(issymmetric(int8([0 5; -5 0]), 'skew'));
[l, u] = bandwidth(int8([1 5 0; 0 2 1; 7 0 0])); show([l u]);
B = ones(2, 2, 2);
show([isdiag(B) istriu(B) istril(B) isbanded(B, 1, 1)]);
[g, u, v] = gcd(int8(60), int8(9)); show([g u v]);
show(circshift([1 2 3 4], -1));
% refused
refused(@() gcd(7, 2.5));
refused(@() lcm(1, 0.5));
refused(@() gcd(12, 1+2i));
refused(@() gcd(NaN, 1));
refused(@() gcd([2;-3], []));
refused(@() find([3 0 4 5], -1));
refused(@() find([3 0 4 5], 0));
refused(@() find(sparse([3 0 4 5]), 0));
refused(@() circshift([1 2 3 4], 1.5));
refused(@() fftshift([1 2 3], 0));
try
  [g, u, v] = gcd(uint8(60), uint8(9)); fprintf('answered\n');
catch
  fprintf('refused\n');
end
% full data with a sparse count or dimension stays full; char kept; hist's arguments
show([issparse(repelem([1 2 3], sparse([1 0 2]))) issparse(fftshift([1 2 3 4], sparse(2))) issparse(sortrows([3 0; 1 2], sparse(1)))]);
[i, j, v] = find('ab'); show(v); show(nchoosek('a', 1));
refused(@() numel(hist([1 2 3 4], -2)));
refused(@() numel(hist([1 2 3 4], [3 2 1])));
show(hist([1 2 2 5 NaN Inf], [1 2 3]));
% hist: 0-by-n is a matrix of n columns; ranges past realmax; what the page refuses
show(hist(zeros(0, 3), [1 2 3 4])); show(hist(zeros(0, 1), [1 2])); show(hist([], [1 2]));
[n, c] = hist([-1e308 -1e308; 1e308 1e308], 2); show(n); show(c == [-5e307 5e307]);
[n, c] = hist([-1.5e308 1.5e308], 1); show(n); show(c);
show(hist([1e308 1.5e308], [1e308 1.5e308]));
refused(@() numel(hist(ones(2, 2, 2))));
refused(@() numel(hist([0 1], [-Inf 0 Inf])));
refused(@() numel(hist([0 1], [1 3; 2 4])));
try
  hist(ones(2, 2, 2));
catch e
  show(strcmp(e.identifier, 'MATLAB:UndefinedFunction'));
end
% one logical or complex value is a set of one choice, one number a count
show(nchoosek(false, 1)); show(nchoosek(true, 1)); show(nchoosek(true, 0)); show(nchoosek(1+2i, 1)); show(nchoosek(single(1+2i), 1));
show(nchoosek(5, 1)); show(nchoosek(int8(5), 2));
refused(@() nchoosek([1 2; 3 4], 1)); refused(@() nchoosek([1 2 3], -1));
% bandwidth and isbanded check their arguments for every class
refused(@() bandwidth('ab', 'upper')); refused(@() isbanded('ab', 0, 1)); refused(@() istril('ab'));
refused(@() bandwidth(int8([0 1; 0 0]), 'sideways')); refused(@() bandwidth([0 1; 0 0], 'sideways'));
refused(@() isbanded(int8(eye(2)), 0, [0 1])); refused(@() isbanded(eye(2), 0, [0 1]));
refused(@() isbanded(eye(2), -1, 0)); refused(@() isbanded(sparse(eye(2)), 0, 0.5));
show([isbanded(int8([1 2; 0 1]), 0, 1) isbanded([1 2; 0 1], 0, 0) isbanded(sparse([1 2; 0 1]), int8(0), 1)]);
show([bandwidth(int8([0 1; 0 0]), 'upper') bandwidth(single([0 0; 1 0]), 'Lower') bandwidth(true(3))]);
function refused(f)
  try
    f(); fprintf('answered\n');
  catch
    fprintf('refused\n');
  end
end
