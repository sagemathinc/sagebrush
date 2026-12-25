# e^q for a hugely negative q has too many digits for an interval's ends: it
# is enclosed from 0. (A memory error; Sage 10.10 has 1.2495...e-434294482.)
for v in (RIF(exp(-SR(10^9))), RIF(-10^12).exp(), RIF(exp(-SR(200000)^2)), RealIntervalField(200)(exp(-SR(10^10)))):
    print(v.lower() >= 0, v.upper() > 0, v.upper() < RR(10)^-19000)
print(RIF(1/2 + exp(-SR(10^9))), RIF(sqrt(2) + exp(-SR(10^10))))
v = RIF(-10^12, 1).exp()
print(v.lower() >= 0, v.upper())
print(floor(exp(-SR(10^20))), ceil(exp(-SR(10^20))))
try:
    print(RIF(10^12).exp())
except MemoryError as e:
    print("MemoryError")
# (both ends below 2^(-2^20), where no exact end fits, and one just above it)
v = RIF(-10^12, -10^6).exp()
print(v.lower() >= 0, 0 < v.upper() < RR(10)^-19000)
v = RIF(-700000).exp()
print(v.lower() > 0, v.upper() < RealField(53)(10)^-304000)
v = RIF(exp(SR(10^9))/(1 + exp(SR(10^9))))
print(v.lower() > 0.999, v.upper() < 1.001)
