% How sparse matrices display, under format short, long and compact, and
% what statements with them show (assignments, several outputs, loops).
% (The expected lines that depend on S were worked out apart from Sagebrush, MATLAB
% and Octave: with NumPy, mpmath and exact fractions.)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4);
format loose; format short
S = sparse([2 4 1 3 2],[2 1 2 4 3],[3 2 1 6 3],4,4)
p = sparse(2,2,pi)
Z = sparse(2,3)
Z = sparse(0,0)
Z = sparse(zeros(0,3))
B = sparse([1 80 400],[1 80 400],[125 118 152],400,400)
B = sparse([1 12345],[1 7],[1 2],12345,7)
D = sparse([1 2 3],[1 2 3],[-2 1.5 0.25])
D = sparse([1 2 3],[1 2 3],[1e-5 3 7])
D = sparse([1 2],[1 2],[1e10 1])
D = sparse([1 2 3 4],[1 2 3 4],[1 NaN Inf -Inf])
D = sparse([1 2],[1 2],[123456 0.5])
D = sparse([1 2],[1 2],[-1e-3 -1e3])
C = sparse([1 2 4],[1 3 4],[1+2i, -3, 2i],4,4)
L = sparse([true false; false true])
L = S > 2
x = sparse(1,1,5)
x = S(2,2)
x = S(1,1)
c = sparse([1 2 3],1,[10 200 3000])
r = sparse(1,[2 5],[7 8],1,6)
T = speye(3)
T = -speye(2)
S'
S(:,2)
K = sparse([1 1 2],[1 1 2],[2 3 4])
E = sparse([1 2],[1 2],[1 -1]) + sparse([1 2],[1 2],[-1 1])
G = sparse(magic(4))
format loose; format long
S = sparse([2 4 1 3 2],[2 1 2 4 3],[3 2 1 6 3],4,4)
p = sparse(2,2,pi)
Z = sparse(2,3)
B = sparse([1 80 400],[1 80 400],[125 118 152],400,400)
D = sparse([1 2 3],[1 2 3],[-2 1.5 0.25])
D = sparse([1 2 3],[1 2 3],[1e-5 3 7])
D = sparse([1 2],[1 2],[1e10 1])
D = sparse([1 2],[1 2],[123456 0.5])
C = sparse([1 2 4],[1 3 4],[1+2i, -3, 2i],4,4)
L = sparse([true false; false true])
x = S(2,2)
format short; format compact
S = sparse([2 4 1 3 2],[2 1 2 4 3],[3 2 1 6 3],4,4)
p = sparse(2,2,pi)
Z = sparse(2,3)
B = sparse([1 80 400],[1 80 400],[125 118 152],400,400)
D = sparse([1 2 3],[1 2 3],[-2 1.5 0.25])
D = sparse([1 2 3],[1 2 3],[1e-5 3 7])
D = sparse([1 2],[1 2],[1e10 1])
D = sparse([1 2],[1 2],[123456 0.5])
C = sparse([1 2 4],[1 3 4],[1+2i, -3, 2i],4,4)
L = sparse([true false; false true])
x = S(2,2)
format short; format loose
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[i, j] = find(S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[i, j, s] = find(S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[i, j, s] = find(C)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[i, j, s] = find(L)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[m, k] = max(S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[m, k] = min(S, [], 2)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[q, w] = size(S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[L2, U2, P2] = lu(sparse([1 2; 3 4]))
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[R2, p2] = chol(sparse([4 1; 1 3]))
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
[B2, d2] = spdiags(S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(1,1) = 7
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(5,5) = 1
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(2,2) = 0
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(:,1) = []
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(2,:) = 0
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(:,3) = [9; 9; 9; 9]
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(1,:) = 1:4
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(:) = 1:16
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(1,2) = 1+1i
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(1) = true
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = L; T(1,1) = 5
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = L; T(1,1) = true
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = F; T(1,1) = S(2,2)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = F; T(:,1) = S(:,1)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = zeros(2); T(1,1) = sparse(3)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = sparse(2,2); T(1,1) = int8(4)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = sparse(2,2); T(1,1) = single(4)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(S>2) = 0
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = S; T(L) = -1
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = sparse(3,3); T(2,:) = [1 2 3]
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
T = []; T(3,3) = sparse(1)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
x = S(2,2) + 1
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
x = full(S(2,2))
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
x = S(2,2) * [1 2]
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
x = [1 2] * S(1:2,1:2)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
S2 = S; S2(4,4) = 0; nnz(S2)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
for k = sparse([1 0 2]), disp(k), end
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
if sparse(1), disp('yes'), end
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
if sparse([1 0]), disp('yes'), else, disp('no'), end
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
while sparse(0), end, disp('done')
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
x = sparse(3); y = x:5
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
x = 1:sparse(3)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
z = zeros(2, 'like', S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
z = ones(2, 'like', S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
z = eye(2, 'like', S)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
q = sparse(2,2) / 0
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
q = 0 ./ sparse(2,2)
S = sparse([2 4 1 3 2], [2 1 2 4 3], [3 2 1 6 3], 4, 4); F = full(S); F(1, 1) = 1; L = S > 2; C = sparse([1 2 4], [1 3 4], [1+2i, -3, 2i], 4, 4); b = [1; 2; 3; 4]; v = sparse([0 3 0 -1]);
q = sparse([1 0]) ./ sparse([0 0])
