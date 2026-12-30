//! Findings of the fifth round of reviews: operations that went on for a long time without asking `cancel`. The longest stretch itself is
//! measured in the unit test `cancel_is_asked_often_enough` in src/roots.rs; here the questions are counted. The numbers of zeros
//! and pieces are known by construction. All three tests fail on the version that was reviewed.
use sagebrush_chebfun1d::*;
use std::cell::Cell;

const GO: Cancel = &|| false;

/// Number of questions, and that stopping at the last one stops the call.
fn questions<T>(run: impl Fn(Cancel) -> Result<T, Error>) -> usize {
    let n = Cell::new(0);
    let count = |stop: usize| {
        n.set(0);
        run(&|| {
            n.set(n.get() + 1);
            n.get() == stop
        })
    };
    assert!(count(0).is_ok());
    let all = n.get();
    if all > 0 {
        assert_eq!(count(all).err(), Some(Error::Cancelled));
        assert_eq!(n.get(), all);
    }
    all
}

/// Both parts of (1+i) T_n have n zeros, and each of these 2n is tested with O(n) steps.
#[test]
fn complex_roots_ask_at_every_candidate() {
    let n = 400;
    let t = [vec![0.0; n], vec![1.0]].concat();
    let p = Cheb::from_coeffs(-1.0, 1.0, t.clone()).unwrap();
    let z = Cheb::from_coeffs(-1.0, 1.0, t.iter().map(|&t| C64::new(t, t)).collect()).unwrap();
    assert_eq!(z.roots(GO).unwrap().len(), n);
    let (one, both) = (questions(|g| p.roots(g)), questions(|g| z.roots(g)));
    // the real search asks for every root when it polishes the eigenvalues, when it looks for clusters and when it shortens
    // brackets; the complex one does that for both parts, tests 2n candidates and joins them
    assert!(one >= 3 * n && both >= 10 * n, "{one} {both}");
    // |p| is approximated on the 401 pieces between the zeros. Each calls it 4 times (17 points twice, 2 points, 240 points), and each
    // call asks before it and at least once inside
    let norm = questions(|g| z.norm1(g)) - both;
    assert!(norm >= 8 * (n + 1), "{norm}");
}

/// Every operation with a `cancel` asks at least once per piece, also if the pieces are short or 0.
#[test]
fn every_piece_is_asked_for() {
    let m = 300;
    let o = Options { breakpoints: (1..m).map(|k| k as f64).collect(), ..Options::default() };
    let real = |c: f64| {
        let mut f = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(x, y)| *y = c * x);
        build(&mut f, 0.0, m as f64, &o, GO).unwrap().resolved().unwrap()
    };
    let mut f = |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(x, y)| *y = C64::new(1.0, *x));
    let z = build(&mut f, 0.0, m as f64, &o, GO).unwrap().resolved().unwrap();
    for p in [real(1.0), real(0.0)] {
        assert_eq!(p.pieces().len(), m);
        // roots: once for the piece and once for the breakpoint
        for (what, k, least) in [
            ("add", questions(|g| p.add(&p, g)), m),
            ("sub", questions(|g| p.sub(&p, g)), m),
            ("mul", questions(|g| p.mul(&p, g)), 2 * m),
            ("roots", questions(|g| p.roots(g)), 2 * m - 1),
            ("max", questions(|g| p.max(g)), m),
            ("min", questions(|g| p.min(g)), m),
            ("norm1", questions(|g| p.norm1(g)), m),
            ("norm2", questions(|g| p.norm2(g)), m),
            ("norm_inf", questions(|g| p.norm_inf(g)), m),
        ] {
            assert!(k >= least, "{what}: {k}");
        }
    }
    for (what, k) in [
        ("complex add", questions(|g| z.add(&z, g))),
        ("complex mul", questions(|g| z.mul(&z, g))),
        ("complex roots", questions(|g| z.roots(g))),
        ("complex norm1", questions(|g| z.norm1(g))),
        ("complex norm2", questions(|g| z.norm2(g))),
        ("complex norm_inf", questions(|g| z.norm_inf(g))),
    ] {
        assert!(k >= m, "{what}: {k}");
    }
}

/// One question per row of the conversions.
#[test]
fn conversions_ask_at_every_row() {
    let c: Vec<f64> = (0..100).map(|k| 1.0 / (1.0 + k as f64)).collect();
    assert_eq!(questions(|g| cheb_to_monomial(&c, g)), 200); // one run for the values, one for the bounds
    assert_eq!(questions(|g| monomial_to_cheb(&c, g)), 200);
    assert_eq!(questions(|g| cheb_to_legendre(&c, g)), 100);
    assert_eq!(questions(|g| legendre_to_cheb(&c, g)), 100);
}
