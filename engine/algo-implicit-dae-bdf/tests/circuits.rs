//! The index test at the start for circuits in SI units (reviews of Dec 23): capacitors of pF and
//! nF make F_y' 1e-12 times as large as F_y; index 1 must not be refused, index 2 must.
mod common;
use common::Rng;
use implicit_dae_bdf::*;
use std::convert::Infallible;
type R = Result<(), Infallible>;
type M = Vec<Vec<f64>>;

/// Rank modulo the prime 2^61 - 1 of a matrix of dyadic numbers (k 2^-120): at most the
/// true rank, and equal to it unless the prime divides certain minors.
fn rank(m: &[Vec<f64>]) -> usize {
    const P: u128 = (1 << 61) - 1;
    let pow = |mut a: u128, mut e: u128| { let mut r = 1; while e > 0 { if e & 1 == 1 { r = r * a % P } a = a * a % P; e >>= 1; } r };
    let number = |x: f64| -> u128 {
        if x == 0.0 {
            return 0;
        }
        let (bits, e) = (x.abs().to_bits(), (x.abs().to_bits() >> 52) as i64 - 1075 + 1220);
        // (2^61 = 1 modulo P, so only e modulo 61 counts)
        let v = ((bits & ((1 << 52) - 1) | 1 << 52) as u128) * (1 << (e % 61)) % P;
        if x < 0.0 { P - v } else { v }
    };
    let mut m: Vec<Vec<u128>> = m.iter().map(|r| r.iter().map(|x| number(*x)).collect()).collect();
    let mut r = 0;
    for c in 0..m[0].len() {
        let Some(p) = (r..m.len()).find(|&i| m[i][c] != 0) else { continue };
        m.swap(r, p);
        let inv = pow(m[r][c], P - 2);
        let top = m[r].clone();
        for row in m[r + 1..].iter_mut() {
            let f = row[c] * inv % P;
            row.iter_mut().zip(&top).for_each(|(x, y)| *x = (*x + (P - f) * y) % P);
        }
        r += 1;
        if r == m.len() { break }
    }
    r
}
/// Index of (A, B): at most 1 exactly if [A 0; B A] has rank n + rank A (SPEC.md, "The index test").
fn truth(a: &M, b: &M) -> LocalIndex {
    let n = a.len();
    let r = rank(a);
    let two: M = a.iter().map(|x| [&x[..], &vec![0.0; n]].concat()).chain(b.iter().zip(a).map(|(y, x)| [&y[..], x].concat())).collect();
    if r == n { LocalIndex::Zero } else if rank(&two) == n + r { LocalIndex::One } else { LocalIndex::Higher }
}

/// (F_y', F_y) of a circuit; the last unknown is the current of the source at node 0.
fn circuit(r: &mut Rng) -> (M, M) {
    let n = 4 + r.below(5);
    let (mut a, mut b) = (vec![vec![0.0; n]; n], vec![vec![0.0; n]; n]);
    // (n - 1 as the partner: ground)
    let two = |m: &mut M, p: usize, q: usize, x: f64| {
        m[p][p] += x;
        if q < n - 1 { m[q][q] += x; m[p][q] -= x; m[q][p] -= x; }
    };
    let unit = 2f64.powi(-10 * r.below(5) as i32 + 10 * r.below(4) as i32);
    for p in 0..n - 1 {
        let q = (p + 1 + r.below(n - 1)) % n;
        two(&mut b, p, q, (1 + r.below(9)) as f64 * 2f64.powi(-8 - r.below(10) as i32));
        let q = r.below(n);
        if q != p && r.below(2) == 0 { two(&mut a, p, q, (1 + r.below(9)) as f64 * unit); }
    }
    b[0][n - 1] = 1.0;
    b[n - 1][0] = 1.0;
    (a, b)
}

/// The same with n - 1 nodes, every capacitor pF, nF or uF.
fn mixed(r: &mut Rng, n: usize) -> (M, M) {
    let (mut a, mut b) = (vec![vec![0.0; n]; n], vec![vec![0.0; n]; n]);
    let two = |m: &mut M, p: usize, q: usize, x: f64| {
        m[p][p] += x;
        if q < n - 1 { m[q][q] += x; m[p][q] -= x; m[q][p] -= x; }
    };
    for p in 0..n - 1 {
        two(&mut b, p, (p + 1 + r.below(n - 1)) % n, (1 + r.below(9)) as f64 * 2f64.powi(-8 - r.below(10) as i32));
        if r.below(2) == 0 { two(&mut b, p, n - 1, (1 + r.below(9)) as f64 * 2f64.powi(-8 - r.below(10) as i32)); }
        let q = r.below(n);
        if q != p && r.below(5) < 3 { two(&mut a, p, q, (1 + r.below(9)) as f64 * 2f64.powi(-20 - 10 * r.below(3) as i32 + r.below(7) as i32)); }
    }
    b[0][n - 1] = 1.0;
    b[n - 1][0] = 1.0;
    (a, b)
}

/// F = a y' + b y - g from y0, y0'.
fn run(a: &M, b: &M, g: &[f64], y0: &[f64], p0: &[f64], end: f64, user: bool) -> Result<Solution, Error<Infallible>> {
    run_with(a, b, g, y0, p0, end, user.then_some(Filled::Both))
}

/// The same with these parts of the Jacobian.
fn run_with(a: &M, b: &M, g: &[f64], y0: &[f64], p0: &[f64], end: f64, have: Option<Filled>) -> Result<Solution, Error<Infallible>> {
    let n = g.len();
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        for i in 0..n {
            r[i] = (0..n).map(|k| a[i][k] * p[k] + b[i][k] * y[k]).sum::<f64>() - g[i];
        }
        Ok(())
    };
    let j: Jacobian<Infallible> = match have {
        Some(which) => Jacobian::Parts(Box::new(move |_, _, _, fy, fp| {
            if which != Filled::Fyp { fy.copy_from_slice(&b.concat()); }
            if which != Filled::Fy { fp.copy_from_slice(&a.concat()); }
            Ok(which)
        })),
        None => Jacobian::Differences,
    };
    solve(f, j, None, y0, p0, &Output::Steps { t0: 0.0, end, refine: 1 }, &Options::default())
}

/// A resistive node, and three nodes joined by two capacitors c, 1 kOhm from each to ground and 1 mA into
/// each: v = 1 + (0,1,0,-1) e^(-lt) + (0,1,-2,1)/2 e^(-lt/3), l = 1e-3/c. Index 1 in every unit.
#[test]
fn four_nodes() {
    for c in [1.0, 1e-3, 1e-6, 1e-8, 1e-9, 1e-10, 1e-11, 1e-12, 1e-13] {
        let l = 1e-3 / c;
        let (mut a, mut b) = (vec![vec![0.0; 4]; 4], vec![vec![0.0; 4]; 4]);
        for (p, q) in [(1, 2), (2, 3)] {
            a[p][p] += c; a[q][q] += c; a[p][q] -= c; a[q][p] -= c;
        }
        (0..4).for_each(|i| b[i][i] = 1e-3);
        let exact = |t: f64| { let (e, h) = ((-l * t).exp(), (-l * t / 3.0).exp()); [1.0, 1.0 + e + 0.5 * h, 1.0 - h, 1.0 - e + 0.5 * h] };
        let p0 = [0.0, -l - l / 6.0, l / 3.0, l - l / 6.0];
        for user in [true, false] {
            let s = run(&a, &b, &[1e-3; 4], &exact(0.0), &p0, 10.0 / l, user).unwrap_or_else(|e| panic!("{c} {user}: {e:?}"));
            assert_eq!(s.start.index, LocalIndex::One);
            for (t, y) in s.t.iter().zip(&s.y) {
                assert!(y.iter().zip(exact(*t)).all(|(p, q)| (p - q).abs() <= 1e-2), "{c} {user} {t} {y:?}");
            }
        }
    }
}

/// Random circuits at rest: with the exact Jacobian every one of index 1 runs, every one of index 2
/// or more is refused; by differences a few are misjudged (SPEC.md, "How often the index test errs").
#[test]
fn circuits_in_any_unit() {
    let mut r = Rng(2718);
    let (mut wrong, mut count) = ([[0; 2]; 2], [0; 2]);
    for _ in 0..3000 {
        let (a, b) = circuit(&mut r);
        let n = a.len();
        let high = truth(&a, &b) == LocalIndex::Higher;
        count[high as usize] += 1;
        let y: Vec<f64> = (0..n).map(|_| r.s(1.0)).collect();
        let g: Vec<f64> = b.iter().map(|b| b.iter().zip(&y).map(|(p, q)| p * q).sum()).collect();
        // (the circuit's own time, up to a few powers of 10; over a far shorter one F_y is lost beside a F_y')
        let most = |m: &M, w: usize| m[..w].iter().flat_map(|x| &x[..w]).fold(0.0f64, |p, q| p.max(q.abs()));
        let end = if most(&a, n) > 0.0 { most(&a, n) / most(&b, n - 1) } else { 1.0 };
        for user in [true, false] {
            let refused = match run(&a, &b, &g, &y, &vec![0.0; n], end, user) {
                Err(Error::HigherIndex(_)) => true,
                Ok(_) => false,
                Err(e) => panic!("{e:?}"),
            };
            wrong[user as usize][high as usize] += (refused != high) as usize;
        }
    }
    println!("index 1, more: {count:?}; wrong [without, with Jacobian][index 1, higher]: {wrong:?}");
    assert!(count[0] > 700 && count[1] > 250);
    assert_eq!(wrong[1], [0; 2]);
    assert!(wrong[0][0] + wrong[0][1] <= 20);
}

/// A reviewer's smallest circuits. By differences: three nodes in line, 1 kOhm between them and to ground,
/// 1 pF from 1 to 2 and from 2 to 3, 5 V at node 1, y' = 0, the source then rises. With the exact Jacobian: 82 pF and
/// 33 uF apart. Both have index 1.
#[test]
fn capacitors_a_step_of_one_does_not_feel() {
    for c in [1e-9, 1e-11, 1e-12, 1e-13] {
        let g = 1e-3;
        let a: M = vec![vec![c, -c, 0.0, 0.0], vec![-c, 2.0 * c, -c, 0.0], vec![0.0, -c, c, 0.0], vec![0.0; 4]];
        let b: M = vec![vec![g, -g, 0.0, 1.0], vec![-g, 2.0 * g, -g, 0.0], vec![0.0, -g, 2.0 * g, 0.0], vec![1.0, 0.0, 0.0, 0.0]];
        assert_eq!(truth(&a, &b), LocalIndex::One);
        let end = 1e4 * c;
        for kind in 0..3 {
            let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
                for i in 0..4 {
                    r[i] = (0..4).map(|k| a[i][k] * p[k] + b[i][k] * y[k]).sum::<f64>();
                }
                r[3] -= 6.0 - (t / end).cos();
                Ok(())
            };
            // (F_y alone from the user: F_y' still comes from differences)
            let j: Jacobian<Infallible> = match kind {
                0 => Jacobian::Differences,
                1 => Jacobian::Parts(Box::new(|_, _, _, fy, _| { fy.copy_from_slice(&b.concat()); Ok(Filled::Fy) })),
                _ => Jacobian::Parts(Box::new(|_, _, _, _, fp| { fp.copy_from_slice(&a.concat()); Ok(Filled::Fyp) })),
            };
            let s = solve(f, j, None, &[5.0, 10.0 / 3.0, 5.0 / 3.0, -g * 5.0 / 3.0], &[0.0; 4], &Output::Steps { t0: 0.0, end, refine: 1 }, &Options::default());
            let s = s.unwrap_or_else(|e| panic!("{c} {kind}: {e}"));
            assert_eq!(s.start.index, LocalIndex::One);
            assert!((s.y.last().unwrap()[0] - (6.0 - 1f64.cos())).abs() < 1e-2);
        }
    }
    let (g, q) = (1.0 / 47.0, 1.0 / 5.6e6);
    let a: M = vec![vec![8.2e-11, 0.0, 0.0, 0.0], vec![0.0; 4], vec![0.0, 0.0, 3.3e-5, -3.3e-5], vec![0.0, 0.0, -3.3e-5, 3.3e-5]];
    let b: M = vec![vec![g, -g, 0.0, 0.0], vec![-g, g, 0.0, 0.0], vec![0.0, 0.0, q, 0.0], vec![0.0; 4]];
    let r: Vec<f64> = b.iter().map(|x| x.iter().sum()).collect();
    for user in [true, false] {
        run(&a, &b, &r, &[1.0; 4], &[0.0; 4], 1e-3, user).unwrap_or_else(|e| panic!("{user}: {e}"));
    }
}

/// Circuits of 6 to 24 nodes, every capacitor pF, nF or uF: with the exact Jacobian none of index 1 is refused in
/// this set and none of index 2 or more passes; by differences few.
#[test]
fn larger_circuits_of_mixed_units() {
    let mut r = Rng(31415);
    let (mut count, mut wrong) = ([0; 2], [[0; 2]; 2]);
    for case in 0..240 {
        let n = [7, 13, 25][case % 3];
        let (a, b) = mixed(&mut r, n);
        let high = truth(&a, &b) == LocalIndex::Higher;
        count[high as usize] += 1;
        let y: Vec<f64> = (0..n).map(|_| r.s(2.0)).collect();
        let g: Vec<f64> = b.iter().map(|b| b.iter().zip(&y).map(|(p, q)| p * q).sum()).collect();
        for user in [true, false] {
            let refused = matches!(run(&a, &b, &g, &y, &vec![0.0; n], 1e-3, user), Err(Error::HigherIndex(_)));
            wrong[user as usize][high as usize] += (refused != high) as usize;
        }
    }
    println!("index 1, more: {count:?}; wrong [without, with Jacobian][index 1, higher]: {wrong:?}");
    assert!(count[0] > 150 && count[1] > 10);
    assert_eq!(wrong[1], [0; 2]);
    assert!(wrong[0][0] <= 15 && wrong[0][1] <= 3);
}

/// With one part of the Jacobian given the other one comes from differences, and is judged as such.
#[test]
fn one_part_given() {
    let mut r = Rng(1414);
    let mut wrong = [[0; 2]; 2];
    for case in 0..1000 {
        let (a, b) = if case % 2 == 0 { circuit(&mut r) } else { mixed(&mut r, 13) };
        let n = a.len();
        let high = truth(&a, &b) == LocalIndex::Higher;
        let y: Vec<f64> = (0..n).map(|_| r.s(1.0)).collect();
        let g: Vec<f64> = b.iter().map(|b| b.iter().zip(&y).map(|(p, q)| p * q).sum()).collect();
        for (k, which) in [Filled::Fy, Filled::Fyp].into_iter().enumerate() {
            let refused = matches!(run_with(&a, &b, &g, &y, &vec![0.0; n], 1.0, Some(which)), Err(Error::HigherIndex(_)));
            wrong[k][high as usize] += (refused != high) as usize;
        }
    }
    println!("wrong [F_y, F_y' given][index 1, higher]: {wrong:?}");
    assert!(wrong.concat().iter().sum::<usize>() <= 30);
    // index 2 where F rounds more than its terms show: hidden from the tolerances for exact matrices
    for k in 1..20 {
        let (p, q, big) = (1.0 / 3.0, 1.0 / (6 + k) as f64, 1000.1 + k as f64);
        let f = |_: f64, y: &[f64], d: &[f64], r: &mut [f64]| -> R { r[0] = (p * d[0] + q * d[1] + big) - big + y[0]; r[1] = p * y[0] + q * y[1]; Ok(()) };
        let j: Jacobian<Infallible> = Jacobian::Parts(Box::new(|_, _, _, fy, _| { fy.copy_from_slice(&[1.0, 0.0, p, q]); Ok(Filled::Fy) }));
        let got = solve(f, j, None, &[0.0; 2], &[0.0; 2], &Output::Steps { t0: 0.0, end: 1.0, refine: 1 }, &Options::default());
        assert!(matches!(got, Err(Error::HigherIndex(_))), "{k}");
    }
}

/// F = a y' + b y at y = y' = 0 with the user's F_y + s F_y', computed by `jac` (s, i, j).
fn combined(n: usize, a: &M, b: &M, jac: impl Fn(f64, usize, usize) -> f64, o: &Options) -> Result<Solution, Error<Infallible>> {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { (0..n).for_each(|i| r[i] = (0..n).map(|k| a[i][k] * p[k] + b[i][k] * y[k]).sum()); Ok(()) };
    let j: Jacobian<Infallible> = Jacobian::Combined(Box::new(|_, _, _, s, m| { (0..n * n).for_each(|k| m[k] = jac(s, k / n, k % n)); Ok(()) }));
    solve(f, j, None, &vec![0.0; n], &vec![0.0; n], &Output::Steps { t0: 0.0, end: 1e-6, refine: 1 }, o)
}

/// Resistor g from node 1 to 2, capacitor c from 2 to 3, inductor l from 1 to ground: index 2 (i = 0 is an equation).
fn resistor_capacitor_inductor(g: f64, c: f64, l: f64) -> (M, M) {
    let a: M = vec![vec![0.0; 4], vec![0.0, c, -c, 0.0], vec![0.0, -c, c, 0.0], vec![0.0, 0.0, 0.0, l]];
    let b: M = vec![vec![g, -g, 0.0, 1.0], vec![-g, g, 0.0, 0.0], vec![0.0; 4], vec![-1.0, 0.0, 0.0, 0.0]];
    (a, b)
}

/// The start separates F_y' from F_y + s F_y' without the rounding of F_y: a reviewer's circuit (39 pF beside 390 Ohm), pF
/// beside 1000 S, a mass of 1e-15 beside a stiffness of 1e6, and all in another unit of time. The same verdict as with `Parts`.
#[test]
fn combined_is_separated_exactly() {
    for (g, c) in [(1.0 / 390.0, 39e-12), (1.0 / 390.0, 1e-12), (700.0, 1.2e-12), (0.3, 4.7e-9)] {
        for unit in [1.0, 2f64.powi(-30), 2f64.powi(-60), 2f64.powi(30)] {
            let (a, b) = resistor_capacitor_inductor(g, c * unit, 1e-3 * unit);
            assert_eq!(truth(&a, &b), LocalIndex::Higher);
            let got = combined(4, &a, &b, |s, i, j| b[i][j] + s * a[i][j], &Options::default());
            assert!(matches!(got, Err(Error::HigherIndex(_))), "{g} {c} {unit}");
        }
    }
    let mut r = Rng(1732);
    let mut count = [0; 2];
    for case in 0..900 {
        let (mut a, b) = match case % 3 {
            0 => circuit(&mut r),
            1 => mixed(&mut r, 11),
            // two masses, springs, a rod that is stiff (index 1) or rigid in the position (3)
            _ => {
                let (m, k) = (1e-15 * (1.0 + r.below(9) as f64), 1e6 / (1.0 + r.below(99) as f64));
                let soft = if r.below(2) == 0 { -1e-3 } else { 0.0 };
                (
                    vec![vec![1.0, 0.0, 0.0, 0.0, 0.0], vec![0.0, 1.0, 0.0, 0.0, 0.0], vec![0.0, 0.0, m, 0.0, 0.0], vec![0.0, 0.0, 0.0, 3.0 * m, 0.0], vec![0.0; 5]],
                    vec![vec![0.0, 0.0, -1.0, 0.0, 0.0], vec![0.0, 0.0, 0.0, -1.0, 0.0], vec![2.0 * k, -k, 1e3, 0.0, 1.0], vec![-k, k, 0.0, 1e3, -1.0], vec![1.0, -1.0, 0.0, 0.0, soft]],
                )
            }
        };
        let unit = 2f64.powi(-20 * r.below(4) as i32);
        a.iter_mut().flatten().for_each(|x| *x *= unit);
        let n = a.len();
        let index = |r: Result<Solution, Error<Infallible>>| match r { Ok(s) => s.start.index, Err(Error::Stopped(_, s)) => s.start.index, Err(Error::HigherIndex(s)) => s.index, Err(e) => panic!("{e}") };
        let want = index(run(&a, &b, &vec![0.0; n], &vec![0.0; n], &vec![0.0; n], 1e-6, true));
        let got = index(combined(n, &a, &b, |s, i, j| b[i][j] + s * a[i][j], &Options::default()));
        assert_eq!(got, want, "{case}");
        count[(want == LocalIndex::Higher) as usize] += 1;
    }
    println!("index at most 1, more: {count:?}");
    assert!(count[0] > 500 && count[1] > 150);
}

/// Terms of F_y added after a pair s c - s c has cancelled are no part of F_y' (a reviewer's cases): `Parts` and `Combined` refuse.
#[test]
fn combined_with_terms_after_a_cancelled_pair() {
    // y1' - y2, y1: index 2; the entry (2, 2), which is 0, as a program adds it up
    let (a, b): (M, M) = (vec![vec![1.0, 0.0], vec![0.0, 0.0]], vec![vec![0.0, -1.0], vec![1.0, 0.0]]);
    for c in [1e-9, 1e-6, 1.0] {
        let sum = |s: f64| 1e-3 + s * c - s * c - 1e-3;
        assert_ne!(sum(2f64.powi(300)), 0.0);
        let r = combined(2, &a, &b, |s, i, j| if (i, j) == (1, 1) { sum(s) } else { b[i][j] + s * a[i][j] }, &Options::default());
        assert!(matches!(r, Err(Error::HigherIndex(_))), "{c}");
    }
    // Resistors 15k between nodes 1 and 0, 270 between 0 and 2, 2.2k between 2 and 1, 5.6 uF between 0 and 2, a source from 0 to 2,
    // no ground: singular. Row 0 is the sum of the balances of nodes 0 and 2, summed node by node.
    let elements = [(1, 0, 1.0 / 15e3, false), (0, 2, 5.6e-6, true), (0, 2, 1.0 / 270.0, false), (2, 1, 1.0 / 2.2e3, false)];
    let g = |s: f64| {
        let mut m = vec![vec![0.0; 3]; 3];
        for p in 0..3 {
            for &(u, v, x, dot) in elements.iter().filter(|e| e.0 == p || e.1 == p) {
                let (row, other, x) = (if p == 2 { 0 } else { p }, if p == u { v } else { u }, if dot { s * x } else { x });
                m[row][p] += x;
                m[row][other] -= x;
            }
        }
        m[2][0] += 1.0;
        m[2][2] -= 1.0;
        m
    };
    // (`truth` is exact and takes the rounding of 1/15e3 and the others for real)
    let (a, b) = (vec![vec![0.0; 3]; 3], g(0.0));
    assert!(matches!(run(&a, &b, &[0.0; 3], &[0.0; 3], &[0.0; 3], 1e-6, true), Err(Error::HigherIndex(_))));
    assert!(matches!(combined(3, &a, &b, |s, i, j| g(s)[i][j], &Options::default()), Err(Error::HigherIndex(_))));
}

/// Combined Jacobians that end early, cancel, or aren't linear in the factor of F_y'.
#[test]
fn combined_with_limits() {
    let o = Options::default();
    // y1' + y1, y2 = 0, where the program adds and subtracts the same term: no y2' in F, index 1
    let (a, b): (M, M) = (vec![vec![1.0, 0.0], vec![0.0, 0.0]], vec![vec![1.0, 0.0], vec![0.0, 0.3]]);
    let s = combined(2, &a, &b, |s, i, j| if (i, j) == (1, 1) { 0.3 + s * 0.7 - s * 0.7 } else { b[i][j] + s * a[i][j] }, &o).unwrap();
    assert_eq!(s.start.index, LocalIndex::One);
    // not finite beyond 1e30 (as in single precision): the smaller factor does
    let (a, b) = resistor_capacitor_inductor(1.0 / 390.0, 39e-12, 1e-3);
    let up_to = |most: f64, s: f64, x: f64| if s > most { f64::INFINITY } else { x };
    assert!(matches!(combined(4, &a, &b, |s, i, j| up_to(1e30, s, b[i][j] + s * a[i][j]), &o), Err(Error::HigherIndex(_))));
    // not beyond 1e10; or an entry that the smaller factor doesn't raise above F_y; or not linear
    let (tiny, one): (M, M) = (vec![vec![1e-25]], vec![vec![1.0]]);
    let off = Options { index_test: false, ..Options::default() };
    for o in [&o, &off] {
        let all = [
            combined(4, &a, &b, |s, i, j| up_to(1e10, s, b[i][j] + s * a[i][j]), o),
            combined(1, &tiny, &one, |s, _, _| up_to(1e30, s, 1.0 + s * 1e-25), o),
            combined(1, &one, &one, |s, _, _| 1.0 + s.min(1e40), o),
        ];
        for (k, r) in all.into_iter().enumerate() {
            assert_eq!(matches!(r, Err(Error::CombinedJacobian)), o.index_test, "{k} {r:?}");
        }
    }
    let e = Error::<Infallible>::CombinedJacobian.to_string();
    assert!(e.contains("Jacobian::Parts") && e.contains("index_test"), "{e}");
}

/// Circuits of 2 to 8 nodes, elements in random order between nodes with or without ground: resistors, capacitors,
/// inductors, sources, in SI units: (node, node or none, kind, value).
fn elements(r: &mut Rng) -> (usize, Vec<(usize, Option<usize>, u8, f64)>) {
    let nodes = 2 + r.below(7);
    let ground = r.below(4) > 0;
    let e12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
    let mut all = vec![];
    for k in 0..nodes + 1 + r.below(nodes + 2) {
        let p = if k < nodes { k } else { r.below(nodes) };
        let q = r.below(nodes + ground as usize);
        if q == p { continue }
        let v = e12[r.below(12)];
        let (kind, x) = match r.below(9) {
            0..=3 => (0, 1.0 / (v * 10f64.powi(1 + r.below(5) as i32))),
            4..=6 => (1, v * 10f64.powi(-11 + r.below(7) as i32)),
            7 => (2, v * 10f64.powi(-6 + r.below(4) as i32)),
            _ => (3, 0.0),
        };
        all.push((p, (q < nodes).then_some(q), kind, x));
    }
    (nodes, all)
}

/// F_y + s F_y' (`part` = None), F_y (0) or F_y' (1), summed node by node over the elements at that node; F_y' times
/// `unit`. A source joins the balances of its two nodes in one row (there terms of a capacitor cancel), the other row
/// is its voltage; inductors have their current as an unknown.
fn stamped(nodes: usize, all: &[(usize, Option<usize>, u8, f64)], s: f64, unit: f64, part: Option<u8>) -> M {
    let coils: Vec<usize> = (0..all.len()).filter(|&k| all[k].2 == 2).collect();
    let n = nodes + coils.len();
    let mut m = vec![vec![0.0; n]; n];
    let (still, moving) = (part != Some(1), part != Some(0));
    let s = if part.is_some() { 1.0 } else { s };
    // the row of each node's balance, None if it is lost to ground; the voltages of the sources
    let mut row: Vec<Option<usize>> = (0..nodes).map(Some).collect();
    let mut volts = vec![];
    for &(p, q, _, _) in all.iter().filter(|e| e.2 == 3) {
        let (Some(from), to) = (row[p], q.map(|q| row[q])) else { continue };
        if to == Some(Some(from)) { continue }
        row.iter_mut().filter(|r| **r == Some(from)).for_each(|r| *r = to.flatten());
        volts.push((from, p, q));
    }
    for node in 0..nodes {
        let Some(i) = row[node] else { continue };
        for (k, &(p, q, kind, x)) in all.iter().enumerate() {
            let sign = if p == node { 1.0 } else if q == Some(node) { -1.0 } else { continue };
            if kind == 2 && still { m[i][nodes + coils.iter().position(|&c| c == k).unwrap()] += sign }
            let x = match kind { 0 if still => x, 1 if moving => s * (x * unit), _ => continue };
            m[i][p] += sign * x;
            if let Some(q) = q { m[i][q] -= sign * x }
        }
    }
    let voltage = |m: &mut M, i: usize, p: usize, q: Option<usize>| if still { m[i][p] += 1.0; if let Some(q) = q { m[i][q] -= 1.0 } };
    volts.iter().for_each(|&(i, p, q)| voltage(&mut m, i, p, q));
    for (c, &k) in coils.iter().enumerate() {
        voltage(&mut m, nodes + c, all[k].0, all[k].1);
        if moving { m[nodes + c][nodes + c] -= s * (all[k].3 * unit) }
    }
    m
}

/// `Combined` summed node by node against `Parts`: no circuit that `Parts` refuses gets through, and none that it accepts is
/// called `HigherIndex`. Where F_y' is so much larger than F_y that G(1) loses F_y, a few good ones end in `CombinedJacobian`.
#[test]
fn combined_summed_node_by_node() {
    // (the start only: no step is made)
    let o = Options { max_steps: 0, ..Options::default() };
    let judge = |n: usize, a: &M, b: &M, j: Jacobian<Infallible>| {
        let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { (0..n).for_each(|i| r[i] = (0..n).map(|k| a[i][k] * p[k] + b[i][k] * y[k]).sum()); Ok(()) };
        match solve(f, j, None, &vec![0.0; n], &vec![0.0; n], &Output::Steps { t0: 0.0, end: 1e-6, refine: 1 }, &o) {
            Err(Error::Stopped(Stop::MaxSteps, _)) => 0,
            Err(Error::HigherIndex(_)) => 1,
            Err(Error::CombinedJacobian) => 2,
            e => panic!("{e:?}"),
        }
    };
    // (10 bits of each value: then the sums of each part are exact, and so is the index)
    let short = |x: f64| { let u = 2f64.powi(x.log2().floor() as i32 - 9); (x / u).round() * u };
    for (unit, seed, count) in [(1.0, 20261226, 4000), (2f64.powi(60), 7, 1000)] {
        let mut r = Rng(seed);
        // [`Parts` accepts, refuses][`Combined` accepts, `HigherIndex`, `CombinedJacobian`]
        let mut seen = [[0; 3]; 2];
        // of index at most 1, more: [number, misjudged by `Parts`]
        let mut truly = [[0; 2]; 2];
        for _ in 0..count {
            let (nodes, all) = elements(&mut r);
            let (a, b) = (stamped(nodes, &all, 0.0, unit, Some(1)), stamped(nodes, &all, 0.0, unit, Some(0)));
            let n = a.len();
            let parts = judge(n, &a, &b, Jacobian::Parts(Box::new(|_, _, _, fy, fp| { fy.copy_from_slice(&b.concat()); fp.copy_from_slice(&a.concat()); Ok(Filled::Both) })));
            let got = judge(n, &a, &b, Jacobian::Combined(Box::new(|_, _, _, s, m| { m.copy_from_slice(&stamped(nodes, &all, s, unit, None).concat()); Ok(()) })));
            seen[parts][got] += 1;
            let exact: Vec<_> = all.iter().map(|&(p, q, k, x)| (p, q, k, if x > 0.0 { short(x) } else { x })).collect();
            let high = (truth(&stamped(nodes, &exact, 0.0, 1.0, Some(1)), &stamped(nodes, &exact, 0.0, 1.0, Some(0))) == LocalIndex::Higher) as usize;
            truly[high][0] += 1;
            truly[high][1] += (parts != high) as usize;
        }
        println!("F_y' times {unit:e}: Parts accepts {:?}, refuses {:?} [accepted, HigherIndex, CombinedJacobian]; Parts wrong {truly:?}", seen[0], seen[1]);
        assert!(truly[0][0] > count / 5 && truly[1][0] > count / 5);
        assert_eq!((seen[0][1], seen[1][0]), (0, 0));
        assert!(if unit == 1.0 { seen[0][2] <= count / 1000 } else { (1..=count / 20).contains(&seen[0][2]) }, "{seen:?}");
        // (what `Parts` lets through are terms that cancel but for their last bits: SPEC.md)
        assert!(truly[0][1] + truly[1][1] <= count / 200, "{truly:?}");
    }
}
