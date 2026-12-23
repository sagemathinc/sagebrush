names = {'sieve','collatz','mandel','matmul','lu','floyd','lcs','heat','bubble','nbody','fib','simpson'};
r = {@() sieve(200000), @() coll(3000), @() mandel(60), @() mm(60), @() lufac(80), @() floyd(50), @() lcs(300), @() heat(200,200), @() bubble(400), @() nbody(3000), @() fibs(3000), @() simp(200000)};
for i=1:numel(r)
  f = r{i}; tic; v = f(); t0 = toc; tic; v2 = f(); t = toc;
  fprintf('%s %.17g %.17g %.5f %.5f\n', names{i}, sum(v(:)), sum(v2(:)), t0, t);
end
function c = sieve(n)
%#jit
p = ones(1,n); p(1) = 0;
for i = 2:floor(sqrt(n))
  if p(i), for j = i*i:i:n, p(j) = 0; end, end
end
c = 0;
for i = 1:n, if p(i) == 1, c = c + 1; end, end
end
function m = coll(N) %#jit
m = 0;
for k=1:N
 n = k; c = 0;
 while n ~= 1
  if mod(n,2) == 0, n = n/2; else, n = 3*n+1; end
  c = c + 1;
 end
 m = max(m,c);
end
end
function M = mandel(n) %#jit
M = zeros(n);
for i=1:n, for j=1:n
 a = -2 + 3*(j-1)/(n-1); b = -1.5 + 3*(i-1)/(n-1); x = 0; y = 0; k = 0;
 while k < 100 && x*x + y*y <= 4
  t = x*x - y*y + a; y = 2*x*y + b; x = t; k = k + 1;
 end
 M(i,j) = k;
end, end
end
function C = mm(n) %#jit
A = zeros(n); B = zeros(n); C = zeros(n);
for i=1:n, for j=1:n, A(i,j) = i+j; B(i,j) = i-j; end, end
for i=1:n, for j=1:n
 s = 0; for k=1:n, s = s + A(i,k)*B(k,j); end
 C(i,j) = s;
end, end
end
function A = lufac(n) %#jit
A = zeros(n);
for i=1:n, for j=1:n, A(i,j) = 1/(i+j-1); end, A(i,i) = A(i,i) + 3; end
for k=1:n-1
 for i=k+1:n
  A(i,k) = A(i,k)/A(k,k);
  for j=k+1:n, A(i,j) = A(i,j) - A(i,k)*A(k,j); end
 end
end
end
function D = floyd(n) %#jit
D = zeros(n);
for i=1:n, for j=1:n, D(i,j) = mod(i*j*7,13)+1; end, end
for k=1:n, for i=1:n, for j=1:n
 if D(i,k)+D(k,j) < D(i,j), D(i,j) = D(i,k)+D(k,j); end
end, end, end
end
function r = lcs(n) %#jit
a = zeros(1,n); b = zeros(1,n);
for i=1:n, a(i) = mod(i*i,7); b(i) = mod(i*3,5); end
L = zeros(n+1);
for i=1:n, for j=1:n
 if a(i)==b(j), L(i+1,j+1) = L(i,j)+1; else L(i+1,j+1) = max(L(i,j+1),L(i+1,j)); end
end, end
r = L(end,end);
end
function u = heat(n,s) %#jit
u = zeros(1,n); u(n/2) = 1; 
for t=1:s
 v = u;
 for i=2:n-1, v(i) = u(i) + 0.25*(u(i-1)-2*u(i)+u(i+1)); end
 u = v;
end
end
function a = bubble(n) %#jit
a = zeros(n,1); for i=1:n, a(i) = mod(i*7919,1009); end
for i=1:n-1, for j=1:n-i
 if a(j) > a(j+1), t = a(j); a(j) = a(j+1); a(j+1) = t; end
end, end
end
function e = nbody(s) %#jit
x = [0 1 3]; v = [0 0.5 -0.2]; m = [5 1 1];
for t=1:s
 for i=1:3, f = 0;
  for j=1:3, if i~=j, d = x(j)-x(i); f = f + m(j)*d/(abs(d)^3+0.1); end, end
  v(i) = v(i) + 0.001*f;
 end
 for i=1:3, x(i) = x(i) + 0.001*v(i); end
end
e = 0; for i=1:3, e = e + 0.5*m(i)*v(i)^2; end
end
function s = fibs(n) %#jit
s = 0; for k=1:n, s = s + fibm(k); end
end
function b = fibm(n) %#jit
a = 0; b = 1; for i=2:mod(n,30), t = a+b; a = b; b = t; end
end
function s = simp(n) %#jit
h = pi/n; s = g(0)+g(pi);
for i=1:n-1, if mod(i,2)==1, s = s + 4*g(i*h); else, s = s + 2*g(i*h); end, end
s = s*h/3;
end
function y = g(x) %#jit
y = sin(x)*exp(-x/2);
end
