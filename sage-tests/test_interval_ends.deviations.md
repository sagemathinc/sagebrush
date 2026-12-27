# test_interval_ends: deviations from Sage 10.10

Lines of `test_interval_ends.out` that are Sagebrush's; every other line is Sage's.

Square roots are enclosed with a margin, at 0 too. Symbolic numbers are compared and enclosed as `design/sage-deviations.md`, "Real intervals", says.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 247 | `Z.sqrt() (0.000000000000000, 0.000000000000000) 0.000000000000000` | `Z.sqrt() (-1.05879118406788e-22, 1.05879118406788e-22) 2.11758236813575e-22` |
| 248 | `O.sqrt() (0.000000000000000, -0.000000000000000) -0.000000000000000` | `O.sqrt() (-1.05879118406788e-22, 1.05879118406788e-22) 2.11758236813575e-22` |
| 249 | `N.sqrt() (-0.000000000000000, -0.000000000000000) 0.000000000000000` | `N.sqrt() (-1.05879118406788e-22, 1.05879118406788e-22) 2.11758236813575e-22` |
| 290 | `sin(1)**2+cos(1)**2 in RIF(1) False` | `sin(1)**2+cos(1)**2 in RIF(1) True` |
| 300 | `bool(RIF(3,4)==pi) TypeError` | `bool(RIF(3,4)==pi) False` |
| 301 | `bool(RIF(3,4)!=pi) TypeError` | `bool(RIF(3,4)!=pi) False` |
| 304 | `bool(RIF(3,4)==log(8)/log(2)) TypeError` | `bool(RIF(3,4)==log(8)/log(2)) False` |
| 305 | `bool(RIF(3,4)!=log(8)/log(2)) True` | `bool(RIF(3,4)!=log(8)/log(2)) False` |
| 306 | `bool(RIF(1,2)==SR(1)) TypeError` | `bool(RIF(1,2)==SR(1)) False` |
| 307 | `bool(RIF(1,2)!=SR(1)) True` | `bool(RIF(1,2)!=SR(1)) False` |
| 314 | `bool(RIF(pi)==pi) TypeError` | `bool(RIF(pi)==pi) False` |
| 315 | `bool(RIF(pi)!=pi) TypeError` | `bool(RIF(pi)!=pi) False` |
| 317 | `RIF(0,log(8)/log(2)).upper().exact_rational() 3` | `RIF(0,log(8)/log(2)).upper().exact_rational() 6755399441055745/2251799813685248` |
| 318 | `RIF(log(8)/log(2)).endpoints() (3.00000000000000, 3.00000000000000)` | `RIF(log(8)/log(2)).endpoints() (2.99999999999999, 3.00000000000001)` |
