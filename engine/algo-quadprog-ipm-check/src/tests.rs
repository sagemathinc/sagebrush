use super::*;
const INF: f64 = f64::INFINITY;
const NONE: Cols = Cols { ptr: &[0, 0, 0], ind: &[], val: &[] };

/// min (x1-1)^2 + (x2-2.5)^2, Nocedal and Wright, Example 16.4: x = (1.4, 1.7), first row active with multiplier 0.8.
fn example<R>(f: impl FnOnce(&Data) -> R) -> R {
    f(&Data {
        p: Cols { ptr: &[0, 1, 2], ind: &[0, 1], val: &[2.0, 2.0] },
        q: &[-2.0, -5.0],
        a: Cols { ptr: &[0, 3, 6], ind: &[0, 1, 2, 0, 1, 2], val: &[1.0, -1.0, -1.0, -2.0, -2.0, 2.0] },
        rl: &[-2.0, -6.0, -2.0],
        ru: &[INF, INF, INF],
        l: &[0.0, 0.0],
        u: &[INF, INF],
    })
}

/// One variable, one row a x between rl and ru.
fn one<R>(p: f64, q: f64, a: f64, row: [f64; 2], col: [f64; 2], f: impl FnOnce(&Data) -> R) -> R {
    let c = |v| if v == 0.0 { Cols { ptr: &[0, 0], ind: &[], val: &[] } } else { Cols { ptr: &[0, 1], ind: &[0], val: &[] } };
    let (vp, va) = ([p], [a]);
    let (cp, ca) = (c(p), c(a));
    f(&Data {
        p: Cols { val: &vp[..cp.ind.len()], ..cp },
        q: &[q],
        a: Cols { val: &va[..ca.ind.len()], ..ca },
        rl: &[row[0]],
        ru: &[row[1]],
        l: &[col[0]],
        u: &[col[1]],
    })
}

#[test]
fn optimum_and_broken_optima() {
    let (x, y, z) = ([1.4, 1.7], [0.8, 0.0, 0.0], [0.0, 0.0]);
    example(|d| {
        let r = d.optimal(&x, &y, &z, 1e-12).unwrap();
        assert!((r.objective + 6.45).abs() < 1e-14 && r.gap.abs() < 1e-14 && r.convex);
        let bad = |x: &[f64], y: &[f64], z: &[f64]| d.optimal(x, y, z, 1e-8).unwrap_err();
        assert!(matches!(bad(&[-1e-300, 1.7], &y, &z), Refused::Bound(0)));
        assert!(matches!(bad(&[1.4, 1.71], &y, &z), Refused::Row(0, ..)));
        assert!(matches!(bad(&x, &[0.8001, 0.0, 0.0], &z), Refused::Stationarity(0, ..)));
        assert!(matches!(bad(&x, &[-0.8, 0.0, 0.0], &z), Refused::SignY(0)));
        assert!(matches!(bad(&x, &y, &[0.0, -1e-300]), Refused::SignZ(1)));
        assert!(matches!(bad(&[1.4], &y, &z), Refused::Malformed("x")));
        assert!(matches!(bad(&x, &[f64::NAN, 0.0, 0.0], &z), Refused::Malformed("y")));
    });
    // stationary, right signs, but the multiplier belongs to a side that is not active: a column, then a row
    one(2.0, 1.0, 0.0, [-INF, INF], [0.0, INF], |d| {
        assert!(matches!(d.optimal(&[2.0], &[0.0], &[5.0], 1e-8), Err(Refused::PairColumn(0, ..))));
        assert!(d.optimal(&[0.0], &[0.0], &[1.0], 1e-8).is_ok());
    });
    one(2.0, 1.0, 1.0, [0.0, INF], [-INF, INF], |d| {
        assert!(matches!(d.optimal(&[2.0], &[5.0], &[0.0], 1e-8), Err(Refused::PairRow(0, ..))));
        assert!(d.optimal(&[0.0], &[1.0], &[0.0], 1e-8).is_ok());
    });
}

/// Each limit from both sides.
#[test]
fn the_allowances() {
    let t = 1e-8;
    // row a x >= 5 a, with the unit a (1 + 5): the same for every a
    for a in [1.0, 1e-9, 1e9] {
        one(0.0, 0.0, a, [5.0 * a, INF], [-INF, INF], |d| {
            assert!(d.optimal(&[5.0 - 5.9e-8], &[0.0], &[0.0], t).is_ok());
            assert!(matches!(d.optimal(&[5.0 - 6.1e-8], &[0.0], &[0.0], t), Err(Refused::Row(0, ..))));
        });
        // stationarity in units of the cost: a/2 x^2 - a x has max |P_ij| + |q| = 2 a
        one(a, -a, 0.0, [-INF, INF], [-INF, INF], |d| {
            assert!(d.optimal(&[1.0 + 0.4e-8], &[0.0], &[0.0], t).is_ok());
            assert!(matches!(d.optimal(&[1.0 + 2.1e-8], &[0.0], &[0.0], t), Err(Refused::Stationarity(0, ..))));
            // in between the gap decides, r x = 1.9e-8 a against 1e-8 (1 + a/2), unless the whole objective is tiny
            let r = d.optimal(&[1.0 + 1.9e-8], &[0.0], &[0.0], t);
            assert!(if a < 1.0 { r.is_ok() } else { matches!(r, Err(Refused::Gap(..))) });
        });
        // min a x, x >= 0: x a is the product and the gap; the units are a + a and 1 for the pair, for the gap a x + a and 1 + a x
        one(0.0, a, 0.0, [-INF, INF], [0.0, INF], |d| {
            assert!(d.optimal(&[0.9e-8 / a.max(1.0)], &[0.0], &[a], t).is_ok());
            assert!(matches!(d.optimal(&[1.1e-8 / a.max(1.0)], &[0.0], &[a], t), Err(Refused::Gap(..))));
            assert!(matches!(d.optimal(&[2.1e-8], &[0.0], &[a], t), Err(Refused::PairColumn(..))));
        });
    }
    // an offset doesn't loosen anything beyond rounding: x >= 1.7e9, x1 - x2 >= 3
    let s = 1.7e9;
    let d = Data { p: NONE, q: &[1.0, 0.0], a: Cols { ptr: &[0, 1, 2], ind: &[0, 0], val: &[1.0, -1.0] }, rl: &[3.0], ru: &[INF], l: &[s, s], u: &[INF, INF] };
    assert!(d.optimal(&[s + 3.0, s], &[1.0], &[0.0, 1.0], t).is_ok());
    assert!(matches!(d.optimal(&[s + 2.9999, s], &[1.0], &[0.0, 1.0], t), Err(Refused::Row(0, ..))));
    assert!(matches!(d.optimal(&[s + 3.001, s], &[1.0], &[0.0, 1.0], t), Err(Refused::PairRow(0, ..))));
    // nor does a block with large numbers: x1 = 1, x2 = 1e12, x3 free of cost
    let a = Cols { ptr: &[0, 2, 3], ind: &[0, 2, 1], val: &[1.0, 1.0, 1.0] };
    let d = Data { p: NONE, q: &[1.0, 1e12], a, rl: &[1.0, 1e12, -INF], ru: &[1.0, 1e12, 0.9], l: &[-INF; 2], u: &[INF; 2] };
    assert!(matches!(d.optimal(&[1.0, 1e12], &[1.0, 1e12, 0.0], &[0.0; 2], t), Err(Refused::Row(2, ..))));
    let d = Data { ru: &[1.0, 1e12, 1.1], ..d };
    assert!(d.optimal(&[1.0, 1e12], &[1.0, 1e12, 0.0], &[0.0; 2], t).is_ok());
    assert!(matches!(d.optimal(&[1.0, 1e12], &[1.001, 1e12, 0.0], &[0.0; 2], t), Err(Refused::Stationarity(0, ..))));
    // x = (1e16, 1e16) for (x1 - x2)^2 / 2 - x1 + x2: the residual is (-1, 1), all of the cost, and below the rounding of its terms
    let p = Cols { ptr: &[0, 1, 3], ind: &[0, 0, 1], val: &[1.0, -1.0, 1.0] };
    let d = Data { p, q: &[-1.0, 1.0], a: NONE, rl: &[], ru: &[], l: &[-INF; 2], u: &[INF; 2] };
    assert!(d.optimal(&[1.0, 0.0], &[], &[0.0; 2], t).is_ok());
    assert!(matches!(d.optimal(&[1e16, 1e16], &[], &[0.0; 2], t), Err(Refused::Stationarity(0, ..))));
    // a column without costs gets its unit from the cheapest neighbour: min x1 + 1e12 x3, x1 = x2, x2 >= 3; (5, 5) is not an optimum
    let a = Cols { ptr: &[0, 1, 2, 3], ind: &[0, 0, 0], val: &[1.0, -1.0, 1.0] };
    let p = Cols { ptr: &[0; 4], ind: &[], val: &[] };
    let d = Data { p, q: &[1.0, 0.0, 1e12], a, rl: &[0.0], ru: &[0.0], l: &[-INF, 3.0, 0.0], u: &[INF; 3] };
    assert!(d.optimal(&[3.0, 3.0, 0.0], &[1.0], &[0.0, 1.0, 1e12 - 1.0], t).is_ok());
    assert!(matches!(d.optimal(&[5.0, 5.0, 0.0], &[1.0], &[0.0, 0.0, 1e12 - 1.0], t), Err(Refused::Stationarity(1, ..))));
}

#[test]
fn convexity() {
    let a = NONE;
    let look = |v: &[f64]| {
        let p = Cols { ptr: &[0, 1, 3], ind: &[0, 0, 1], val: v };
        Data { p, q: &[0.0, 0.0], a, rl: &[], ru: &[], l: &[-INF, -INF], u: &[INF, INF] }.optimal(&[0.0; 2], &[], &[0.0; 2], 1e-8)
    };
    // the smallest eigenvalue is 1 - c: accepted down to about -1.1e-10
    for (c, ok) in [(1.0, true), (1.0 + 0.9e-10, true), (1.0 + 1.3e-10, false), (1.0 + 1e-8, false), (1.001, false), (-1.0, true), (-1.001, false)] {
        assert_eq!(look(&[1.0, c, 1.0]).is_ok(), ok, "{c}");
        assert_eq!(look(&[1e8, c * 1e-2, 1e-12]).is_ok(), ok, "{c}");
    }
    assert!(matches!(look(&[1e-200, 1e200, 1e-200]), Err(Refused::NotConvex(_))));
    assert!(matches!(look(&[0.0, 1.0, 5.0]), Err(Refused::NotConvex(_))));
    assert!(matches!(look(&[-1.0, 0.0, 5.0]), Err(Refused::NotConvex(_))));
    assert!(look(&[0.0, 0.0, 5.0]).is_ok());
    let v = [1e-200, 1e200, 1e-200, 1e200, 5e-201, 1e-200];
    let p = Cols { ptr: &[0, 1, 3, 6], ind: &[0, 0, 1, 0, 1, 2], val: &v };
    let d = Data { p, q: &[0.0; 3], a: Cols { ptr: &[0; 4], ..a }, rl: &[], ru: &[], l: &[-1.0; 3], u: &[1.0; 3] };
    assert!(matches!(d.optimal(&[0.0; 3], &[], &[0.0; 3], 1e-8), Err(Refused::NotConvex(_))));
    // large ones: I + (a cycle) (1 + e)/2 in shuffled order is semidefinite only for e = 0
    for n in [402usize, 5000] {
        for (e, ok) in [(0.0, true), (1e-6, false)] {
            let mut cols: Vec<Vec<(usize, f64)>> = (0..n).map(|j| vec![(j, 1.0)]).collect();
            for k in 0..n {
                let (i, j) = (k * 7 % n, (k + 1) * 7 % n);
                cols[i.max(j)].push((i.min(j), 0.5 + e));
            }
            let ptr: Vec<usize> = (0..=n).map(|j| cols[..j].iter().map(|c| c.len()).sum()).collect();
            let (ind, val): (Vec<usize>, Vec<f64>) = cols.iter().flatten().copied().unzip();
            let zero = vec![0usize; n + 1];
            let d = Data { p: Cols { ptr: &ptr, ind: &ind, val: &val }, q: &vec![0.0; n], a: Cols { ptr: &zero, ind: &[], val: &[] }, rl: &[], ru: &[], l: &vec![-1.0; n], u: &vec![1.0; n] };
            let r = d.optimal(&vec![0.0; n], &[], &vec![0.0; n], 1e-8);
            assert!(r.is_ok_and(|r| r.convex) == ok, "{n} {e}");
        }
    }
    // one entry -1 among 401
    let n = 401;
    let val: Vec<f64> = (0..n).map(|i| if i == 77 { -1.0 } else { 1.0 }).collect();
    let (ptr, ind): (Vec<usize>, Vec<usize>) = ((0..=n).collect(), (0..n).collect());
    let d = Data { p: Cols { ptr: &ptr, ind: &ind, val: &val }, q: &vec![0.0; n], a: Cols { ptr: &vec![0; n + 1], ind: &[], val: &[] }, rl: &[], ru: &[], l: &vec![-1.0; n], u: &vec![1.0; n] };
    assert!(matches!(d.optimal(&vec![0.0; n], &[], &vec![0.0; n], 1e-8), Err(Refused::NotConvex(_))));
}

#[test]
fn indefinite() {
    let p = Cols { ptr: &[0, 1, 3], ind: &[0, 0, 1], val: &[1.0, 1.5, 1.0] };
    let d = Data { p, q: &[0.0, 0.0], a: NONE, rl: &[], ru: &[], l: &[-INF, -INF], u: &[INF, INF] };
    assert_eq!(d.indefinite(&[1.0, -1.0], -1.0), Ok(()));
    for wrong in [-2.0, -1.0 + 1e-13, 1.0, -1e300, f64::NAN] {
        assert!(matches!(d.indefinite(&[1.0, -1.0], wrong), Err(Refused::Stated(..))));
    }
    assert!(matches!(d.indefinite(&[1.0, 1.0], -1.0), Err(Refused::NoProof(_))));
    assert!(matches!(d.indefinite(&[0.0, 0.0], -1.0), Err(Refused::NoProof(_))));
    // v'Pv = -1e500: the sign is known, the number is -inf
    let d = Data { p: Cols { ptr: &[0, 1, 2], ind: &[0, 1], val: &[-1e300, 1.0] }, ..d };
    assert_eq!(d.indefinite(&[1e100, 0.0], -INF), Ok(()));
    assert!(matches!(d.indefinite(&[1e100, 0.0], -1e300), Err(Refused::Stated(..))));
}

#[test]
fn farkas() {
    // x1 + x2 >= 3 with x in [0, 1]^2
    let a = Cols { ptr: &[0, 1, 2], ind: &[0, 0], val: &[1.0, 1.0] };
    let d = Data { p: NONE, q: &[0.0, 0.0], a, rl: &[3.0], ru: &[INF], l: &[0.0, 0.0], u: &[1.0, 1.0] };
    assert_eq!(d.infeasible(&[1.0], &[-1.0, -1.0], 1.0, INF), Ok(()));
    // the finite bounds pay for what z leaves out: the same proof
    assert_eq!(d.infeasible(&[1.0], &[-1.0, 0.0], 1.0, INF), Ok(()));
    assert!(matches!(d.infeasible(&[1.0], &[-1.0, -1.0], 1.0001, INF), Err(Refused::Stated("margin", ..))));
    assert!(matches!(d.infeasible(&[1.0], &[-1.0, -1.0], 0.2, INF), Err(Refused::Stated("margin", ..))));
    assert!(matches!(d.infeasible(&[1.0], &[-1.0, -1.0], 1.0, 1e9), Err(Refused::Stated("radius", ..))));
    assert!(matches!(d.infeasible(&[-1.0], &[1.0, 1.0], 1.0, INF), Err(Refused::SignY(0))));
    for y in [0.0, 0.5, 1.5, 1000.0] {
        assert!(matches!(d.infeasible(&[y], &[-y, -y], y, INF), Err(Refused::Size(_))));
    }
    assert!(matches!(Data { rl: &[2.0], ..d }.infeasible(&[1.0], &[-1.0, 0.0], 0.1, INF), Err(Refused::NoProof(_))));
    // without the bound on x2: nothing within the radius
    let far = Data { a: Cols { val: &[1.0, 1e-9], ..a }, u: &[1.0, INF], ..d };
    assert_eq!(far.infeasible(&[1.0], &[-1.0, 0.0], 2.0, 1.9e9), Ok(()));
    for r in [INF, 2.1e9, 1e8] {
        assert!(matches!(far.infeasible(&[1.0], &[-1.0, 0.0], 2.0, r), Err(Refused::Stated("radius", ..))));
    }
    // (1 - 1e-12) x1 + 1e-8 x2 >= 1 has the point (1, 1e-4): what is left is 1e-12, and the radius 1e-4
    let near = Data { a: Cols { val: &[1.0 - 1e-12, 1e-8], ..a }, rl: &[1.0], u: &[1.0, INF], ..d };
    assert!(near.infeasible(&[1.0], &[0.0, 0.0], 1.0, 1e8).is_err());
    assert!(near.infeasible(&[1.0], &[0.0, 0.0], 0.9e-12, 1e8).is_err());
    // offsets: x1 - x2 >= -41, x2 - x1 >= 39 is feasible, however large the bounds are
    let (t, y) = (1.7e9, [1.0, 0.99999999637]);
    let a2 = Cols { ptr: &[0, 2, 4], ind: &[0, 1, 0, 1], val: &[1.0, -1.0, -1.0, 1.0] };
    let d2 = Data { a: a2, rl: &[-41.0, 39.0], ru: &[INF, INF], l: &[t, t], u: &[INF, INF], ..d };
    assert!(matches!(d2.infeasible(&y, &[0.0, 1.0 - 0.99999999637], 1.0, 1e8), Err(Refused::NoProof(_))));
    // sums beyond the range of f64 prove nothing
    assert!(Data { rl: &[1e308], a: Cols { val: &[1e308, -1e308], ..a }, l: &[-1e308; 2], u: &[1e308; 2], ..d }.infeasible(&[1.0], &[0.0, 0.0], 1.0, INF).is_err());
    // the exact solution 1e310 is not an f64: no infinite radius
    let r = Data { a: Cols { val: &[1e-150, 1.0], ..a }, rl: &[1e160], u: &[INF, 1.0], ..d };
    assert!(r.infeasible(&[1.0], &[0.0, -1.0], 0.5e160, INF).is_err());
    assert_eq!(r.infeasible(&[1.0], &[0.0, -1.0], 0.5e160, f64::MAX), Ok(()));
}

#[test]
fn rays() {
    // min -x1 over x1 - x2 = 0, x >= 0
    let a = Cols { ptr: &[0, 1, 2], ind: &[0, 0], val: &[1.0, -1.0] };
    let d = Data { p: NONE, q: &[-1.0, 0.0], a, rl: &[0.0], ru: &[0.0], l: &[0.0, 0.0], u: &[INF, INF] };
    let x = [2.0, 2.0];
    assert_eq!(d.unbounded(&x, &[1.0, 1.0], 0.0, 1e-8), Ok(()));
    assert!(matches!(d.unbounded(&x, &[1.0, 1.0], 1e-9, 1e-8), Err(Refused::Stated("defect", ..))));
    assert!(matches!(d.unbounded(&x, &[1.0, 0.75], 0.0, 1e-8), Err(Refused::Stated("defect", ..))));
    assert!(matches!(d.unbounded(&x, &[1.0, 0.75], 0.25, 1e-8), Err(Refused::Stated("defect against the slope", ..))));
    // a defect of 2^-30 is too much for a slope that is 0.026 of its terms
    let (e, half) = (0.5f64.powi(30), 0.50001 * 0.5f64.powi(30));
    assert_eq!(d.unbounded(&x, &[1.0, 1.0 - e], half, 1e-8), Ok(()));
    assert!(matches!(Data { q: &[-1.0, 0.95], ..d }.unbounded(&x, &[1.0, 1.0 - e], half, 1e-8), Err(Refused::Stated("defect against the slope", ..))));
    assert!(matches!(d.unbounded(&x, &[0.5, 0.5], 0.0, 1e-8), Err(Refused::Size(_))));
    assert!(matches!(d.unbounded(&x, &[8.0, 8.0], 0.0, 1e-8), Err(Refused::Size(_))));
    assert!(matches!(d.unbounded(&[2.0, 1.0], &[1.0, 1.0], 0.0, 1e-8), Err(Refused::Row(0, ..))));
    assert!(matches!(d.unbounded(&x, &[-1.0, -1.0], 0.0, 1e-8), Err(Refused::NoProof(_))));
    // an exact ray needs no slope beyond 0; any other one does
    assert_eq!(Data { q: &[-1.0, 1.0 - 1e-10], ..d }.unbounded(&x, &[1.0, 1.0], 0.0, 1e-8), Ok(()));
    assert!(matches!(Data { q: &[-1.0, 1.0], ..d }.unbounded(&x, &[1.0, 1.0], 0.0, 1e-8), Err(Refused::NoProof(_))));
    assert!(matches!(Data { q: &[-1.0, 1.0 - 1e-10], ..d }.unbounded(&x, &[1.0, 1.0 - e], half, 1e-8), Err(Refused::NoProof(_))));
    assert!(matches!(Data { u: &[INF, 9.0], ..d }.unbounded(&x, &[1.0, 1.0], 0.0, 1e-8), Err(Refused::Cone(1, _))));
    // P curves along it; the defect is relative to the terms of the row
    let p = Cols { ptr: &[0, 0, 1], ind: &[1], val: &[1e-3] };
    assert!(matches!(Data { p, ..d }.unbounded(&x, &[1.0, 1.0], 0.0, 1e-8), Err(Refused::Stated("defect", ..))));
    assert!(matches!(Data { p, ..d }.unbounded(&x, &[1.0, 1.0], 1.0, 1e-8), Err(Refused::Stated("defect against the slope", ..))));
    let small = Data { a: Cols { val: &[5e-9, 1.0], ..a }, rl: &[-INF], ru: &[1.0], ..d };
    assert!(matches!(small.unbounded(&[0.0, 0.0], &[1.0, 0.0], 0.0, 1e-8), Err(Refused::Stated("defect", ..))));
    assert!(small.unbounded(&[0.0, 0.0], &[1.0, 0.0], 5e-9, 1e-8).is_err());
}

#[test]
fn stated_numbers() {
    let (x, y, z) = ([1.4, 1.7], [0.8, 0.0, 0.0], [0.0, 1e-9]);
    let r = example(|d| d.numbers(&x, &y, &z).unwrap());
    let own = [r.objective, r.objective - r.gap, r.gap, r.primal, r.dual];
    let ok = |v: [f64; 5]| r.agree(v[0], v[1], v[2], v[3], v[4]);
    assert_eq!(ok(own), Ok(()));
    for k in 0..5 {
        for wrong in [1e-13, 1e300, INF, f64::NAN] {
            let mut v = own;
            v[k] += wrong;
            assert!(matches!(ok(v), Err(Refused::Stated(..))), "{k} {wrong}");
        }
    }
    let mut low = own;
    low[4] *= 1.0 - 1e-9;
    assert!(ok(low).is_err());
    // a residual is a bound: below the true one it is refused even where the rounding of its terms would excuse the difference
    let tiny = Numbers { primal: 1e-20, slack: [1e-19; 4], ..r };
    let at = |p: f64| tiny.agree(tiny.objective, tiny.objective - tiny.gap, tiny.gap, p, tiny.dual);
    assert!(at(1e-20).is_ok() && at(5e-20).is_ok() && at(0.0).is_err() && at(1e-18).is_err());
}

#[test]
fn malformed_data() {
    let p = Cols { ptr: &[0, 1, 2], ind: &[0, 1], val: &[1.0, 1.0] };
    let d = Data { p, q: &[0.0; 2], a: Cols { ptr: &[0, 1, 1], ind: &[0], val: &[1.0] }, rl: &[0.0], ru: &[1.0], l: &[0.0; 2], u: &[1.0; 2] };
    let look = |d: Data| d.optimal(&[0.0; 2], &[0.0], &[0.0; 2], 1e-8);
    assert!(look(d).is_ok());
    let bad = [
        Data { rl: &[INF], ru: &[INF], ..d },
        Data { rl: &[-INF], ru: &[-INF], ..d },
        Data { rl: &[1.0 + 1e-12], ..d },
        Data { l: &[0.0, f64::NAN], ..d },
        Data { u: &[1.0, -1e-12], ..d },
        Data { q: &[0.0, INF], ..d },
        Data { p: Cols { ptr: &[0, 2, 3], ind: &[0, 1, 1], val: &[1.0, 0.5, 1.0] }, ..d },
        Data { p: Cols { ptr: &[0, 1, 3], ind: &[0, 1, 1], val: &[1.0, 0.5, 1.0] }, ..d },
        Data { a: Cols { ptr: &[0, 2, 2], ind: &[0, 0], val: &[1.0, 1.0] }, ..d },
        Data { a: Cols { ptr: &[0, 1, 1], ind: &[1], val: &[1.0] }, ..d },
    ];
    for (k, b) in bad.into_iter().enumerate() {
        assert!(matches!(look(b), Err(Refused::Malformed(_))), "{k}");
    }
    assert!(look(Data { p: Cols { ptr: &[0, 2, 4], ind: &[0, 1, 0, 1], val: &[1.0, 0.5, 0.5, 1.0] }, ..d }).is_ok());
}

#[test]
fn the_sums_are_exact() {
    // 1e200 cancels: any rounded evaluation of x'Px loses the 3
    let p = Cols { ptr: &[0, 1, 2, 3], ind: &[0, 1, 2], val: &[1e200, -1e200, 3.0] };
    let a = Cols { ptr: &[0; 4], ind: &[], val: &[] };
    let d = Data { p, q: &[0.0; 3], a, rl: &[], ru: &[], l: &[-INF; 3], u: &[INF; 3] };
    assert_eq!(sum(|s| d.xpx(1.0, &[1.0; 3], s)), 3.0);
    assert_eq!(sum(|s| d.xpx(0.5, &[1.0; 3], s)), 1.5);
}

/// Answers that an earlier version of the solver, and of this program, called optimal: the duality gap that belongs to them is up to
/// the size of the objective. P by its upper triangle, columns in turn; no rows, or the one row x1 >= rl.
#[test]
fn answers_with_a_large_gap() {
    type Case<'a> = (&'a str, &'a [f64], &'a [f64], &'a [f64], &'a [f64], Option<f64>, &'a [f64], f64, &'a [f64]);
    let old: [Case; 9] = [
        ("A", &[100.0, -100.0, 100.0], &[1000.0, -999.99], &[1e5, -INF], &[INF, INF], None, &[100002.7184987578, 100012.71840177139], 0.0, &[0.009397283173348649, 0.0]),
        ("A", &[100.0, -100.0, 100.0], &[1000.0, -999.9], &[1e7, -INF], &[INF, INF], None, &[10000529.388801163, 10000539.388250995], 0.0, &[0.010033605116089427, 0.0]),
        ("B", &[1e4, -1e4, 1e4], &[1e5, -99999.9], &[-INF, -INF], &[INF, INF], Some(1e7), &[10044747.472270573, 10044757.472260574], 0.09986302756105372, &[0.0, 0.0]),
        ("B", &[1e4, -1e4, 1e4], &[1e5, -99999.99], &[-INF, -INF], &[INF, INF], Some(1.7e9), &[1700032302.86241, 1700032312.862409], 0.00047349750000000995, &[0.0, 0.0]),
        ("C", &[4.0, -4.0, 4.0], &[-1.0, 0.99999], &[-1e9, -1e9], &[1e9, 1e9], None, &[752190557.1715468, 752190556.9215481], 0.0, &[-2.1868808144515544e-28, -2.18687709784002e-28]),
        ("D", &[25.0, -25.0, 25.0], &[-1.0, 0.99999], &[-1e6, -1e6], &[1e6, 1e6], None, &[991704.1449662261, 991704.1049664263], 0.0, &[-5.0049275159835815e-06, -4.995072483970908e-06]),
        ("E", &[1.0, -1.0, 1.0], &[-1.0, 0.9984855433041642], &[-1e12, -1e12], &[INF, 1e12], None, &[-524317464863.8567, -524317464864.8559], 0.0, &[2.4188565903893464e-09, 1.1089224676956725e-09]),
        ("F", &[1.0, 0.0, 9.0, 4.0, 12.0, 32.0, 4.0, 12.0, 32.0, 32.0], &[-3.0, 3.0000076635274056, -8.00000006226062, -8.000003173185812], &[-INF; 4], &[INF, 5.0, INF, INF], None,
            &[-623147029.9854753, -207715677.99515912, 53529891.84241309, 102256866.40395588], 0.0, &[0.0, -1.1601774844241408e-40, 0.0, 0.0]),
        ("F", &[1.0, 4.0, 20.0, 5.0, 18.0, 26.0, 2.0, 18.0, 5.0, 29.0], &[2.0001005085695542, 10.0, 9.0, 8.999999992032945], &[-INF, -5.0, 6.0, -INF], &[INF; 4], None,
            &[-44414657193.838974, 3548612275.946963, 6122055168.371974, -195033876.90438768], 0.0, &[0.0, 1.7535335958497287e-25, 1.2636469147603698e-24, 0.0]),
    ];
    let look = |c: &Case, x: &[f64], y: f64, z: &[f64], tol: f64| {
        let n = c.2.len();
        let ind: Vec<usize> = (0..n).flat_map(|j| 0..=j).collect();
        let ptr: Vec<usize> = (0..=n).map(|j| j * (j + 1) / 2).collect();
        let m = c.5.is_some() as usize;
        let aptr: Vec<usize> = (0..=n).map(|j| if j > 0 { m } else { 0 }).collect();
        let d = Data { p: Cols { ptr: &ptr, ind: &ind, val: c.1 }, q: c.2, a: Cols { ptr: &aptr, ind: &[0][..m], val: &[1.0][..m] }, rl: &[c.5.unwrap_or(0.0)][..m], ru: &[INF][..m], l: c.3, u: c.4 };
        d.optimal(x, &[y][..m], z, tol)
    };
    for c in &old {
        for tol in [1e-8, 1e-12] {
            assert!(look(c, c.6, c.7, c.8, tol).is_err(), "{} {tol:e}", c.0);
        }
    }
    // the first B passes (a) to (f): only the test against the objective refuses it
    assert!(matches!(look(&old[2], old[2].6, old[2].7, old[2].8, 1e-8), Err(Refused::Gap(g, most)) if g > 5844.0 && most < 0.0051));
    // the unit of a cost does not grow with the offset of the other variable
    assert!(old[..2].iter().all(|c| matches!(look(c, c.6, c.7, c.8, 1e-8), Err(Refused::PairColumn(0, ..)))));
    // C has an answer in f64
    let e = 1.0 - 0.99999;
    assert!(look(&old[4], &[1e9, 1e9 - 0.99999 / 4.0], 0.0, &[-e, 0.0], 1e-8).is_ok());
}

/// Rounding is excused up to the unit / 1000, and in products and in the stationarity only up to the entry's own limits. In the last
/// two examples other terms cancel what is wrong, so the gap is small.
#[test]
fn what_rounding_excuses() {
    let t = 1e-8;
    // x1 - x2 >= 3 near 1e14: 0.0625 is less than the rounding of the terms, and more than 1/1000 of the unit
    let s = 1e14;
    let d = Data { p: NONE, q: &[0.0, 0.0], a: Cols { ptr: &[0, 1, 2], ind: &[0, 0], val: &[1.0, -1.0] }, rl: &[3.0], ru: &[INF], l: &[s, s], u: &[INF, INF] };
    assert!(matches!(d.optimal(&[s + 2.9375, s], &[0.0], &[0.0; 2], t), Err(Refused::Row(0, ..))));
    // x1 = 0 as bounds and as a row, with multipliers of 1e9 and a residual of 8 units in their last place
    let step = 0.5f64.powi(23);
    one(0.0, 1.0, 1.0, [0.0, 0.0], [0.0, 0.0], |d| {
        assert!(d.optimal(&[0.0], &[1e9], &[1.0 - 1e9], t).is_ok());
        assert!(matches!(d.optimal(&[0.0], &[1e9], &[1.0 - 1e9 - 8.0 * step], t), Err(Refused::Stationarity(0, ..))));
    });
    // x1 at 8 units in the last place above its side 1e9, as a bound or as the row x1 >= x3, multiplier 1; the residual of x2 times x2
    // is minus this product; x4 and x5 are fixed and bring the objective near 0
    let (b, w) = (1e9, 8.0 * step);
    let p = Cols { ptr: &[0, 0, 1, 1, 1, 1], ind: &[1], val: &[1.0] };
    let x = [b + w, 200.0 - w / 200.0, b, -b, 1.0];
    let (l, u) = ([b, -INF, b, -b, 1.0], [INF, INF, INF, -b, 1.0]);
    let base = Data { p, q: &[1.0, -200.0, 0.0, 1.0, 20000.0], a: Cols { ptr: &[0; 6], ind: &[], val: &[] }, rl: &[], ru: &[], l: &l, u: &u };
    let exact = [b, 200.0, b, -b, 1.0];
    assert!(base.optimal(&exact, &[], &[1.0, 0.0, 0.0, 1.0, 20000.0], t).is_ok());
    assert!(matches!(base.optimal(&x, &[], &[1.0, 0.0, 0.0, 1.0, 20000.0], t), Err(Refused::PairColumn(0, ..))));
    let row = Data { a: Cols { ptr: &[0, 1, 1, 2, 2, 2], ind: &[0, 0], val: &[1.0, -1.0] }, rl: &[0.0], ru: &[INF], ..base };
    assert!(row.optimal(&exact, &[1.0], &[0.0, 0.0, 1.0, 1.0, 20000.0], t).is_ok());
    assert!(matches!(row.optimal(&x, &[1.0], &[0.0, 0.0, 1.0, 1.0, 20000.0], t), Err(Refused::PairRow(0, ..))));
}

/// Units, sums and quotients that leave the range of f64 accept nothing false.
#[test]
fn beyond_the_range() {
    // 1e308 x >= 1e308 with x <= 0
    one(0.0, 0.0, 1e308, [1e308, INF], [-1.0, 0.0], |d| {
        assert!(matches!(d.optimal(&[-0.3], &[0.0], &[0.0], 1e-8), Err(Refused::Row(0, ..))));
        assert!(d.unbounded(&[-0.3], &[1.0], 0.0, 1e-8).is_err());
    });
    let pair = |row: [f64; 2], f: &dyn Fn(&Data)| {
        f(&Data {
            p: NONE,
            q: &[0.0, -1.0],
            a: Cols { ptr: &[0, 1, 2], ind: &[0, 0], val: &row },
            rl: &[0.0],
            ru: &[0.0],
            l: &[0.0, 0.0],
            u: &[INF, INF],
        })
    };
    pair([1e308, -(1e308 - 1e300)], &|d| assert!(matches!(d.unbounded(&[0.0; 2], &[1.0; 2], 1e-300, 1e-8), Err(Refused::Stated("defect", ..)))));
    pair([1e308, -1e308], &|d| assert!(d.unbounded(&[0.0; 2], &[1.0; 2], 0.0, 1e-8).is_ok()));
    // 1e-150 against terms of 2e200: the quotient 5e-351 is 0 in f64, but the direction is no ray
    let d = Data {
        p: Cols { ptr: &[0; 4], ind: &[], val: &[] },
        q: &[0.0, 0.0, -1.0],
        a: Cols { ptr: &[0, 1, 2, 3], ind: &[0, 0, 0], val: &[1e200, -1e200, 1e-150] },
        rl: &[0.0],
        ru: &[0.0],
        l: &[0.0; 3],
        u: &[INF; 3],
    };
    let r = d.unbounded(&[0.0; 3], &[1.0; 3], 0.0, 1e-8);
    assert!(matches!(r, Err(Refused::Stated("defect", ..))), "{r:?}");
    // terms of 1e350 cancel, 1e146 stays: 1e-4 of the row's unit, and nothing is known about the rounding
    let d = Data {
        p: Cols { ptr: &[0; 4], ind: &[], val: &[] },
        q: &[0.0; 3],
        a: Cols { ptr: &[0, 1, 2, 3], ind: &[0, 0, 0], val: &[1e150, -1e150, 1e146] },
        rl: &[0.0],
        ru: &[0.0],
        l: &[-INF; 3],
        u: &[INF; 3],
    };
    let r = d.optimal(&[1e200, 1e200, 1.0], &[0.0], &[0.0; 3], 1e-8);
    assert!(matches!(r, Err(Refused::Row(0, ..))), "{r:?}");
    // products below the normal range are uncertain by 2^-1074, times x
    one(0.0, 0.0, 0.0, [-INF, INF], [-INF, INF], |d| assert!(d.numbers(&[1e10], &[0.0], &[0.0]).unwrap().slack[0] > 0.0));
}
