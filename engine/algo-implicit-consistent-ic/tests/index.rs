//! The index test on pencils of known index, and small variables.
mod common;
use common::Rng;
use implicit_consistent_ic::*;
use std::convert::Infallible;
type M = Vec<Vec<f64>>;

/// F = A y' + B y - A p0 - B y0, solved from its own solution: the index of (A, B).
fn index(a: &M, b: &M, y0: &[f64], p0: &[f64], user: bool) -> LocalIndex {
    let n = y0.len();
    let j = &mut |_: f64, _: &[f64], _: &[f64], fy: &mut [f64], fp: &mut [f64]| -> Result<Filled, Infallible> {
        fy.copy_from_slice(&b.concat());
        fp.copy_from_slice(&a.concat());
        Ok(Filled::Both)
    };
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> Result<(), Infallible> {
        for i in 0..n {
            r[i] = (0..n).map(|k| a[i][k] * (p[k] - p0[k]) + b[i][k] * (y[k] - y0[k])).sum();
        }
        Ok(())
    };
    consistent(f, if user { Some(j) } else { None }, 0.0, y0, &[], p0, &[], &Options::default()).unwrap().index
}

/// P (lambda diag(I, N) + diag(C, I)) Q, N of nilpotency `nu` (0: no algebraic part); rows and columns scaled.
fn pencil(r: &mut Rng, nu: usize, scale: f64) -> (M, M) {
    let nd = r.below(4) + (nu == 0) as usize;
    let extra = if nu == 0 { 0 } else { r.below(3) };
    let n = nd + nu + extra;
    let (mut e, mut c) = (vec![vec![0.0; n]; n], vec![vec![0.0; n]; n]);
    for i in 0..nd {
        e[i][i] = 1.0;
        for j in 0..nd {
            c[i][j] = r.s(1.0);
        }
    }
    for i in nd..n {
        c[i][i] = 1.0;
        if i + 1 < nd + nu {
            e[i][i + 1] = 1.0;
        }
    }
    let mut well = || -> M { (0..n).map(|i| (0..n).map(|j| r.s(1.0) + if i == j { 0.8 * n as f64 } else { 0.0 }).collect()).collect() };
    let (mut p, mut q) = (well(), well());
    // (mixed: the rows of P in another order, so that nothing stays separated)
    p.rotate_left(n / 2);
    for i in 0..n {
        let (s, t) = (10f64.powf(r.s(scale)), 10f64.powf(r.s(scale)));
        p[i].iter_mut().for_each(|x| *x *= s);
        q.iter_mut().for_each(|row| row[i] *= t);
    }
    let mul = |a: &M, b: &M| -> M { a.iter().map(|x| (0..n).map(|j| (0..n).map(|k| x[k] * b[k][j]).sum()).collect()).collect() };
    (mul(&mul(&p, &e), &q), mul(&mul(&p, &c), &q))
}

#[test]
fn random_pencils() {
    let mut r = Rng(31);
    for scale in [0.0, 3.0, 8.0] {
        for user in [true, false] {
            let mut wrong = [0; 4];
            for case in 0..2000 {
                let nu = case % 4;
                let (a, b) = pencil(&mut r, nu, scale);
                let y: Vec<f64> = a.iter().map(|_| r.s(2.0)).collect();
                let p: Vec<f64> = a.iter().map(|_| r.s(2.0)).collect();
                let want = [LocalIndex::Zero, LocalIndex::One, LocalIndex::Higher, LocalIndex::Higher][nu];
                wrong[nu] += (index(&a, &b, &y, &p, user) != want) as usize;
            }
            println!("scales 10^+-{scale}, user Jacobian {user}: wrong {wrong:?} of 500 each");
            assert_eq!(wrong, [0; 4]);
        }
    }
}

/// All 2x2 pencils with entries -2..=2 and F_y' singular; index <= 1 exactly if
/// the degree of det(lambda A + B) is the rank of A.
#[test]
fn integer_pencils() {
    let v = |k: usize, i: u32| (k / 5usize.pow(i) % 5) as f64 - 2.0;
    let (mut good, mut bad) = (0, 0);
    for ka in 0..625 {
        let a = vec![vec![v(ka, 0), v(ka, 1)], vec![v(ka, 2), v(ka, 3)]];
        let det = a[0][0] * a[1][1] - a[0][1] * a[1][0];
        let rank = if det != 0.0 { 2 } else { (ka != 312) as usize };
        for kb in 0..625 {
            let b = vec![vec![v(kb, 0), v(kb, 1)], vec![v(kb, 2), v(kb, 3)]];
            let l1 = a[0][0] * b[1][1] + a[1][1] * b[0][0] - a[0][1] * b[1][0] - a[1][0] * b[0][1];
            let l0 = b[0][0] * b[1][1] - b[0][1] * b[1][0];
            let degree = if det != 0.0 { 2 } else if l1 != 0.0 { 1 } else if l0 != 0.0 { 0 } else { -1 };
            let want = match rank { 2 => LocalIndex::Zero, r if degree == r as i32 => LocalIndex::One, _ => LocalIndex::Higher };
            let got = index(&a, &b, &[1.0, 0.5], &[0.0, 1.0], true);
            assert_eq!(got, want, "{a:?} {b:?}");
            if want == LocalIndex::Higher { bad += 1 } else { good += 1 }
        }
    }
    println!("{good} of index 0 or 1, {bad} others");
}

#[test]
fn named_pencils() {
    use LocalIndex::*;
    let run = |a: [[f64; 2]; 2], b: [[f64; 2]; 2], want| {
        let (a, b) = (a.map(|r| r.to_vec()).to_vec(), b.map(|r| r.to_vec()).to_vec());
        for user in [true, false] {
            assert_eq!(index(&a, &b, &[1.0, 0.5], &[0.0, 1.0], user), want, "{a:?} {b:?}");
        }
    };
    run([[1.0, 0.0], [1.0, 0.0]], [[1.0, -1.0], [2.0, -1.0]], Higher);
    run([[0.0, 0.6], [0.0, -0.8]], [[0.6, 0.8], [-0.8, 0.6]], Higher);
    run([[1.0, 0.0], [1.0, 0.0]], [[0.0, 1.0], [0.0, 2.0]], One);
    run([[1.0, 0.0], [2.0, 0.0]], [[0.0, 1.0], [1.0, 3.0]], One);
    run([[1.0, 0.0], [2.0, 0.0]], [[0.0, 1.0], [5.0, 2.0]], Higher);
    // a steel bar in SI units: strain, speed, stress
    type R = Result<(), Infallible>;
    for modulus in [1e6, 1e8, 2e11] {
        let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - y[1]; r[1] = p[1] + 1e-4 * y[2]; r[2] = y[2] - modulus * y[0]; Ok(()) }, None, 0.0, &[1e-3, 0.0, 1e-3 * modulus], &[true, true, false], &[0.0; 3], &[], &Options::default()).unwrap();
        assert_eq!(c.index, One, "{modulus}");
    }
    let c = consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; r[1] = y[0] - 1e-10 * y[1]; Ok(()) }, None, 0.0, &[1.0, 0.0], &[true, false], &[0.0; 2], &[], &Options::default()).unwrap();
    assert!((c.y[1] / 1e10 - 1.0).abs() < 1e-9 && c.index == One, "{c:?}");
}

/// Small unknowns, no sizes given, no Jacobian.
#[test]
fn small_variables() {
    type R = Result<(), Infallible>;
    let o = Options { rtol: 1e-6, atol: Atol::Scalar(1e-15), ..Options::default() };
    let one = |f: &dyn Fn(f64) -> f64, g: f64, o: &Options| consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = f(y[0]); Ok(()) }, None, 0.0, &[g], &[], &[0.0], &[], o);
    for g in [1.5e-10, 3e-10, 0.9e-10, 1e-8] {
        let c = one(&|z| z * z * z - 1e-30, g, &o).unwrap();
        assert!((c.y[0] - 1e-10).abs() < 2e-15, "{g}: {:e}", c.y[0]);
    }
    for k in [1e-6, 1e-9] {
        let c = one(&|z| z / (k + z) - 0.5, 1.1 * k, &o).unwrap();
        assert!((c.y[0] / k - 1.0).abs() < 1e-5, "{k}: {:e}", c.y[0]);
    }
}

/// 20000 random 3x3 pencils with entries -2..=2, F_y' singular; the truth from the degree of
/// det(lambda A + B), found from its values at 0, 1, -1, 2 in exact integers.
#[test]
fn integer_pencils_3() {
    let mut r = Rng(33);
    let det = |m: &[[i64; 3]; 3]| m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let (mut count, mut high, mut wrong) = (0, 0, [[0; 2]; 2]);
    while count < 20000 {
        let mut draw = || -> [[i64; 3]; 3] { std::array::from_fn(|_| std::array::from_fn(|_| r.below(5) as i64 - 2)) };
        let (mut a, b) = (draw(), draw());
        if count % 2 == 0 {
            a[2] = [0; 3];
        }
        if det(&a) != 0 {
            continue;
        }
        count += 1;
        let minors = (0..9).any(|k| { let (i, j) = (k / 3, k % 3); let q = |x: usize, y: usize| a[(i + x) % 3][(j + y) % 3]; q(1, 1) * q(2, 2) - q(1, 2) * q(2, 1) != 0 });
        let rank = if minors { 2 } else { a.iter().flatten().any(|x| *x != 0) as i64 };
        let at = |l: i64| det(&std::array::from_fn(|i| std::array::from_fn(|j| l * a[i][j] + b[i][j])));
        // c0 + c1 l + c2 l^2 (the cubic term is det A = 0)
        let (c0, c1, c2) = (at(0), (at(1) - at(-1)) / 2, (at(1) + at(-1)) / 2 - at(0));
        let degree = if c2 != 0 { 2 } else if c1 != 0 { 1 } else if c0 != 0 { 0 } else { -1 };
        let want = if degree == rank { LocalIndex::One } else { LocalIndex::Higher };
        high += (want == LocalIndex::Higher) as usize;
        let m = |x: &[[i64; 3]; 3]| -> M { x.iter().map(|r| r.iter().map(|v| *v as f64).collect()).collect() };
        for user in [true, false] {
            if index(&m(&a), &m(&b), &[0.0; 3], &[0.0; 3], user) != want {
                wrong[user as usize][(want == LocalIndex::Higher) as usize] += 1;
            }
        }
    }
    println!("3x3: {count}, {high} of index 2 or more or singular; wrong [without, with Jacobian][index <= 1, higher] {wrong:?}");
    assert_eq!(wrong, [[0; 2]; 2]);
}

/// The second look at small unknowns must respect the rounding of F: a large constant in it.
#[test]
fn large_constants() {
    type R = Result<(), Infallible>;
    let run = |c: f64, z: f64, rtol: f64, atol: f64| consistent(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[1]; r[1] = (c + y[1]) - (c + z); Ok(()) }, None, 0.0, &[1.0, 0.0], &[true, false], &[0.0; 2], &[], &Options { rtol, atol: Atol::Scalar(atol), ..Options::default() });
    for (c, rtol, atol) in [(101325.0, 1e-6, 1e-12), (273.15, 1e-9, 1e-14), (1e8, 1e-6, 1e-9)] {
        let s = run(c, 0.5, rtol, atol).unwrap();
        assert!((s.y[1] - 0.5).abs() < 1e-7, "{c}: {}", s.y[1]);
    }
    let s = consistent(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = (101325.0 + y[0]).ln() - 101335f64.ln(); Ok(()) }, None, 0.0, &[0.0], &[], &[0.0], &[], &Options { rtol: 1e-6, atol: Atol::Scalar(1e-10), ..Options::default() });
    // (rounding of ln is worth 2e-10 in z)
    assert!((s.unwrap().y[0] - 10.0).abs() < 1e-5);
    let mut r = Rng(9);
    let mut failed = 0;
    for _ in 0..20000 {
        let c = 10f64.powf(4.0 + r.s(4.0));
        let atol = 10f64.powf(-10.0 + r.s(4.0));
        let z = r.s(1.0);
        match run(c, z, 1e-6, atol) {
            Ok(s) => assert!((s.y[1] - z).abs() <= 2.0 * (atol + 1e-6 * z.abs()) + 4.0 * f64::EPSILON * c),
            Err(_) => failed += 1,
        }
    }
    println!("large constants: {failed} of 20000 failed");
    assert_eq!(failed, 0);
}

/// Rank modulo the prime 2^61 - 1 of a matrix of dyadic numbers (k 2^-120): at most the
/// true rank, and equal to it unless the prime divides certain minors. (tools/pencils.py
/// does the same with exact integers.)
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

/// Three nodes joined by two capacitors c and one node without, 1 kOhm to ground at each: index 1 in
/// any unit; and the same with a voltage source across the capacitors' ends: index 2.
#[test]
fn four_nodes() {
    let g = 0.001;
    for k in 0..=15 {
        let c = 10f64.powi(-k);
        for lone in 0..4 {
            let o: Vec<usize> = (0..4).filter(|i| *i != lone).collect();
            let (mut a, mut b) = (vec![vec![0.0; 5]; 5], vec![vec![0.0; 5]; 5]);
            for (p, q) in [(o[0], o[1]), (o[1], o[2])] {
                a[p][p] += c; a[q][q] += c; a[p][q] -= c; a[q][p] -= c;
            }
            (0..4).for_each(|i| b[i][i] = g);
            let cut = |m: &M| -> M { m[..4].iter().map(|r| r[..4].to_vec()).collect() };
            for user in [true, false] {
                assert_eq!(index(&cut(&a), &cut(&b), &[0.0; 4], &[0.0; 4], user), LocalIndex::One, "{c} {lone} {user}");
            }
            let mut b = b.clone();
            for (p, s) in [(o[0], 1.0), (o[2], -1.0)] {
                b[p][4] = s; b[4][p] = s;
            }
            assert_eq!(index(&a, &b, &[0.0; 5], &[0.0; 5], true), LocalIndex::Higher, "{c} {lone}");
        }
    }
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

/// Random circuits: resistors, a voltage source, capacitors in one of F, mF, uF, nF, pF; time in s, ms, us or ns.
#[test]
fn circuits_in_any_unit() {
    let mut r = Rng(2718);
    let (mut wrong, mut count) = ([[0; 2]; 2], [0; 3]);
    for _ in 0..6000 {
        let (a, b) = circuit(&mut r);
        let n = a.len();
        let want = truth(&a, &b);
        count[want as usize] += 1;
        let y: Vec<f64> = (0..n).map(|_| r.s(1.0)).collect();
        for user in [true, false] {
            let got = index(&a, &b, &y, &vec![0.0; n], user);
            wrong[user as usize][(want == LocalIndex::Higher) as usize] += (got != want) as usize;
        }
    }
    println!("index 0, 1, more: {count:?}; wrong [without, with Jacobian][index <= 1, higher]: {wrong:?}");
    assert!(count[1] > 1500 && count[2] > 500);
    assert_eq!(wrong[1], [0; 2]);
    // (without a Jacobian small entries of F_y' can be lost beside F_y: SPEC.md, "The step for y'")
    assert!(wrong[0][0] + wrong[0][1] <= 12);
}

/// Entries of F_y' that are only rounding, in rows and columns that have others: no entries.
#[test]
fn rounding_in_the_pattern() {
    let mut r = Rng(1618);
    let mut high = 0;
    for _ in 0..4000 {
        let n = 2 + r.below(5);
        let k = 1 + r.below(n - 1);
        let mut few = |h: usize, w: usize| -> M { (0..h).map(|_| (0..w).map(|_| [0.0, 0.0, 1.0, -1.0, 2.0][r.below(5)]).collect()).collect() };
        let (x, y, b) = (few(n, k), few(k, n), few(n, n));
        let mut a: M = x.iter().map(|x| (0..n).map(|j| (0..k).map(|l| x[l] * y[l][j]).sum()).collect()).collect();
        let want = truth(&a, &b);
        high += (want == LocalIndex::Higher) as usize;
        let clean = a.clone();
        for i in 0..n {
            for j in 0..n {
                if clean[i][j] == 0.0 && clean[i].iter().any(|x| *x != 0.0) && clean.iter().any(|q| q[j] != 0.0) {
                    a[i][j] = [0.0, 1.1e-16, -1.1e-16][r.below(3)];
                }
            }
        }
        assert_eq!(index(&a, &b, &vec![0.0; n], &vec![0.0; n], true), want, "{a:?} {b:?}");
    }
    assert!(high > 300);
}

/// The level at which S counts as singular: 1e-10 with a Jacobian.
#[test]
fn nearly_index_two() {
    use LocalIndex::*;
    for (e, want) in [(1e-3, One), (1e-8, One), (1e-9, One), (1e-11, Higher), (0.0, Higher)] {
        assert_eq!(index(&vec![vec![1.0, 0.0], vec![1.0, 0.0]], &vec![vec![0.0, 1.0], vec![0.0, 1.0 + e]], &[0.0; 2], &[0.0; 2], true), want, "{e}");
    }
}

/// The reviewers' smallest circuits, by differences from y' = 0 and with exact matrices: index 1.
#[test]
fn capacitors_a_step_of_one_does_not_feel() {
    // (F as a program sums it: the resistors' currents, then the source; F_y' alone from differences too)
    let index = |a: &M, b: &M, y: &[f64], way: Option<Filled>| {
        let n = y.len();
        let g: Vec<f64> = b.iter().map(|b| b.iter().zip(y).map(|(p, q)| p * q).sum()).collect();
        let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> Result<(), Infallible> {
            for i in 0..n {
                r[i] = (0..n).map(|k| a[i][k] * p[k] + b[i][k] * y[k]).sum::<f64>() - g[i];
            }
            Ok(())
        };
        let which = way.unwrap_or(Filled::Both);
        let j = &mut |_: f64, _: &[f64], _: &[f64], fy: &mut [f64], fp: &mut [f64]| -> Result<Filled, Infallible> {
            if which != Filled::Fyp { fy.copy_from_slice(&b.concat()); }
            if which != Filled::Fy { fp.copy_from_slice(&a.concat()); }
            Ok(which)
        };
        consistent(f, if way.is_some() { Some(j) } else { None }, 0.0, y, &[], &vec![0.0; n], &[], &Options::default()).unwrap().index
    };
    let ways = [None, Some(Filled::Fy), Some(Filled::Fyp), Some(Filled::Both)];
    for c in [1e-9, 1e-11, 1e-12, 1e-13] {
        let g = 1e-3;
        let a: M = vec![vec![c, -c, 0.0, 0.0], vec![-c, 2.0 * c, -c, 0.0], vec![0.0, -c, c, 0.0], vec![0.0; 4]];
        let b: M = vec![vec![g, -g, 0.0, 1.0], vec![-g, 2.0 * g, -g, 0.0], vec![0.0, -g, 2.0 * g, 0.0], vec![1.0, 0.0, 0.0, 0.0]];
        for way in ways {
            assert_eq!(index(&a, &b, &[5.0, 10.0 / 3.0, 5.0 / 3.0, -g * 5.0 / 3.0], way), LocalIndex::One, "{c} {way:?}");
        }
    }
    let (g, q) = (1.0 / 47.0, 1.0 / 5.6e6);
    let a: M = vec![vec![8.2e-11, 0.0, 0.0, 0.0], vec![0.0; 4], vec![0.0, 0.0, 3.3e-5, -3.3e-5], vec![0.0, 0.0, -3.3e-5, 3.3e-5]];
    let b: M = vec![vec![g, -g, 0.0, 0.0], vec![-g, g, 0.0, 0.0], vec![0.0, 0.0, q, 0.0], vec![0.0; 4]];
    for way in ways {
        assert_eq!(index(&a, &b, &[1.0; 4], way), LocalIndex::One, "{way:?}");
    }
}
