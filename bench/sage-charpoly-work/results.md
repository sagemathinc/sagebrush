# matrix.charpoly_work calibration

The whole call's time (eigenvalues and singular values over RR, CC, RealField(p) and ComplexField(p): the
exponent scan, exact entries, A·Aᴴ for singular values at the field's precision, the integer Berkowitz
characteristic polynomial, the squarefree test or Yun's decomposition, Laguerre's roots and, over a complex
field, `_polished`'s Newton steps; over RR in the doubles' range by default, the repeated-root detector
`_repeated_work`, then LAPACK or the exact route) against the charge production admits for it, the one budget
the route is admitted against: `_eigen_charge` and `_sv_charge` in lib/_sage_rdf.py, which the harness calls
(so complex fields are priced with `cx=True`: `_spectrum_work`, + `_square_work` for singular values, priced
by the field's precision, + `_repeated_work` for the detector), and `_yun_work` on top for repeated
eigenvalues (always, with the detector's route). `E` is the span of the entries' binary exponents (both ends
present); entries have full mantissas at the field's precision (real and imaginary parts over a complex
field); dense matrices, so the coefficients grow to about n·b bits. `eig-repeated` is two equal dense blocks
(a squared characteristic polynomial: Yun's route). `R<p>`/`C<p>` are RealField(p)/ComplexField(p): past 53
bits always the exact route (doubles would round the entries). `route` is `exact` (the exact route),
`repeated` (the detector, then LAPACK when squarefree, the exact route with Yun's step otherwise; the whole
call timed, LAPACK included) or `lapack` (not charged).

Run with `node dist/src/cli.js --sage bench/sage-charpoly-work/run.py GROUP` for each group in run.py, on a
16-vCPU spot VM (n2-standard-16, Node 24), eight groups at a time (so the cases share the machine); the raw
lines are results.jsonl. Each group first makes one warm-up call on each route (imports are not the route's
work).

**Time per charged unit, over the 217 cases charged: at most 1.21 us (median 0.0193 us)**, the
largest svd over R100, 2 x 4, E = 8. The limit's documentation
states at most 1.5 us a unit, so a limit L bounds the route at about 1.5 L us here. (A first run at the
previous entry-reading price, 64 units an entry, measured 2.13 us a unit for the 1 x 8192 RR singular values:
`_square_work` now charges 320 more an entry.) Rows with `route` lapack took the double path (not charged),
and are listed for completeness.

| kind | field | m | n | E | route | units | seconds | us/unit |
|---|---|---:|---:|---:|---|---:|---:|---:|
| eig | RR | 2 | 2 | 600 | exact | 225192 | 0.0310 | 0.1377 |
| eig | RR | 2 | 2 | 1200 | exact | 487536 | 0.0321 | 0.0658 |
| eig | RR | 2 | 2 | 2000 | exact | 1052744 | 0.0187 | 0.0178 |
| eig | RR | 3 | 3 | 600 | exact | 684577 | 0.1010 | 0.1475 |
| eig | RR | 3 | 3 | 1200 | exact | 1945711 | 0.0723 | 0.0371 |
| eig | RR | 3 | 3 | 2000 | exact | 4785850 | 0.3302 | 0.0690 |
| eig | RR | 4 | 4 | 600 | exact | 1873088 | 0.1292 | 0.0690 |
| eig | RR | 4 | 4 | 1200 | exact | 5890752 | 0.1285 | 0.0218 |
| eig | RR | 4 | 4 | 2000 | exact | 14697152 | 0.2189 | 0.0149 |
| eig | RR | 5 | 5 | 600 | exact | 4322500 | 0.1236 | 0.0286 |
| eig | RR | 5 | 5 | 1200 | exact | 13913750 | 0.5903 | 0.0424 |
| eig | RR | 5 | 5 | 2000 | exact | 35431875 | 0.3968 | 0.0112 |
| eig | RR | 6 | 6 | 600 | exact | 8713864 | 0.1896 | 0.0218 |
| eig | RR | 6 | 6 | 1200 | exact | 28757152 | 0.2270 | 0.0079 |
| eig | RR | 6 | 6 | 2000 | exact | 72951400 | 1.8105 | 0.0248 |
| eig | RR | 8 | 8 | 600 | exact | 27369120 | 0.5218 | 0.0191 |
| eig | RR | 8 | 8 | 1200 | exact | 89684768 | 0.5621 | 0.0063 |
| eig | RR | 10 | 10 | 600 | exact | 65640000 | 1.0518 | 0.0160 |
| eig | RR | 10 | 10 | 1200 | exact | 217450000 | 1.7910 | 0.0082 |
| eig | RR | 12 | 12 | 600 | exact | 134660512 | 1.2643 | 0.0094 |
| eig | RR | 12 | 12 | 1200 | exact | 449078464 | 2.6541 | 0.0059 |
| eig-repeated | RR | 2 | 2 | 600 | repeated | 329108 | 0.0161 | 0.0491 |
| eig-repeated | RR | 2 | 2 | 1200 | repeated | 597672 | 0.0142 | 0.0238 |
| eig-repeated | RR | 4 | 4 | 600 | exact | 2002688 | 0.0352 | 0.0176 |
| eig-repeated | RR | 4 | 4 | 1200 | exact | 6326352 | 0.0221 | 0.0035 |
| eig-repeated | RR | 6 | 6 | 600 | exact | 10168300 | 0.0803 | 0.0079 |
| eig-repeated | RR | 6 | 6 | 1200 | exact | 33685552 | 0.0932 | 0.0028 |
| eig-repeated | CC | 2 | 2 | 600 | exact | 252308 | 0.0400 | 0.1585 |
| eig-repeated | CC | 4 | 4 | 600 | exact | 2356128 | 0.1329 | 0.0564 |
| eig | CC | 2 | 2 | 8 | exact | 108672 | 0.0339 | 0.3119 |
| eig | CC | 2 | 2 | 600 | exact | 250192 | 0.0423 | 0.1693 |
| eig | CC | 2 | 2 | 1200 | exact | 564976 | 0.0420 | 0.0743 |
| eig | CC | 3 | 3 | 8 | exact | 134803 | 0.0927 | 0.6877 |
| eig | CC | 3 | 3 | 600 | exact | 801217 | 0.0681 | 0.0850 |
| eig | CC | 3 | 3 | 1200 | exact | 2314351 | 0.1092 | 0.0472 |
| eig | CC | 4 | 4 | 8 | exact | 197024 | 0.1284 | 0.6515 |
| eig | CC | 4 | 4 | 600 | exact | 2226528 | 0.1103 | 0.0495 |
| eig | CC | 4 | 4 | 1200 | exact | 7046752 | 0.4233 | 0.0601 |
| eig | CC | 5 | 5 | 8 | exact | 319125 | 0.1672 | 0.5238 |
| eig | CC | 5 | 5 | 600 | exact | 5163500 | 0.2868 | 0.0555 |
| eig | CC | 5 | 5 | 1200 | exact | 16670000 | 0.4511 | 0.0271 |
| eig | CC | 6 | 6 | 8 | exact | 531136 | 0.3488 | 0.6568 |
| eig | CC | 6 | 6 | 600 | exact | 10427824 | 0.5863 | 0.0562 |
| eig | CC | 8 | 8 | 8 | exact | 1376928 | 0.5309 | 0.3856 |
| eig | CC | 10 | 10 | 8 | exact | 2846000 | 0.5952 | 0.2092 |
| eig | CC | 12 | 12 | 8 | exact | 5748832 | 0.7734 | 0.1345 |
| svd | RR | 1 | 1 | 1200 | lapack | 0 | 0.0151 |  |
| svd | RR | 1 | 64 | 1200 | exact | 216892 | 0.0376 | 0.1732 |
| svd | RR | 1 | 1024 | 1200 | exact | 651223 | 0.3080 | 0.4730 |
| svd | RR | 1 | 8192 | 1200 | exact | 3862487 | 2.3017 | 0.5959 |
| svd | RR | 2 | 1 | 1200 | exact | 1446464 | 0.0176 | 0.0121 |
| svd | RR | 2 | 64 | 1200 | exact | 1510976 | 0.0536 | 0.0355 |
| svd | RR | 2 | 1024 | 1200 | exact | 2527032 | 0.7458 | 0.2951 |
| svd | RR | 2 | 8192 | 1200 | exact | 9867064 | 4.3864 | 0.4445 |
| svd | RR | 3 | 4 | 600 | exact | 2069704 | 0.0683 | 0.0330 |
| svd | RR | 3 | 4 | 1200 | exact | 6809572 | 0.0897 | 0.0132 |
| svd | RR | 3 | 64 | 600 | exact | 2173384 | 0.1716 | 0.0790 |
| svd | RR | 3 | 64 | 1200 | exact | 6913252 | 0.2381 | 0.0344 |
| svd | RR | 4 | 4 | 600 | exact | 6176448 | 0.0757 | 0.0122 |
| svd | RR | 4 | 4 | 1200 | exact | 21125920 | 0.1296 | 0.0061 |
| svd | RR | 4 | 64 | 600 | exact | 6330048 | 1.0176 | 0.1608 |
| svd | RR | 4 | 64 | 1200 | exact | 21279520 | 0.3198 | 0.0150 |
| svd | RR | 5 | 4 | 600 | exact | 14727205 | 0.1737 | 0.0118 |
| svd | RR | 5 | 4 | 1200 | exact | 50677830 | 0.2187 | 0.0043 |
| svd | RR | 5 | 64 | 600 | exact | 14938405 | 0.3118 | 0.0209 |
| svd | RR | 5 | 64 | 1200 | exact | 51392780 | 0.5260 | 0.0102 |
| svd | RR | 6 | 6 | 600 | exact | 30164392 | 0.2973 | 0.0099 |
| svd | RR | 6 | 64 | 600 | exact | 30431656 | 0.4699 | 0.0154 |
| svd | CC | 1 | 1 | 600 | lapack | 0 | 0.0123 |  |
| svd | CC | 1 | 1 | 1200 | lapack | 0 | 0.0064 |  |
| svd | CC | 1 | 64 | 600 | exact | 187819 | 0.0797 | 0.4246 |
| svd | CC | 1 | 64 | 1200 | exact | 259108 | 0.0701 | 0.2706 |
| svd | CC | 1 | 1024 | 600 | exact | 986539 | 0.7676 | 0.7781 |
| svd | CC | 1 | 1024 | 1200 | exact | 1062929 | 0.6915 | 0.6506 |
| svd | CC | 2 | 1 | 600 | exact | 567152 | 0.0241 | 0.0424 |
| svd | CC | 2 | 1 | 1200 | exact | 1716576 | 0.0268 | 0.0156 |
| svd | CC | 2 | 64 | 600 | exact | 725616 | 0.1072 | 0.1477 |
| svd | CC | 2 | 64 | 1200 | exact | 1853664 | 0.1284 | 0.0693 |
| svd | CC | 2 | 1024 | 600 | exact | 2814576 | 1.1374 | 0.4041 |
| svd | CC | 2 | 1024 | 1200 | exact | 3982240 | 1.4269 | 0.3583 |
| svd | CC | 3 | 1 | 600 | exact | 2388124 | 0.0556 | 0.0233 |
| svd | CC | 3 | 1 | 1200 | exact | 8146252 | 0.0628 | 0.0077 |
| svd | CC | 3 | 64 | 600 | exact | 2712880 | 0.1791 | 0.0660 |
| svd | CC | 3 | 64 | 1200 | exact | 8400268 | 0.2612 | 0.0311 |
| svd | CC | 3 | 1024 | 600 | exact | 6583600 | 1.7204 | 0.2613 |
| svd | CC | 3 | 1024 | 1200 | exact | 12403369 | 2.6135 | 0.2107 |
| svd | CC | 4 | 4 | 600 | exact | 7402848 | 0.1774 | 0.0240 |
| svd | CC | 4 | 64 | 600 | exact | 7786848 | 0.3747 | 0.0481 |
| eig | R100 | 3 | 3 | 8 | exact | 176536 | 0.0357 | 0.2019 |
| eig | R100 | 3 | 3 | 600 | exact | 821539 | 0.0270 | 0.0329 |
| eig | R100 | 6 | 6 | 8 | exact | 1066456 | 0.1067 | 0.1001 |
| eig | R100 | 6 | 6 | 600 | exact | 11100448 | 0.5391 | 0.0486 |
| eig | R500 | 3 | 3 | 8 | exact | 1226944 | 0.0642 | 0.0524 |
| eig | R500 | 3 | 3 | 600 | exact | 2840878 | 0.0472 | 0.0166 |
| eig | R500 | 6 | 6 | 8 | exact | 17449408 | 0.1127 | 0.0065 |
| eig | R500 | 6 | 6 | 600 | exact | 42334696 | 0.5231 | 0.0124 |
| eig | R2000 | 3 | 3 | 8 | exact | 16524145 | 0.0449 | 0.0027 |
| eig | R2000 | 3 | 3 | 600 | exact | 21494548 | 0.0695 | 0.0032 |
| eig | R2000 | 6 | 6 | 8 | exact | 258898744 | 0.1943 | 0.0008 |
| eig | R2000 | 6 | 6 | 600 | exact | 339420736 | 0.3700 | 0.0011 |
| eig | R10000 | 3 | 3 | 8 | exact | 398604520 | 0.3825 | 0.0010 |
| eig | R10000 | 3 | 3 | 600 | exact | 421799923 | 0.3681 | 0.0009 |
| eig | R10000 | 6 | 6 | 8 | exact | 6356470744 | 2.1489 | 0.0003 |
| eig | R10000 | 6 | 6 | 600 | exact | 6733992736 | 2.1387 | 0.0003 |
| svd | RR | 2 | 4 | 8 | lapack | 0 | 0.0137 |  |
| svd | RR | 2 | 4 | 600 | exact | 509448 | 0.0200 | 0.0393 |
| svd | RR | 2 | 64 | 8 | lapack | 0 | 0.0271 |  |
| svd | RR | 2 | 64 | 600 | exact | 570888 | 0.0440 | 0.0771 |
| svd | RR | 4 | 4 | 8 | lapack | 0 | 0.0060 |  |
| svd | RR | 4 | 4 | 600 | exact | 6176448 | 0.0919 | 0.0149 |
| svd | RR | 4 | 64 | 8 | lapack | 0 | 0.0522 |  |
| svd | RR | 4 | 64 | 600 | exact | 6330048 | 0.5251 | 0.0830 |
| svd | R100 | 2 | 4 | 8 | exact | 136448 | 0.1653 | 1.2117 |
| svd | R100 | 2 | 4 | 600 | exact | 558552 | 0.0220 | 0.0394 |
| svd | R100 | 2 | 64 | 8 | exact | 382208 | 0.0248 | 0.0649 |
| svd | R100 | 2 | 64 | 600 | exact | 804312 | 0.0307 | 0.0382 |
| svd | R100 | 4 | 4 | 8 | exact | 374208 | 0.0476 | 0.1272 |
| svd | R100 | 4 | 4 | 600 | exact | 6777280 | 0.0825 | 0.0122 |
| svd | R100 | 4 | 64 | 8 | exact | 1016608 | 0.2984 | 0.2935 |
| svd | R100 | 4 | 64 | 600 | exact | 7538080 | 0.6107 | 0.0810 |
| svd | R500 | 2 | 4 | 8 | exact | 607416 | 0.0238 | 0.0392 |
| svd | R500 | 2 | 4 | 600 | exact | 1399504 | 0.0270 | 0.0193 |
| svd | R500 | 2 | 64 | 8 | exact | 4539576 | 0.2778 | 0.0612 |
| svd | R500 | 2 | 64 | 600 | exact | 5331664 | 0.0292 | 0.0055 |
| svd | R500 | 4 | 4 | 8 | exact | 4355008 | 0.0521 | 0.0120 |
| svd | R500 | 4 | 4 | 600 | exact | 16678080 | 0.0671 | 0.0040 |
| svd | R500 | 4 | 64 | 8 | exact | 14293408 | 0.4445 | 0.0311 |
| svd | R500 | 4 | 64 | 600 | exact | 26734880 | 0.1444 | 0.0054 |
| svd | R2000 | 2 | 4 | 8 | exact | 7623528 | 0.1497 | 0.0196 |
| svd | R2000 | 2 | 4 | 600 | exact | 9806816 | 0.0159 | 0.0016 |
| svd | R2000 | 2 | 64 | 8 | exact | 70538088 | 0.0314 | 0.0004 |
| svd | R2000 | 2 | 64 | 600 | exact | 72721376 | 0.0421 | 0.0006 |
| svd | R2000 | 4 | 4 | 8 | exact | 62638272 | 0.0658 | 0.0011 |
| svd | R2000 | 4 | 4 | 600 | exact | 97220544 | 0.0750 | 0.0008 |
| svd | R2000 | 4 | 64 | 8 | exact | 219924672 | 0.1441 | 0.0007 |
| svd | R2000 | 4 | 64 | 600 | exact | 254506944 | 0.2049 | 0.0008 |
| svd | R10000 | 2 | 4 | 8 | exact | 180195528 | 0.1371 | 0.0008 |
| svd | R10000 | 2 | 4 | 600 | exact | 189778816 | 0.1289 | 0.0007 |
| svd | R10000 | 2 | 64 | 8 | exact | 1694630088 | 0.1889 | 0.0001 |
| svd | R10000 | 2 | 64 | 600 | exact | 1704213376 | 0.1810 | 0.0001 |
| svd | R10000 | 4 | 4 | 8 | exact | 1512686272 | 0.6779 | 0.0004 |
| svd | R10000 | 4 | 4 | 600 | exact | 1665668544 | 0.6881 | 0.0004 |
| svd | R10000 | 4 | 64 | 8 | exact | 5298772672 | 0.8814 | 0.0002 |
| svd | R10000 | 4 | 64 | 600 | exact | 5451754944 | 0.9344 | 0.0002 |
| eig | CC | 3 | 3 | 8 | exact | 134803 | 0.0877 | 0.6503 |
| eig | CC | 3 | 3 | 600 | exact | 801217 | 0.0602 | 0.0752 |
| eig | CC | 6 | 6 | 8 | exact | 531136 | 0.2382 | 0.4485 |
| eig | CC | 6 | 6 | 600 | exact | 10427824 | 0.4265 | 0.0409 |
| eig | C100 | 3 | 3 | 8 | exact | 191746 | 0.0504 | 0.2631 |
| eig | C100 | 3 | 3 | 600 | exact | 965539 | 0.0430 | 0.0445 |
| eig | C100 | 6 | 6 | 8 | exact | 1256896 | 0.2057 | 0.1637 |
| eig | C100 | 6 | 6 | 600 | exact | 13290688 | 0.4569 | 0.0344 |
| eig | C500 | 3 | 3 | 8 | exact | 1451944 | 0.0534 | 0.0368 |
| eig | C500 | 3 | 3 | 600 | exact | 3388438 | 0.1048 | 0.0309 |
| eig | C500 | 6 | 6 | 8 | exact | 20906848 | 0.2151 | 0.0103 |
| eig | C500 | 6 | 6 | 600 | exact | 50761936 | 0.5113 | 0.0101 |
| eig | C2000 | 3 | 3 | 8 | exact | 19807435 | 0.0740 | 0.0037 |
| eig | C2000 | 3 | 3 | 600 | exact | 25771708 | 0.0793 | 0.0031 |
| eig | C2000 | 6 | 6 | 8 | exact | 310609504 | 0.3178 | 0.0010 |
| eig | C2000 | 6 | 6 | 600 | exact | 407228896 | 0.6268 | 0.0015 |
| eig | C10000 | 3 | 3 | 8 | exact | 478297810 | 0.8549 | 0.0018 |
| eig | C10000 | 3 | 3 | 600 | exact | 506132083 | 0.8671 | 0.0017 |
| eig | C10000 | 6 | 6 | 8 | exact | 7627501504 | 5.0041 | 0.0007 |
| eig | C10000 | 6 | 6 | 600 | exact | 8080520896 | 5.3814 | 0.0007 |
| svd | CC | 2 | 4 | 8 | lapack | 0 | 0.0177 |  |
| svd | CC | 2 | 4 | 600 | exact | 595056 | 0.0598 | 0.1005 |
| svd | CC | 2 | 64 | 8 | lapack | 0 | 0.0750 |  |
| svd | CC | 2 | 64 | 600 | exact | 725616 | 0.0950 | 0.1309 |
| svd | CC | 4 | 4 | 8 | lapack | 0 | 0.0121 |  |
| svd | CC | 4 | 4 | 600 | exact | 7402848 | 0.1093 | 0.0148 |
| svd | CC | 4 | 64 | 8 | lapack | 0 | 0.1111 |  |
| svd | CC | 4 | 64 | 600 | exact | 7786848 | 0.4153 | 0.0533 |
| svd | C100 | 2 | 4 | 8 | exact | 158880 | 0.0210 | 0.1320 |
| svd | C100 | 2 | 4 | 600 | exact | 665344 | 0.0267 | 0.0402 |
| svd | C100 | 2 | 64 | 8 | exact | 681120 | 0.0568 | 0.0833 |
| svd | C100 | 2 | 64 | 600 | exact | 1187584 | 0.0604 | 0.0509 |
| svd | C100 | 4 | 4 | 8 | exact | 481888 | 0.0796 | 0.1653 |
| svd | C100 | 4 | 4 | 600 | exact | 8163680 | 0.1314 | 0.0161 |
| svd | C100 | 4 | 64 | 8 | exact | 2051488 | 0.2070 | 0.1009 |
| svd | C100 | 4 | 64 | 600 | exact | 9875360 | 0.5996 | 0.0607 |
| svd | C500 | 2 | 4 | 8 | exact | 951328 | 0.0169 | 0.0178 |
| svd | C500 | 2 | 4 | 600 | exact | 1901776 | 0.0249 | 0.0131 |
| svd | C500 | 2 | 64 | 8 | exact | 9307168 | 0.0570 | 0.0061 |
| svd | C500 | 2 | 64 | 600 | exact | 10257616 | 0.0631 | 0.0061 |
| svd | C500 | 4 | 4 | 8 | exact | 6056288 | 0.0665 | 0.0110 |
| svd | C500 | 4 | 4 | 600 | exact | 20842080 | 0.1275 | 0.0061 |
| svd | C500 | 4 | 64 | 8 | exact | 30761888 | 0.5155 | 0.0168 |
| svd | C500 | 4 | 64 | 600 | exact | 45689760 | 0.2985 | 0.0065 |
| svd | C2000 | 2 | 4 | 8 | exact | 13007760 | 0.0222 | 0.0017 |
| svd | C2000 | 2 | 4 | 600 | exact | 15627648 | 0.0254 | 0.0016 |
| svd | C2000 | 2 | 64 | 8 | exact | 146701200 | 0.0844 | 0.0006 |
| svd | C2000 | 2 | 64 | 600 | exact | 149321088 | 0.0867 | 0.0006 |
| svd | C2000 | 4 | 4 | 8 | exact | 88770912 | 0.0998 | 0.0011 |
| svd | C2000 | 4 | 4 | 600 | exact | 130267744 | 0.1398 | 0.0011 |
| svd | C2000 | 4 | 64 | 8 | exact | 481986912 | 0.4631 | 0.0010 |
| svd | C2000 | 4 | 64 | 600 | exact | 523483744 | 0.6767 | 0.0013 |
| svd | C10000 | 2 | 4 | 8 | exact | 309603760 | 0.1783 | 0.0006 |
| svd | C10000 | 2 | 4 | 600 | exact | 321103648 | 0.1671 | 0.0005 |
| svd | C10000 | 2 | 64 | 8 | exact | 3527777200 | 0.3737 | 0.0001 |
| svd | C10000 | 2 | 64 | 600 | exact | 3539277088 | 0.3742 | 0.0001 |
| svd | C10000 | 4 | 4 | 8 | exact | 2143298912 | 0.9255 | 0.0004 |
| svd | C10000 | 4 | 4 | 600 | exact | 2326875744 | 0.9043 | 0.0004 |
| svd | C10000 | 4 | 64 | 8 | exact | 11608514912 | 1.9621 | 0.0002 |
| svd | C10000 | 4 | 64 | 600 | exact | 11792091744 | 1.7503 | 0.0001 |
| eig | RR | 2 | 2 | 8 | repeated | 207816 | 0.0059 | 0.0282 |
| eig | RR | 2 | 2 | 300 | repeated | 247076 | 0.0083 | 0.0336 |
| eig | RR | 5 | 5 | 8 | repeated | 400850 | 0.0228 | 0.0570 |
| eig | RR | 5 | 5 | 300 | repeated | 1914025 | 0.0165 | 0.0086 |
| eig | RR | 10 | 10 | 8 | repeated | 3402400 | 0.0367 | 0.0108 |
| eig | RR | 10 | 10 | 300 | repeated | 33376400 | 0.0349 | 0.0010 |
| eig | RR | 20 | 20 | 8 | repeated | 91849600 | 0.0939 | 0.0010 |
| eig | RR | 20 | 20 | 300 | repeated | 1017533600 | 0.0884 | 0.0001 |
| eig | RR | 50 | 50 | 8 | repeated | 15182235000 | 0.5272 | 0.0000 |
| eig | RR | 50 | 50 | 300 | repeated | 176014897500 | 0.4441 | 0.0000 |
| eig | RR | 100 | 100 | 8 | repeated | 906546240000 | 1.8671 | 0.0000 |
| eig | RR | 100 | 100 | 300 | repeated | 10601535840000 | 1.7594 | 0.0000 |
| eig | RR | 200 | 200 | 8 | repeated | 56839581360000 | 7.6775 | 0.0000 |
| eig | RR | 200 | 200 | 300 | repeated | 667431421040000 | 7.7460 | 0.0000 |
| eig-repeated | RR | 2 | 2 | 8 | repeated | 207816 | 0.0112 | 0.0537 |
| eig-repeated | RR | 2 | 2 | 300 | repeated | 247076 | 0.0104 | 0.0423 |
| eig-repeated | RR | 4 | 4 | 8 | repeated | 287232 | 0.0231 | 0.0804 |
| eig-repeated | RR | 4 | 4 | 300 | repeated | 878976 | 0.0216 | 0.0246 |
| eig-repeated | RR | 6 | 6 | 8 | repeated | 607016 | 0.0504 | 0.0831 |
| eig-repeated | RR | 6 | 6 | 300 | repeated | 3747872 | 0.0487 | 0.0130 |
| eig-repeated | RR | 8 | 8 | 8 | repeated | 1516416 | 0.0824 | 0.0543 |
| eig-repeated | RR | 8 | 8 | 300 | repeated | 12401024 | 0.0877 | 0.0071 |
| eig-repeated | RR | 10 | 10 | 8 | repeated | 3402400 | 0.1135 | 0.0334 |
| eig-repeated | RR | 10 | 10 | 300 | repeated | 33376400 | 0.2192 | 0.0066 |
