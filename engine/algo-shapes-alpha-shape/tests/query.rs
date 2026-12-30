//! Regions at query points and nearest points, against the definitions in integers; the budget for exact fractions.
use al_c_alpha_shape::*;
use std::cell::Cell;

/// Marsaglia, Xorshift RNGs (2003), section 3: the 64-bit triple 13, 7, 17.
struct Rng(u64);
impl Rng {
    fn below(&mut self, n: u64) -> i64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 20) as i64 % n as i64
    }
}

fn det<const D: usize>(p: [[i64; D]; 4]) -> i64 {
    let d = |i: usize, j: usize| p[i][j] - p[0][j];
    if D == 2 {
        d(1, 0) * d(2, 1) - d(1, 1) * d(2, 0)
    } else {
        d(1, 0) * (d(2, 1) * d(3, 2) - d(2, 2) * d(3, 1)) - d(1, 1) * (d(2, 0) * d(3, 2) - d(2, 2) * d(3, 0))
            + d(1, 2) * (d(2, 0) * d(3, 1) - d(2, 1) * d(3, 0))
    }
}

/// On a small grid, where queries fall on vertices, edges and facets: every shape, every region, times a scale.
fn regions<const D: usize>(r: &mut Rng, n: usize, side: u64) -> [usize; 3] {
    let p: Vec<[i64; D]> = (0..n).map(|_| std::array::from_fn(|_| 2 * r.below(side))).collect();
    let q: Vec<[i64; D]> = (0..200).map(|_| std::array::from_fn(|_| r.below(2 * side + 2) - 1)).collect();
    let mut seen = [0; 3];
    let f = Filtration::new(&p, &Limits::default(), &never).unwrap();
    for scale in [1.0, 2f64.powi(-1070), 2f64.powi(1010), 0.0] {
        // (the last: with a point far away, beyond what one f64 scale can hold)
        let far = scale == 0.0;
        let to = |p: &[i64; D]| p.map(|x| x as f64 * if far { 1.0 } else { scale });
        let mut pf: Vec<[f64; D]> = p.iter().map(to).collect();
        if far {
            pf.push([1e300; D]);
        }
        let mut qf: Vec<[f64; D]> = q.iter().map(to).collect();
        qf.extend([[f64::NAN; D], [f64::INFINITY; D], [-1e308; D]]);
        let g = Filtration::new(&pf, &Limits::default(), &never).unwrap();
        for k in (0..g.num_critical().min(400)).step_by(g.num_critical() / 5 + 1) {
            let s = g.shape_at(k, &ShapeOptions::default(), &never).unwrap();
            for only in [None, Some(0), Some(1)] {
                let got = g.regions_at(&s, only, &qf, &never).unwrap();
                assert_eq!(got[q.len()..], [u32::MAX; 3]);
                if far && s.simplices.contains(&(n as u32)) {
                    continue;
                }
                for (x, &got) in q.iter().zip(&got) {
                    let mut want = u32::MAX;
                    for (v, &name) in s.simplices.chunks(D + 1).zip(&s.simplex_region) {
                        let inside = (0..=D).all(|j| {
                            let mut c: [[i64; D]; 4] = std::array::from_fn(|i| v.get(i).map_or([0; D], |&i| p[i as usize]));
                            c[j] = *x;
                            det(c) >= 0
                        });
                        if inside && only.is_none_or(|o| o == name) {
                            want = want.min(name);
                        }
                    }
                    assert_eq!(got, want, "{x:?} {k} {only:?} {scale:e}");
                    seen[(want == u32::MAX) as usize] += 1;
                    seen[2] += (want != u32::MAX && want > 0) as usize;
                }
            }
        }
    }
    assert!(f.regions_at(&Shape::default(), None, &q, &never).unwrap().iter().all(|&x| x == u32::MAX));
    seen
}

#[test]
fn regions_against_the_definition() {
    let (mut r, mut seen) = (Rng(7), [0; 3]);
    for (n, side) in [(12, 6), (30, 12), (60, 40), (40, 7)] {
        for _ in 0..3 {
            for (s, x) in seen.iter_mut().zip(regions::<2>(&mut r, n, side)) {
                *s += x;
            }
            for (s, x) in seen.iter_mut().zip(regions::<3>(&mut r, n, side / 2 + 1)) {
                *s += x;
            }
        }
    }
    assert!(seen.iter().all(|&x| x > 1000), "{seen:?}");
}

fn nearest_against<const D: usize>(r: &mut Rng, n: usize, side: u64) {
    let p: Vec<[i64; D]> = (0..n).map(|_| std::array::from_fn(|_| r.below(side))).collect();
    let q: Vec<[i64; D]> = (0..100).map(|_| std::array::from_fn(|_| r.below(side + 4) - 2)).collect();
    let square = |a: &[i64; D], b: &[i64; D]| (0..D).map(|j| (a[j] - b[j]).pow(2)).sum::<i64>();
    for scale in [1.0, 2f64.powi(-1074), 2f64.powi(1010)] {
        let to = |p: &[i64; D]| p.map(|x| x as f64 * scale);
        let (pf, mut qf): (Vec<_>, Vec<_>) = (p.iter().map(to).collect(), q.iter().map(to).collect());
        qf.push([f64::NAN; D]);
        for far in [false, true] {
            let mut pf = pf.clone();
            if far {
                pf.push([f64::MAX; D]);
            }
            let got = nearest(&pf, &qf, &never).unwrap();
            assert_eq!(got[q.len()], u32::MAX);
            for (x, &got) in q.iter().zip(&got) {
                let want = (0..n).min_by_key(|&i| (square(&p[i], x), i)).unwrap();
                assert_eq!(got as usize, want, "{x:?} {scale:e} {far}");
            }
        }
    }
}

#[test]
fn nearest_against_the_definition() {
    let mut r = Rng(9);
    for (n, side) in [(1, 3), (5, 3), (40, 6), (200, 30), (300, 1000)] {
        nearest_against::<2>(&mut r, n, side);
        nearest_against::<3>(&mut r, n, side);
    }
    assert_eq!(nearest::<2>(&[], &[[0.0; 2]], &never), Ok(vec![u32::MAX]));
    assert_eq!(nearest(&[[f64::NAN; 2]], &[[0.0; 2]], &never), Err(Error::NotFinite { index: 0 }));
    // nearer by less than f64 distances can tell
    let e = f64::EPSILON;
    assert_eq!(nearest(&[[-1.0, 0.0], [1.0 - e / 2.0, 0.0]], &[[0.0, 0.0]], &never), Ok(vec![1]));
    assert_eq!(nearest(&[[-1.0, 1e-30], [1.0, 0.0]], &[[0.0, 0.0]], &never), Ok(vec![1]));
}

#[test]
fn each_region_has_its_boundary() {
    // a unit square, and a 3-4-5 triangle far from it, of area 6: the larger is number 0
    let p = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0], [100.0, 0.0], [103.0, 0.0], [100.0, 4.0]];
    let s = Filtration::new(&p, &Limits::default(), &never).unwrap().shape(2.5, &ShapeOptions::default(), &never).unwrap();
    assert_eq!((s.region_measure, s.region_boundary, s.boundary_measure), (vec![6.0, 1.0], vec![12.0, 4.0], 16.0));
}

#[test]
fn the_budget_of_exact_fractions() {
    // nearly a lattice: all radii in one chain, most of them different
    let mut r = Rng(3);
    let p: Vec<[f64; 2]> = (0..900).map(|i| [i % 30, i / 30].map(|x| x as f64 + 1e-12 * r.below(1 << 30) as f64 / (1u64 << 30) as f64)).collect();
    let new = |exact_bytes| Filtration::new(&p, &Limits { exact_bytes, ..Limits::default() }, &never);
    assert_eq!(new(100_000).err(), Some(Error::ExactBytes));
    assert_eq!(new(10_000_000).unwrap().critical_alphas(&never), new(usize::MAX).unwrap().critical_alphas(&never));
}

#[test]
fn queries_can_be_cancelled() {
    let mut r = Rng(5);
    let p: Vec<[f64; 2]> = (0..3000).map(|_| [r.below(1 << 40) as f64, r.below(1 << 40) as f64]).collect();
    let f = Filtration::new(&p, &Limits::default(), &never).unwrap();
    let s = f.shape(f64::INFINITY, &ShapeOptions::default(), &never).unwrap();
    for which in 0..2 {
        let calls = Cell::new(0);
        let run = |stop: u32| {
            calls.set(0);
            let c = || {
                calls.set(calls.get() + 1);
                calls.get() >= stop
            };
            if which == 0 { f.regions_at(&s, None, &p, &c).err() } else { nearest(&p, &p, &c).err() }
        };
        assert_eq!(run(u32::MAX), None);
        let total = calls.get();
        assert!(total > 2, "{total}");
        assert!((1..=total).all(|k| run(k) == Some(Error::Cancelled)));
    }
}
