# matrix.charpoly_work calibration

The whole exact route's time (eigenvalues and singular values over RR and CC: the exponent scan, exact entries,
A·Aᴴ for singular values, the integer Berkowitz characteristic polynomial, the squarefree test or Yun's
decomposition, Laguerre's roots) against its charge (`_spectrum_work`, `_square_work`, `_yun_work` in
lib/_sage_rdf.py). `E` is the span of the entries' binary exponents (both ends present; the entries' exact
sizes are about 53 + E/2 bits); dense matrices, so the coefficients grow to about n·b bits. `eig-repeated`
is two equal dense blocks (a squared characteristic polynomial: Yun's route).

Run with `node dist/src/cli.js --sage bench/sage-charpoly-work/run.py GROUP` for each group in run.py, one at a
time, on a shared and loaded Linux machine (Node 24); the raw lines are results.jsonl.

**Time per charged unit, over the 83 cases on the exact route: at most 1.43 us (median 0.032 us).** The
limit's documentation states at most 1.5 us a unit, so a limit L bounds the route at about 1.5 L us here.
Rows with `exact` no took the double path (not charged), and are listed for completeness.

| kind | field | m | n | E | exact | units | seconds | us/unit |
|---|---|---:|---:|---:|---|---:|---:|---:|
| eig | CC | 2 | 2 | 8 | yes | 107232 | 0.0331 | 0.3087 |
| eig | CC | 2 | 2 | 600 | yes | 225192 | 0.0293 | 0.1301 |
| eig | CC | 2 | 2 | 1200 | yes | 487536 | 0.0324 | 0.0664 |
| eig | CC | 3 | 3 | 8 | yes | 129043 | 0.0556 | 0.4307 |
| eig | CC | 3 | 3 | 600 | yes | 684577 | 0.0473 | 0.0691 |
| eig | CC | 3 | 3 | 1200 | yes | 1945711 | 0.0558 | 0.0287 |
| eig | CC | 4 | 4 | 8 | yes | 181024 | 0.0777 | 0.4294 |
| eig | CC | 4 | 4 | 600 | yes | 1873088 | 0.0665 | 0.0355 |
| eig | CC | 4 | 4 | 1200 | yes | 5890752 | 0.2924 | 0.0496 |
| eig | CC | 5 | 5 | 8 | yes | 283125 | 0.3104 | 1.0965 |
| eig | CC | 5 | 5 | 600 | yes | 4322500 | 0.1847 | 0.0427 |
| eig | CC | 5 | 5 | 1200 | yes | 13913750 | 0.2767 | 0.0199 |
| eig | CC | 6 | 6 | 8 | yes | 460576 | 0.6563 | 1.4250 |
| eig | CC | 6 | 6 | 600 | yes | 8713864 | 0.2751 | 0.0316 |
| eig | CC | 8 | 8 | 8 | yes | 1169568 | 0.5448 | 0.4658 |
| eig | CC | 10 | 10 | 8 | yes | 2405000 | 0.3845 | 0.1599 |
| eig | CC | 12 | 12 | 8 | yes | 4848832 | 0.5020 | 0.1035 |
| eig | RR | 2 | 2 | 600 | yes | 225192 | 0.0223 | 0.0991 |
| eig | RR | 2 | 2 | 1200 | yes | 487536 | 0.0229 | 0.0469 |
| eig | RR | 2 | 2 | 2000 | yes | 1052744 | 0.0281 | 0.0267 |
| eig | RR | 3 | 3 | 600 | yes | 684577 | 0.0880 | 0.1286 |
| eig | RR | 3 | 3 | 1200 | yes | 1945711 | 0.0557 | 0.0286 |
| eig | RR | 3 | 3 | 2000 | yes | 4785850 | 0.1703 | 0.0356 |
| eig | RR | 4 | 4 | 600 | yes | 1873088 | 0.0824 | 0.0440 |
| eig | RR | 4 | 4 | 1200 | yes | 5890752 | 0.0637 | 0.0108 |
| eig | RR | 4 | 4 | 2000 | yes | 14697152 | 0.1119 | 0.0076 |
| eig | RR | 5 | 5 | 600 | yes | 4322500 | 0.0784 | 0.0181 |
| eig | RR | 5 | 5 | 1200 | yes | 13913750 | 0.4101 | 0.0295 |
| eig | RR | 5 | 5 | 2000 | yes | 35431875 | 0.2633 | 0.0074 |
| eig | RR | 6 | 6 | 600 | yes | 8713864 | 0.1465 | 0.0168 |
| eig | RR | 6 | 6 | 1200 | yes | 28757152 | 0.1694 | 0.0059 |
| eig | RR | 6 | 6 | 2000 | yes | 72951400 | 0.9010 | 0.0124 |
| eig | RR | 8 | 8 | 600 | yes | 27369120 | 0.3994 | 0.0146 |
| eig | RR | 8 | 8 | 1200 | yes | 89684768 | 0.4259 | 0.0047 |
| eig | RR | 10 | 10 | 600 | yes | 65640000 | 0.7042 | 0.0107 |
| eig | RR | 10 | 10 | 1200 | yes | 217450000 | 1.3265 | 0.0061 |
| eig | RR | 12 | 12 | 600 | yes | 134660512 | 0.8613 | 0.0064 |
| eig | RR | 12 | 12 | 1200 | yes | 449078464 | 1.7250 | 0.0038 |
| eig-repeated | CC | 2 | 2 | 600 | yes | 227308 | 0.0282 | 0.1242 |
| eig-repeated | CC | 4 | 4 | 600 | yes | 2002688 | 0.0676 | 0.0337 |
| eig-repeated | RR | 2 | 2 | 600 | no | 227308 | 0.2595 | 1.1415 |
| eig-repeated | RR | 2 | 2 | 1200 | no | 494592 | 0.0092 | 0.0187 |
| eig-repeated | RR | 4 | 4 | 600 | yes | 2002688 | 0.0282 | 0.0141 |
| eig-repeated | RR | 4 | 4 | 1200 | yes | 6326352 | 0.0315 | 0.0050 |
| eig-repeated | RR | 6 | 6 | 600 | yes | 10168300 | 0.0723 | 0.0071 |
| eig-repeated | RR | 6 | 6 | 1200 | yes | 33685552 | 0.0691 | 0.0020 |
| svd | CC | 1 | 1 | 600 | no | 126973 | 0.2454 | 1.9329 |
| svd | CC | 1 | 1 | 1200 | no | 188732 | 0.0057 | 0.0303 |
| svd | CC | 1 | 64 | 600 | yes | 161579 | 0.0594 | 0.3674 |
| svd | CC | 1 | 64 | 1200 | yes | 220988 | 0.0620 | 0.2806 |
| svd | CC | 1 | 1024 | 600 | yes | 653099 | 0.5021 | 0.7688 |
| svd | CC | 1 | 1024 | 1200 | yes | 716759 | 0.6127 | 0.8549 |
| svd | CC | 2 | 1 | 600 | yes | 489072 | 0.0143 | 0.0293 |
| svd | CC | 2 | 1 | 1200 | yes | 1446976 | 0.0191 | 0.0132 |
| svd | CC | 2 | 64 | 600 | yes | 603656 | 0.0803 | 0.1330 |
| svd | CC | 2 | 64 | 1200 | yes | 1543744 | 0.1114 | 0.0722 |
| svd | CC | 2 | 1024 | 600 | yes | 2078216 | 0.9972 | 0.4798 |
| svd | CC | 2 | 1024 | 1200 | yes | 3051320 | 1.5081 | 0.4943 |
| svd | CC | 3 | 1 | 600 | yes | 2006914 | 0.0451 | 0.0225 |
| svd | CC | 3 | 1 | 1200 | yes | 6805732 | 0.0399 | 0.0059 |
| svd | CC | 3 | 64 | 600 | yes | 2259400 | 0.3632 | 0.1608 |
| svd | CC | 3 | 64 | 1200 | yes | 6999268 | 0.2168 | 0.0310 |
| svd | CC | 3 | 1024 | 600 | yes | 5208520 | 1.8604 | 0.3572 |
| svd | CC | 3 | 1024 | 1200 | yes | 10058719 | 2.6719 | 0.2656 |
| svd | CC | 4 | 4 | 600 | yes | 6186688 | 0.1417 | 0.0229 |
| svd | CC | 4 | 64 | 600 | yes | 6493888 | 0.2948 | 0.0454 |
| svd | RR | 1 | 1 | 1200 | no | 188348 | 0.2421 | 1.2855 |
| svd | RR | 1 | 64 | 1200 | yes | 196412 | 0.0396 | 0.2016 |
| svd | RR | 1 | 1024 | 1200 | yes | 323543 | 0.2578 | 0.7967 |
| svd | RR | 1 | 8192 | 1200 | yes | 1241047 | 1.6795 | 1.3533 |
| svd | RR | 2 | 1 | 1200 | yes | 1445824 | 0.0151 | 0.0104 |
| svd | RR | 2 | 64 | 1200 | yes | 1470016 | 0.0485 | 0.0330 |
| svd | RR | 2 | 1024 | 1200 | yes | 1871672 | 0.5366 | 0.2867 |
| svd | RR | 2 | 8192 | 1200 | yes | 4624184 | 4.2292 | 0.9146 |
| svd | RR | 3 | 4 | 600 | yes | 2065864 | 0.0503 | 0.0243 |
| svd | RR | 3 | 4 | 1200 | yes | 6805732 | 0.0552 | 0.0081 |
| svd | RR | 3 | 64 | 600 | yes | 2111944 | 0.0950 | 0.0450 |
| svd | RR | 3 | 64 | 1200 | yes | 6851812 | 0.1239 | 0.0181 |
| svd | RR | 4 | 4 | 600 | yes | 6171328 | 0.0574 | 0.0093 |
| svd | RR | 4 | 4 | 1200 | yes | 21120800 | 0.1016 | 0.0048 |
| svd | RR | 4 | 64 | 600 | yes | 6248128 | 0.1566 | 0.0251 |
| svd | RR | 4 | 64 | 1200 | yes | 21197600 | 0.2424 | 0.0114 |
| svd | RR | 5 | 4 | 600 | yes | 14720805 | 0.1334 | 0.0091 |
| svd | RR | 5 | 4 | 1200 | yes | 50671430 | 0.1485 | 0.0029 |
| svd | RR | 5 | 64 | 600 | yes | 14836005 | 0.8006 | 0.0540 |
| svd | RR | 5 | 64 | 1200 | yes | 51290380 | 0.3886 | 0.0076 |
| svd | RR | 6 | 6 | 600 | yes | 30152872 | 0.2583 | 0.0086 |
| svd | RR | 6 | 64 | 600 | yes | 30308776 | 0.7419 | 0.0245 |
