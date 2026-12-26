//! Fixed answers for every public function and field: exact rational ones from tools/make_exact.py and closed forms.

mod common;

use bspline::{Band, Design, Error, Knots, Outside, SymBand, MAX_GRAM};
use common::{answer, number};

const U: f64 = 1.0 / (1u64 << 53) as f64;

/// tests/data/exact.txt; the rules `r` and `m` are explained in tools/make_exact.py.
#[test]
fn exact_answers() {
    let mut count = 0;
    for line in include_str!("data/exact.txt").lines().filter(|l| !l.starts_with('#')) {
        let parts: Vec<&str> = line.split('|').collect();
        let (call, rule) = (parts[0], parts[1].split_whitespace().collect::<Vec<_>>());
        let tol = number(rule[1]) * U;
        let text = answer(call);
        let (got, want): (Vec<&str>, Vec<&str>) = (text.split_whitespace().collect(), parts[2].split_whitespace().collect());
        assert_eq!(got.len(), want.len(), "{call} {text}");
        let heads = got.iter().filter(|g| !g.starts_with('x')).count();
        assert_eq!(got[..heads], want[..heads], "{call}");
        let width = if call.starts_with(['A', 'B', 'D', 'G', 'N']) {
            call.split_whitespace().nth(1).unwrap().parse::<usize>().unwrap() + 1
        } else {
            want.len()
        };
        for (g, w) in got[heads..].chunks(width).zip(want[heads..].chunks(width)) {
            let top = w.iter().map(|w| number(w).abs()).fold(0.0, f64::max);
            for (g, w) in g.iter().zip(w) {
                let (g, w) = (number(g), number(w));
                assert!((g - w).abs() <= tol * if rule[0] == "r" { w.abs() } else { top }, "{call}\n{g:e} {w:e}");
            }
        }
        count += 1;
    }
    assert_eq!(count, 63);
}

/// Hat functions on 0, 1, 3 and three points: everything here is a short fraction, by hand.
#[test]
fn accessors_and_fields() {
    let go = &mut || false;
    let t = [0.0, 0.0, 1.0, 3.0, 3.0];
    let kn = Knots::new(&t, 1).unwrap();
    assert_eq!((kn.knots(), kn.degree(), kn.count()), (&t[..], 1, 3));
    let found = [0.0, 0.5, 1.0, 3.0].map(|x| kn.find(x, false).unwrap());
    assert_eq!(found, [1, 1, 2, 2]);
    assert_eq!((kn.find(-7.0, true), kn.find(7.0, true)), (Ok(1), Ok(2)));
    assert_eq!((kn.find(-7.0, false), kn.find(f64::NAN, true)), (Err(Error::PointOutside(0)), Err(Error::PointNaN(0))));

    let d = kn.design(&[0.5, 2.0, 3.0], 0, Outside::Error, go).unwrap();
    let want = Design { offset: vec![0, 1, 1], data: vec![0.5, 0.5, 0.5, 0.5, 0.0, 1.0], width: 2, ncols: 3 };
    assert_eq!(d, want);
    // without weights every weight is 1
    let g = d.normal(None, go).unwrap();
    assert_eq!(g.storage(), [0.25, 0.25, 0.5, 0.25, 1.25, 0.0]);
    assert_eq!((g.size(), g.band()), (3, 1));
    assert_eq!(Design { ncols: 2, ..d }.normal(None, go), Err(Error::Length));

    let b = Band::new(4, 1, 2, vec![1.0; 20]).unwrap();
    assert_eq!((b.size(), b.bands(), b.storage()), (4, (1, 2), &[1.0; 20][..]));
    let c = kn.collocation(&[0.0, 1.0, 3.0], &[], &[], go).unwrap();
    assert_eq!((c.size(), c.bands(), c.storage().len()), (3, (1, 1), 12));
    let s = SymBand::new(3, 2, vec![2.0; 9]).unwrap();
    assert_eq!((s.size(), s.band(), s.storage()), (3, 2, &[2.0; 9][..]));
}

/// The cubic B-spline with knots 0, 1, 2, ...: values 1/6, 2/3, 1/6 at the knots; the integrals of two of them 0, 1, 2, 3 apart are
/// 151/315, 397/1680, 1/42, 1/5040 (worked out from the definition in rational arithmetic).
#[test]
fn cubic_with_equal_knots() {
    let kn = Knots::new(&(0..14).map(f64::from).collect::<Vec<_>>(), 3).unwrap();
    let near = |a: &[f64], b: &[f64]| a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() <= 16.0 * U * b.abs());
    let (o, v) = kn.basis(5.0, 0, false).unwrap();
    assert!(o == 2 && near(&v[..3], &[1.0 / 6.0, 2.0 / 3.0, 1.0 / 6.0]) && v[3] == 0.0, "{o} {v:?}");
    let g = kn.gram(0, &mut || false).unwrap();
    // column 3: the first function whose support lies inside [t_3, t_10]
    assert!(near(&g.storage()[12..16], &[151.0 / 315.0, 397.0 / 1680.0, 1.0 / 42.0, 1.0 / 5040.0]), "{:?}", &g.storage()[12..16]);
}

#[test]
fn limits() {
    assert_eq!(MAX_GRAM, 20);
    let t = |k: usize| [vec![0.0; k + 1], vec![1.0; k + 1]].concat();
    // k-m = 20 is the largest rule
    let kn = Knots::new(&t(26), 26).unwrap();
    assert!(kn.gram(6, &mut || false).is_ok());
    assert_eq!(kn.gram(5, &mut || false), Err(Error::Degree));
}

/// Name, index and text of every error.
#[test]
fn error_texts() {
    let all = [
        (Error::Degree, "Degree", 0),
        (Error::TooLarge, "TooLarge", 0),
        (Error::KnotCount, "KnotCount", 0),
        (Error::KnotNotFinite(7), "KnotNotFinite", 7),
        (Error::KnotDecreasing(7), "KnotDecreasing", 7),
        (Error::KnotSpan, "KnotSpan", 0),
        (Error::PointNaN(7), "PointNaN", 7),
        (Error::PointOutside(7), "PointOutside", 7),
        (Error::Unsorted(7), "Unsorted", 7),
        (Error::Order(7), "Order", 7),
        (Error::Length, "Length", 0),
        (Error::NotFinite(7), "NotFinite", 7),
        (Error::Overflow(7), "Overflow", 7),
        (Error::SchoenbergWhitney(7), "SchoenbergWhitney", 7),
        (Error::Singular(7), "Singular", 7),
        (Error::NotPositiveDefinite(7), "NotPositiveDefinite", 7),
        (Error::Cancelled, "Cancelled", 0),
    ];
    for (e, name, i) in all {
        assert_eq!((e.parts(), e.to_string()), ((name, i), format!("{name}({i})")));
    }
}

/// Every routine that takes a callback stops when it answers true, at entry (question 1) and in the loop (question 2).
#[test]
fn every_routine_can_be_cancelled() {
    let n = 20_000;
    let kn = Knots::new(&(0..n + 4).map(|i| i as f64).collect::<Vec<_>>(), 3).unwrap();
    let sites: Vec<f64> = (0..n).map(|i| 3.0 + (n - 3) as f64 * i as f64 / (n - 1) as f64).collect();
    let go = &mut || false;
    let design = kn.design(&sites, 0, Outside::Error, go).unwrap();
    let band = Band::new(n, 3, 3, (0..10 * n).map(|i| if i % 10 == 6 { 10.0 } else { 1.0 }).collect()).unwrap();
    let sym = SymBand::new(n, 3, (0..4 * n).map(|i| if i % 4 == 0 { 10.0 } else { 1.0 }).collect()).unwrap();
    let (lu, chol) = (band.clone().factor(go).unwrap(), sym.clone().cholesky(go).unwrap());
    let b = vec![1.0; n];
    for last in [1, 2] {
        let mut results = Vec::new();
        let mut again = |f: &mut dyn FnMut(&mut dyn FnMut() -> bool) -> Option<Error>| {
            let mut asked = 0;
            results.push(f(&mut || {
                asked += 1;
                asked == last
            }));
            assert_eq!(asked, last);
        };
        again(&mut |c| kn.design(&sites, 0, Outside::Error, c).err());
        again(&mut |c| kn.collocation(&sites, &[], &[], c).err());
        again(&mut |c| kn.gram(0, c).err());
        again(&mut |c| design.normal(None, c).err());
        again(&mut |c| band.clone().factor(c).err());
        again(&mut |c| lu.solve(&b, 1, c).err());
        again(&mut |c| sym.clone().cholesky(c).err());
        again(&mut |c| chol.solve(&b, 1, c).err());
        assert_eq!(results, vec![Some(Error::Cancelled); 8]);
    }
}
