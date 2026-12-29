% An energy bill from meters that count in kWh, MJ and Btu.
u = symunit;
newUnit('dollar', 1);
electricity = 412*u.kWh;
heat  = 3.6e9*u.J + 250*u.MJ;
gas   = 21*1e5*u.Btu_IT;           % 21 therms of 100 000 Btu

use = [electricity; heat; gas];
kWh = unitConvert(use, u.kWh)
price = [0.31; 0.12; 0.09]*u.dollar/u.kWh;
cost = simplify(kWh.*price)
total = double(separateUnits(sum(cost)));
fprintf('total %.2f\n', total);

mean_power = unitConvert(simplify(sum(use))/(30*u.d), u.W);
fprintf('mean power %.1f W\n', double(separateUnits(mean_power)));
unitConvert(1*u.kWh, u.J)
[E, unit] = separateUnits(unitConvert(electricity, 'SI', 'derived'))
removeUnit(u.dollar)
