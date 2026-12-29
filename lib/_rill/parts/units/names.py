"""The names of UDUNITS-2's units, as its published database has them (udunits2-base.xml, -derived, -accepted and -common of
the UDUNITS-2 documentation, University Corporation for Atmospheric Research), each with its definition in the units of
lib/_units/table.py, which has the sizes and their sources.  Where the two disagree about a size, ours stands: footcandle.

A row is `definition | symbols | names | shown`.  A name is read whatever the case of its letters, and in its plural, which
is written after a "/" where it isn't formed as usual ("/" alone: it has none).  shown: the symbol that stands for the name
in a result, where it isn't the first of the symbols.  The headings are the database's files.
"""

NAMES = """
# base
meter | m | meter metre
kilogram | kg | kilogram
second | s | second
ampere | A | ampere
kelvin | K | kelvin
mole | mol | mole
candela | cd | candela
# derived
radian | rad | radian
steradian | sr | steradian
hertz | Hz | hertz
gram | g | gram
newton | N | newton
pascal | Pa | pascal
joule | J | joule
watt | W | watt
coulomb | C | coulomb
volt | V | volt
farad | F | farad
ohm | Ω Ω | ohm
siemens | S | siemens
weber | Wb | weber
tesla | T | tesla
henry | H | henry
celsius | °C | degree_Celsius/degrees_Celsius
lumen | lm | lumen
lux | lx | lux
katal | kat | katal
becquerel | Bq | becquerel
gray | Gy | gray
sievert | Sv | sievert
# accepted
minute | min | minute
hour | h hr | hour
day | d | day
pi | π | pi/
arc_degree | ° | arc_degree angular_degree degree arcdeg
arc_minute | ' ′ | arc_minute angular_minute arcminute arcmin
arc_second | ″ " | arc_second angular_second arcsecond arcsec
liter | L l | liter litre
metric_ton | t | metric_ton tonne
electronvolt | eV | electronvolt electron_volt
unified_atomic_mass_unit | u | unified_atomic_mass_unit atomic_mass_unit atomicmassunit amu/
astronomical_unit | au | astronomical_unit
1.495979e11 m | ua | astronomical_unit_BIPM_2006
nautical_mile | | nautical_mile
knot | | international_knot knot_international knot | kt
angstrom | Å Å | angstrom ångström
are | a | are
hectare | | hectare
barn | b | barn
bar | | bar
galileo | | gal
curie | Ci | curie
roentgen | R | roentgen
rem | | rem
# common
second | | sec | s
ampere | | amp | A
kelvin | °K | degree_kelvin/degrees_kelvin degree_K/degrees_K degreeK/degreesK deg_K/degs_K degK/degsK | K
candle | | candle | cd
mole | | einstein | mol
hertz | Bd bps | baud
celsius | ℃ | celsius degree_C/degrees_C degreeC/degreesC deg_C/degs_C degC/degsC | °C
knot | kt kts
avogadro_constant | | avogadro_constant
percent | % | percent
1 | ppv
ppm | ppm ppmv
ppb | ppb ppbv
ppt | ppt pptv
ppq | ppq ppqv
grade | | grade
revolution | | circle cycle turn revolution rotation
degree | | degree_north/degrees_north degree_N/degrees_N degreeN/degreesN degree_east/degrees_east degree_E/degrees_E degreeE/degreesE degree_true/degrees_true degree_T/degrees_T degreeT/degreesT
-1 degree | | degree_west/degrees_west degree_W/degrees_W degreeW/degreesW
assay_ton | | assay_ton
ounce | | avoirdupois_ounce
pound | lb | avoirdupois_pound pound
carat | | carat
grain | gr | grain
hundredweight_long | | long_hundredweight
pennyweight | | pennyweight
hundredweight_short | | short_hundredweight
slug | | slug
ounce_troy | | troy_ounce apothecary_ounce
pound_troy | | troy_pound apothecary_pound
scruple | | scruple
dram_apothecaries | | apdram
dram | dr | dram
ounce_troy | | apounce
pound_troy | | appound
bag_cement | | bag
ton_short | | short_ton ton
ton_long | | long_ton
fermi | | fermi
light_year | | light_year
micron | | micron
mil | | mil
parsec | | parsec
point_printer | | printers_point
survey_chain | | chain
pica_printer | | printers_pica pica
nautical_mile | | nmile
survey_foot | | US_survey_foot/US_survey_feet
survey_yard | | US_survey_yard
survey_mile | | US_survey_mile US_statute_mile
survey_rod | | rod pole perch
survey_furlong | | furlong
survey_fathom | | fathom
inch | in | international_inch inch
foot | ft | international_foot/international_feet foot/feet
yard | yd | international_yard yard
mile | mi | international_mile mile
point_computer | | big_point
barleycorn | | barleycorn
arpent | | arpentlin
revolution_per_second | rps cps | rotation_per_second/rotations_per_second
rpm | rpm
denier | | denier
tex | | tex
perm_0C | | perm_0C/perms_0C
perm_23C | | perm_23C/perms_23C
circular_mil | | circular_mil
darcy | | darcy
survey_acre | | acre
survey_acre_foot | | acre_foot/acre_feet
board_foot | | board_foot/board_feet
bushel | bu | bushel
peck | pk | peck
imperial_gallon | | Canadian_liquid_gallon
dry_gallon | | US_dry_gallon
cc | cc
stere | | stere
register_ton | | register_ton
dry_quart | | US_dry_quart dry_quart
dry_pint | | US_dry_pint dry_pint
gallon | | US_liquid_gallon liquid_gallon gallon
barrel | bbl | barrel
firkin_us | | firkin
quart | | US_liquid_quart liquid_quart quart
pint | pt | US_liquid_pint liquid_pint pint
cup | | US_liquid_cup liquid_cup cup
gill | | US_liquid_gill liquid_gill gill
fluid_ounce | floz oz | US_fluid_ounce US_liquid_ounce fluid_ounce liquid_ounce
tablespoon | tbsp Tbl Tbsp Tblsp tblsp | tablespoon
fluid_dram | fldr | fluid_dram
teaspoon | tsp | teaspoon
imperial_gallon | | UK_liquid_gallon
imperial_quart | | UK_liquid_quart
imperial_pint | | UK_liquid_pint
imperial_cup | | UK_liquid_cup
imperial_gill | | UK_liquid_gill
imperial_fluid_ounce | | UK_fluid_ounce UK_liquid_ounce
shake | | shake
sidereal_day | | sidereal_day
sidereal_hour | | sidereal_hour
sidereal_minute | | sidereal_minute
sidereal_second | | sidereal_second
year_sidereal | | sidereal_year
year_1900 | yr | tropical_year year
month_lunar | | lunar_month
year_365 | | common_year
year_366 | | leap_year
year_julian | | Julian_year
year_gregorian | | Gregorian_year
month_sidereal | | sidereal_month
month_tropical | | tropical_month
fortnight | | fortnight
week | | week
jiffy | | jiffy
eon | | eon
month_1900 | | month
sverdrup | | sverdrup
standard_gravity | | standard_free_fall
standard_gravity | | gravity
water | H2O h2o | conventional_water water
water_4C | | water_4C/waters_4C water_39F/waters_39F
water_60F | | water_60F/waters_60F
mercury | Hg | mercury_0C/mercuries_0C mercury_32F/mercuries_32F conventional_mercury
mercury_60F | | mercury_60F/mercuries_60F
standard_gravity | | force
dyne | | dyne
gram_force | | pond
kilogram_force | kgf | force_kilogram kilogram_force/kilograms_force
ounce_force | ozf | force_ounce ounce_force/ounces_force
pound_force | lbf | force_pound pound_force/pounds_force
poundal | | poundal
gram_force | gf | gram_force/grams_force force_gram
ton_force | | force_ton ton_force/tons_force
kip | | kip
atmosphere | atm | standard_atmosphere atmosphere
technical_atmosphere | at | technical_atmosphere
centimeter_water | cmH2O cm_H2O
inch_water_39F | | inch_H2O_39F/inches_H2O_39F
inch_water_60F | | inch_H2O_60F/inches_H2O_60F
foot_water | ftH2O fth2o | foot_water/feet_water foot_H2O/feet_H2O footH2O/feetH2O
centimeter_mercury | cmHg cm_Hg
millimeter_mercury | | millimeter_Hg_0C/millimeters_Hg_0C
inch_mercury | | inch_Hg_32F/inches_Hg_32F
inch_mercury_60F | | inch_Hg_60F/inches_Hg_60F
millimeter_mercury | mmHg mm_Hg mm_hg mmhg | millimeter_Hg/millimeters_Hg torr
inch_mercury | inHg in_Hg | inch_Hg/inches_Hg
psi | psi
ksi | ksi
barye | | barie barye
poise | | poise
stokes | St | stokes
rhe | | rhe
erg | | erg
btu_it | | IT_Btu Btu
therm_ec | | EC_therm
calorie_th | | thermochemical_calorie
calorie_it | cal | IT_calorie calorie
tnt | | TNT/
ton_tnt | | ton_TNT/tons_TNT
therm_us | thm | US_therm therm
watt_hour | | watthour
1e9 electronvolt | bev
voltampere | VA | voltampere
horsepower_boiler | | boiler_horsepower
horsepower | hp | shaft_horsepower horsepower
horsepower_metric | | metric_horsepower
horsepower_electric | | electric_horsepower
horsepower_water | | water_horsepower
horsepower_uk | | UK_horsepower
ton_refrigeration | | refrigeration_ton ton_of_refrigeration/tons_of_refrigeration
clo | | clo
abampere | | abampere
gilbert | | gilbert
statampere | | statampere
biot | | biot
abfarad | | abfarad
abhenry | | abhenry
abmho | | abmho
abohm | | abohm
abvolt | | abvolt
elementary_charge | e
9.64957e4 coulomb | | chemical_faraday
9.65219e4 coulomb | | physical_faraday
faraday | | C12_faraday faraday
gamma_field | | gamma
gauss | | gauss
maxwell | | maxwell
oersted | Oe | oersted
statcoulomb | | statcoulomb
statfarad | | statfarad
stathenry | | stathenry
statmho | | statmho
statohm | | statohm
statvolt | | statvolt
unit_pole | | unit_pole
degree_rankine | °R | degree_rankine/degrees_rankine degreeR/degreesR degree_R/degrees_R degR/degsR deg_R/degs_R
fahrenheit | °F ℉ | fahrenheit degree_fahrenheit/degrees_fahrenheit degreeF/degreesF degree_F/degrees_F degF/degsF deg_F/degs_F
footcandle | | footcandle
footlambert | | footlambert
lambert | | lambert
stilb | sb | stilb
phot | ph | phot
nit | nt | nit
langley | | langley
apostilb | | blondel apostilb
kayser | | kayser
standard_gravity | gp | geopotential dynamic
work_year | | work_year
work_month | | work_month
potential_vorticity_unit | PVU | potential_vorticity_unit
1 | | count
bit | | bit
byte | | octet byte
dobson | DU | dobson
elementary_entity | | molecule molec nucleon nuc
"""

# (the database's own: it has none of the four prefixes of 2022)
PREFIXES = "yotta Y zetta Z exa E peta P tera T giga G mega M kilo k hecto h deka da deci d centi c milli m micro µ micro μ micro u nano n pico p femto f atto a zepto z yocto y"

# (its logarithmic units; B, the bel, is the units package's own)
LOGARITHMIC = "pH B BZ B_SPL BW Bm BV Bv BµV BμV BuV"
