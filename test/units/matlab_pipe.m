% The pressure drop of water in a pipe, by Darcy and Weisbach, and the pump it needs.
u = symunit;
D   = 52.5*u.mm;                   % inner diameter
L   = 120*u.ft;                    % length
Q   = 45*u.gpm;                    % flow
rho = 998.2*u.kg/u.m^3;            % density
mu  = 1.002*u.cP;                  % viscosity (centipoise)
epsilon = 0.045*u.mm;              % roughness

A  = sym(pi)*D^2/4;
v  = unitConvert(Q/A, u.m/u.s);
Re = unitConvert(rho*v*D/mu, 1);
assert(isempty(findUnits(Re)))
fprintf('velocity  %.4f m/s\n', double(separateUnits(v)));
fprintf('Reynolds  %.0f\n', double(Re));

rel = double(simplify(epsilon/D));
f = 0.25/log10(rel/3.7 + 5.74/double(Re)^0.9)^2;     % Swamee and Jain
fprintf('friction  %.5f\n', f);

dp = f*(L/D)*rho*v^2/2;
disp(checkUnits(dp + 1*u.Pa, 'Compatible'))
[x, unit] = separateUnits(unitConvert(dp, u.kPa));
fprintf('drop      %.4f %s\n', double(x), symunit2str(unit));
fprintf('drop      %.4f psi\n', double(separateUnits(unitConvert(dp, u.psi))));
P = unitConvert(dp*Q/0.65, u.W);
fprintf('pump      %.2f W\n', double(separateUnits(P)));

% which diameter loses 10 kPa at the same friction?
syms d positive
s = solve(10*u.kPa == f*(L/(d*u.mm))*rho*(4*Q/(sym(pi)*(d*u.mm)^2))^2/2, d);
fprintf('diameter  %.2f mm\n', max(real(double(s))));
