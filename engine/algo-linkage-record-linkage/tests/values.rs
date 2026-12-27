//! More fixed numbers, for options, borders and fields that tests/fixed.rs leaves out, and a cancel in every
//! function that takes one. "fixtures": the last part of check/fixtures.py (fractions or 40 digits, no code of src/).
use record_linkage::*;
use std::cell::Cell;

fn close(a: f64, b: f64) {
    assert!((a - b).abs() <= 2e-14 * b.abs().max(1e-3), "{a:e} {b:e}");
}
fn text(v: &[&str]) -> Column {
    Column::Text(v.iter().map(|s| (*s != "-").then(|| s.to_string())).collect())
}
fn table(c: Vec<Column>) -> Table {
    Table::new(c).unwrap()
}
fn sp(v: &[(u32, u32, f64)]) -> Vec<ScoredPair> {
    v.iter().map(|&(i, j, weight)| ScoredPair { i, j, weight }).collect()
}
fn ij(v: &[ScoredPair]) -> Vec<(u32, u32)> {
    v.iter().map(|p| (p.i, p.j)).collect()
}
fn field(k: usize, comparator: Comparator) -> FieldSpec {
    FieldSpec { left: k, right: k, comparator }
}

/// Fixtures. In BCAD, ABCE the letter A is one place too far away; both orders, as Jaro is symmetric (SPEC.md 3).
#[test]
fn windows_of_jaro() {
    for (a, b, j, d) in [("BCAD", "ABCE", 2.0 / 3.0, 3), ("BCAFXDE", "ABCDEF", 0.78571428571428571429, 5)] {
        for (a, b) in [(a, b), (b, a)] {
            close(jaro(a, b).unwrap(), j);
            assert_eq!(levenshtein(a, b), Ok(d));
        }
    }
    let codes = ["Miller", "Lloyd", "Burroughs", "Mitchell"].map(|x| soundex(x).unwrap());
    assert_eq!(codes, ["M460", "L300", "B620", "M324"]);
}

/// SPEC.md 3 proves it; here to the last bit, all texts over two letters up to length 6.
#[test]
fn jaro_is_symmetric() {
    let all: Vec<String> = (2..128u32).map(|k| format!("{k:b}")[1..].into()).collect();
    for a in &all {
        for b in &all {
            assert_eq!(jaro(a, b).unwrap().to_bits(), jaro(b, a).unwrap().to_bits(), "{a} {b}");
        }
    }
}

#[test]
fn columns() {
    let c = [text(&["a", "-"]), Column::Number(vec![None; 3]), Column::Date(vec![None]), Column::Number(vec![])];
    assert_eq!(c.each_ref().map(|c| (c.len(), c.is_empty())), [(2, false), (3, false), (1, false), (0, true)]);
}

/// By hand. The bound of a sorted pass is (records with a key) x (window - 1), of all passes their sum, never above all pairs.
#[test]
fn bounds() {
    let t = table(vec![text(&["SMITH", "SMYTH", "-", "SMITH", "JONES", "SMITS"])]);
    let sorted = |window| Pass::Sorted { keys: vec![Key::Column(0)], window };
    let b = |p: &[Pass]| Blocker::new(&t, None, p, &never).unwrap().upper_bound();
    assert_eq!([b(&[sorted(2)]), b(&[sorted(3)]), b(&[sorted(9)]), b(&[Pass::Full, sorted(2)]), b(&[])], [5, 10, 15, 15, 0]);
    let full = Blocker::new(&t, None, &[Pass::Full], &never).unwrap();
    assert_eq!((full.count(&never), full.pairs(15, &never).map(|p| p.len())), (Ok(15), Ok(15)));
    assert_eq!(full.pairs(14, &never), Err(Error::TooManyPairs(15)));
    // a pair of a record with itself, the wrong order, and a row outside
    for p in [(2, 2), (3, 1), (0, 6)] {
        assert!(matches!(blocking_stats(6, None, &[p], None, &never), Err(Error::Shape(_))));
    }
    assert!(blocking_stats(6, Some(3), &[(2, 2), (3, 1)], None, &never).is_ok());
    assert!(matches!(blocking_stats(6, Some(3), &[(2, 3)], None, &never), Err(Error::Shape(_))));
}

/// Fixtures: 40 texts have pairs that share a slot of the cache, as (0, 18) and (1, 2).
#[test]
fn many_texts() {
    let t = table(vec![Column::Text((0..40).map(|i| Some(format!("{i:06b}"))).collect())]);
    let c = Comparer::new(&t, None, &[field(0, Comparator::Levenshtein { thresholds: vec![0.5, 0.8] })], &never).unwrap();
    let n = c.count_patterns(&Blocker::new(&t, None, &[Pass::Full], &never).unwrap(), &never).unwrap();
    assert_eq!((n.items(), n.total()), (&[(1, 118.0), (2, 562.0), (3, 100.0)][..], 780.0));
}

/// By hand: Jaro 0.9444 and three equal letters in front; only `max_prefix` of them count.
#[test]
fn prefix_of_a_comparator() {
    let t = table(vec![text(&["MARTHA", "MARHTA"])]);
    let level = |max_prefix| {
        let c = Comparator::JaroWinkler { prefix_weight: 0.25, max_prefix, thresholds: vec![0.95, 0.97, 0.98] };
        Comparer::new(&t, None, &[field(0, c)], &never).unwrap().compare(0, 1).unwrap()[0]
    };
    // 0.9444, 0.9583, 0.9722, 0.9861
    assert_eq!([0, 1, 2, 3, 4].map(level), [0, 1, 2, 3, 3].map(Some));
}

/// One table, three fields, missing values, term frequencies: fixtures.
#[test]
fn one_table() {
    let d = |y, m, d| Date::new(y, m, d);
    let t = table(vec![
        text(&["MARTHA", "MARHTA", "-", "SMITH", "SMYTH", "MARTHA"]),
        Column::Number(vec![Some(1.0), Some(2.0), Some(1.0), None, Some(5.0), Some(1.5)]),
        Column::Date(vec![d(2000, 3, 7), d(2000, 7, 3), d(2000, 3, 9), d(2000, 3, 7), None, d(2001, 3, 7)]),
    ]);
    let f = [
        field(0, Comparator::JaroWinkler { prefix_weight: 0.2, max_prefix: 2, thresholds: vec![0.85, 0.95] }),
        field(1, Comparator::Numeric { tolerances: vec![1.0, 0.0] }),
        field(2, Comparator::Date { day_tolerances: vec![30], swapped: true }),
    ];
    let c = Comparer::new(&t, None, &f, &never).unwrap();
    let b = Blocker::new(&t, None, &[Pass::Full], &never).unwrap();
    assert_eq!(c.levels(), [3, 3, 4]);
    let n = c.count_patterns(&b, &never).unwrap();
    assert_eq!(n.items(), [(2, 1.0), (4, 1.0), (5, 3.0), (17, 1.0), (24, 2.0), (27, 2.0), (32, 1.0), (44, 1.0), (49, 1.0), (59, 1.0), (65, 1.0)]);
    // the start values make every weight a multiple of log2 9; pairs in increasing (i, j)
    let times = [3.0, 1.0, 1.0, -4.0, -1.0, -3.0, -1.0, -4.0, -1.0, -1.0, -2.0, -3.0, 0.0, -5.0, -4.0];
    let m = Model::start(&[3, 3, 4]).unwrap();
    // MARTHA has 2 of 5 names: pair (0, 5), the only one with equal texts
    for (floor, equal) in [(None, -3.1699250014423123629), (Some(0.0), -8.3557915467536462829), (Some(0.5), -8.6777196416410086307)] {
        let terms: Vec<TermFrequency> = floor.iter().map(|x| TermFrequency { field: 0, floor: *x }).collect();
        let s = c.score(&b, &m, &terms, -1e9, 15, &never).unwrap();
        assert_eq!(ij(&s), b.pairs(15, &never).unwrap());
        for (p, x) in s.iter().zip(times) {
            close(p.weight, if (p.i, p.j) == (0, 5) { equal } else { x * 3.1699250014423123629 });
        }
        let mut some = vec![];
        c.for_each_score(&b, &m, &terms, 3.0, &never, |p| { some.push(p); Ok(()) }).unwrap();
        assert_eq!(ij(&some), [(0, 1), (0, 2), (0, 3)]);
    }
    let twice = [TermFrequency { field: 0, floor: 0.0 }; 2];
    assert!(c.score(&b, &m, &twice, 0.0, 15, &never).is_err() && c.score(&b, &m, &[TermFrequency { field: 1, floor: 0.0 }], 0.0, 15, &never).is_err());
}

/// The run to the end at two tolerances: number of steps, last change, parameters, likelihood from fixtures.
#[test]
fn em_to_the_end() {
    let c = [(35, 50.0), (32, 20.0), (16, 400.0), (28, 60.0), (17, 70.0), (10, 9.0), (18, 30.0), (0, 5.0), (31, 7.5)];
    let c = PatternCounts::new(vec![2, 3, 2], c.to_vec()).unwrap();
    for (tol, steps, change, p, m, u, ll) in [
        (1e-6, 64, 9.8182488913003679323e-7, 0.12746720266216054532, 0.71594782108298954243, 0.060436824623343497339, -860.87661223364044479),
        (1e-8, 95, 9.1670762555494724538e-9, 0.12746812408316785636, 0.7159486159223742651, 0.060436704893746403923, -860.87654345198207972),
    ] {
        let r = em(&c, &EmOptions { tol, ..Default::default() }, &never).unwrap();
        assert_eq!((r.iterations, r.converged, r.path.len()), (steps, true, steps + 1));
        assert!((r.change / change - 1.0).abs() < 1e-5, "{:e}", r.change);
        for (x, y) in [(r.model.p, p), (r.model.fields[1].m[2], m), (r.model.fields[1].u[1], u)] {
            assert!((x - y).abs() < 1e-13, "{x:e} {y:e}");
        }
        close(r.log_likelihood, ll);
        assert_eq!(r.path.last(), Some(&r.log_likelihood));
    }
}

/// The same model without the path, and more steps allowed than would fit into memory as a path.
#[test]
fn em_without_a_path() {
    let c = [(35, 50.0), (32, 20.0), (16, 400.0), (28, 60.0), (17, 70.0), (10, 9.0), (18, 30.0), (0, 5.0), (31, 7.5)];
    let c = PatternCounts::new(vec![2, 3, 2], c.to_vec()).unwrap();
    let mut a = em(&c, &EmOptions::default(), &never).unwrap();
    let b = em(&c, &EmOptions { max_iter: usize::MAX, keep_path: false, ..Default::default() }, &never).unwrap();
    a.path.clear();
    assert_eq!(a, b);
}

/// All masses after three steps: fixtures.
#[test]
fn masses() {
    let c = [(35, 50.0), (32, 20.0), (16, 400.0), (28, 60.0), (17, 70.0), (10, 9.0), (18, 30.0), (0, 5.0), (31, 7.5)];
    let c = PatternCounts::new(vec![2, 3, 2], c.to_vec()).unwrap();
    let r = em(&c, &EmOptions { max_iter: 3, ..Default::default() }, &never).unwrap();
    let want = [
        (0, 0.0076014472096735086569, 0.0076845531180789262248),
        (10, 0.06762463923154829816, 0.006490436552470309913),
        (16, 8.2614690910129012639e-10, 0.69753160461506205808),
        (17, 9.1166085825963539979e-9, 0.12206802958650090396),
        (18, 0.00012175336276213997243, 0.052298299161679343424),
        (28, 2.0797111470335796461e-6, 0.10462945765086939001),
        (31, 0.035395700252302666648, 0.0082611999216090444351),
        (32, 0.2494642871591376861, 0.00092334291895774593501),
        (35, 0.63979008313067317518, 0.00011307647477227801293),
    ];
    let e = estimated_masses(&c, &r.model, &never).unwrap();
    assert_eq!(e.len(), want.len());
    for (x, y) in e.iter().zip(&want) {
        assert_eq!(x.0, y.0);
        // relative, also for the small ones
        assert!((x.1 / y.1 - 1.0).abs() < 1e-12 && (x.2 / y.2 - 1.0).abs() < 1e-12, "{x:?}");
    }
}

/// SPEC.md 4: p rounds to 1 and the rare pattern becomes impossible; an error, not a model.
#[test]
fn em_loses_a_rare_pattern() {
    let run = |l: Vec<usize>, c: [(u64, f64); 2], start| em(&PatternCounts::new(l, c.to_vec()).unwrap(), &EmOptions { start, ..Default::default() }, &never).map(|_| ());
    let sharp = FieldModel { m: vec![1e-200, 1.0], u: vec![1.0, 1e-200] };
    let start = Model { p: 0.5, fields: vec![sharp; 3] };
    let c = [(26, 1.0), (13, 1e-16)];
    assert_eq!(run(vec![2; 3], c, Some(start)), Err(Error::ImpossiblePattern(13)));
    assert_eq!(run(vec![2; 3], c, None), Ok(()));
    assert_eq!(run(vec![3, 200], [(138, 1e-196), (520, 1.0)], None), Err(Error::ImpossiblePattern(138)));
}

/// By hand. Ties go by index if the ratios are equal after the division by the sums (SPEC.md 5).
#[test]
fn ties_and_overlap_of_the_rule() {
    // all ratios 1, sums a power of two: exact
    let v = [4.0, 8.0, 20.0];
    let r = decision_rule(&v, &v, 0.125, 0.625, false, &never).unwrap();
    assert_eq!(r.actions, [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]);
    assert_eq!((r.false_links, r.missed, r.review_m, r.review_u), (0.125, 0.625, 0.25, 0.25));
    // 5/5 and 13/13 are equal, but 5/35 : 5/34 is rounded below 13/35 : 13/34, so the second goes first
    let r = decision_rule(&[5.0, 13.0, 17.0], &[5.0, 13.0, 16.0], 0.9, 0.0, true, &never).unwrap();
    assert_eq!(r.actions[1..], [[1.0, 0.0, 0.0]; 2]);
    close(r.actions[0][0], (0.9 * 34.0 - 29.0) / 5.0);
    // the shares of the last pattern, 0.05 and 19 lambda, sum to 1 + 1.9e-13: within the slack, no overlap, no review
    let r = decision_rule(&[13.0, 5.0, 1.0], &[0.0, 0.0, 1.0], 0.05, 0.05 + 1e-14, true, &never).unwrap();
    assert!(!r.overlap && r.actions[2][1] == 0.0 && r.actions[2][0] + r.actions[2][2] > 1.0);
    close(r.actions[2][0], 0.05);
    assert!((r.actions[2][2] - 0.95).abs() < 3e-13);
    // and by more
    assert!(decision_rule(&[13.0, 5.0, 1.0], &[0.0, 0.0, 1.0], 0.05 + 1e-11, 0.05, true, &never).unwrap().overlap);
}

/// By hand, and fixtures for the integer of 0.7.
#[test]
fn scales_and_totals() {
    let a = one_to_one(&sp(&[(0, 0, 1.0), (1, 1, 0.7)]), 0.0, &never).unwrap();
    assert_eq!((a.scale, a.integer_total, a.total, a.gap_bound), (50, 1914029841632461, 1.7, 2f64.powi(-49)));
    // the largest scale
    let w = 2f64.powi(-990);
    let a = one_to_one(&sp(&[(0, 0, w)]), 0.0, &never).unwrap();
    assert_eq!((a.scale, a.integer_total, a.total, a.gap_bound), (1000, 1024, w, 2f64.powi(-1000)));
    // a negative one
    let a = one_to_one(&sp(&[(7, 9, 2f64.powi(60))]), 0.0, &never).unwrap();
    assert_eq!((a.scale, a.integer_total, a.gap_bound), (-10, 1 << 50, 1024.0));
    // near 2^50 the numbers of f64 lie 1/4 apart: a plain sum gives 2^50 + 2
    let big = 2f64.powi(50);
    assert_eq!(one_to_one(&sp(&[(0, 0, big), (1, 1, 1.125), (2, 2, 1.125)]), 0.0, &never).unwrap().total, big + 2.25);
    let none = one_to_one(&sp(&[(0, 0, -1.0)]), f64::NEG_INFINITY, &never).unwrap();
    assert_eq!((none.pairs.len(), none.total, none.integer_total, none.gap_bound), (0, 0.0, 0, 0.0));
}

/// By hand.
#[test]
fn ties_of_greedy_and_sides_of_clusters() {
    let p = sp(&[(0, 0, 1.0), (0, 1, 1.0), (1, 0, 1.0)]);
    assert_eq!(ij(&greedy(&p, 0.0, false, &never).unwrap()), [(0, 0)]);
    // -0 and 0 are a tie
    assert_eq!(ij(&greedy(&sp(&[(0, 0, -0.0), (0, 1, 0.0)]), 0.0, false, &never).unwrap()), [(0, 0)]);
    // two records of one table with one of the other, both ways
    let c = |a, b, p: &[(u32, u32, f64)]| clusters(a, Some(b), &sp(p), 0.0, &never).unwrap();
    assert_eq!(c(1, 2, &[(0, 0, 1.0), (0, 1, 1.0)]).not_one_to_one, 1);
    assert_eq!(c(2, 1, &[(0, 0, 1.0), (1, 0, 1.0)]).not_one_to_one, 1);
    assert_eq!(c(2, 2, &[(0, 1, 1.0), (1, 0, 1.0)]).not_one_to_one, 0);
}

/// By hand: an evaluation without F is never the best one.
#[test]
fn best_of_none() {
    let none = evaluate(&[], &[], 1.0, &never).unwrap();
    let zero = evaluate(&[], &[(0, 1)], 0.0, &never).unwrap();
    assert_eq!((none.f_measure, zero.f_measure, zero.recall, zero.precision), (None, Some(0.0), Some(0.0), None));
    assert_eq!((best_f(&[none, zero]), best_f(&[zero, none]), best_f(&[none])), (Some(zero), Some(zero), Some(none)));
}

/// Every function that takes `cancel`, stopped at its first question and at each of the first 50 later ones.
#[test]
fn each_question_stops_the_call() {
    let t = table(vec![text(&["AB CD", "CD EF", "AB", "EF AB"]), Column::Number(vec![Some(1.0); 4])]);
    let f = [field(0, Comparator::Levenshtein { thresholds: vec![0.5] }), field(1, Comparator::Exact)];
    let keys = || vec![Key::Column(0)];
    let sorted = || Pass::Sorted { keys: keys(), window: 3 };
    let b = Blocker::new(&t, None, &[sorted()], &never).unwrap();
    let c = Comparer::new(&t, None, &f, &never).unwrap();
    let m = Model::start(&[2, 2]).unwrap();
    // three useful fields, so that the test for flat directions runs too
    let n = PatternCounts::new(vec![2; 3], vec![(13, 700.0), (14, 30.0), (16, 30.0), (22, 30.0), (26, 200.0), (25, 20.0), (23, 20.0), (17, 20.0)]).unwrap();
    let dense: Vec<ScoredPair> = (0..100).flat_map(|i| (0..100).map(move |j| ScoredPair { i, j, weight: 1.0 + (i * j) as f64 })).collect();
    let new = |p: Pass, x: Cancel| Blocker::new(&t, Some(&t), &[p], x).map(|_| ());
    type Call<'a> = (&'a str, &'a dyn Fn(Cancel) -> Result<(), Error>);
    let calls: [Call; 13] = [
        ("exact", &|x| new(Pass::Exact(keys()), x)),
        ("sorted", &|x| new(sorted(), x)),
        ("tokens", &|x| new(Pass::Tokens { column: 0, max_block: 9 }, x)),
        ("for_each", &|x| b.for_each(x, |_, _| Ok(()))),
        ("count", &|x| b.count(x).map(|_| ())),
        ("pairs", &|x| b.pairs(9, x).map(|_| ())),
        ("Comparer::new", &|x| Comparer::new(&t, None, &f, x).map(|_| ())),
        ("count_patterns", &|x| c.count_patterns(&b, x).map(|_| ())),
        ("for_each_score", &|x| c.for_each_score(&b, &m, &[], 0.0, x, |_| Ok(()))),
        ("score", &|x| c.score(&b, &m, &[], 0.0, 9, x).map(|_| ())),
        ("random_levels", &|x| random_levels(&t.columns()[0], None, &Comparator::Exact, 99, x).map(|_| ())),
        ("em", &|x| em(&n, &EmOptions { max_iter: 9, ..Default::default() }, x).map(|_| ())),
        ("one_to_one", &|x| one_to_one(&dense, 0.0, x).map(|_| ())),
    ];
    for (name, call) in calls {
        let asked = Cell::new(0);
        let at = Cell::new(usize::MAX);
        let ask = || { asked.set(asked.get() + 1); asked.get() >= at.get() };
        assert_eq!(call(&ask), Ok(()), "{name}");
        let all = asked.get();
        assert!(all > 0, "{name} never asks");
        for k in 1..=all.min(50) {
            asked.set(0);
            at.set(k);
            assert_eq!((call(&ask), asked.get()), (Err(Error::Cancelled), k), "{name} {k} of {all}");
        }
    }
}
