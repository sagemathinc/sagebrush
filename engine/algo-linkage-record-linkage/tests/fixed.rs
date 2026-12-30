//! Fixed numbers. "fixtures": computed by check/fixtures.py (fractions or 40 digits, no code of src/).
use record_linkage::*;

fn close(a: f64, b: f64) {
    assert!((a - b).abs() <= 2e-14 * b.abs().max(1e-3), "{a:e} {b:e}");
}
fn all(a: &[f64], b: &[f64]) {
    assert_eq!(a.len(), b.len());
    a.iter().zip(b).for_each(|(x, y)| close(*x, *y));
}
fn text(v: &[&str]) -> Column {
    Column::Text(v.iter().map(|s| (*s != "-").then(|| s.to_string())).collect())
}
fn table(c: Vec<Column>) -> Table {
    Table::new(c).unwrap()
}
fn pairs(t: &Table, o: Option<&Table>, p: &[Pass]) -> Vec<(u32, u32)> {
    Blocker::new(t, o, p, &never).unwrap().pairs(1000, &never).unwrap()
}
fn sp(v: &[(u32, u32, f64)]) -> Vec<ScoredPair> {
    v.iter().map(|&(i, j, weight)| ScoredPair { i, j, weight }).collect()
}
fn ij(v: &[ScoredPair]) -> Vec<(u32, u32)> {
    v.iter().map(|p| (p.i, p.j)).collect()
}

/// Winkler (1994), table 2.1 gives three digits of these; the entry gives the full values. Others: fixtures.
#[test]
fn strings() {
    for (a, b, j, w, w2, d, s) in [
        ("MARTHA", "MARHTA", 0.944444444444444444, 0.961111111111111111, 0.966666666666666667, 2, 0.666666666666666667),
        ("DWAYNE", "DUANE", 0.822222222222222222, 0.84, 0.857777777777777778, 2, 0.666666666666666667),
        ("DIXON", "DICKSONX", 0.766666666666666667, 0.813333333333333333, 0.86, 4, 0.5),
        ("ABCDEF", "BCAFXDE", 0.785714285714285714, 0.785714285714285714, 0.785714285714285714, 5, 0.285714285714285714),
        // three places out of order: t = 1.5 is not rounded
        ("ABCVWXYZ", "CABVWXYZ", 0.9375, 0.9375, 0.9375, 2, 0.75),
        ("", "", 1.0, 1.0, 1.0, 0, 1.0),
        ("", "AB", 0.0, 0.0, 0.0, 2, 0.0),
        ("A", "B", 0.0, 0.0, 0.0, 1, 0.0),
        ("É", "É", 1.0, 1.0, 1.0, 0, 1.0),
    ] {
        close(jaro(a, b).unwrap(), j);
        close(jaro_winkler(a, b, 0.1, 4).unwrap(), w);
        close(jaro_winkler(a, b, 0.2, 2).unwrap(), w2);
        assert_eq!(levenshtein(a, b).unwrap(), d);
        close(levenshtein_similarity(a, b).unwrap(), s);
    }
    for (a, b, w) in [("SHACKLEFORD", "SHACKELFORD", 0.982), ("JONES", "JOHNSON", 0.832), ("HARDIN", "MARTINEZ", 0.722), ("ITMAN", "SMITH", 0.467)] {
        assert!((jaro_winkler(a, b, 0.1, 4).unwrap() - w).abs() < 0.0006);
    }
    assert_eq!(levenshtein_similarity("abcde", "a").unwrap(), 0.2);
}

/// The examples of the National Archives' page.
#[test]
fn soundex_codes() {
    for (a, c) in [
        ("Washington", "W252"), ("Lee", "L000"), ("Gutierrez", "G362"), ("Pfister", "P236"), ("Jackson", "J250"),
        ("Tymczak", "T522"), ("VanDeusen", "V532"), ("Deusen", "D250"), ("Ashcraft", "A261"), ("o'Brien", "O165"),
    ] {
        assert_eq!(soundex(a).as_deref(), Some(c), "{a}");
    }
    // W does not separate, a vowel and Y do (by hand)
    assert_eq!((soundex("Abwp"), soundex("Abop"), soundex("Abyp")), (Some("A100".into()), Some("A110".into()), Some("A110".into())));
    assert_eq!(soundex("12 é"), None);
}

/// Day numbers from Python's datetime (fixtures).
#[test]
fn dates() {
    for (y, m, d, n) in [(1, 1, 1, 0), (2000, 2, 29, 730178), (2000, 3, 1, 730179), (1900, 3, 1, 693654), (9999, 12, 31, 3652058)] {
        let x = Date::new(y, m, d).unwrap();
        assert_eq!((x.day_number(), x.year(), x.month(), x.day()), (n, y, m, d));
    }
    for (y, m, d) in [(1900, 2, 29), (2001, 2, 29), (2000, 4, 31), (2000, 13, 1), (2000, 0, 1), (2000, 1, 0), (0, 1, 1), (10000, 1, 1)] {
        assert_eq!(Date::new(y, m, d), None);
    }
    let d = |y, m, d| Date::new(y, m, d).unwrap();
    assert!(d(2000, 3, 7).is_swap_of(&d(2000, 7, 3)));
    assert!(!d(2000, 3, 7).is_swap_of(&d(2001, 7, 3)) && !d(2000, 3, 7).is_swap_of(&d(2000, 7, 4)));
}

/// Every day of the calendar follows the one before.
#[test]
fn day_numbers_have_no_gap() {
    let mut n = 0;
    for y in 1..=9999 {
        for m in 1..=12 {
            for x in (1..=31).filter_map(|d| Date::new(y, m, d)) {
                assert_eq!(x.day_number(), n);
                n += 1;
            }
        }
    }
    assert_eq!(n, 3652059);
}

/// By hand.
#[test]
fn blocking() {
    let name = text(&["SMITH", "SMYTH", "-", "SMITH", "JONES", "SMITS"]);
    let t = table(vec![name.clone(), Column::Number([0.0, -0.0, 5.0, f64::NAN, 7.0, 7.0].map(Some).to_vec())]);
    assert_eq!((t.rows(), t.columns().len(), t.columns()[0].len(), t.columns()[0].is_empty()), (6, 2, 6, false));
    assert_eq!(pairs(&t, None, &[Pass::Exact(vec![Key::Column(0)])]), [(0, 3)]);
    assert_eq!(pairs(&t, None, &[Pass::Exact(vec![Key::Soundex(0)])]), [(0, 1), (0, 3), (1, 3)]);
    assert_eq!(pairs(&t, None, &[Pass::Exact(vec![Key::Prefix(0, 4)])]), [(0, 3), (0, 5), (3, 5)]);
    assert_eq!(pairs(&t, None, &[Pass::Exact(vec![Key::Column(1)])]), [(0, 1), (4, 5)]);
    // in order: 4 JONES, 0 SMITH, 3 SMITH, 5 SMITS, 1 SMYTH
    assert_eq!(pairs(&t, None, &[Pass::Sorted { keys: vec![Key::Column(0)], window: 2 }]), [(0, 3), (0, 4), (1, 5), (3, 5)]);
    assert_eq!(pairs(&t, None, &[Pass::Sorted { keys: vec![Key::Column(0)], window: 3 }]), [(0, 3), (0, 4), (0, 5), (1, 3), (1, 5), (3, 4), (3, 5)]);
    // two passes, (0, 3) in both
    let two = Blocker::new(&t, None, &[Pass::Exact(vec![Key::Column(0)]), Pass::Exact(vec![Key::Soundex(0)])], &never).unwrap();
    assert_eq!((two.count(&never), two.upper_bound(), two.possible()), (Ok(3), 4, 15));
    assert_eq!(two.pairs(2, &never), Err(Error::TooManyPairs(3)));
    let mut seen = vec![];
    two.for_each(&never, |i, j| { seen.push((i, j)); Ok(()) }).unwrap();
    assert_eq!(seen, [(0, 1), (0, 3), (1, 3)]);

    let o = table(vec![text(&["SMITH", "JONAS", "SMYTHE"]), Column::Number(vec![None, Some(7.0), Some(0.0)])]);
    assert_eq!(pairs(&t, Some(&o), &[Pass::Exact(vec![Key::Column(0)])]), [(0, 0), (3, 0)]);
    assert_eq!(pairs(&t, Some(&o), &[Pass::Exact(vec![Key::Soundex(0), Key::Column(1)])]), [(0, 2), (1, 2), (4, 1)]);
    // JONAS' JONES SMITH SMITH SMITH' SMITS SMYTH SMYTHE'
    assert_eq!(pairs(&t, Some(&o), &[Pass::Sorted { keys: vec![Key::Column(0)], window: 2 }]), [(1, 2), (3, 0), (4, 1), (5, 0)]);
    let full = Blocker::new(&t, Some(&o), &[Pass::Full], &never).unwrap();
    assert_eq!((full.count(&never), full.possible()), (Ok(18), 18));

    let w = table(vec![text(&["de la Cruz", "la-la Vega", "Cruz", "-", "a la"])]);
    let tok = |max_block| [Pass::Tokens { column: 0, max_block }];
    assert_eq!(pairs(&w, None, &tok(3)), [(0, 1), (0, 2), (0, 4), (1, 4)]);
    assert_eq!(pairs(&w, None, &tok(2)), [(0, 2)]);
    // both tables count: de, Vega and a have 2 holders, Cruz 4, la 6
    assert_eq!(pairs(&w, Some(&w), &tok(2)), [(0, 0), (1, 1), (4, 4)]);

    // YORK is in two records, though three times in the text
    let c = |v: &[&str]| table(vec![text(v)]);
    let twice = Blocker::new(&c(&["NEW YORK NEW YORK", "YORK"]), None, &tok(2), &never).unwrap();
    assert_eq!((twice.pairs(9, &never), twice.upper_bound()), (Ok(vec![(0, 1)]), 1));
    assert_eq!(pairs(&c(&["12 MAIN ST APT 12 MAIN"]), Some(&c(&["MAIN ROAD"])), &tok(2)), [(0, 0)]);
    assert_eq!(pairs(&c(&["NEW YORK NEW YORK", "YORK"]), None, &tok(1)), []);

    let s = blocking_stats(6, None, &[(0, 1), (0, 3), (1, 3)], Some(&[(0, 3), (2, 4)]), &never).unwrap();
    assert_eq!(s, BlockStats { pairs: 3, possible: 15, reduction_ratio: Some(0.8), found: Some((1, 2)), pairs_completeness: Some(0.5) });
    let s = blocking_stats(6, Some(3), &[(5, 2)], None, &never).unwrap();
    assert_eq!((s.possible, s.reduction_ratio, s.found, s.pairs_completeness), (18, Some(17.0 / 18.0), None, None));
    assert_eq!(blocking_stats(1, None, &[], None, &never).unwrap().reduction_ratio, None);
    assert_eq!(blocking_stats(6, None, &[(0, 1), (0, 1)], None, &never), Err(Error::DuplicatePair(0, 1)));
}

fn field(k: usize, comparator: Comparator) -> FieldSpec {
    FieldSpec { left: k, right: k, comparator }
}
fn jw(thresholds: &[f64]) -> Comparator {
    Comparator::JaroWinkler { prefix_weight: 0.1, max_prefix: 4, thresholds: thresholds.to_vec() }
}

/// By hand.
#[test]
fn comparison() {
    let d = |y, m, d| Date::new(y, m, d);
    let a = table(vec![
        text(&["MARTHA", "MARTHA", "MARTHA", "-", "MARTHA"]),
        Column::Number(vec![Some(1.0), Some(1.0), Some(1.0), Some(f64::NAN), Some(f64::INFINITY)]),
        Column::Date(vec![d(2000, 3, 7), d(2000, 3, 7), d(2000, 3, 7), None, d(2000, 3, 7)]),
    ]);
    let b = table(vec![
        text(&["MARTHA", "MARHTA", "X", "X", "MARTHAS"]),
        Column::Number(vec![Some(1.0), Some(1.5), Some(3.5), Some(1.0), Some(f64::INFINITY)]),
        Column::Date(vec![d(2000, 3, 7), d(2000, 7, 3), d(2000, 4, 6), d(2000, 1, 1), d(2000, 4, 7)]),
    ]);
    let num = Comparator::Numeric { tolerances: vec![2.5, 0.5, 0.0] };
    let date = Comparator::Date { day_tolerances: vec![31, 30], swapped: true };
    let plain = Comparator::Date { day_tolerances: vec![120], swapped: false };
    let lev = Comparator::Levenshtein { thresholds: vec![0.5, 0.8] };
    let strong = Comparator::JaroWinkler { prefix_weight: 0.25, max_prefix: 1, thresholds: vec![0.955] };
    let f = [field(0, jw(&[0.9, 0.97])), field(0, Comparator::Exact), field(0, lev), field(0, strong), field(1, num), field(1, Comparator::Exact), field(2, date), field(2, plain)];
    let c = Comparer::new(&a, Some(&b), &f, &never).unwrap();
    assert_eq!(c.levels(), [3, 2, 3, 2, 4, 2, 5, 3]);
    let v = |x: [u8; 8]| Ok(x.iter().map(|x| Some(*x)).collect::<Vec<_>>());
    assert_eq!(c.compare(0, 0), v([2, 1, 2, 1, 3, 1, 4, 2]));
    // Jaro-Winkler 0.9611, with one letter at 0.25 0.9583; Levenshtein 2/3
    assert_eq!(c.compare(1, 1), v([1, 0, 1, 1, 2, 0, 3, 1]));
    assert_eq!(c.compare(2, 2), v([0, 0, 0, 0, 1, 0, 2, 1]));
    assert_eq!(c.compare(3, 3), Ok(vec![None; 8]));
    assert_eq!(c.compare(4, 4), v([2, 0, 2, 1, 3, 1, 1, 1]));
    assert_eq!(c.compare(0, 5), Err(Error::Shape("no such row")));

    let l = [3, 2, 4];
    assert_eq!(PatternCounts::encode(&l, &[Some(2), None, Some(1)]), Ok(3 + 4 * 3 * 2));
    assert_eq!(PatternCounts::decode(&l, 27), Ok(vec![Some(2), None, Some(1)]));
    let c = Comparer::new(&a, Some(&b), &f[1..2], &never).unwrap();
    let n = c.count_patterns(&Blocker::new(&a, Some(&b), &[Pass::Full], &never).unwrap(), &never).unwrap();
    assert_eq!((n.levels(), n.items(), n.total()), (&[2][..], &[(0, 5.0), (1, 16.0), (2, 4.0)][..], 25.0));
}

/// Counted by the double loop of check/fixtures.py.
#[test]
fn random_pairs() {
    let a = text(&["ANNA", "ANA", "-", "ANNA", "SMITH"]);
    let b = text(&["ANNA", "SMYTH", "ANNA", "ANA"]);
    let c = jw(&[0.8, 1.0]);
    let g = |v: Vec<Agreement>| v.iter().map(|x| (x.numerator, x.denominator)).collect::<Vec<_>>();
    assert_eq!(random_agreement(&a, Some(&b), &never), Ok(Agreement { numerator: 5, denominator: 16 }));
    assert_eq!(random_agreement(&a, None, &never).unwrap().value(), Some(2.0 / 12.0));
    assert_eq!(g(random_levels(&a, Some(&b), &c, 100, &never).unwrap()), [(6, 16), (5, 16), (5, 16)]);
    assert_eq!(g(random_levels(&a, None, &c, 100, &never).unwrap()), [(6, 12), (4, 12), (2, 12)]);
    assert!(random_levels(&a, None, &c, 8, &never).is_err());
    assert_eq!(random_agreement(&text(&["-"]), None, &never).unwrap().value(), None);
    // by hand: 0 and -0 are one value; the ordered pairs of 0, 0, 1, 3 have 2, 4 and 6 at distance 0, 1 and more
    let n = Column::Number([0.0, -0.0, 1.0, f64::NAN, 3.0].map(Some).to_vec());
    let within = Comparator::Numeric { tolerances: vec![1.0, 0.0] };
    assert_eq!(random_agreement(&n, None, &never), Ok(Agreement { numerator: 2, denominator: 12 }));
    assert_eq!(g(random_levels(&n, None, &within, 9, &never).unwrap()), [(6, 12), (4, 12), (2, 12)]);
    let d = Column::Date(vec![Date::new(2000, 3, 7), Date::new(2000, 7, 3), Date::new(2000, 3, 7), None]);
    let date = Comparator::Date { day_tolerances: vec![5], swapped: true };
    assert_eq!(g(random_levels(&d, None, &date, 4, &never).unwrap()), [(0, 6), (0, 6), (4, 6), (2, 6)]);
}

fn binary(p: f64, v: &[(f64, f64)]) -> Model {
    Model { p, fields: v.iter().map(|(m, u)| FieldModel { m: vec![1.0 - m, *m], u: vec![1.0 - u, *u] }).collect() }
}

/// The hand example of the entry, and Bayes' rule in fractions.
#[test]
fn weights_and_posteriors() {
    let one = binary(0.1, &[(0.9, 0.1)]);
    assert_eq!(one.levels(), [2]);
    let s = one.score(&[Some(1)]).unwrap();
    close(s.weight, 3.169925001442312);
    close(s.posterior, 0.5);
    close(one.score(&[Some(0)]).unwrap().posterior, 1.0 / 82.0);
    assert_eq!(one.score(&[None]).unwrap(), Score { weight: 0.0, posterior: 0.1 });
    all(&one.level_weights()[0], &[-3.1699250014423123629, 3.1699250014423123629]);
    close(one.complement(3.1699250014423123629), 0.5);
    close(one.complement(-3.0), 72.0 / 73.0);
    // (1/4)(4/5)(3/10) : (3/4)(1/10)(9/10)
    let two = binary(0.25, &[(0.8, 0.1), (0.7, 0.1)]);
    close(two.score(&[Some(1), Some(0)]).unwrap().posterior, 8.0 / 17.0);
    close(two.score(&[Some(1), Some(0)]).unwrap().weight, 1.4150374992788438185);
    // SPEC.md 4: p = 0 and p = 1 decide alone
    let sure = |p, w| Model { p, ..one.clone() }.posterior(w);
    assert_eq!((sure(1.0, f64::NEG_INFINITY), sure(0.0, f64::INFINITY)), (1.0, 0.0));
    assert_eq!((one.posterior(5000.0), one.posterior(-5000.0), one.complement(5000.0)), (1.0, 0.0, 0.0));
    close(one.posterior(-1000.0), 1.0369531900948729e-302);

    let z = Model { p: 0.5, fields: vec![FieldModel { m: vec![0.0, 0.0, 1.0], u: vec![0.0, 1.0, 0.0] }; 2] };
    let w = |a, b| z.score(&[Some(a), Some(b)]).map(|s| s.weight);
    assert_eq!((w(0, 0), w(0, 1), w(2, 0)), (Ok(0.0), Ok(f64::NEG_INFINITY), Ok(f64::INFINITY)));
    assert!(matches!(w(1, 2), Err(Error::ImpossiblePattern(14))));
    let s = z.smoothed(0.3).unwrap();
    all(&s.fields[1].m, &[0.1, 0.1, 0.8]);
    all(&s.fields[0].u, &[0.1, 0.8, 0.1]);
    assert_eq!(s.p, 0.5);
}

/// By hand: ANNA has 4 of 8 entries, SMITH 2 of 8.
#[test]
fn scores_with_term_frequencies() {
    let a = table(vec![text(&["ANNA", "SMITH", "-", "ANNA"])]);
    let b = table(vec![text(&["ANNA", "SMITH", "ANNA", "X", "ANA"])]);
    let f = [field(0, Comparator::Exact)];
    let (c, bl) = (Comparer::new(&a, Some(&b), &f, &never).unwrap(), Blocker::new(&a, Some(&b), &[Pass::Full], &never).unwrap());
    // rows of 4 against rows of 5: 5 equal, 10 not, 5 with the missing name
    assert_eq!(c.count_patterns(&bl, &never).unwrap().items(), [(0, 5.0), (1, 10.0), (2, 5.0)]);
    let m = binary(0.1, &[(0.8, 0.1)]);
    let run = |t: &[TermFrequency], min| c.score(&bl, &m, t, min, 100, &never).unwrap();
    let at = |v: &[ScoredPair], i, j| v.iter().find(|p| (p.i, p.j) == (i, j)).unwrap().weight;
    let no = run(&[], -100.0);
    assert_eq!(no.len(), 20);
    assert_eq!((at(&no, 0, 0), at(&no, 2, 0)), (3.0, 0.0));
    close(at(&no, 0, 1), -2.1699250014423123629);
    let tf = run(&[TermFrequency { field: 0, floor: 0.0 }], 0.5);
    assert_eq!(ij(&tf), [(0, 0), (0, 2), (1, 1), (3, 0), (3, 2)]);
    close(at(&tf, 0, 0), 0.67807190511263765213); // log2(0.8/0.5)
    close(at(&tf, 1, 1), 1.6780719051126376521); // log2(0.8/0.25)
    close(at(&run(&[TermFrequency { field: 0, floor: 0.4 }], 0.0), 1, 1), 1.0);
    assert_eq!(c.score(&bl, &m, &[], 0.0, 4, &never), Err(Error::TooManyPairs(5)));
    let mut n = 0;
    c.for_each_score(&bl, &m, &[], 0.0, &never, |_| { n += 1; Ok(()) }).unwrap();
    assert_eq!(n, 10);
}

fn small_counts() -> PatternCounts {
    let c = [(35, 50.0), (32, 20.0), (16, 400.0), (28, 60.0), (17, 70.0), (10, 9.0), (18, 30.0), (0, 5.0), (31, 7.5)];
    PatternCounts::new(vec![2, 3, 2], c.to_vec()).unwrap()
}

/// Three EM steps from the documented start, with missing fields: fixtures.
#[test]
fn em_steps() {
    let c = small_counts();
    let run = |max_iter, start, fix_p, fix_u| em(&c, &EmOptions { tol: 1e-8, max_iter, start, fix_p, fix_u, keep_path: true }, &never).unwrap();
    let r = run(0, None, false, vec![]);
    all(&r.model.fields[0].m, &[0.1, 0.9]);
    all(&r.model.fields[2].u, &[0.9, 0.1]);
    close(r.model.p, 0.1);
    all(&r.model.fields[1].m, &[0.010989010989010989011, 0.098901098901098901099, 0.89010989010989010989]);
    all(&r.model.fields[1].u, &[0.89010989010989010989, 0.098901098901098901099, 0.010989010989010989011]);
    let r = run(3, None, false, vec![]);
    assert_eq!((r.iterations, r.converged, r.warnings.len()), (3, false, 0));
    close(r.model.p, 0.11865749841331418316);
    all(&r.model.fields[0].m, &[0.095315611255771783033, 0.90468438874422821697]);
    all(&r.model.fields[1].m, &[0.000019791729641374991667, 0.28613933644303794896, 0.71384087182732067605]);
    all(&r.model.fields[2].m, &[0.00045358654839884226923, 0.99954641345160115773]);
    all(&r.model.fields[0].u, &[0.86917197340519334612, 0.13082802659480665388]);
    all(&r.model.fields[1].u, &[0.93017979860168727466, 0.062388190322824192525, 0.0074320110754885328196]);
    all(&r.model.fields[2].u, &[0.88393353530441438345, 0.11606646469558561655]);
    all(&r.path, &[-887.55414791603195944, -862.79735895373640763, -861.92222911200416117, -861.69754362453272009]);
    assert_eq!(r.log_likelihood, r.path[3]);
    close(r.change, 0.01041444825624379269);

    let e = estimated_masses(&c, &r.model, &never).unwrap();
    assert_eq!(e.iter().map(|x| x.0).collect::<Vec<_>>(), [0, 10, 16, 17, 18, 28, 31, 32, 35]);
    close(e[0].1, 0.0076014472096735086569);
    close(e[2].2, 0.69753160461506205808);
    close(e[8].1, 0.63979008313067317518);
    close(e[8].2, 0.00011307647477227801293);

    let r = run(3, Some(Model::start(&[2, 3, 2]).unwrap()), true, vec![false, true, false]);
    close(r.model.p, 0.1);
    close(r.change, 0.0046089442465753128917);
    all(&r.model.fields[0].m, &[0.059779334780742361297, 0.9402206652192576387]);
    all(&r.model.fields[1].u, &[0.89010989010989010989, 0.098901098901098901099, 0.010989010989010989011]);
    all(&r.model.fields[2].u, &[0.88116158411780051349, 0.11883841588219948651]);
    all(&r.path, &[-887.55414791603195944, -868.06362047331516377, -867.43597110949513712, -867.35224234974557223]);
}

/// By hand: the largest change is a rise, from 0.4 to 1.
#[test]
fn em_change_of_a_rising_parameter() {
    let f = FieldModel { m: vec![0.3, 0.3, 0.4], u: vec![0.3, 0.3, 0.4] };
    let o = EmOptions { start: Some(Model { p: 0.5, fields: vec![f] }), max_iter: 1, fix_p: true, fix_u: vec![true], ..Default::default() };
    let r = em(&PatternCounts::new(vec![3], vec![(3, 2.0)]).unwrap(), &o, &never).unwrap();
    assert_eq!(r.model.fields[0].m, [0.0, 0.0, 1.0]);
    close(r.change, 0.6);
}

/// One step by hand: p falls from 0.5 to 0.2.
#[test]
fn em_one_pattern() {
    let m = FieldModel { m: vec![0.5, 0.5], u: vec![0.5, 0.5] };
    let start = Some(Model { p: 0.5, fields: vec![m, FieldModel { m: vec![0.2, 0.8], u: vec![0.8, 0.2] }] });
    let c = PatternCounts::new(vec![2, 2], vec![(4, 1.0)]).unwrap();
    let r = em(&c, &EmOptions { start, max_iter: 1, fix_u: vec![true, true], ..Default::default() }, &never).unwrap();
    close(r.model.p, 0.2);
    close(r.change, 0.8);
    // m of the second field goes to 0.2 -> 1 and 0.8 -> 0
    assert_eq!(r.model.fields[1].m, [1.0, 0.0]);
    let r = em(&c, &EmOptions { start: Some(Model { p: 0.8, ..r.model }), max_iter: 1, fix_u: vec![true, true], ..Default::default() }, &never).unwrap();
    // both classes: 0.8 against 0.2 * 0.5 * 0.8
    close(r.model.p, 0.8 / 0.88);
}

/// Exact expected counts of a known model give the model back.
#[test]
fn em_recovers() {
    let truth = binary(0.1, &[(0.9, 0.1), (0.8, 0.3), (0.85, 0.05)]);
    let space = pattern_space(&truth, 8, &never).unwrap();
    assert_eq!(space.iter().map(|x| x.0).collect::<Vec<_>>(), [13, 14, 16, 17, 22, 23, 25, 26]);
    close(space[1].1, 0.9 * 0.2 * 0.15);
    close(space[1].2, 0.1 * 0.7 * 0.95);
    let c = space.iter().map(|x| (x.0, 1e6 * (0.1 * x.1 + 0.9 * x.2))).collect();
    let c = PatternCounts::new(vec![2; 3], c).unwrap();
    let r = em(&c, &EmOptions { tol: 1e-12, ..Default::default() }, &never).unwrap();
    assert!(r.converged && r.change <= 1e-12 && r.warnings.is_empty());
    assert!((r.model.p - 0.1).abs() < 1e-9);
    for (a, b) in r.model.fields.iter().zip(&truth.fields) {
        assert!((a.m[1] - b.m[1]).abs() < 1e-9 && (a.u[1] - b.u[1]).abs() < 1e-9);
    }
    assert_eq!(pattern_space(&truth, 7, &never), Err(Error::TooLarge("number of patterns")));
    // the defaults
    let d = EmOptions::default();
    assert_eq!((d.tol, d.max_iter, d.fix_p), (1e-8, 10_000, false));
}

#[test]
fn em_warnings() {
    let run = |l: Vec<usize>, c: &[(u64, f64)], o: EmOptions| em(&PatternCounts::new(l, c.to_vec()).unwrap(), &o, &never).unwrap().warnings;
    let two = [(4, 80.0), (5, 5.0), (7, 5.0), (8, 10.0)];
    assert_eq!(run(vec![2, 2], &two, Default::default()), [Warning::NotIdentifiable(2)]);
    let fixed = |fix_p, u: &[bool]| EmOptions { start: Some(Model::start(&vec![2; u.len()]).unwrap()), fix_p, fix_u: u.to_vec(), ..Default::default() };
    assert_eq!(run(vec![2, 2], &two, fixed(false, &[true, true])), []);
    // p and one u known: two shares and one covariance give the other three; p and no u known: four from three
    assert_eq!(run(vec![2, 2], &two, fixed(true, &[true, false])), []);
    assert_eq!(run(vec![2, 2], &two, fixed(true, &[false, false])), [Warning::NotIdentifiable(2)]);
    // independent fields: both warnings
    assert_eq!(run(vec![2, 2], &[(4, 60.0), (5, 20.0), (7, 15.0), (8, 5.0)], Default::default())[..2], [Warning::NotIdentifiable(2), Warning::DegenerateClass]);
    assert_eq!(run(vec![2], &[(1, 80.0), (2, 20.0)], fixed(false, &[true])), [Warning::NotIdentifiable(1)]);
    assert_eq!(run(vec![2], &[(1, 80.0), (2, 20.0)], fixed(true, &[true])), []);
    // third field never present
    let r = em(&PatternCounts::new(vec![2; 3], two.to_vec()).unwrap(), &Default::default(), &never).unwrap();
    assert_eq!(r.warnings, [Warning::NotIdentifiable(2), Warning::UnobservedField(2)]);
    assert_eq!(r.model.level_weights()[2], [0.0, 0.0]);
    // the start with M and U exchanged stays exchanged
    let s = Model::start(&[2; 3]).unwrap();
    let start = Some(Model { p: 0.9, fields: s.fields.iter().map(|f| FieldModel { m: f.u.clone(), u: f.m.clone() }).collect() });
    let c = [(13, 700.0), (14, 30.0), (16, 30.0), (22, 30.0), (26, 200.0), (25, 20.0), (23, 20.0), (17, 20.0)];
    assert_eq!(run(vec![2; 3], &c, EmOptions { start, ..Default::default() }), [0, 1, 2].map(Warning::LabelSwitching));
    // p = 1 with u fixed; one field, p and u fixed, counts as u says; one field and p = 0
    assert!(run(vec![2; 3], &c, EmOptions { start: Some(Model { p: 1.0, ..Model::start(&[2; 3]).unwrap() }), ..fixed(true, &[true; 3]) }).contains(&Warning::DegenerateClass));
    assert!(run(vec![2], &[(1, 90.0), (2, 10.0)], fixed(true, &[true])).contains(&Warning::DegenerateClass));
    let nothing = EmOptions { start: Some(Model { p: 0.0, ..Model::start(&[2]).unwrap() }), ..fixed(false, &[true]) };
    assert_eq!(run(vec![2], &[(1, 80.0), (2, 20.0)], nothing)[0], Warning::NotIdentifiable(1));
    // p held at 0 or 1
    for p in [0.0, 1.0] {
        let start = Some(Model { p, ..Model::start(&[2; 3]).unwrap() });
        assert_eq!(run(vec![2; 3], &c, EmOptions { start, fix_p: true, ..Default::default() })[0], Warning::DegenerateClass);
    }
    // one class only
    let same = Model { p: 0.5, fields: vec![FieldModel { m: vec![0.5; 2], u: vec![0.5; 2] }; 3] };
    let w = run(vec![2; 3], &c, EmOptions { start: Some(same), ..Default::default() });
    // m = u counts as switched
    assert_eq!(w, [Warning::DegenerateClass, Warning::LabelSwitching(0), Warning::LabelSwitching(1), Warning::LabelSwitching(2)]);
}

/// By hand, masses in tenths.
#[test]
fn rule() {
    let (m, u) = ([0.1, 0.6, 0.3, 0.0], [0.6, 0.1, 0.3, 0.0]);
    let r = decision_rule(&m, &u, 0.25, 0.2, true, &never).unwrap();
    all(&r.actions.concat(), &[0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.5, 1.0 / 6.0, 1.0 / 3.0, 0.0, 1.0, 0.0]);
    all(&[r.false_links, r.missed, r.review_m, r.review_u], &[0.25, 0.2, 0.05, 0.05]);
    assert!(!r.overlap);
    assert_eq!((r.upper, r.lower), (Some(0.0), Some(0.0)));
    let r = decision_rule(&m, &u, 0.25, 0.2, false, &never).unwrap();
    assert_eq!(r.actions[1..3], [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]]);
    all(&[r.false_links, r.missed, r.review_m, r.review_u], &[0.1, 0.1, 0.3, 0.3]);
    close(r.upper.unwrap(), 2.5849625007211562);
    close(r.lower.unwrap(), -2.5849625007211562);
    let r = decision_rule(&m, &u, 0.4, 0.2, true, &never).unwrap();
    assert_eq!((r.overlap, r.actions[2], r.actions[0]), (true, [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]));
    all(&[r.false_links, r.missed, r.review_m], &[0.4, 0.1, 0.0]);
    let r = decision_rule(&m, &u, 0.0, 0.0, true, &never).unwrap();
    assert_eq!((r.upper, r.lower, r.review_m), (None, None, 1.0));
    // both ratios m/u pass the f64 range; the second is the larger
    let r = decision_rule(&[0.5, 0.5, 0.0], &[4e-310, 2e-310, 1.0], 2e-310, 0.0, false, &never).unwrap();
    assert_eq!(r.actions, [[0.0, 1.0, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0]]);
}

/// Every rule that gives each of 5 patterns one action: none with error
/// rates no larger has less review.
#[test]
fn rule_is_optimal() {
    let (m, u) = ([16.0, 8.0, 4.0, 3.0, 1.0], [1.0, 2.0, 5.0, 8.0, 16.0]);
    for code in 0..3usize.pow(5) {
        let a: Vec<usize> = (0..5).map(|g| code / 3usize.pow(g) % 3).collect();
        let sum = |w: &[f64], k| a.iter().zip(w).filter(|x| *x.0 == k).map(|x| x.1 / 32.0).sum::<f64>();
        let r = decision_rule(&m, &u, sum(&u, 0), sum(&m, 2), true, &never).unwrap();
        assert!(r.review_m <= sum(&m, 1) + 1e-12 && r.review_u <= sum(&u, 1) + 1e-12);
        assert!(r.false_links <= sum(&u, 0) + 1e-12 && r.missed <= sum(&m, 2) + 1e-12);
    }
}

/// By hand.
#[test]
fn resolution() {
    let p = sp(&[(0, 0, 5.0), (0, 1, 4.0), (1, 0, 4.0), (2, 2, 1.0), (3, 2, -2.0)]);
    let a = one_to_one(&p, 0.0, &never).unwrap();
    assert_eq!(ij(&a.pairs), [(0, 1), (1, 0), (2, 2)]);
    assert_eq!((a.total, a.scale, a.integer_total), (9.0, 47, 9 << 47));
    assert_eq!(a.gap_bound, 3.0 * 2f64.powi(-47));
    assert_eq!(a.left_duals.iter().map(|x| x.0).collect::<Vec<_>>(), [0, 1, 2]);
    assert_eq!(a.right_duals.iter().map(|x| x.0).collect::<Vec<_>>(), [0, 1, 2]);
    let dual = |v: &[(u32, i64)], k: u32| v.iter().find(|x| x.0 == k).unwrap().1;
    for q in &p[..4] {
        assert!(dual(&a.left_duals, q.i) + dual(&a.right_duals, q.j) >= (q.weight as i64) << 47);
    }
    assert_eq!(a.left_duals.iter().chain(&a.right_duals).map(|x| x.1 as i128).sum::<i128>(), a.integer_total);
    // one row, two columns
    assert_eq!(one_to_one(&p[..2], 0.0, &never).unwrap().gap_bound, 2f64.powi(-47));
    assert_eq!(ij(&one_to_one(&p, 4.5, &never).unwrap().pairs), [(0, 0)]);
    assert_eq!(ij(&greedy(&p, 0.0, false, &never).unwrap()), [(0, 0), (2, 2)]);
    assert_eq!(ij(&greedy(&p, -3.0, false, &never).unwrap()), [(0, 0), (2, 2)]);
    assert_eq!(ij(&greedy(&p, 1.5, false, &never).unwrap()), [(0, 0)]);
    assert_eq!(ij(&greedy(&p[3..], -2.0, false, &never).unwrap()), [(2, 2)]);
    assert_eq!(ij(&greedy(&p[4..], -2.0, false, &never).unwrap()), [(3, 2)]);
    let q = sp(&[(0, 1, 2.0), (1, 2, 3.0), (2, 3, 2.0)]);
    assert_eq!(ij(&greedy(&q, 0.0, true, &never).unwrap()), [(1, 2)]);
    assert_eq!(ij(&greedy(&q, 0.0, false, &never).unwrap()), [(0, 1), (1, 2), (2, 3)]);

    let c = clusters(5, None, &q, 2.5, &never).unwrap();
    assert_eq!((c.left, c.right, c.sizes, c.histogram, c.not_one_to_one), (vec![0, 1, 1, 2, 3], vec![], vec![1, 2, 1, 1], vec![(1, 3), (2, 1)], 0));
    assert_eq!(clusters(5, None, &q, 2.0, &never).unwrap().not_one_to_one, 1);
    let c = clusters(4, Some(3), &p, 0.0, &never).unwrap();
    assert_eq!((c.left, c.right, c.sizes, c.histogram, c.not_one_to_one), (vec![0, 0, 1, 2], vec![0, 0, 1], vec![4, 2, 1], vec![(1, 1), (2, 1), (4, 1)], 1));
}

/// By hand: truth has a pair that is not among the candidates.
#[test]
fn evaluation() {
    let p = sp(&[(0, 0, 3.0), (0, 1, 2.0), (1, 1, 2.0), (2, 2, 1.0)]);
    let truth = [(0, 0), (1, 1), (3, 3)];
    let e = evaluate(&p, &truth, 2.0, &never).unwrap();
    assert_eq!((e.threshold, e.true_positives, e.false_positives, e.false_negatives), (2.0, 2, 1, 1));
    assert_eq!((e.precision, e.recall, e.f_measure), (Some(2.0 / 3.0), Some(2.0 / 3.0), Some(4.0 / 6.0)));
    let s = sweep(&p, &truth, &never).unwrap();
    assert_eq!(s.iter().map(|e| (e.threshold, e.true_positives, e.false_positives)).collect::<Vec<_>>(), [(3.0, 1, 0), (2.0, 2, 1), (1.0, 2, 2)]);
    assert_eq!((s[2].precision, s[2].recall, s[2].f_measure, s[2].false_negatives), (Some(0.5), Some(2.0 / 3.0), Some(4.0 / 7.0), 1));
    assert_eq!(best_f(&s), Some(s[1]));
    assert_eq!(best_f(&[]), None);
    // equal F: the higher threshold, in any order
    let (a, b) = (Evaluation { threshold: 7.0, ..s[1] }, Evaluation { threshold: 8.0, ..s[1] });
    assert_eq!((best_f(&[a, b]), best_f(&[b, a])), (Some(b), Some(b)));
    // the order within a pair matters (SPEC.md 7)
    let e = evaluate(&sp(&[(1, 3, 1.0)]), &[(3, 1)], 0.0, &never).unwrap();
    assert_eq!((e.true_positives, e.false_positives, e.false_negatives), (0, 1, 1));
    let none = evaluate(&p, &[], 9.0, &never).unwrap();
    assert_eq!((none.precision, none.recall, none.f_measure), (None, None, None));
}

fn has(r: &EmResult, w: Warning) -> bool {
    r.warnings.contains(&w)
}

/// 10 cities x 5 years x 2 sexes, each once in both tables: the agreements are independent, there is one class.
#[test]
fn em_tells_that_there_is_one_class() {
    let rows = |f: fn(usize) -> f64| Column::Number((0..100).map(|i| Some(f(i))).collect());
    let t = table(vec![rows(|i| (i % 10) as f64), rows(|i| (i / 10 % 5) as f64), rows(|i| (i / 50) as f64)]);
    let f = [field(0, Comparator::Exact), field(1, Comparator::Exact), field(2, Comparator::Exact)];
    let b = Blocker::new(&t, Some(&t), &[Pass::Full], &never).unwrap();
    let c = Comparer::new(&t, Some(&t), &f, &never).unwrap().count_patterns(&b, &never).unwrap();
    assert_eq!(c.items(), [(13, 3600.0), (14, 400.0), (16, 900.0), (17, 100.0), (22, 3600.0), (23, 400.0), (25, 900.0), (26, 100.0)]);
    for p in [0.1, 0.3, 0.5] {
        let start = Some(Model { p, ..Model::start(&[2; 3]).unwrap() });
        assert_eq!(em(&c, &EmOptions { start, ..Default::default() }, &never).unwrap().warnings, [Warning::DegenerateClass]);
    }
    // the counts as shares: the likelihood is then small, and the logarithm of the number of pairs 0
    let c = PatternCounts::new(vec![2; 3], c.items().iter().map(|x| (x.0, x.1 / 1e4)).collect()).unwrap();
    for p in 1..10 {
        let start = Some(Model { p: p as f64 / 10.0, ..Model::start(&[2; 3]).unwrap() });
        assert!(has(&em(&c, &EmOptions { start, ..Default::default() }, &never).unwrap(), Warning::DegenerateClass));
    }
}

/// The number of pairs at which two classes begin to count: fixtures.
#[test]
fn em_border_of_one_class() {
    let w = [(13, 0.7), (14, 0.04), (16, 0.06), (22, 0.05), (26, 0.03), (25, 0.02), (23, 0.02), (17, 0.03)];
    for (fix_p, fix_u, p, border) in [
        (false, [false; 3], 0.15904917596025219777, 85.60688718705672096),
        (false, [true; 3], 0.08364525952514244138, 16.674249959604273817),
        (true, [false; 3], 0.1, 61.236384668276591069),
        (true, [true, false, false], 0.1, 68.158940262136430115),
    ] {
        for (k, one) in [(0.999, true), (1.001, false)] {
            let c = PatternCounts::new(vec![2; 3], w.iter().map(|x| (x.0, x.1 * border * k)).collect()).unwrap();
            let r = em(&c, &EmOptions { tol: 1e-10, start: Some(Model::start(&[2; 3]).unwrap()), fix_p, fix_u: fix_u.to_vec(), ..Default::default() }, &never).unwrap();
            assert!((r.model.p - p).abs() < 1e-8 && r.converged);
            assert_eq!(has(&r, Warning::DegenerateClass), one, "{border} {k}");
        }
    }
}

/// By hand: m = 1/2 + g/2, u = 1/2 - g/2, p = 1/2 in three fields give correlations g^2, so a gain of
/// 3 g^4/2 for each pair; the limit for one pair is 1e-12 (3 ln 2 + 1) = 3.08e-12.
#[test]
fn em_gain_below_rounding() {
    for (g, one) in [(1e-3, true), (1.4e-3, false)] {
        let t = binary(0.5, &[(0.5 + g / 2.0, 0.5 - g / 2.0); 3]);
        let c = pattern_space(&t, 8, &never).unwrap().iter().map(|x| (x.0, 0.5 * (x.1 + x.2))).collect();
        let r = em(&PatternCounts::new(vec![2; 3], c).unwrap(), &EmOptions { start: Some(t), max_iter: 0, ..Default::default() }, &never).unwrap();
        assert_eq!(has(&r, Warning::DegenerateClass), one, "{g}");
    }
}

/// Fields that do not tell the classes apart, or are never seen with the others. The gap 0.01759 is from fixtures.
#[test]
fn em_not_identifiable() {
    let expected = |t: &Model| PatternCounts::new(t.levels(), pattern_space(t, 99, &never).unwrap().iter().map(|x| (x.0, 1e6 * (t.p * x.1 + (1.0 - t.p) * x.2))).collect()).unwrap();
    for (gap, fix_p, not) in [(0.0, false, true), (0.0175, false, true), (0.0177, false, false), (0.0175, true, false), (0.009, true, false), (1e-4, true, true)] {
        let t = binary(0.1, &[(0.9, 0.1), (0.8, 0.3), (0.3 + gap, 0.3)]);
        let r = em(&expected(&t), &EmOptions { start: Some(t.clone()), fix_p, ..Default::default() }, &never).unwrap();
        assert_eq!(has(&r, Warning::NotIdentifiable(3)), not, "{gap} {fix_p}");
        assert!(!has(&r, Warning::DegenerateClass));
    }
    // the same from the usual start
    let t = binary(0.1, &[(0.9, 0.1), (0.8, 0.3), (0.3, 0.3)]);
    assert!(has(&em(&expected(&t), &Default::default(), &never).unwrap(), Warning::NotIdentifiable(3)));
    // (0.2, 0.9 against 0.1, 0.8 against 0.3) and apart from them 0.85 against 0.05
    let c = PatternCounts::new(vec![2; 3], vec![(4, 508000.0), (5, 92000.0), (7, 232000.0), (8, 168000.0), (9, 790000.0), (18, 210000.0)]).unwrap();
    let r = em(&c, &Default::default(), &never).unwrap();
    assert!(r.converged);
    assert_eq!(r.warnings, [Warning::NotIdentifiable(3)]);
    let start = binary(0.1, &[(0.9, 0.1), (0.9, 0.3), (0.9, 0.05)]);
    let r = em(&c, &EmOptions { start: Some(start), fix_u: vec![true; 3], tol: 1e-12, ..Default::default() }, &never).unwrap();
    assert_eq!(r.warnings, []);
    assert!((r.model.p - 0.2).abs() < 1e-9 && (r.model.fields[2].m[1] - 0.85).abs() < 1e-9);
}

/// A model rounded for storage: its sums are 1 only to 1e-10.
#[test]
fn em_goes_on_from_a_rounded_model() {
    let third = FieldModel { m: vec![0.3333333333, 0.3333333333, 0.3333333333], u: vec![0.6666666667, 0.1666666667, 0.1666666667] };
    let start = Model { p: 0.1, fields: vec![third; 4] };
    start.check().unwrap();
    let c = pattern_space(&start, 81, &never).unwrap().iter().map(|x| (x.0, 1e6 * (0.1 * x.1 + 0.9 * x.2))).collect();
    let r = em(&PatternCounts::new(vec![3; 4], c).unwrap(), &EmOptions { start: Some(start), ..Default::default() }, &never).unwrap();
    assert!(r.converged && r.iterations == 1);
    assert!((r.model.fields[3].m[2] - 1.0 / 3.0).abs() < 1e-9 && (r.model.fields[0].u[0] - 2.0 / 3.0).abs() < 1e-9);
}

/// A common factor of the counts changes the likelihood by this factor and no parameter.
#[test]
fn em_scaled_counts() {
    let run = |f: f64| em(&PatternCounts::new(vec![2, 3, 2], small_counts().items().iter().map(|x| (x.0, x.1 * f)).collect()).unwrap(), &EmOptions { max_iter: 3, ..Default::default() }, &never);
    for f in [f64::from_bits(16), 1e-200, 1e3, 1e300] {
        let r = run(f).unwrap();
        close(r.model.p, 0.11865749841331418316);
        assert!((r.log_likelihood / f / -861.69754362453272009 - 1.0).abs() < 1e-3);
    }
    assert_eq!(run(2.1e305), Err(Error::Range("the likelihood passes the f64 range")));
    // no pattern is impossible here, but 1e-300 against 1e300 is below the f64 range
    let far = |small| em(&PatternCounts::new(vec![2; 3], vec![(13, 1e300), (26, small)]).unwrap(), &EmOptions::default(), &never).map(|r| r.converged);
    assert_eq!((far(1e-300), far(1.0)), (Err(Error::Range("counts too far apart")), Ok(true)));
    // N is in the penalty of DegenerateClass, so the warning may change
    let c = [(13, 40.0), (22, 22.0), (16, 21.0), (14, 20.0), (17, 14.0), (23, 13.0), (25, 13.0), (26, 14.0)];
    let run = |f: f64| em(&PatternCounts::new(vec![2; 3], c.iter().map(|x| (x.0, x.1 * f)).collect()).unwrap(), &EmOptions::default(), &never).unwrap();
    let (a, b) = (run(1.0), run(100.0));
    assert_eq!((a.warnings, b.warnings), (vec![Warning::DegenerateClass], vec![]));
    assert!((a.model.p - b.model.p).abs() < 1e-9 && (a.model.p - 0.1547).abs() < 5e-5);
}

#[test]
fn limits_of_fields_and_levels() {
    let e = |l: &[usize]| PatternCounts::encode(l, &vec![None; l.len()]);
    assert_eq!(PatternCounts::encode(&[usize::MAX, 2], &[Some(5), Some(1)]), Err(Error::TooLarge("levels")));
    // 201^8 < 2^63 < 201^8 * 4, and 3^39 < 2^63 < 3^40
    assert_eq!((e(&[200; 8]), e(&[2; 39])), (Ok(0), Ok(0)));
    assert_eq!(PatternCounts::encode(&[200; 8], &[Some(199); 8]), Ok(201u64.pow(8) - 1));
    let flat = |l: &[usize]| Model { p: 0.1, fields: l.iter().map(|n| FieldModel { m: vec![1.0 / *n as f64; *n], u: vec![1.0 / *n as f64; *n] }).collect() }.check().is_ok();
    for (l, good) in [(vec![200; 8], true), (vec![2; 39], true), (vec![255; 7], true), (vec![], false), (vec![1], false), (vec![0], false), (vec![256], false), (vec![2; 40], false), ([vec![200; 8], vec![3]].concat(), false), (vec![200; 9], false)] {
        assert_eq!([e(&l).is_ok(), PatternCounts::decode(&l, 0).is_ok(), PatternCounts::new(l.clone(), vec![]).is_ok(), Model::start(&l).is_ok(), flat(&l)], [good; 5], "{l:?}");
    }
    assert!(PatternCounts::decode(&[2], 3).is_err());
}

/// By hand: these duals are the only ones.
#[test]
fn duals() {
    let a = one_to_one(&sp(&[(0, 5, 3.0), (1, 5, 3.0), (2, 6, 2.0), (2, 7, 2.0)]), 0.0, &never).unwrap();
    assert_eq!((a.scale, a.total, a.integer_total), (48, 5.0, 5 << 48));
    assert_eq!(a.left_duals, [(0, 0), (1, 0), (2, 2 << 48)]);
    assert_eq!(a.right_duals, [(5, 3 << 48), (6, 0), (7, 0)]);
    // 2 * 8e307 fits, 2 * 1e308 does not
    assert_eq!(one_to_one(&sp(&[(0, 0, 8e307), (1, 1, 8e307)]), 0.0, &never).unwrap().total, 1.6e308);
    for w in [1e308, 1.7e308] {
        assert_eq!(one_to_one(&sp(&[(0, 0, w), (1, 1, w)]), 0.0, &never), Err(Error::Range("the total weight passes the f64 range")));
    }
}

/// The slack of SPEC.md 3 and 5: 1e-12.
#[test]
fn slack() {
    let t = table(vec![text(&["abc", "abd"])]);
    let level = |x: f64| Comparer::new(&t, None, &[field(0, Comparator::Levenshtein { thresholds: vec![x] })], &never).unwrap().compare(0, 1).unwrap()[0];
    assert_eq!((level(2.0 / 3.0 + 9e-13), level(2.0 / 3.0 + 1.1e-12)), (Some(1), Some(0)));
    let link = |mu| decision_rule(&[0.5, 0.5], &[0.25, 0.75], mu, 0.0, false, &never).unwrap().actions[0][0];
    assert_eq!((link(0.25 * (1.0 - 9e-13)), link(0.25 * (1.0 - 1.1e-12))), (1.0, 0.0));
}

#[test]
fn numbers_of_levels() {
    let c = |c: Comparator| c.levels();
    assert_eq!([c(Comparator::Exact), c(jw(&[0.5])), c(Comparator::Levenshtein { thresholds: vec![0.1, 0.2] }), c(Comparator::Numeric { tolerances: vec![2.0, 1.0, 0.0] })], [2, 2, 3, 4]);
    assert_eq!([c(Comparator::Date { day_tolerances: vec![], swapped: false }), c(Comparator::Date { day_tolerances: vec![9, 3], swapped: true })], [2, 5]);
}

#[test]
fn messages() {
    for (e, s) in [
        (Error::Shape("a"), "shape: a"), (Error::Range("a"), "out of range: a"), (Error::TooLarge("a"), "too large: a"),
        (Error::TooManyPairs(7), "too many pairs: at least 7"), (Error::DuplicatePair(1, 2), "pair (1, 2) given twice"),
        (Error::ImpossiblePattern(3), "pattern 3 has probability 0 in both classes"), (Error::Numerical("a"), "numerical check failed: a"),
        (Error::Memory, "out of memory"), (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}
