% The examples of MathWorks' pages of the functions of units, in the order of the pages; the output beside this file is
% what the pages show, in Sagebrush's layout.  Where a page's number is not right, or rests on older constants, it is said here.
% symunit
u = symunit;
d = 5*u.km; t = 2*u.hr;
s = d/t
[sNum,sUnits] = separateUnits(s)
sNum = double(sNum)
F = (2*u.kg)*(5*u.m/u.s^2)
F = unitConvert(F,u.N)
len = 5*u.cm; len = unitConvert(len,u.in)
len = unitConvert(len,'SI')
expr = 300*u.cm + 40*u.inch + 2*u.m
expr = simplify(expr)
expr = unitConvert(expr,u.ft)
T = 23*u.Celsius;
diffK = unitConvert(T,u.K)
absK = unitConvert(T,u.K,Temperature="absolute")
tF = unitConvert({0,u.Celsius},u.Fahrenheit,'Temperature','Absolute')
lengthVpa = vpa(unitConvert(5*u.cm,u.in))
v = unitConvert(5*u.km/u.hr,[u.cm u.min])
% unitConvert, baseUnits, unitSystems, newUnitSystem, separateUnits, findUnits, isUnit, unitConversionFactor, str2symunit, symunit2str, newUnit, removeUnit
syms x y
meas = [5*u.km/u.hr + x*u.cm/u.min; y*u.lb; 5*u.ft];
c = arrayfun(@(vals,units) unitConvert(vals,units),meas,[u.m/u.s; u.g; u.in])
a = unitConvert(5*u.m,"SI","constants")
b = unitConvert(10*u.N,"CGS","derived")
b = unitConvert(10*u.N,"CGS")
b = unitConvert(10*u.g/u.mm^2,u.kg/u.m/u.cm)
SIUnits = baseUnits('SI')
unitSystems
newUnitSystem('SI_km_hr',subs(SIUnits,[u.m u.s],[u.km u.hr]))
rewrite(5*u.m/u.s,'SI_km_hr')
unitSystems
removeUnitSystem('SI_km_hr'); unitSystems
newUnitSystem('myUnitSystem',[u.g u.hr u.m u.A u.cd u.mol u.Celsius],[u.kW u.N u.V])
rewrite(2000*u.W,'myUnitSystem')
rewrite(2000*u.W,'myUnitSystem','Derived')
mySystem = newUnitSystem('mySystem',baseUnits('SI'),[u.kWh])
rewrite(50000*u.J,mySystem,'Derived')
removeUnitSystem(mySystem)
d = derivedUnits('SI')
subs(d,[u.N u.Pa],[u.kN u.mbar])
syms t
speed = 10*t*u.m/u.s;
[Data,Units] = separateUnits(speed)
Data = separateUnits(speed)
[Data,Units] = separateUnits(2*u.m + 30*u.cm + 12*u.in)
try, [Data,Units] = separateUnits(2*u.m + 3*u.s), catch e, disp(e.message), end
Units = findUnits(2*u.m + 3*u.s)
syms tau
expr = 2*u.V + 6*u.V*exp(-(t*u.s-0.01*u.s)/(tau*u.s))
[Data,Units] = separateUnits(expr)
array = [2*u.m + 3*u.K, 1*u.N == 1*u.kg/(u.m*u.s^2)];
findUnits(array)
isUnit(3*u.m)
isUnit([u.m u.mW x*u.Hz])
isUnit(sym(1))
inch2cm = unitConversionFactor(u.inch,u.cm)
unitConversionFactor(1*u.N, 1*u.kg*u.m/u.s^2)
3*double(unitConversionFactor("inch","cm"))
unitConversionFactor(u.W, u.J, 'Force', true)
try, unitConversionFactor(u.W, u.J), catch e, disp(e.message), end
unit = str2symunit('km/hour')
speed = 50*unit
unit = str2symunit('km/h-s','Aerospace')
unit = str2symunit('molecule/s','SimBiology')
unit = str2symunit('gee/km','Simscape')
unit = str2symunit('rad/second','Simulink')
unitStr = symunit2str(u.km)
unit = symunit2str(u.km/(u.hour*u.s),'Aerospace')
unit = symunit2str(u.molecule/u.s,'SimBiology')
unit = symunit2str(u.gn/u.km,'Simscape')
unit = symunit2str(u.rad/u.s,'Simulink')
c = unitConvert(u.c_0,'SI')
c = newUnit('speedOfLightApprox',3e8*u.m/u.s)
syms mass
m = mass*u.kg;
E = m*c^2
E = rewrite(E,u.m/u.s)
E = rewrite(E,u.Joule)
warp3 = newUnit('warp3',3*u.c_0)
speed = rewrite(1e10*u.m/u.s,u.warp3)
removeUnit(u.warp3)
try, u.warp3, catch e, disp(e.message), end
try, rewrite(1e10*u.m/u.s,warp3), catch e, disp(e.message), end
n_photon = newUnit("n_photon",1);
b = simplify(2*u.n_photon*u.Hz*u.s)
b = unitConvert(b,1)
% unitInfo, checkUnits, the tutorial of units, Units in Physics Calculations, Unit Conversions and Unit Systems
clear
u = symunit;
unitInfo(u.Wb)
unitInfo('MagneticFlux')
unitInfo(u.m/u.s^2)
dimC = unitInfo(u.C)
unitsEC = unitInfo(dimC)
unitInfo(unitsEC(3))
electronCharge = unitsEC(3);
numElectrons = simplify(u.C/electronCharge)
numElectrons = double(numElectrons)
syms A B
eq = A*u.m/u.s == B*u.kg/u.s;
checkUnits(eq,'Compatible')
checkUnits(subs(eq,u.kg,u.m),'Compatible')
e1 = u.N + u.kg*u.m/u.s^2;
e2 = u.N + u.kg*u.cm/u.s^2;
[checkUnits(e1,'Consistent') checkUnits(e2,'Consistent') checkUnits(e2,'Compatible')]
syms x y z
a = x*u.m == y*u.m^2/(z*u.m);
b = x*u.m + y*u.s == z*u.m;
compatible = checkUnits([a b],'Compatible')
syms theta ts
v = 10*u.m/u.s;  t = ts*u.s; g = 9.81*u.cm/u.s^2;
S = checkUnits([v*cos(theta)*t v*sin(theta)*t - g*t^2/2])
g = 9.81*u.m/u.s^2;
S = checkUnits([v*cos(theta)*t v*sin(theta)*t - g*t^2/2])
clear
syms v v0 a s
u = symunit;
eqn = (v*u.m/u.s)^2 == (v0*u.m/u.s)^2 + 2*a*u.m/u.s*s*u.km
findUnits(eqn)
checkUnits(eqn,'Compatible')
eqn = (v*u.m/u.s)^2 == (v0*u.m/u.s)^2 + 2*a*u.m/u.s^2*s*u.km;
checkUnits(eqn,'Compatible')
checkUnits(eqn,'Consistent')
eqn = unitConvert(eqn,'SI')
checkUnits(eqn)
eqn = separateUnits(eqn)
v = solve(eqn,v)
v = v(2);
vSol = subs(v,[v0 a s],[5 2.5 10]);
vSol = double(vSol)
syms drag_units_SI
drag_units_SI = simplify(solve(drag_units_SI * (u.m / u.s)^2 == u.N))
syms t g m c_d
velocity = -(g*m/c_d)^(1/2)*tanh(t*(g*c_d/m)^(1/2));
vel_SI = subs(velocity,[g,m,c_d],[9.81*u.m/u.s^2, 70*u.kg, 40*drag_units_SI])
vel_SI = simplify(vel_SI)
digits(3)
vel_SI = vpa(vel_SI)
vel_Imperial = rewrite(vel_SI,u.ft)
syms T
vel_SI = subs(vel_SI, t, T*u.s)
vel_Imperial = rewrite(vel_SI, u.ft)
[data_SI, units_SI] = separateUnits(vel_SI)
['Velocity in ' symunit2str(units_SI)]
digits(32)
F = 5*u.kg*2*u.m/u.s^2;
F = unitConvert(F,u.N); E = F*3*u.m
E = unitConvert(E,u.J)
E = unitConvert(E,u.kWh)
F = unitConvert(F,'SI','Derived')
F = unitConvert(F,'US')
F = unitConvert(F,'US','Derived')
F = unitConvert(F,'CGS','Derived')
% (the page prints 313632000/15499969, a thousandth of it: 5 acres are 20234 m^2)
area = unitConvert(5*u.ac_US,'SI')
loadCell = [3*u.kg 50*u.mm 15*u.mm 10*u.mm -10*u.Celsius 40*u.Celsius];
loadCell = unitConvert(loadCell,'US','Derived','Temperature','absolute')
loadCell = unitConvert(loadCell,u.inch)
double(separateUnits(loadCell))
loadCell = vpa(loadCell)
phSys = newUnitSystem('photonics',subs(baseUnits('SI'),[u.m u.s],[u.nm u.ns]),subs(derivedUnits('SI'),u.J,u.eV))
E = unitConvert(u.h_c*u.GHz,phSys,'Derived')
double(separateUnits(E))
newUnit("t_au",u.h_bar/u.E_h);
baseCustom = [u.m_e u.e u.a_0 u.t_au]
newUnit("p_au",u.e*u.a_0);
newUnit("m_au",u.e*u.h_bar/(2*u.me));
newUnit("V_au",u.E_h/u.e);
derivedCustom = [u.h_bar u.E_h u.p_au u.m_au u.V_au]
newUnitSystem("atomicUnits",baseCustom,derivedCustom)
% (the page's numbers rest on CODATA 2018, these on CODATA 2022: they agree to 9 digits)
proton = [1.672621925e-27*u.kg; 1.602176634e-19*u.C; 5.4e-24*u.e*u.cm; 1.410606795e-26*u.m^2*u.A; 0.5*u.h_bar];
proton1 = unitConvert(proton,"atomicUnits","base")
proton2 = unitConvert(proton,"atomicUnits","derived")
removeUnitSystem("atomicUnits")
removeUnit([u.t_au u.p_au u.m_au u.V_au])
length=unitConvert(50*u.in,u.cm)
