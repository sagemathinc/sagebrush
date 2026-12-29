% A dose per body weight, for a drug in solution, for several patients.
u = symunit;
dose   = 15*u.mg/u.kg;             % per dose
conc   = 125*u.mg/(5*u.ml);        % a suspension, 125 mg in 5 ml
limit  = 1*u.g;                    % the most in one dose
weight = [22*u.lb 9*u.kg 176*u.lb];

for w = weight
    m = unitConvert(dose*w, u.mg);
    n = double(separateUnits(m));
    most = double(separateUnits(unitConvert(limit, u.mg)));
    n = min(n, most);
    V = unitConvert(n*u.mg/conc, u.ml);
    fprintf('%-16s %8.2f mg %7.2f ml\n', char(w), n, double(separateUnits(V)));
end

% an infusion: 5 micrograms per kilogram and minute, from 400 mg in 250 ml
rate = 5*u.ug/(u.kg*u.min)*80*u.kg/(400*u.mg/(250*u.ml));
rate = unitConvert(rate, u.ml/u.h)

% a weight forgotten: the units show it
wrong = unitConvert(dose/conc, u.ml)
disp(checkUnits(wrong == 1*u.ml, 'Compatible'))
try
    separateUnits(wrong + 1*u.ml)
catch e
    disp(e.message)
end
