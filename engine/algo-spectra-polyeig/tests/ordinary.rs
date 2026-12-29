//! Random polynomials judged by check/, in all kinds.
mod common;
use common::*;
use polyeig::*;
use polyeig_check::Report;

fn solve(p: &[M], n: usize, real: bool, o: Options) -> Result<Polyeig, Error> {
    if real { polyeig(&refs(&reals(p)), n, o, &never) } else { polyeig(&refs(p), n, o, &never) }
}
fn good(p: &[M], n: usize, r: &Polyeig, real: bool, what: &str) -> Report {
    let limit = (20.0 + 3.0 * (r.z.len() as f64).sqrt()) * f64::EPSILON;
    // what SPEC.md promises about form
    assert_eq!(r.worst, r.eta.iter().chain(&r.eta_left).fold(0.0, |m: f64, e| m.max(*e)));
    for (z, (a, b)) in r.z.iter().zip(r.alpha.iter().zip(&r.beta)) {
        let l = z.abs().log2().abs();
        assert!((a.abs().max(*b) - 1.0).abs() < 1e-15 || (l > 890.0 && l.is_finite()), "{a:?} {b}");
    }
    for v in r.x.chunks(n).chain(r.y.chunks(n)) {
        let top = v.iter().fold(0.0f64, |m, z| m.max(z.abs()));
        let first = v.iter().find(|z| z.abs() >= top * (1.0 - 1e-6)).unwrap();
        assert!(first.im == 0.0 && first.re > 0.0);
    }
    judge(p, n, r, real, limit).unwrap_or_else(|e| panic!("{what}: {e}; {:?}", r.regularity))
}

#[test]
fn all_kinds() {
    let mut r = Rng(1);
    for kind in 0..KINDS {
        let (mut checked, mut joined, mut refined) = (0, 0, 0);
        for i in 0..300 {
            let (n, d, real) = (1 + r.below(7), 1 + r.below(4), i % 3 > 0);
            let p = polynomial(&mut r, n, d, kind, real);
            let o = Options { left: i % 4 > 0, ..Options::default() };
            let x = match solve(&p, n, real, o) {
                Err(Error::Zero) if p.iter().flatten().all(|z| *z == C64::ZERO) => continue,
                x => x.unwrap(),
            };
            if x.regularity.singular {
                continue;
            }
            let c = good(&p, n, &x, real, NAMES[kind]);
            assert!(c.points > 1, "the determinant decided nothing");
            checked += 1;
            joined += (x.scalings > 1) as usize;
            refined += x.refined;
        }
        assert!(checked > 200, "{} {checked}", NAMES[kind]);
        if [5, 6, 14].contains(&kind) {
            assert!(joined > 20 && refined > 20, "{} {joined} {refined}", NAMES[kind]);
        }
    }
}

/// The refinement could hide mistakes in what QZ's vectors are turned into: without it, for all kinds that one scaling suits.
#[test]
fn without_refinement() {
    let mut r = Rng(21);
    for kind in [0, 1, 2, 3, 7, 10, 12, 13] {
        for i in 0..300 {
            let (n, d, real) = (1 + r.below(8), 1 + r.below(4), i % 3 > 0);
            let p = polynomial(&mut r, n, d, kind, real);
            let x = match solve(&p, n, real, Options { left: true, refine: false, ..Options::default() }) {
                Err(Error::Zero) if p.iter().flatten().all(|z| *z == C64::ZERO) => continue,
                x => x.unwrap(),
            };
            if !x.regularity.singular {
                // (the deflation divides by singular values of the constraint, so some polynomials lose digits)
                let limit = 100.0 * f64::EPSILON * (1.0 + 1e-3 / x.regularity.distance);
                judge(&p, n, &x, real, limit).unwrap_or_else(|e| panic!("{} {i}: {e}; {:?}", NAMES[kind], x.regularity));
                assert_eq!(x.refined, 0);
            }
        }
    }
}

/// Norms so different that several scalings are needed, found by examples/stress: the runs have several gaps, and only one of them has
/// the same number of eigenvalues below it in both runs.
#[test]
fn joined() {
    for (nmax, dmax, seed, kind, case, real) in [(14, 5, 12, 6, 2886, true), (5, 4, 11, 14, 8982, true), (5, 4, 11, 14, 19239, true)] {
        let mut r = Rng(seed * 100 + kind as u64);
        for i in 0..=case {
            let (n, d) = (1 + r.below(nmax), 1 + r.below(dmax));
            let p = polynomial(&mut r, n, d, kind, real);
            if i == case {
                let x = solve(&p, n, real, Options { left: true, ..Options::default() }).unwrap();
                assert!(x.scalings > 1);
                good(&p, n, &x, real, "joined");
            }
        }
    }
}

/// Two runs that can't be joined, because the lower one takes two of its own eigenvalues for infinite: the upper one alone is right,
/// and the scaling from the ends is bad. With the coefficients in the opposite order they can be joined.
#[test]
fn not_joined() {
    let mut r = Rng(1221);
    for i in 0..=3267 {
        let (n, d) = (1 + r.below(14), 1 + r.below(5));
        let p = polynomial(&mut r, n, d, 6, false);
        if i == 3267 {
            for (p, scalings) in [(p.clone(), 1), (p.into_iter().rev().collect(), 2)] {
                let x = solve(&p, n, false, Options { left: true, ..Options::default() }).unwrap();
                assert_eq!((n, d, x.scalings), (12, 5, scalings));
                good(&p, n, &x, false, "not joined");
            }
        }
    }
}

/// Five polynomials with norms many orders of magnitude apart for which the first version of this pack gave backward errors from 0.09 to
/// 0.29, because the runs couldn't be joined. How many come out right depends on the last bits of QZ; each is right or it is marked.
#[test]
fn right_or_marked() {
    let mut right = 0;
    for (nmax, dmax, s, kind, case, real) in [(5, 4, 51, 6, 8674, true), (12, 5, 52, 14, 77, false), (3, 6, 53, 6, 7817, true), (3, 6, 53, 14, 385, true), (3, 6, 53, 14, 10225, false)] {
        let mut r = Rng(s * 100 + kind as u64);
        for i in 0..=case {
            let (n, d) = (1 + r.below(nmax), 1 + r.below(dmax));
            let p = polynomial(&mut r, n, d, kind, real);
            if i == case {
                let x = solve(&p, n, real, Options { left: true, ..Options::default() }).unwrap();
                if x.complete && x.worst < 1e-10 {
                    good(&p, n, &x, real, "right or marked");
                    right += 1;
                }
            }
        }
    }
    assert!(right > 0);
}

/// One scaling where several would be better: the refinement has much to do, and must neither lose an eigenvalue nor find one twice.
#[test]
fn much_to_refine() {
    let mut r = Rng(31);
    let mut refined = 0;
    for i in 0..400 {
        let (n, real) = (1 + r.below(7), i % 2 == 0);
        let mut p = polynomial(&mut r, n, 2, 0, real);
        let f = 10f64.powf(3.0 + 4.0 * r.unit());
        p[1].iter_mut().for_each(|x| *x = x.scale(f));
        let x = solve(&p, n, real, Options { left: i % 4 < 2, scale: Some(0), ..Options::default() }).unwrap();
        refined += x.refined;
        let c = good(&p, n, &x, real, "one scaling");
        assert!(c.points > 1);
    }
    assert!(refined > 400, "{refined}");
}

#[test]
fn larger() {
    let mut r = Rng(2);
    for (n, d, kind, real) in [(70, 2, 0, true), (50, 2, 3, false), (40, 3, 3, true), (50, 2, 4, true), (20, 4, 1, false), (25, 4, 2, true), (100, 1, 0, true), (50, 2, 5, true)] {
        let p = polynomial(&mut r, n, d, kind, real);
        let x = solve(&p, n, real, Options { left: true, ..Options::default() }).unwrap();
        good(&p, n, &x, real, NAMES[kind]);
    }
}

/// A_0 and A_d of known ranks: that many eigenvalues 0 and infinite at least, with independent vectors.
#[test]
fn deflated() {
    let mut r = Rng(4);
    for case in 0..200 {
        let (n, d, real) = (2 + r.below(8), 2 + r.below(3), case % 2 == 0);
        let (k0, kd) = (1 + r.below(n), 1 + r.below(n));
        let mut p = polynomial(&mut r, n, d, 0, real);
        p[0] = low_rank(&mut r, n, k0, real);
        p[d] = low_rank(&mut r, n, kd, real);
        let x = solve(&p, n, real, Options { left: true, ..Options::default() }).unwrap();
        if x.regularity.singular {
            continue;
        }
        assert_eq!((x.zeros, x.infinite), (n - k0, n - kd));
        assert!(x.z.iter().filter(|z| **z == C64::ZERO).count() >= n - k0 && x.beta.iter().filter(|b| **b == 0.0).count() >= n - kd);
        // orthonormal vectors
        for (from, k) in [(0, n - k0), (n * d - (n - kd), n - kd)] {
            for v in [&x.x, &x.y] {
                for a in from..from + k {
                    for b in from..a {
                        let s = (0..n).fold(C64::ZERO, |s, i| s + v[i + a * n].conj() * v[i + b * n]);
                        assert!(s.abs() < 1e-13);
                    }
                }
            }
        }
        good(&p, n, &x, real, "deflated");
    }
}

/// The reversed polynomial has the eigenvalues 1/z.
#[test]
fn reversed() {
    let mut r = Rng(5);
    for case in 0..200 {
        let (n, d) = (1 + r.below(5), 1 + r.below(4));
        let p = polynomial(&mut r, n, d, case % 5, false);
        if p.iter().flatten().all(|z| *z == C64::ZERO) {
            continue;
        }
        let q: Vec<M> = p.iter().rev().cloned().collect();
        let o = Options { left: true, ..Options::default() };
        let (Ok(x), Ok(y)) = (solve(&p, n, false, o), solve(&q, n, false, o)) else { panic!("{case}") };
        if x.regularity.singular {
            continue;
        }
        assert_eq!((x.zeros, x.infinite), (y.infinite, y.zeros));
        for (j, (a, b)) in x.alpha.iter().zip(&x.beta).enumerate() {
            // the chordal distance to the nearest of the others, against the condition number
            let near = y.alpha.iter().zip(&y.beta).map(|(c, e)| (*a * *c - C64::new(b * e, 0.0)).abs() / a.abs().hypot(*b) / c.abs().hypot(*e)).fold(1.0, f64::min);
            assert!(near <= 1e-13 * (1.0 + x.chordal[j]) || x.chordal[j] > 1e6, "{case} {j}: {near} {}", x.chordal[j]);
        }
    }
}

/// Near-singular and singular polynomials are marked: A_i with a common null vector, on either side, or more hidden.
#[test]
fn singular() {
    let mut r = Rng(6);
    for case in 0..200 {
        let (n, d) = (2 + r.below(6), 1 + r.below(4));
        let mut p = polynomial(&mut r, n, d, 0, true);
        // P(z) = R(z) S with S singular, or [0 B(z); ...] with too large a block of zeros
        if case % 2 == 0 {
            let s = low_rank(&mut r, n, n - 1, true);
            p = p.iter().map(|a| times(a, &s, n)).collect();
        } else {
            let k = n / 2 + 1;
            for a in p.iter_mut() {
                (0..n * n).filter(|i| i % n < k && i / n < n + 1 - k).for_each(|i| a[i] = C64::ZERO);
            }
        }
        match solve(&p, n, true, Options { left: true, ..Options::default() }) {
            Ok(x) => assert!(x.regularity.singular && x.regularity.distance <= x.regularity.tol, "{case} {:?}", x.regularity),
            Err(e) => assert!(matches!(e, Error::Qz(_)), "{case} {e}"),
        }
    }
}
