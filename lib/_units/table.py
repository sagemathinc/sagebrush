"""The units of measurement of Sage, MATLAB, R and Python modes: one table (design/units.md).

A section's heading names a quantity and its dimension; every unit under it has that dimension.  A row is

    name | symbols | other names | p | definition | source

p: the unit takes the SI prefixes.  A definition is exact, written in units of this table ("@ 273.15" adds the scale's
zero, in the unit itself); a number nobody defines exactly is one of the constants (@m_u), a decimal with its standard
uncertainty in the last digits, or (~) where the source states none.  Sources: SOURCES, at the end.
"""

DIMENSIONS = """
L length meter
M mass kilogram
T time second
I current ampere
K temperature kelvin
N amount_of_substance mole
J luminous_intensity candela
A angle radian
S solid_angle steradian
D information bit
E count item
W turns turn_of_wire
C currency euro
"""

# (the exponents of ten: SI Brochure, 9th edition, Table 7; deka is the spelling of the United States, SP 811)
PREFIXES = """
quetta Q 30
ronna R 27
yotta Y 24
zetta Z 21
exa E 18
peta P 15
tera T 12
giga G 9
mega M 6
kilo k 3
hecto h 2
deca da 1
deka da 1
deci d -1
centi c -2
milli m -3
micro µ -6
micro μ -6
micro u -6
nano n -9
pico p -12
femto f -15
atto a -18
zepto z -21
yocto y -24
ronto r -27
quecto q -30
"""

# name, value in coherent SI units, source
CONSTANTS = """
m_u 1.66053906892(52)e-27 CODATA22
m_e 9.1093837139(28)e-31 CODATA22
m_p 1.67262192595(52)e-27 CODATA22
R_inf 10973731.568157(12) CODATA22
G 6.67430(15)e-11 CODATA22
mu_0 1.25663706127(20)e-6 CODATA22
a_0 5.29177210544(82)e-11 CODATA22
mu_B 9.2740100657(29)e-24 CODATA22
mu_N 5.0507837393(16)e-27 CODATA22
gamma_e 1.76085962784(55)e11 CODATA22
gamma_p 2.6752218708(11)e8 CODATA22
xu_Cu 1.00207697(28)e-13 CODATA22
xu_Mo 1.00209952(53)e-13 CODATA22
btu_mean 1055.87(~) B8
btu_39 1059.67(~) B8
btu_59 1054.80(~) B8
btu_60 1054.68(~) B8
cal_mean 4.19002(~) B8
cal_15 4.18580(~) B8
cal_20 4.18190(~) B8
hp_boiler 9809.50(~) B8
hp_water 746.043(~) B8
perm_0 5.72135e-11(~) B8
perm_23 5.74525e-11(~) B8
water_4C 999.972(~) UD
water_60F 999.001(~) UD
mercury_60F 13556.8(~) UD
sidereal_year 365.256363004(~) IERS
tropical_year 365.242190402(~) IERS
lunar_month 29.530589(~) UD
sidereal_month 27.321661(~) UD
tropical_month 27.321582(~) UD
hefner 0.903(~) HK
libra 0.325971(~) SAGE
pondus 0.325969(~) SAGE
shekel 0.0141(~) SAGE
drachma 0.00429234(~) SAGE
"""

UNITS = """
# length: L
meter | m | metre | p | base | SI2
angstrom | Å Å | ångström | | 1e-10 m | SI8
micron | | | | 1e-6 m | B8
fermi | | | | 1e-15 m | B8
astronomical_unit | au | | | 149597870700 m | SI8 IAU12B2
light_year | ly | | | 365.25 day speed_of_light | B8n18
parsec | pc | | p | 648000/pi au | IAU15B2
nautical_mile | nmi | | | 1852 m | SI8
nautical_mile_uk | | | | 6080 foot | SP447
inch | in | | | 0.0254 m | C4
foot | ft | feet | | 12 inch | C2
yard | yd | | | 3 foot | C2
mile | mi | statute_mile | | 5280 foot | C2
mil | | | | 1/1000 inch | C4
hand | | | | 4 inch | C5
span | | | | 9 inch | HM
fathom | | | | 6 foot | C2
rod | rd | pole perch | | 33/2 foot | C2
chain | ch | | | 66 foot | C2
link | li | | | 66/100 foot | C2
furlong | fur | | | 660 foot | C2
league | | | | 3 mile | C2
cable_us | | | | 720 foot | C2
cable_international | | | | 1/10 nautical_mile | SAGE
survey_foot | | | | 1200/3937 m | C4
survey_yard | | | | 3 survey_foot | C4
survey_mile | | | | 5280 survey_foot | C4
survey_rod | | | | 33/2 survey_foot | C4
survey_chain | | | | 66 survey_foot | C4
survey_link | | | | 66/100 survey_foot | C4
survey_furlong | | | | 660 survey_foot | C4
survey_fathom | | | | 6 survey_foot | C4
arpent | | | | 191.835 foot | UD
barleycorn | | | | 1/3 inch | UD
line | | | | 1/12 inch | HM
point_computer | | | | 1/72 inch | B8
pica_computer | | | | 1/6 inch | B8
point_printer | | | | 0.013837 inch | C5
pica_printer | | | | 12 point_printer | B8
foot_french | | | | 144/443.296 m | FR1799
didot | | | | 1/864 foot_french | SAGE FR1799
cicero | | | | 12 didot | HM
caliber | | | | 1/100 inch | SAGE
gauge | | | | 1/100 mil | HM
bolt | | | | 40 yard | SAGE
ell | | | | 45 inch | HM
cubit | | | | 18 inch | HM
rope | | | | 20 foot | SAGE
skein | | | | 360 foot | SAGE
stadion | | | | 622 foot | SAGE
stadium | | | | 606 foot | SAGE
bohr | | bohr_radius | | @a_0 m | CODATA22
x_unit_cu | | | | @xu_Cu m | CODATA22
x_unit_mo | | | | @xu_Mo m | CODATA22

# mass: M
kilogram | kg | | | base | SI2
gram | g | gramme | p | 1/1000 kg | SI2
tonne | t | metric_ton | p | 1000 kg | SI8
quintal | | | | 100 kg | HM
carat | ct | | | 200 mg | C5
dalton | Da u | atomic_mass_unit unified_atomic_mass_unit amu | p | @m_u kg | SI8 CODATA22
electron_mass | | | | @m_e kg | CODATA22
proton_mass | | | | @m_p kg | CODATA22
solar_mass | | | | 1.3271244e20/@G kg | IAU15B3 CODATA22
pound | lb | avoirdupois_pound | | 0.45359237 kg | C5
ounce | oz | avoirdupois_ounce | | 1/16 pound | C2
dram | dr | | | 1/16 ounce | C2
grain | gr | | | 1/7000 pound | C2
hundredweight_short | cwt | cental | | 100 pound | C2
hundredweight_long | | | | 112 pound | C2
ton_short | tn | | | 2000 pound | C2
ton_long | | | | 2240 pound | C2
stone | | | | 14 pound | C3
quarter_long | | | | 28 pound | C3
pennyweight | dwt | | | 24 grain | C2
ounce_troy | | ounce_apothecaries | | 480 grain | C2
pound_troy | | pound_apothecaries | | 5760 grain | C2
scruple | | | | 20 grain | C2
dram_apothecaries | | drachm | | 60 grain | C2
assay_ton | | | | 7/240 kg | C5n25
slug | | geepound | | 1 pound_force second^2/foot | B8
bag_cement | | | | 94 pound | UD
bale | | | | 500 pound | HM
wey | | | | 252 pound | SAGE
libra | | | | @libra kg | SAGE
pondus | | | | @pondus kg | SAGE
shekel | | | | @shekel kg | SAGE
drachma | | | | @drachma kg | SAGE
obol | | | | 1/6 drachma | HM
mina | | | | 100 drachma | HM
talent | | | | 6000 drachma | HM

# time: T
second | s | | p | base | SI2
minute | min | | | 60 s | SI8
hour | h | | | 3600 s | SI8
day | d | | | 86400 s | SI8
week | | | | 7 day | UD
fortnight | | | | 14 day | UD
shake | | | | 1e-8 s | B8
jiffy | | | | 1/100 s | UD
month_30 | | | | 30 day | CF
month_365 | | | | 1/12 year_365 | HM B8
month_1900 | | | | 1/12 year_1900 | UD
month_lunar | | | | @lunar_month day | UD
month_sidereal | | | | @sidereal_month day | UD
month_tropical | | | | @tropical_month day | UD
year_360 | | | | 360 day | CF
year_365 | | common_year | | 365 day | B8
year_366 | | leap_year | | 366 day | UD
year_julian | | | | 365.25 day | UD
year_gregorian | | | | 365.2425 day | UD
year_tropical | | | | @tropical_year day | IERS
year_1900 | | | | 31556925.9747 s | CGPM60
year_sidereal | | | | @sidereal_year day | IERS
decade | | | | 10 year_365 | SAGE
century | | | | 100 year_365 | SAGE
millennium | | | | 1000 year_365 | SAGE
eon | | | | 1e9 year_1900 | UD
sidereal_day | | | | 86400/1.002737909350795 s | IERS
sidereal_hour | | | | 1/24 sidereal_day | B8
sidereal_minute | | | | 1/60 sidereal_hour | B8
sidereal_second | | | | 1/60 sidereal_minute | B8
work_year | | | | 2056 hour | UD
work_month | | | | 1/12 work_year | UD

# current: I
ampere | A | amp | p | base | SI2
abampere | abA | | | 10 A | B8
biot | Bi | | | 10 A | B8
statampere | statA | | | 1 statcoulomb/s | B8

# temperature: K
kelvin | K | | p | base | SI2
degree_celsius | °C ℃ degC | celsius | p | 1 K @ 273.15 | SI4
degree_fahrenheit | °F ℉ degF | fahrenheit | | 5/9 K @ 459.67 | B8
degree_rankine | °R degR | rankine | | 5/9 K | B8
degree_reaumur | | reaumur | | 5/4 K @ 218.52 | HM

# amount of substance: N
mole | mol | | p | base | SI2
elementary_entity | | | | 1/6.02214076e23 mol | SI2

# luminous intensity: J
candela | cd | candle | p | base | SI2
hefnerkerze | | | | @hefner cd | HK

# angle: A
radian | rad | | p | base | SI4
degree | ° deg | arc_degree | | pi/180 rad | SI8
arc_minute | ' ′ arcmin | arcminute | | 1/60 degree | SI8
arc_second | " ″ arcsec | arcsecond | p | 1/60 arc_minute | SI8
gon | | grade grad | | pi/200 rad | B8
revolution | rev | turn cycle circle | | 2 pi rad | B8
right_angle | | quadrant | | pi/2 rad | HM
mil_angle | | | | 2 pi/6400 rad | B8

# solid angle: S
steradian | sr | | p | base | SI4

# information: D
bit | bit | | p | base | NISTB
byte | B | octet | p | 8 bit | NISTB
nibble | | | | 4 bit | HM

# count: E
item | | | | base | BASE

# turns: W
turn_of_wire | | | | base | BASE

# currency: C
euro | EUR | | | base | EU
cent_euro | | | | 1/100 euro | EU
austrian_schilling | ATS | | | 1/13.7603 euro | EU
belgian_franc | BEF | | | 1/40.3399 euro | EU
german_mark | DEM | | | 1/1.95583 euro | EU
spanish_peseta | ESP | | | 1/166.386 euro | EU
finnish_markka | FIM | | | 1/5.94573 euro | EU
french_franc | FRF | | | 1/6.55957 euro | EU
irish_pound | IEP | | | 1/0.787564 euro | EU
italian_lira | ITL | | | 1/1936.27 euro | EU
luxembourg_franc | LUF | | | 1/40.3399 euro | EU
dutch_guilder | NLG | | | 1/2.20371 euro | EU
portuguese_escudo | PTE | | | 1/200.482 euro | EU

# number: 1
percent | % | | | 1/100 | SP811
permille | ‰ | | | 1/1000 | PINT
parts_per_million | ppm | | | 1e-6 | SP811
parts_per_billion | ppb | | | 1e-9 | UD
parts_per_trillion | ppt | | | 1e-12 | UD
parts_per_quadrillion | ppq | | | 1e-15 | UD
dozen | | | | 12 | HM
bakers_dozen | | | | 13 | HM
gross | | | | 144 | HM

# area: L^2
are | a | | | 100 m^2 | SI8
hectare | ha | | | 10000 m^2 | SI8
barn | b | | p | 1e-28 m^2 | SI8
square_meter | | | | 1 m^2 | SI2
acre | ac | | | 43560 foot^2 | C2
survey_acre | | | | 43560 survey_foot^2 | C4
rood | | | | 1/4 acre | WMA
square_chain | | | | 1 chain^2 | C2
section | | | | 1 mile^2 | C5
township | | | | 36 mile^2 | C5
circular_mil | | | | pi/4 mil^2 | B8
circular_inch | | | | pi/4 inch^2 | HM
darcy | | | | 1e-7/101325 m^2 | B8n14

# volume: L^3
liter | L l | litre | p | 1/1000 m^3 | SI8
cubic_meter | | stere | | 1 m^3 | B8
cubic_centimeter | cc | | | 1e-6 m^3 | C1
gallon | gal | | | 231 inch^3 | C2
quart | qt | | | 1/4 gallon | C2
pint | pt | | | 1/8 gallon | C2
cup | | | | 1/16 gallon | C5
gill | gi | | | 1/32 gallon | C2
fluid_ounce | floz | | | 1/128 gallon | C2
fluid_dram | fldr | | | 1/8 fluid_ounce | C2
minim | | | | 1/60 fluid_dram | C2
tablespoon | tbsp | | | 1/2 fluid_ounce | C5
teaspoon | tsp | | | 1/3 tablespoon | C5
barrel | bbl | | | 42 gallon | B8
bushel | bu | | | 2150.42 inch^3 | C2
peck | pk | | | 1/4 bushel | C2
dry_gallon | | | | 1/8 bushel | C2
dry_quart | | | | 1/32 bushel | C2
dry_pint | | | | 1/64 bushel | C2
dry_barrel | | | | 7056 inch^3 | C5
imperial_gallon | | | | 4.54609 liter | B8
imperial_quart | | | | 1/4 imperial_gallon | C3
imperial_pint | | | | 1/8 imperial_gallon | C3
imperial_cup | | | | 1/16 imperial_gallon | UD
imperial_gill | | | | 1/32 imperial_gallon | C3
imperial_fluid_ounce | | | | 1/160 imperial_gallon | C3
imperial_fluid_drachm | | | | 1/8 imperial_fluid_ounce | C3
imperial_minim | | | | 1/60 imperial_fluid_drachm | C3
imperial_peck | | | | 2 imperial_gallon | C3
imperial_bushel | | | | 8 imperial_gallon | C3
imperial_pottle | | | | 1/2 imperial_gallon | HM
imperial_chaldron | | | | 36 imperial_bushel | WMA78
acre_foot | | | | 43560 foot^3 | C4
survey_acre_foot | | | | 43560 survey_foot^3 | B8
board_foot | | | | 144 inch^3 | HM
cord | | | | 128 foot^3 | C5
register_ton | | | | 100 foot^3 | B8
bag_bushels | | | | 3 bushel | HM
seam | | | | 8 bushel | HM
omer | | | | 9/20 peck | SAGE
ephah | | | | 10 omer | HM
bucket | | | | 4 gallon | SAGE
firkin_imperial | | | | 9 imperial_gallon | NOTT
firkin_us | | | | 1/4 barrel | UD
hogshead | | | | 63 gallon | NOTT
puncheon | | | | 84 gallon | NOTT
butt | | | | 126 gallon | NOTT
tun | | | | 252 gallon | NOTT
fifth | | | | 1/5 gallon | HM
jeroboam | | | | 4/5 gallon | SAGE
magnum | | | | 1/2 gallon | SAGE
wine_bottle | | | | 3/4 liter | HM
jigger | | | | 3/2 fluid_ounce | HM
shot | | | | 1 fluid_ounce | SAGE
pony | | | | 3/4 fluid_ounce | SAGE

# velocity: L T^-1
speed_of_light | | | | 299792458 m/s | SI1
knot | kn | | | 1 nautical_mile/hour | SI8
knot_uk | | | | 1 nautical_mile_uk/hour | SP447
kilometer_per_hour | | | | 1 km/hour | B8
mile_per_hour | mph | | | 1 mile/hour | B8
foot_per_second | fps | | | 1 foot/s | B8
foot_per_minute | fpm | | | 1 foot/minute | B8
kyne | | | | 1/100 m/s | KINE

# acceleration: L T^-2
standard_gravity | | gravity | | 9.80665 m/s^2 | B8
galileo | Gal | | p | 1/100 m/s^2 | SI8

# force: M L T^-2
newton | N | | p | 1 kg m/s^2 | SI4
dyne | dyn | | | 1e-5 N | B8
sthene | sn | | | 1000 N | FR1919
kilogram_force | kgf | kilopond | | 1 kg standard_gravity | B8
gram_force | gf | pond | | 1 g standard_gravity | B8
pound_force | lbf | | | 1 pound standard_gravity | B8n23
ounce_force | ozf | | | 1 ounce standard_gravity | B8
ton_force | | | | 2000 pound_force | B8
kip | | | | 1000 pound_force | B8
poundal | pdl | | | 1 pound foot/s^2 | B8

# pressure: M L^-1 T^-2
pascal | Pa | | p | 1 N/m^2 | SI4
bar | bar | | p | 100000 Pa | SI8
barye | Ba | | | 1/10 Pa | HM
pieze | pz | | | 1000 Pa | FR1919
atmosphere | atm | | | 101325 Pa | B8
technical_atmosphere | at | | | 1 kilogram_force/cm^2 | B8n8
torr | Torr | | p | 101325/760 Pa | B8
psi | | pounds_per_square_inch | | 1 pound_force/inch^2 | B8
psf | | | | 1 pound_force/foot^2 | B8
ksi | | | | 1 kip/inch^2 | B8
ksf | | | | 1 kip/foot^2 | B8
millimeter_mercury | mmHg | | | 1 mm mercury | B8n12
centimeter_mercury | cmHg | | | 1 cm mercury | B8n12
meter_mercury | | | | 1 m mercury | B8n12
inch_mercury | inHg | | | 1 inch mercury | B8n12
foot_mercury | ftHg | | | 1 foot mercury | B8n12
inch_mercury_60F | | | | 1 inch mercury_60F | UD
millimeter_water | mmH2O | | | 1 mm water | B8n12
centimeter_water | cmH2O | | | 1 cm water | B8n12
meter_water | | | | 1 m water | B8n12
inch_water | inH2O | | | 1 inch water | B8n12
foot_water | ftH2O | | | 1 foot water | B8n12
inch_water_39F | | | | 1 inch water_4C | UD
inch_water_60F | | | | 1 inch water_60F | UD

# weight of a unit of volume: M L^-2 T^-2
mercury | Hg | | | 13595.1 kg/m^3 standard_gravity | B8n12
mercury_60F | | | | @mercury_60F kg/m^3 standard_gravity | UD
water | H2O | | | 1000 kg/m^3 standard_gravity | B8n12
water_4C | | | | @water_4C kg/m^3 standard_gravity | UD
water_60F | | | | @water_60F kg/m^3 standard_gravity | UD

# energy: M L^2 T^-2
joule | J | | p | 1 N m | SI4
erg | | | | 1e-7 J | B8
electronvolt | eV | electron_volt | p | 1 elementary_charge volt | SI8
hartree | | | | 2 planck_constant speed_of_light @R_inf/m | CODATA22
rydberg | | | | 1 planck_constant speed_of_light @R_inf/m | CODATA22
newton_meter | | | | 1 N m | B8
watt_hour | Wh | | p | 3600 J | B8
watt_second | Ws | | | 1 J | B8
kilopond_meter | | | | 1 kilogram_force m | B8
calorie_it | | | | 4.1868 J | B8n10
calorie_th | | | | 4.184 J | B8n10
calorie_mean | | | | @cal_mean J | B8n10
calorie_15 | | | | @cal_15 J | B8n10
calorie_20 | | | | @cal_20 J | B8n10
kilocalorie_it | | | | 1000 calorie_it | B8n10
kilocalorie_th | | | | 1000 calorie_th | B8n10
kilocalorie_mean | | | | 1000 calorie_mean | B8n10
kilocalorie_15 | | | | 1000 calorie_15 | B8n10
kilocalorie_20 | | | | 1000 calorie_20 | B8n10
btu_it | | | | 2326 J/kg pound | B8n9
btu_th | | | | 1 calorie_th/g pound 5/9 | B8n9
btu_mean | | | | @btu_mean J | B8n9
btu_39 | | | | @btu_39 J | B8n9
btu_59 | | | | @btu_59 J | B8n9
btu_60 | | | | @btu_60 J | B8n9
quad | | | | 1e15 btu_it | B8n11
therm_ec | | | | 1.05506e8 J | B8n24
therm_btu | | | | 100000 btu_it | HM
therm_us | | | | 1.054804e8 J | B8n24
ton_tnt | | | | 4.184e9 J | B8n25

# specific energy, absorbed dose: L^2 T^-2
gray | Gy | | p | 1 J/kg | SI4
sievert | Sv | | p | 1 J/kg | SI4
rad_dose | | | | 1/100 Gy | B8
rem | | | | 1/100 Sv | B8
tnt | | | | 4.184e6 J/kg | UD

# power: M L^2 T^-3
watt | W | | p | 1 J/s | SI4
voltampere | VA | | p | 1 volt A | SI8
horsepower | hp | | | 550 foot pound_force/s | B8
horsepower_metric | | | | 75 kilogram_force m/s | B8
horsepower_electric | | | | 746 W | B8
horsepower_boiler | | | | @hp_boiler W | B8
horsepower_water | | | | @hp_water W | B8
horsepower_uk | | | | 550 foot pound_force/s | UM95
poncelet | | | | 100 kilogram_force m/s | FR1919
ton_refrigeration | | | | 12000 btu_it/hour | B8

# frequency: T^-1
hertz | Hz | | p | 1/s | SI4
becquerel | Bq | | p | 1/s | SI4
curie | Ci | | p | 3.7e10 Bq | B8
rutherford | Rd | | | 1e6 Bq | HM
cesium_frequency | | | | 9192631770 Hz | SI1

# frequency of rotation: A T^-1
revolution_per_minute | rpm | | | 1 revolution/minute | B8
revolution_per_second | rps | | | 1 revolution/s | B8

# wavenumber: L^-1
diopter | dpt | | | 1/m | HM
kayser | | | | 100/m | B8
rydberg_constant | | | | @R_inf/m | CODATA22

# charge: I T
coulomb | C | | p | 1 A s | SI4
ampere_hour | Ah | | p | 3600 C | B8
elementary_charge | | | | 1.602176634e-19 C | SI1
abcoulomb | abC | | | 10 C | B8
statcoulomb | statC Fr | franklin esu | | 1/2997924580 C | B8
faraday | | | | 1.602176634e-19 6.02214076e23 C | SI1

# exposure: I T M^-1
roentgen | R | rontgen | p | 2.58e-4 C/kg | B8

# electric potential: M L^2 T^-3 I^-1
volt | V | | p | 1 W/A | SI4
abvolt | abV | | | 1e-8 V | B8
statvolt | statV | | | 299.792458 V | B8

# resistance: M L^2 T^-3 I^-2
ohm | Ω Ω Ohm | | p | 1 V/A | SI4
abohm | abOhm | | | 1e-9 ohm | B8
statohm | statOhm | | | 1 statvolt/statampere | B8
von_klitzing | | | | 1 planck_constant/elementary_charge^2 | SI1

# conductance: M^-1 L^-2 T^3 I^2
siemens | S | mho | p | 1 A/V | SI4
abmho | abS | absiemens | | 1e9 S | B8
statmho | statS | statsiemens | | 1 statampere/statvolt | B8
conductance_quantum | | | | 2 elementary_charge^2/planck_constant | SI1

# capacitance: M^-1 L^-2 T^4 I^2
farad | F | | p | 1 C/V | SI4
abfarad | abF | | | 1e9 F | B8
statfarad | statF | | | 1 statcoulomb/statvolt | B8

# inductance: M L^2 T^-2 I^-2
henry | H | | p | 1 Wb/A | SI4
abhenry | abH | | | 1e-9 H | B8
stathenry | statH | | | 1 statvolt s/statampere | B8

# magnetic flux: M L^2 T^-2 I^-1
weber | Wb | | p | 1 V s | SI4
maxwell | Mx abWb | abweber | | 1e-8 Wb | B8
statweber | statWb | | | 1 statvolt s | ESU
unit_pole | | | | 4e-8 pi Wb | B8
flux_quantum | | | | 1/2 planck_constant/elementary_charge | SI1

# magnetic flux density: M T^-2 I^-1
tesla | T | | p | 1 Wb/m^2 | SI4
gauss | G abT | abtesla | p | 1e-4 T | B8
gamma_field | | | | 1e-9 T | B8
stattesla | statT | | | 1 statweber/cm^2 | ESU

# magnetic field strength: I L^-1
oersted | Oe | | p | 250/pi A/m | B8

# magnetomotive force: I W
ampere_turn | | | | 1 A turn_of_wire | HM
gilbert | Gb | | | 5/2/pi ampere_turn | B8

# magnetic moment: I L^2
bohr_magneton | | | | @mu_B A m^2 | CODATA22
nuclear_magneton | | | | @mu_N A m^2 | CODATA22

# gyromagnetic ratio: I T M^-1
gyromagnetic_electron | | | | @gamma_e/s/T | CODATA22
gyromagnetic_proton | | | | @gamma_p/s/T | CODATA22

# electric dipole moment: I T L
debye | | | p | 1e-18 statcoulomb cm | B8

# permeability: M L T^-2 I^-2
vacuum_permeability | | | | @mu_0 H/m | CODATA22

# luminous flux: J S
lumen | lm | | p | 1 cd sr | SI4

# luminous energy: J S T
talbot | | lumerg | | 1 lm s | HM

# luminous efficacy: J S T^3 M^-1 L^-2
luminous_efficacy | | | | 683 lm/W | SI1

# illuminance: J S L^-2
lux | lx | | p | 1 lm/m^2 | SI4
phot | ph | | | 10000 lx | B8
nox | nx | | | 1/1000 lx | HM
foot_candle | | footcandle | | 1 lm/foot^2 | B8

# luminance: J L^-2
nit | nt | | p | 1 cd/m^2 | HM
stilb | sb | | | 10000 cd/m^2 | B8
lambert | | | | 10000/pi cd/m^2 | B8n17
apostilb | asb | blondel | | 1/pi cd/m^2 | B8n17
foot_lambert | | footlambert | | 1/pi cd/foot^2 | B8

# dynamic viscosity: M L^-1 T^-1
poise | P | | p | 1/10 Pa s | B8
reyn | | | | 1 pound_force s/inch^2 | HM

# fluidity: M^-1 L T
rhe | | | | 10/(Pa s) | B8

# kinematic viscosity: L^2 T^-1
stokes | St | | p | 1e-4 m^2/s | B8
newt | | | | 1 inch^2/s | NEWT

# mass per length: M L^-1
tex | tex | | p | 1e-6 kg/m | B8
denier | den | | | 1/9000 g/m | B8

# angular momentum: M L^2 T^-1
planck_constant | | | | 6.62607015e-34 J s | SI1
planck_constant_reduced | | | | 1/2/pi planck_constant | SI1

# entropy: M L^2 T^-2 K^-1
boltzmann_constant | | | | 1.380649e-23 J/K | SI1

# molar entropy: M L^2 T^-2 K^-1 N^-1
gas_constant | | | | 1.380649e-23 6.02214076e23 J/K/mol | SI1

# gravitation: M^-1 L^3 T^-2
gravitational_constant | | | | @G m^3/kg/s^2 | CODATA22

# radiation: M T^-3 K^-4
stefan_boltzmann_constant | | | | 2/15 pi^5 boltzmann_constant^4/planck_constant^3/speed_of_light^2 | SI1

# energy per area: M T^-2
langley | | | | 1 calorie_th/cm^2 | B8

# thermal insulance: M^-1 T^3 K
clo | | | | 0.155 K m^2/W | B8

# permeance: L^-1 T
perm_0C | | | | @perm_0 kg/Pa/s/m^2 | B8
perm_23C | | | | @perm_23 kg/Pa/s/m^2 | B8

# catalytic activity: N T^-1
katal | kat | | p | 1 mol/s | SI4

# per amount of substance: N^-1
avogadro_constant | | | | 6.02214076e23/mol | SI1

# concentration: N L^-3
molar | | molarity | p | 1 mol/liter | HM

# amount per area: N L^-2
dobson | DU | | | 446.2e-6 mol/m^2 | UD

# data rate: D T^-1
bit_per_second | bps | baud | p | 1 bit/s | SAGE

# volume rate: L^3 T^-1
gallon_per_minute | gpm | | | 1 gallon/minute | B8
imperial_gallon_per_minute | | | | 1 imperial_gallon/minute | B8
liter_per_minute | lpm | | | 1 liter/minute | B8
sverdrup | | | | 1e6 m^3/s | UD

# fuel economy: L^-2
mile_per_gallon | mpg | | | 1 mile/gallon | B8

# fuel consumption: L^2
liter_per_100_kilometers | | | | 1 liter/km 1/100 | B8

# potential vorticity: L^2 T^-1 K M^-1
potential_vorticity_unit | PVU | | | 1e-6 m^2/s K/kg | UD
"""

SOURCES = {
    "SI1": "BIPM, The International System of Units, 9th edition (V4.01, 2026), Table 1 (the defining constants)",
    "SI2": "BIPM, The International System of Units, 9th edition, section 2.3.1 and Table 2",
    "SI4": "BIPM, The International System of Units, 9th edition, Table 4",
    "SI8": "BIPM, The International System of Units, 9th edition, Table 8",
    "B8": "NIST SP 811 (2008), appendix B.8 (n: with that footnote of appendix B)",
    "C": "NIST Handbook 44 (2027), appendix C, by section: C2, U.S. customary units; C3, British units; C4, tables of units; C5, tables of equivalents",
    "CODATA22": "CODATA recommended values of the fundamental physical constants, 2022",
    "IAU12B2": "IAU 2012 Resolution B2", "IAU15B2": "IAU 2015 Resolution B2, note 4", "IAU15B3": "IAU 2015 Resolution B3 (nominal solar mass parameter)",
    "IERS": "IERS Earth Orientation Centre, Useful constants (hpiers.obspm.fr), for the epoch J2000.0",
    "CGPM60": "11th CGPM (1960), Resolution 9: the tropical year for 1900 January 0 at 12 hours ephemeris time",
    "SP811": "NIST SP 811 (2008), sections 7.10.2 and 7.10.3", "NISTB": "NIST, Prefixes for binary multiples (physics.nist.gov/cuu/Units/binary.html)",
    "SP447": "NBS Special Publication 447 (1976), Weights and Measures Standards of the United States: the British Admiralty's mile of 6080 feet",
    "WMA": "Weights and Measures Act 1985 (United Kingdom), schedule 1", "WMA78": "Weights and Measures Act 1878 (United Kingdom), section 15",
    "UM95": "The Units of Measurement Regulations 1995 (United Kingdom), schedule: 0.74569987158227022 kW, which is 550 ft lbf/s exactly",
    "FR1799": "French law of 19 frimaire an VIII, article 1 (a meter is 3 pieds 11.296 lignes), printed in Le système métrique décimal, Gauthier-Villars 1930, chapter VII",
    "FR1919": "French law of 2 April 1919 on units of measurement, its tables printed in Le système métrique décimal, Gauthier-Villars 1930, chapter XX",
    "NOTT": "University of Nottingham, Manuscripts and Special Collections, Weights and Measures: volumes",
    "HM": "R. Rowlett, How Many? A Dictionary of Units of Measurement (University of North Carolina)",
    "EU": "Council Regulation (EC) No 2866/98", "HK": "German Wikipedia, Hefnerkerze: about 0.903 cd",
    "UD": "UDUNITS-2, the documentation of its database (Unidata)",
    "PINT": "pint 0.26, its registry of units", "CF": "CF Conventions 1.7, section 4.4.1: the calendar of 360 days, in months of 30",
    "ESU": "the electrostatic CGS system: a flux of 1 statweber that vanishes in 1 second induces 1 statvolt (SP 811, B.8), and a stattesla is 1 statweber/cm^2",
    "KINE": "L. Clark, A Dictionary of Metric and Other Useful Measures (1891), page 54, as quoted by sizes.com: the kine, 1 cm/s",
    "NEWT": "Power & Motion (powermotiontech.com), ISO Symbols and Glossary, part 3: the newt, in square inches per second",
    "BASE": "a base unit of this table, a kind of its own", "SAGE": "the size as Sage 10.10 prints it; no published definition was found",
}

# what a name alone doesn't say, for a help text
NOTES = {
    "barrel": "The barrel of petroleum, 42 U.S. gallons.", "quarter_long": "The quarter of a long hundredweight, 28 pounds.",
    "firkin_us": "A quarter of the barrel of petroleum, as UDUNITS has it; the brewers' firkin is another size.",
}
