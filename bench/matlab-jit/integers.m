names = {'append','primes','intsum','satur','hash','blur8','fillnew','bits'};
r = {@() app(100000), @() pr(4000), @() isum(20000), @() satr(5000), @() hash(5000), @() blur(40), @() filln(20000), @() bitc(4000)};
for i=1:numel(r)
  f = r{i}; tic; v = f(); t0 = toc; tic; v2 = f(); t = toc;
  fprintf('%s %.17g %.17g %.5f %.5f %s\n', names{i}, sum(double(v(:))), sum(double(v2(:))), t0, t, class(v));
end
function x = app(n) %#jit
x = []; for k=1:n, x(end+1) = k*0.5; end
end
function p = pr(m) %#jit
p = []; n = 0;
for k=2:m, o = true; for j=1:n, q = p(j); if q*q > k, break; end, if mod(k,q)==0, o = false; break; end, end
if o, n = n+1; p(n) = k; end, end
end
function s = isum(n) %#jit
s = int32(0); for k=1:n, s = s + int32(mod(k,7)); end
end
function s = satr(n) %#jit
s = int16(1); for k=1:n, s = s * 3 - 7; if s > 30000, s = int16(1); end, end
end
function h = hash(n) %#jit
h = uint32(5381); for k=1:n, h = bitxor(bitshift(h,-3), uint32(k)); end
end
function B = blur(n) %#jit
A = zeros(n,n,'uint8'); B = A; for i=1:n, for j=1:n, A(i,j) = mod(i*j,256); end, end
for i=2:n-1, for j=2:n-1, B(i,j) = (double(A(i-1,j)) + double(A(i+1,j)) + double(A(i,j-1)) + double(A(i,j+1)))/4; end, end
end
function y = filln(n) %#jit
for k=1:n, y(k) = k^2; end
end
function c = bitc(n) %#jit
c = 0; for k=1:n, x = k; while x > 0, c = c + bitand(x,1); x = floor(x/2); end, end
end
