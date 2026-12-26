//! Fits and seedings of every kind through check/, and Lloyd = Elkan = CSR bit for bit. KMEANS_FULL=1 runs the full counts.
mod common;
use common::*;
use kmeans::*;
use kmeans_check::*;

#[test]
fn fits() {
    let mut r = Rng(1);
    let (mut clear, mut empty, mut stops) = (0, 0, [0; 3]);
    let all = size(1500, 12_000);
    for round in 0..all {
        let kind = r.below(5);
        let (n, d) = (1 + r.below(24), 1 + r.below(if round % 10 == 0 { 140 } else { 9 }));
        let k = 1 + r.below(n.min(8));
        let x = r.matrix(kind, n, d);
        // centres: rows, or anything of the same kind (which often leaves clusters empty)
        let init: Vec<f64> = if round % 2 == 0 { (0..k).flat_map(|_| { let i = r.below(n); x[i * d..(i + 1) * d].to_vec() }).collect() } else { r.matrix(kind, k, d) };
        let w: Option<Vec<f64>> = match r.below(4) {
            0 => Some((0..n).map(|i| if i == 0 { 1.0 } else { r.below(3) as f64 }).collect()),
            1 => Some((0..n).map(|_| 0.1 + r.unit()).collect()),
            _ => None,
        };
        let o = Options {
            max_iter: [1, 2, 3, 300, 300, 300][r.below(6)],
            tol: [0.0, 0.0, 1e-4, 0.3][r.below(4)],
            center_columns: r.below(4) == 0,
            stop_on_equal_labels: r.below(3) == 0,
            ..Options::default()
        };
        let f = kmeans(&dense(&x, n, d), w.as_deref(), &init, k, &o, &mut { GO }).unwrap();
        match check_fit(&problem(&x, n, d, w.as_deref()), &init, k, &rules(&o), &outcome(&f)) {
            Ok(c) => clear += c as usize,
            Err(e) => panic!("round {round}: {e}\nx {x:?}\nn {n} d {d} k {k} init {init:?} w {w:?}\n{o:?}\n{f:?}"),
        }
        stops[f.stop as usize] += 1;
        empty += ((0..k as u32).any(|j| !f.labels.contains(&j))) as usize;
        let e = kmeans(&dense(&x, n, d), w.as_deref(), &init, k, &elkan(&o), &mut { GO }).unwrap();
        assert_eq!(bits(&f), bits(&e), "Elkan, round {round}");
        let s = Sparse::new(&x, d);
        let o = Options { center_columns: false, ..o };
        let f = kmeans(&dense(&x, n, d), w.as_deref(), &init, k, &o, &mut { GO }).unwrap();
        for o in [o, elkan(&o)] {
            let g = kmeans(&s.points(), w.as_deref(), &init, k, &o, &mut { GO }).unwrap();
            assert_eq!(bits(&f), bits(&g), "CSR, round {round} {o:?}");
        }
    }
    println!("{clear} of {all} fits had only clear decisions; {empty} ended with an empty cluster; stops (labels, tolerance, limit) {stops:?}");
    assert!(clear > all / 2 && empty > all / 40 && stops.iter().all(|s| *s > all / 24));
}

/// Column means taken off, columns of very different size and place: right fits pass, small mistakes don't.
#[test]
fn shifted_columns() {
    let mut r = Rng(6);
    let mut clear = 0;
    let all = size(1500, 6000);
    for round in 0..all {
        let (n, d) = (2 + r.below(20), 1 + r.below(4));
        let k = 1 + r.below(n.min(4));
        let place: Vec<(f64, f64)> = (0..d).map(|_| ([0.0, 1.0, 1e9, -1e9, 1e-3][r.below(5)], [1.0, 1e-3, 1e-6, 1e3][r.below(4)])).collect();
        let mut x: Vec<f64> = (0..n * d).map(|q| place[q % d].0 + place[q % d].1 * r.unit()).collect();
        let e = [0, 0, 450, -450][round % 4];
        x.iter_mut().for_each(|x| *x = times_power(*x, e));
        let init = x[..k * d].to_vec();
        let w: Option<Vec<f64>> = (r.below(2) == 0).then(|| (0..n).map(|_| 0.1 + r.unit()).collect());
        let o = Options { max_iter: [1, 3, 300][r.below(3)], tol: [0.0, 1e-4][r.below(2)], center_columns: true, ..Options::default() };
        let p = problem(&x, n, d, w.as_deref());
        let good = outcome(&kmeans(&dense(&x, n, d), w.as_deref(), &init, k, &o, &mut { GO }).unwrap());
        let ok = check_fit(&p, &init, k, &rules(&o), &good).unwrap_or_else(|e| panic!("round {round}: {e}\n{x:?} n {n} d {d} k {k} {w:?} {o:?}\n{good:?}"));
        if !ok {
            continue;
        }
        clear += 1;
        let no = |o2: Outcome, why: &str| assert!(check_fit(&p, &init, k, &rules(&o), &o2).is_err(), "round {round}: {why}\n{x:?} n {n} d {d} k {k} {w:?} {o:?}\n{good:?}");
        // far above rounding: a millionth of the spread of its own column, if the column's numbers are that fine
        let f = r.below(d);
        let step = times_power(place[f].1, e) * 1e-6;
        if step > 1e-13 * times_power(place[f].0.abs(), e) {
            let mut centers = good.centers.clone();
            centers[r.below(k) * d + f] += step;
            no(Outcome { centers, ..good.clone() }, "a centre");
        }
        if good.inertia > 0.0 {
            no(Outcome { inertia: good.inertia * (1.0 + 1e-6), ..good.clone() }, "the inertia");
        }
    }
    println!("{clear} of {all} shifted fits had only clear decisions");
    assert!(clear > all / 3);
}

#[test]
fn seedings() {
    let mut r = Rng(2);
    let mut clear = 0;
    let all = size(600, 6000);
    for round in 0..all {
        let kind = r.below(5);
        let (n, d) = (1 + r.below(40), 1 + r.below(if round % 10 == 0 { 140 } else { 5 }));
        let k = 1 + r.below(n.min(12));
        let x = r.matrix(kind, n, d);
        let w: Option<Vec<f64>> = match r.below(3) {
            0 => Some((0..n).map(|i| if i + 1 == n { 1.0 } else { r.below(3) as f64 }).collect()),
            1 => Some((0..n).map(|_| 0.1 + r.unit()).collect()),
            _ => None,
        };
        let trials = if r.below(2) == 0 { default_trials(k) } else { 1 + r.below(4) };
        let mut u = || if r.below(20) == 0 { r.below(4) as f64 / 4.0 } else { r.unit() };
        let first = u();
        let draws: Vec<f64> = (0..(k - 1) * trials).map(|_| u()).collect();
        let a = plus_plus(&dense(&x, n, d), w.as_deref(), k, trials, first, &draws, &mut { GO }).unwrap();
        match check_seeds(&problem(&x, n, d, w.as_deref()), k, trials, first, &draws, &a) {
            Ok(c) => {
                clear += c as usize;
                // one row replaced
                let (at, other) = (round % k, (a[round % k] + 1 + round % (n.max(2) - 1)) % n);
                let mut wrong = a.clone();
                wrong[at] = other;
                assert!(!c || wrong == a || check_seeds(&problem(&x, n, d, w.as_deref()), k, trials, first, &draws, &wrong).is_err(), "round {round}: {wrong:?} accepted for {a:?}");
            }
            Err(e) => panic!("round {round}: {e}\n{x:?} n {n} d {d} k {k} {w:?} {first} {draws:?}"),
        }
        assert_eq!(Ok(a), plus_plus(&Sparse::new(&x, d).points(), w.as_deref(), k, trials, first, &draws, &mut { GO }));
    }
    println!("{clear} of {all} seedings had only clear decisions");
    assert!(clear > all / 2);
}

/// Larger input, for Elkan's bounds and the CSR brackets: many iterations, ties, equal centres.
#[test]
fn same_bits() {
    let mut r = Rng(3);
    for round in 0..size(20, 150) {
        let kind = round % 5;
        let d = [1, 2, 3, 7, 8, 9, 63, 64, 65, 130][r.below(10)];
        let n = 300 + r.below(1500);
        let k = 2 + r.below(60);
        let x = r.matrix(kind, n, d);
        let mut init: Vec<f64> = (0..k).flat_map(|_| { let i = r.below(n); x[i * d..(i + 1) * d].to_vec() }).collect();
        if round % 3 == 0 {
            let (a, b) = init.split_at_mut(d);
            b[..d].copy_from_slice(a);
        }
        let w: Option<Vec<f64>> = (round % 4 == 0).then(|| (0..n).map(|_| r.unit() + 0.01).collect());
        let o = Options { tol: 0.0, ..Options::default() };
        let f = kmeans(&dense(&x, n, d), w.as_deref(), &init, k, &o, &mut { GO }).unwrap();
        assert_eq!(bits(&f), bits(&kmeans(&dense(&x, n, d), w.as_deref(), &init, k, &elkan(&o), &mut { GO }).unwrap()), "{round}");
        let s = Sparse::new(&x, d);
        for o in [o, elkan(&o)] {
            assert_eq!(bits(&f), bits(&kmeans(&s.points(), w.as_deref(), &init, k, &o, &mut { GO }).unwrap()), "{round} {o:?}");
        }
        let y: Vec<f32> = x.iter().map(|x| *x as f32).collect();
        let z: Vec<f64> = y.iter().map(|x| *x as f64).collect();
        let narrow = Points::Dense { values: Values::F32(&y), rows: n, columns: d };
        let a = kmeans(&narrow, w.as_deref(), &init, k, &o, &mut { GO }).unwrap();
        assert_eq!(bits(&a), bits(&kmeans(&dense(&z, n, d), w.as_deref(), &init, k, &elkan(&o), &mut { GO }).unwrap()));
    }
}

/// D as SPEC.md, Section 2, writes it.
fn written(x: &[f64], c: &[f64]) -> f64 {
    let mut total = 0.0;
    for (x, c) in x.chunks(64).zip(c.chunks(64)) {
        let mut s = [0f64; 8];
        for f in 0..x.len() {
            s[f % 8] += (x[f] - c[f]) * (x[f] - c[f]);
        }
        total += ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7]));
    }
    total
}

/// Two heavy points are the centres and stay so; the label and the inertia of a point of weight 2^-400 show the bits of D.
/// The two distances agree but for rounding: the same differences in another order, or opposite ones (where Elkan's half distance is tight).
#[test]
fn the_written_distance() {
    let mut r = Rng(4);
    let tiny = 2f64.powi(-400);
    let mut seen = [0; 3];
    let all = size(10_000, 40_000);
    for round in 0..all {
        let d = [1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 63, 64, 65, 130][r.below(16)];
        let x: Vec<f64> = (0..d).map(|_| r.unit() - 0.5).collect();
        let v: Vec<f64> = (0..d).map(|_| r.unit() - 0.5).collect();
        let turn = 1 + r.below(d.max(2) - 1); // not 0: the centres differ
        let a: Vec<f64> = (0..d).map(|f| x[f] + v[f]).collect();
        let b: Vec<f64> = (0..d).map(|f| if d > 1 && round % 2 == 0 { x[f] + v[(f + turn) % d] } else { x[f] - v[f] }).collect();
        let rows = [&a[..], &b, &x].concat();
        let (p, q) = (written(&x, &a), written(&x, &b));
        let (label, least) = if q < p { (1, q) } else { (0, p) };
        seen[if q < p { 0 } else if q == p { 1 } else { 2 }] += 1;
        let push = [0.0, 1e-16, 1e-15, 1e-13][r.below(4)]; // first the centres have to move into place
        let init: Vec<f64> = rows[..2 * d].iter().map(|c| c + push * (r.unit() - 0.5)).collect();
        let s = Sparse::new(&rows, d);
        for algorithm in [Algorithm::Lloyd, Algorithm::Elkan] {
            for points in [dense(&rows, 3, d), s.points()] {
                let o = Options { algorithm, tol: 0.0, ..Options::default() };
                let f = kmeans(&points, Some(&[1.0, 1.0, tiny]), &init, 2, &o, &mut { GO }).unwrap();
                assert_eq!(f.centers, rows[..2 * d], "{round}");
                assert_eq!((&f.labels[..], f.inertia), (&[0, 1, label][..], least * tiny), "{round} d {d} {algorithm:?} {p:e} {q:e}");
            }
        }
    }
    println!("first centre farther, as far, nearer: {seen:?}");
    assert!(seen.iter().all(|s| *s > all / 16));
}

/// Longer input through check/, at ordinary and extreme magnitudes.
#[test]
fn long() {
    let mut r = Rng(5);
    for (round, e) in [(0, 0), (1, 900), (2, -900), (3, 0), (4, 0)] {
        let (n, d, k) = (size(1500, 20_000), 1 + 2 * round, 12);
        let x: Vec<f64> = r.matrix(round, n, d).iter().map(|x| times_power(*x, e)).collect();
        let w: Vec<f64> = (0..n).map(|_| 1.0 + r.below(3) as f64).collect();
        for w in [None, Some(&w[..])] {
            let u: Vec<f64> = (0..(k - 1) * 4).map(|_| r.unit()).collect();
            let rows = plus_plus(&dense(&x, n, d), w, k, 4, 0.5, &u, &mut { GO }).unwrap();
            check_seeds(&problem(&x, n, d, w), k, 4, 0.5, &u, &rows).unwrap();
            let init: Vec<f64> = rows.iter().flat_map(|i| x[i * d..(i + 1) * d].to_vec()).collect();
            let o = Options { max_iter: 6, algorithm: Algorithm::Elkan, ..Options::default() };
            let f = kmeans(&dense(&x, n, d), w, &init, k, &o, &mut { GO }).unwrap();
            check_fit(&problem(&x, n, d, w), &init, k, &rules(&o), &outcome(&f)).unwrap();
        }
    }
}
