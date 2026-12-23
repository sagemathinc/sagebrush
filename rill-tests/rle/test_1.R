#-- rle-1
r <- rle(c(1,1,2,2,2,3)); print(r)
#-- rle-2
r <- rle(c(1,1,2,2,2,3)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-3
print(inverse.rle(rle(c(1,1,2,2,2,3))))
#-- rle-4
r <- rle(c(1,1,2,2,2,3)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-5
r <- rle(c("a","a","b")); print(r)
#-- rle-6
r <- rle(c("a","a","b")); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-7
r <- rle(c(TRUE,TRUE,FALSE)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-8
print(inverse.rle(rle(c(TRUE,TRUE,FALSE))))
#-- rle-9
r <- rle(c(TRUE,TRUE,FALSE)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-10
r <- rle(c(1,NA,NA,2)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-11
r <- rle(c(NaN,NaN,NA)); print(r)
#-- rle-12
r <- rle(c(NaN,NaN,NA)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-13
print(inverse.rle(rle(c(NaN,NaN,NA))))
#-- rle-14
print(inverse.rle(rle(c(NA,NA))))
#-- rle-15
r <- rle(c(NA,NA)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-16
r <- rle(integer(0)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-17
print(inverse.rle(rle(integer(0))))
#-- rle-18
r <- rle(character(0)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-19
r <- rle(logical(0)); print(r)
#-- rle-20
print(inverse.rle(rle(logical(0))))
#-- rle-21
r <- rle(logical(0)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-22
r <- rle(1); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-23
print(inverse.rle(rle(c(a=1,b=1,c=2))))
#-- rle-24
r <- rle(c(a=1,2,2)); print(r)
#-- rle-25
r <- rle(c(a=1,2,2)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-26
print(inverse.rle(rle(c(a=1,2,2))))
#-- rle-27
tryCatch({ r <- rle(factor(c("u","u","v"))); print(unclass(r)); print(names(r)); print(class(r)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-28
tryCatch({ r <- rle(factor(c("u","u","v"))); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-29
tryCatch({ str(rle(factor(c("u","u","v")))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-30
tryCatch({ r <- rle(as.Date(c("2024-01-01","2024-01-01"))); print(r) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-31
tryCatch({ r <- rle(as.Date(c("2024-01-01","2024-01-01"))); print(unclass(r)); print(names(r)); print(class(r)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-32
tryCatch({ str(rle(as.Date(c("2024-01-01","2024-01-01")))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-33
tryCatch({ r <- rle(NULL); print(r) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-34
tryCatch({ r <- rle(NULL); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-35
tryCatch({ str(rle(NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-36
tryCatch({ r <- rle(matrix(1:4,2)); print(unclass(r)); print(names(r)); print(class(r)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-37
tryCatch({ print(inverse.rle(rle(matrix(1:4,2)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-38
tryCatch({ r <- rle(matrix(1:4,2)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-39
tryCatch({ str(rle(matrix(1:4,2))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-40
tryCatch({ r <- rle(array(c(1,1,2),3)); print(r) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-41
tryCatch({ r <- rle(array(c(1,1,2),3)); print(unclass(r)); print(names(r)); print(class(r)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-42
tryCatch({ print(inverse.rle(rle(array(c(1,1,2),3)))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-43
tryCatch({ r <- rle(array(c(1,1,2),3)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-44
tryCatch({ str(rle(array(c(1,1,2),3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-45
r <- rle(c(1i,1i,2i)); print(r)
#-- rle-46
r <- rle(c(1i,1i,2i)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-47
print(inverse.rle(rle(c(1i,1i,2i))))
#-- rle-48
r <- rle(c(1i,1i,2i)); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-49
r <- rle(c(0,-0)); print(r)
#-- rle-50
r <- rle(c(0,-0)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-51
print(inverse.rle(rle(c(0,-0))))
#-- rle-52
print(inverse.rle(rle(1:3)))
#-- rle-53
r <- rle(1:3); print(typeof(r$lengths)); print(typeof(r$values)); print(attributes(r$lengths)); print(attributes(r$values))
#-- rle-54
r <- rle(c(Inf,Inf,-Inf)); print(r)
#-- rle-55
r <- rle(c(Inf,Inf,-Inf)); print(unclass(r)); print(names(r)); print(class(r))
#-- rle-56
r <- rle(c(1,1,2)); r
#-- rle-57
r <- rle(c(1.23456789,1.23456789,2)); print(r, digits = 3)
#-- rle-58
r <- rle(c(1,1,2)); print(max(r$lengths)); print(r$values[which.max(r$lengths)]); print(r[["values"]]); print(r[1]); print(class(r[1])); print(length(r)); print(is.list(r))
#-- rle-59
r <- rle(rep(letters, 2)); print(r)
#-- rle-60
print(inverse.rle(list(lengths = c(2L, 1L), values = c("a", "b"))))
#-- rle-61
tryCatch({ print(inverse.rle(list(lengths = 2:1, values = 1:3))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-62
tryCatch({ print(inverse.rle(NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-63
print(inverse.rle(structure(list(lengths = c(2, 1), values = 1:2), class = "rle")))
#-- rle-64
tryCatch({ print(inverse.rle(structure(list(lengths = c(-2L, 1L), values = 1:2), class = "rle"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-65
tryCatch({ print(rle()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-66
tryCatch({ print(inverse.rle()) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-67
print(inverse.rle(rle(c(1, 1)), 3))
#-- rle-68
r <- rle(c(1,1,2)); print(sum(r$lengths)); print(cumsum(r$lengths)); print(r$lengths[r$values == 1])
#-- rle-69
r <- rle(c(1,1,2)); attributes(r)
#-- rle-70
r <- unclass(rle(c(1,1,2))); class(r) <- "rle"; print(r)
#-- rle-71
print(rle(c(a = 1)))
#-- rle-72
print(rle(c(a = 1, b = 1)))
#-- rle-73
print(rle(c(a = 1, b = 2)))
#-- rle-74
print(rle(c(pi, pi, 100 * pi)))
#-- rle-75
print(rle(c(pi, pi, 100 * pi)), digits = 3)
#-- rle-76
print(rle(c(pi, pi, 100 * pi)), digits = 7)
#-- rle-77
print(rle(c(pi, 123456.789)), digits = 10)
#-- rle-78
print(rle(c(123456.789, 0.00001234)))
#-- rle-79
print(rle(c("a", "b")), 3)
#-- rle-80
print(rle(as.character(1:60)))
#-- rle-81
print(rle(paste0("name", 1:30)))
#-- rle-82
print(rle(c(a = "x", b = "y")))
#-- rle-83
r <- rle(c(1, 1, 2)); w <- print(r); print(identical(w, r))
#-- rle-84
r <- rle(c(0, -0)); print(1 / r$values)
#-- rle-85
r <- rle(c(-0, 0)); print(1 / r$values)
#-- rle-86
print(rle(c(92830.5, -30375, -167698.5, -54521.5, -135960.75, -106918.75, 40658, -177554.75, 165581, -50218.75, -190464.75, -48482.75)))
#-- rle-87
print(rle(c(NA, -46910.5, -68903.875, 113948.5, -26300, -9514, 38438.5, -8534.75, -47782, 30333.5, 22273.5)))
#-- rle-88
print(rle(c(-1.9, -36.0, -75.54535, -41.419, 30.3, -4.4, -12.237, -92.626, -11.299578475, 77.9)))
#-- rle-89
print(rle(c(0.0008209939319, 9.606512e-12, 96560000.0, 140000000000000.0, 2.1486951e-06, 87068165134200.0, 7.19, 0.052496494, 2.966873e-14, 9.3e-14, 8.8878123e-11, 828885100000.0)))
#-- rle-90
print(rle(c(0.8784809388903478, 0.7194334498145261, 0.5599579391204446)))
#-- rle-91
print(rle(c(0.5, 0.3982, 0.934920347912, 7.753e-08)))
#-- rle-92
print(rle(c(14.0, -66.7, 4.0, Inf, -40.67918, 16.4, 81.0, 32.3, 79.81646913)))
#-- rle-93
print(rle(c(28.100677339, -66.3, 2.12437, -88.0, -87.109, 93.0, 92.99518, -35.14, 33.0, 17.0)))
#-- rle-94
print(rle(c(158523.125, -25561.5, -40598.5, -34183.75, -34272.5, 79652.125, 123615.25, -58926.75, 147918.5, -34746, -77829.75)))
#-- rle-95
print(rle(c(-99.1, -13.164902205, -91.1, 94.97, 1.68003492, -73.47, -27.279)))
#-- rle-96
print(rle(c(-13.8, -6.084855076, 49.9, -71.78, -69.43729, 43.38627, 83.156, 54.6, 93.998, 48.32, 24.0, 48.472371395, -13.02439, 24.3, 76.567, -65.0, -8.098472721, 73.97, -74.0, 63.73)), digits = 6)
#-- rle-97
print(rle(c(0.855313112140505, 0.25002461128029796, 0.570752508993644, 0.26730982510949786)))
#-- rle-98
print(rle(c(0.32792609177182397, 0.9136217980707263, 0.6903350782387482, 0.7559173410990835, 0.8055698086281485, 0.48461650514969046)))
#-- rle-99
print(rle(c(3.279e-06)))
#-- rle-100
print(rle(c(0.5633774630838184, 0.23725626300351443, 0.10331196411972454, 0.49551078573192, 0.6009563079246397)), digits = 2)
#-- rle-101
print(rle(c(0.5215239199274638, 0.4477850092693282, 0.8809913094372004, 0.16403824592740757, 0.8511899000148644, 0.5147262154072211, 0.28557745996759254, 0.34993016626714313, 0.27847343443338135)))
#-- rle-102
print(rle(c(0.16206288129152802, 0.34654217770306306, 0.3633121929032188, 0.3581269868343234, 0.5569615744744429, 0.5564737686560872)), digits = 10)
#-- rle-103
print(rle(c(2.5e-06, 7.8e-06, 369000000000.0, 740518510000.0, 5.0, 0.05691, 1.63, 665448500000.0, 534538790000000.0, 0.003673, 3450000000000.0, 2993.012, 0.000876, 0.00228458, 2.968946e-06, 95.7, 600000.0, 313.812147657, 0.007, 0.06958263)))
#-- rle-104
print(rle(c(1.60200731927e-06, 7718460.0, 639744040000000.0, 8.0, 509.48638859, 0.075)), digits = 5)
#-- rle-105
print(rle(c(0.14297534040106163, 0.2000007393021931)))
#-- rle-106
print(rle(c(63766.25, -47698.875, 67223.125, 5225.125, -114975.5, -147201.5, 34897.5, -16530.75, -174205.875, -195410.75)), digits = 4)
#-- rle-107
print(rle(c(7e-07, 304500000000000.0, 70000000000.0, 40917.247, 44100000.0, 96.05, 3.349246e-09, 3417797.0, 3e-07, 2595148700000.0)))
#-- rle-108
print(rle(c(632278040000.0, 0.541, 9420000000.0, 685383404541000.0, 329200000000.0, 70000000000.0, 84896865532700.0, 80000000000.0, 0.0006, 2.7e-08, 14029904000000.0, 0.011355551)))
#-- rle-109
print(rle(c(-107412.5, -73683.75, 45819.125, 53636, 106548.5, 20462.125, 9768)), digits = 10)
#-- rle-110
print(rle(c(-125088.75, -119473.875, -148686.5, 143249.5, -165863, -192423.75, 88198, -58527, -108133.5, -50511)))
#-- rle-111
print(rle(c(71.0, -99.44)))
#-- rle-112
print(rle(c(184896, -112697.875, 142281.125, 17577.125, 58882.125, -152469, 75280.125, 163669.5, -39925.75, 173209.5)))
#-- rle-113
print(rle(c(1.0, 65.71, -73.25, -65.317504502, -79.942, -92.13, 20.29, 99.2, 1.9, 19.380558781, 34.13453, -31.52233, -84.01, 41.0, -77.36851, 62.19, 61.371924118, 25.577993873, -23.979314202, -84.570427961)))
#-- rle-114
print(rle(c(18300030.0, 4.591016e-07)))
#-- rle-115
print(rle(c(930000000000.0, 13.0033031429, 0.0002, 6.61765053311e-13, 3.2626279e-09, 3.9398343209, 795.0, 8000.0, 0.0004259192, 1e-13, 0, 925600.0, 0.0051, 0.0007586647, 84411408327.3, 897889700.0, 0.00516, 657020100.0, 5.68e-12, 9.9128148e-09)))
#-- rle-116
print(rle(c(49.1, 88.152, 32.22467, 84.0, 33.6, 87.2, 99.25, -3.74, 19.6)))
#-- rle-117
print(rle(c(-1.66e+05+4.05828e-08i, 8.35e+12+6e+14i, 7e+06-76115i)))
#-- rle-118
print(rle(c(0.00384+34786.2i, 1.3e+05-18.134i, -1.09e+05+3685.6i)))
#-- rle-119
print(rle(c(60+0.00231723i, 6.09e-09+23921i, 0.000543+158323i, 1.91e+03-95236.8i, 4.89e+08+5.80592e-11i)))
#-- rle-120
print(rle(c(-28.8-7.6i, -5.36e+04+77549i)))
#-- rle-121
print(rle(c(7.34396519790622e-15, 7.180641905470702e-07, 41.723432708492524, 7.476085605811757e-08, 6.670405798339828e-20, 8.034985507201417e-17, 816650166385.2715, 2.113142551391313e-05, 4.397802814020729e-13)), digits = 13)
#-- rle-122
print(rle(c(4.973933192347743e-08, 436085.93981754885, 2.5373159431646787e-15, 6.606781278836735e-11, 2.380441542846886e+18, 6.757082102198954e-18, 1433385626673370.5)), digits = 14)
#-- rle-123
print(rle(c(3.146484418921614e+16, 8.983714165344129e-13, 794928.0482856528, 8.607382291921499e-05, 2293917751975.503, 1344.245954513294, 77653265401199.3, 5.722072336985554e-15)), digits = 15)
#-- rle-124
print(rle(c(629397.8406312547, -385692.9446829831, -430226.13073781994, 35008.42726377805, -889672.5621016162, -237236.35404227197, 120869.26113888342, -142723.53802128742, -307842.6762007489, 555566.0314598803)), digits = 13)
#-- rle-125
print(rle(c(295705.93284000945, -808449.9841321296, 521478.36090481305, 19754.430248877965, 911682.3801383597, 120927.35423684074, -721728.5086586272)), digits = 11)
#-- rle-126
print(rle(c(123864.29723689985, -725400.7911418134, -826823.4767392444, 111919.46709171426, 391976.3433624953, -868806.2217842448, -97199.11005317327, 407687.77671345277)), digits = 15)
#-- rle-127
print(rle(c(-537789.4286628007, 646243.0948395617, 459179.1417177629, 249971.99320675107, 751698.7807021409, -928002.0948879462, 193918.4380267826, 226547.912462214, 356111.9051242231)), digits = 12)
#-- rle-128
print(rle(c(-792759.7501716584, -953091.9124557187, 253108.9711489305, -598640.5108945318, 748654.4047998439, -837728.9140797681, -989056.8963234925)), digits = 15)
#-- rle-129
print(rle(c(0.32014688332217933, 1.3111324787306346e-09, 880443.3724489309, 0.8445446849301658, 8.740307203480303e-14, 123573811.75564761)), digits = 10)
#-- rle-130
print(rle(c(57960.88085270151, 268986670357033.9, 7.171034058056473e-16, 1152973453388996.8, 4.37458786193115e-06, 7.935257716610084, 7111591388795.987, 5018787509.148982, 0.06735346615505049, 8.34133592447646e-07, 1.5714001788938042e-20, 8.865864689409024, 1.336160426824775e-11, 3.628471324640434e-14)), digits = 13)
#-- rle-131
print(rle(c(77180.43589321323, 8107495342883.487, 7947071858337.115, 652.1695098722703, 8.577217296953433e-08, 35635.61911286724, 5.538509558584143e+19, 7.217095009589808e-09, 5.566176841947075e-20, 3.4481360724096453e-19, 32281438397638.586, 79258808.34725273)), digits = 15)
#-- rle-132
print(rle(c(5.548858369773473e-20, 7.77343163221499e-17, 848.9318774553517, 4.96963670087291e-17, 397909.40170367993, 80934567.13175851, 6.05716608325104e-08, 5.447829431220912e-10, 8.713051115717474e-15)), digits = 11)
#-- rle-133
print(rle(c(0.7674094250020865, 0.9691126087719505, 0.18633312553858927, 0.5311634094420511, 0.9328665037620139, 0.5398210088570938, 0.6703998239558803, 0.9749170020062627, 0.17330465486720692, 0.056492207321649834)), digits = 15)
#-- rle-134
print(rle(c(0.07658493777442077, 66.57278128252511, 3.3811925289388766e-18, 1.6110597494730402e-05, 4.632250694292865e-18, 3.51498783666333e-11, 8.064406429198021e-08, 60966176192312.32, 83958.6821680279)), digits = 15)
#-- rle-135
print(rle(c(-933872.1638858243, 998284.405422359, -719683.8515170858, -167783.6256948933, 496579.6497595487, 672105.4740001075, 331277.0074013367, 234135.88247546996)), digits = 13)
#-- rle-136
print(rle(c(3088.0041273660036, 590.1308522941949, 5.295166076060497e-08, 69066516195925.79, 4.7076219505957114e-14, 2.6497197068139178e-20, 2.584172932187136e-13, 0.030377793497104247, 2.804001391623731e-09, 6349895.753634586, 8489.69437312213, 854.4981458101707, 3.585011932823547e-10, 5.423082988283175e-19)), digits = 10)
#-- rle-137
print(rle(c(-418898.51856750424, -127641.48715593945, 956750.9968974555, -152351.5023629145, 520790.3102613287, -886079.119437907, -282177.27212839597, 455697.606210656, 317229.79579542065, -174374.68082279374)), digits = 11)
#-- rle-138
print(rle(c(-869811.7435929995, 907143.6048558899, -184352.6883653988, 906732.4359702601, -634158.9530722746, 296116.2495342507, 597522.5227581258, 289025.2966065509, -153762.9590257794, -961749.4894710483, -129033.7729632362, -219773.1545747841, 889996.2484113527, 947150.4775360702)), digits = 12)
#-- rle-139
print(rle(c(554745.1831917658, -106247.50355081772, -658222.3749313671, 668642.3880913984, -467589.0816840163, 971063.8239436629, -758797.8875677921, 713168.975935111, -682417.6423136229, 258713.68307142518, -479939.6511473943, -599688.9217482717, 390424.32566868234, 348003.2197234102)), digits = 10)
#-- rle-140
print(rle(c(5299115.311738078, 0.00872948823657001, 473174.35887694434, 0.000657057279873936, 3.134106396934284e-11, 6.817556425446411e-09, 7.013724566778012e+18, 5.784922562933846e-12, 4.642404764888017e-13, 5.801360792256842e+19, 410462536778575.2, 82.36071992785864, 20.774005187002984, 7.459687877219302e-05)), digits = 11)
#-- rle-141
print(rle(c(369789.4749414022, -319883.03128641157, -263741.5667948779, -413418.564275192, -586873.0058219943, 223708.79591550608, -190270.8587078876, 682721.020615204, -947226.3867181856, 131512.4504520574, 610102.5624928365, -965279.0176628459, 384005.20654006954, 218754.88865291933)), digits = 14)
#-- rle-142
print(rle(c(0.41898406084343043, 0.7183488137281165, 0.28080359539501365, 0.6531612238208133, 0.07414941799422714, 0.14878417761000196, 0.1075323793779408, 0.5059538196823609, 0.14223513362463724, 0.5308834780768761, 0.007456834373966159, 0.9345410681579269)), digits = 9)
#-- rle-143
print(rle(c(6.823622276722994e-08, 0.3398866045822326, 53534614.48672953, 5.403627930908679e-07, 6377547615680.841, 2.638482278154979e-14)), digits = 9)
#-- rle-144
print(rle(c(-114898.0548764522, -57616.359381855465, -584391.9196478542, -104084.7128748137, -58421.312077441486, -149785.31935942627, 488099.30960854306, -330069.3561902575, 245752.7085398347, 340356.45476167905, -729516.16249317, 645881.67320628, -859839.097161597, -484745.6885378783)), digits = 15)
#-- rle-145
print(rle(c(0.8572939190859591, 0.3322226757117306, 0.8924768313102808, 0.9241964375023517, 0.7889037127533989, 0.4535677878988069, 0.8153587461611378)), digits = 14)
#-- rle-146
print(rle(c(307980.2983002644, -31563.59470360703, -371697.0058077638, -529751.2542959377, 924003.3534408966, 993369.3014641104, 436476.0278038059, 191031.659138127, -874048.4662678376, -156885.5422313586, 326707.6116383453, 932214.6166298043)), digits = 10)
#-- rle-147
print(rle(c(-509454.29516909836, 132369.1433633361, -266407.19357898424, 800710.202969996, 883678.023360756, -865266.3465669308, 187151.30253188405, -381697.90113587014, 138707.2495222867, -624718.9881246042, -588886.5067673891)), digits = 14)
#-- rle-148
print(rle(c(177569.66308112163, 90694.59649011819, -636435.333322855, -881024.4489315515, 504628.42074065027, 661222.0473060794, -323282.5420561201, -601003.1714667464, -797303.9033428812, 246112.73737620912, 157336.43081882526)), digits = 11)
#-- rle-149
print(rle(c(7.395489838558342e-06, 2458.5415341432667, 3.244053766386087e-17, 0.10154882265703274, 1.6454363258646934e+20, 5.803845584566173e-13, 0.18043626051370254, 2754541913233.784, 6907983543.319368)), digits = 14)
#-- rle-150
print(rle(c(696255.6537388184, -792107.3756913189, 733320.2568178461, -506609.6015513952, 28437.358766518533, 125085.34366503474, 344450.44418826, 84945.29237789707, 439484.60491976724, -898057.1087124931, 69250.31277950597)), digits = 13)
#-- rle-151
options(digits = 5); print(rle(c(990.3545802586244, 931.4925189366252, 985.0656667167318, 720.4331457767712, 239.41942344910018, 170.922586597823, 191.2248764335376, 86.01853820423567, 552.2638561301875, 911.3130212258025, 891.5547246081753, 497.29707333973494))); options(digits = 7)
#-- rle-152
options(digits = 12); print(rle(c(246.0329188660515, 739.5550241409819, 883.0271138594359, 17.633651375079662, 602.634617069298, 908.2602961096214, 769.2662563859116))); options(digits = 7)
#-- rle-153
options(digits = 3); print(rle(c(657.8586417698737, 623.4688595447692))); options(digits = 7)
#-- rle-154
options(digits = 4); print(rle(c(856.9916660223832))); options(digits = 7)
#-- rle-155
options(digits = 2); print(rle(c(471.58212182994765, 588.4300463635027, 8.051739741074758, 517.4474667723484))); options(digits = 7)
#-- rle-156
options(digits = 2); print(rle(c(684.726814626269, 845.4006179037497, 300.62782620235606, 682.7186091901056, 130.578789550053, 154.76755421866585))); options(digits = 7)
#-- rle-157
options(digits = 1); print(rle(c(74.94196004648246, 750.8282679431411, 818.8560621134924, 514.9620464704598, 101.68389044279435, 92.06781363603068, 214.15423198013994))); options(digits = 7)
#-- rle-158
options(digits = 7); print(rle(c(14.925634662990683))); options(digits = 7)
#-- rle-159
options(digits = 10); print(rle(c(317.6989673620433, 625.5127764275336, 147.5910103996365, 961.6261867517297, 709.8909321853297))); options(digits = 7)
#-- rle-160
options(digits = 11); print(rle(c(776.0594690553859, 555.7470672224947, 756.7430446502923, 773.7208197045246, 499.35822005186805))); options(digits = 7)
#-- rle-161
options(digits = 15); print(rle(c(903.0090320680721, 157.34792983137768, 770.0197037500261, 25.076530023246946, 891.6527534149367, 461.4979609869924, 225.43506434393424, 148.26876127280497, 979.4273118158678, 529.6611488281668, 512.4006418384209, 426.5509856818983))); options(digits = 7)
#-- rle-162
print(rle(c(1.6675363912889818-260.09i, 1.8705606947315+161.7041687001i)), digits = 10)
#-- rle-163
print(rle(c(7.3587312033358465-481.2919713i)), digits = 4)
#-- rle-164
print(rle(c(8.92160703918833+81.9477713i, 0.8933610064860993+278.136281i)), digits = 3)
#-- rle-165
print(rle(c(2.4274918491333928-220.12655823i, -8.727358728010904-871.937123546005i)), digits = 13)
#-- rle-166
print(rle(c(-8.229797471889722-937.976497060500i, 6.579490265621022+189.4990313i, 7.56281915171914+428.258967i, 7.57977601650974+456.251946i, 1.384373962902865+757.73i)), digits = 2)
#-- rle-167
print(rle(c(5.021506542560973-157.7030i, 6.002588159930651-298.179022460i, 1.5313339332965423-535.227046844i, -2.9382297972166658+713i)), digits = 10)
#-- rle-168
print(rle(c(2.393566287822594-465.830187724i, -6.7601729397305075+707.8849768i)), digits = 8)
#-- rle-169
print(rle(c(-2.8065563856757016-179.1i)), digits = 3)
#-- rle-170
print(rle(c(-3.70995755725688-169.605391133323i)), digits = 2)
#-- rle-171
print(rle(c(1.889791883987078-910.119513007928i)), digits = 12)
#-- rle-172
print(rle(c(-3.042825371657864+10.8407i, 8.973161016763978-985.5345i, -7.053852492602688-937.24447565i, -5.447072584288451-416.775203i, -4.2592823146910845-915.12835055759i)), digits = 14)
#-- rle-173
print(rle(c(-3.3510506415103496+793.32i, -2.1997936905807123+739.7830415i, -2.0485269904881953+361.941673745i)), digits = 2)
#-- rle-174
rle(c(1, 1))
#-- rle-175
r <- rle(c(TRUE, TRUE, FALSE)); print(max(r$lengths[r$values])); print(rep(r$values, r$lengths)); print(length(r)); print(is.list(r)); print(inherits(r, "rle")); print(r[[1]]); print(r["values"])
#-- rle-176
with(rle(c(1, 1, 2)), print(max(lengths)))
#-- rle-177
rle(c(NA, "NA", "NA")); rle(c(NaN, NaN)); rle(c(FALSE, NA, NA))
#-- rle-178
tryCatch({ rle("a", 2) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-179
inverse.rle(list(lengths = integer(0), values = integer(0))); inverse.rle(list(lengths = c(2, 0), values = c("a", "b")))
#-- rle-180
x <- c(h = 1, h = 1, k = 2); names(x)[2] <- NA; rle(x)
#-- rle-181
with(structure(list(a = 1, b = 2), class = "foo"), a + b)
#-- rle-182
with.foo <- function(data, expr, ...) 42; with(structure(list(a = 1, b = 2), class = "foo"), a + b)
#-- rle-183
with(structure(list(a = 1, b = 2), tag = "foo"), a + b)
#-- rle-184
r <- rle(c(1, 1, 2, 1, 1, 1)); with(r, max(lengths[values == 1])); with(r, sum(lengths > 1)); with(r, rep(values, lengths)); with(r, data.frame(values, lengths))
#-- rle-185
tryCatch({ with(rle(c("a", "b", "b")), values[which.max(lengths)]); with(rle(1:2), nosuch); with(rle(c(TRUE, TRUE)), sum(lengths[values])) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-186
print(inverse.rle(rle(1), stop("d")))
#-- rle-187
print(inverse.rle(rle(1), 2, k = 3))
#-- rle-188
tryCatch({ print(rle(stop("x"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-189
tryCatch({ print(inverse.rle(stop("x"), stop("d"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-190
tryCatch({ print(inverse.rle(1, stop("d"))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-191
tryCatch({ print(rle(sum)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- rle-192
tryCatch({ print(rle(quote(a))) }, error = function(e) cat(conditionMessage(e), "\n"))
