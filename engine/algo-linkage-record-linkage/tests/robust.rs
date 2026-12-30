//! Limits, errors, cancelling, and random and extreme input.
use record_linkage::*;
use std::cell::Cell;
use std::hash::{DefaultHasher, Hash, Hasher};

/// Hashes of 1, 2, 3, ... from the standard library.
struct Rng(u64);
impl Rng {
    fn below(&mut self, n: u64) -> u64 {
        self.0 += 1;
        let mut h = DefaultHasher::new();
        self.0.hash(&mut h);
        h.finish() % n
    }
}
fn text(v: Vec<String>) -> Table {
    Table::new(vec![Column::Text(v.into_iter().map(Some).collect())]).unwrap()
}
fn stop() -> bool {
    true
}

#[test]
fn bad_input_is_an_error() {
    assert!(Table::new(vec![Column::Number(vec![]), Column::Number(vec![None])]).is_err());
    assert_eq!(Table::new(vec![]).unwrap().rows(), 0);
    let t = Table::new(vec![Column::Number(vec![Some(1.0); 3]), Column::Text(vec![Some("a".into()); 3])]).unwrap();
    let block = |p| Blocker::new(&t, None, &[p], &never).err().is_some();
    assert!(block(Pass::Exact(vec![])) && block(Pass::Exact(vec![Key::Column(2)])));
    assert!(block(Pass::Exact(vec![Key::Soundex(0)])) && block(Pass::Exact(vec![Key::Prefix(1, 0)])));
    assert!(block(Pass::Sorted { keys: vec![Key::Column(1)], window: 1 }) && block(Pass::Tokens { column: 0, max_block: 5 }));
    assert_eq!(Blocker::new(&t, None, &[], &never).unwrap().pairs(9, &never), Ok(vec![]));
    let wide = Pass::Sorted { keys: vec![Key::Column(1)], window: usize::MAX };
    assert_eq!(Blocker::new(&t, None, &[wide], &never).unwrap().count(&never), Ok(3));
    let cmp = |k, comparator| Comparer::new(&t, None, &[FieldSpec { left: k, right: k, comparator }], &never).err().is_some();
    let jw = |w, n, t: &[f64]| Comparator::JaroWinkler { prefix_weight: w, max_prefix: n, thresholds: t.to_vec() };
    assert!(!cmp(1, jw(0.25, 4, &[0.5])));
    assert!(cmp(1, jw(0.26, 4, &[0.5])) && cmp(1, jw(0.1, 5, &[0.5])) && cmp(1, jw(f64::NAN, 4, &[0.5])));
    assert!(cmp(1, jw(0.1, 4, &[])) && cmp(1, jw(0.1, 4, &[0.5, 0.5])) && cmp(1, jw(0.1, 4, &[0.0])) && cmp(1, jw(0.1, 4, &[f64::NAN])));
    assert!(cmp(0, jw(0.1, 4, &[0.5])) && cmp(0, Comparator::Numeric { tolerances: vec![1.0, 2.0] }));
    assert!(cmp(0, Comparator::Numeric { tolerances: vec![-1.0] }) && cmp(0, Comparator::Numeric { tolerances: vec![f64::INFINITY] }));
    let e = |v: &[f64]| decision_rule(v, v, 0.1, 0.1, true, &never).is_err();
    assert!(e(&[]) && e(&[0.0]) && e(&[f64::NAN, 1.0]) && e(&[-1.0, 2.0]) && e(&[f64::INFINITY]));
    assert!(decision_rule(&[1.0], &[1.0], 1.1, 0.0, true, &never).is_err());
    let counts = |l: Vec<usize>, c| PatternCounts::new(l, c).is_err();
    assert!(counts(vec![], vec![]) && counts(vec![1], vec![]) && counts(vec![2], vec![(3, 1.0)]) && counts(vec![2], vec![(1, -1.0)]));
    assert!(counts(vec![2], vec![(1, 1.0), (1, 1.0)]) && counts(vec![200; 9], vec![]) && counts(vec![2], vec![(1, 1e308), (2, 1e308)]));
    let none = PatternCounts::new(vec![2], vec![(1, 0.0)]).unwrap();
    assert!(em(&none, &EmOptions::default(), &never).is_err());
    let one = PatternCounts::new(vec![2], vec![(1, 1.0)]).unwrap();
    let opt = |o: EmOptions| em(&one, &o, &never);
    assert!(opt(EmOptions { tol: f64::NAN, ..Default::default() }).is_err() && opt(EmOptions { fix_p: true, ..Default::default() }).is_err());
    let dead = Model { p: 0.5, fields: vec![FieldModel { m: vec![0.0, 1.0], u: vec![0.0, 1.0] }] };
    assert_eq!(opt(EmOptions { start: Some(dead), ..Default::default() }), Err(Error::ImpossiblePattern(1)));
    let q = |w| ScoredPair { i: 0, j: 1, weight: w };
    assert!(one_to_one(&[q(f64::INFINITY)], 0.0, &never).is_err() && one_to_one(&[q(f64::NAN)], 0.0, &never).is_err());
    assert_eq!(one_to_one(&[q(1.0), q(2.0)], 0.0, &never), Err(Error::DuplicatePair(0, 1)));
    assert!(clusters(1, None, &[q(1.0)], 0.0, &never).is_err() && greedy(&[ScoredPair { i: 1, j: 1, weight: 1.0 }], 0.0, true, &never).is_err());
}

#[test]
fn every_long_call_can_be_cancelled() {
    let t = text((0..3000).map(|i| format!("n{}", i % 7)).collect());
    let full = Blocker::new(&t, None, &[Pass::Full], &never).unwrap();
    let c = Comparer::new(&t, None, &[FieldSpec { left: 0, right: 0, comparator: Comparator::Exact }], &never).unwrap();
    let m = Model::start(&[2]).unwrap();
    assert_eq!(Blocker::new(&t, None, &[Pass::Exact(vec![Key::Column(0)])], &stop).err(), Some(Error::Cancelled));
    assert_eq!(full.pairs(usize::MAX, &stop), Err(Error::Cancelled));
    assert_eq!(c.count_patterns(&full, &stop), Err(Error::Cancelled));
    assert_eq!(c.score(&full, &m, &[], 0.0, 9, &stop), Err(Error::Cancelled));
    assert_eq!(random_levels(&t.columns()[0], None, &Comparator::Exact, 99, &stop), Err(Error::Cancelled));
    assert_eq!(em(&PatternCounts::new(vec![2], vec![(1, 1.0)]).unwrap(), &EmOptions::default(), &stop), Err(Error::Cancelled));
    let dense: Vec<ScoredPair> = (0..100).flat_map(|i| (0..100).map(move |j| ScoredPair { i, j, weight: 1.0 + (i * j) as f64 })).collect();
    assert_eq!(one_to_one(&dense, 0.0, &stop), Err(Error::Cancelled));
    // and in the middle
    let n = Cell::new(0);
    let later = || { n.set(n.get() + 1); n.get() > 2000 };
    assert_eq!(c.count_patterns(&full, &later), Err(Error::Cancelled));
}

#[test]
fn sizes_are_checked_before_memory() {
    // 5 10^9 pairs
    let t = text(vec!["x".into(); 100_000]);
    for p in [Pass::Full, Pass::Exact(vec![Key::Column(0)])] {
        let b = Blocker::new(&t, None, &[p], &never).unwrap();
        assert_eq!(b.pairs(1_000_000, &never), Err(Error::TooManyPairs(4_999_950_000)));
    }
}

/// No limit on the length of a text: 30 000 characters, and Stop in the middle of one comparison.
#[test]
fn long_texts() {
    let (long, wide) = ("a".repeat(30_000), "é".repeat(30_000));
    assert_eq!((levenshtein(&long, "a"), levenshtein(&wide, "é")), (Ok(29_999), Ok(29_999)));
    assert_eq!(jaro(&long, &long[1..]), Ok((29_999.0 / 30_000.0 + 1.0 + 1.0) / 3.0));
    let other = "ab".repeat(15_000);
    for m in [Measure::Jaro, Measure::JaroWinkler { prefix_weight: 0.1, max_prefix: 4 }, Measure::Levenshtein, Measure::LevenshteinSimilarity] {
        let n = Cell::new(0);
        let later = || { n.set(n.get() + 1); n.get() > 20 };
        assert_eq!(TextComparer::new(m).unwrap().compare(&long, &other, &later), Err(Error::Cancelled), "{m:?}");
    }
    let mut c = TextComparer::new(Measure::Levenshtein).unwrap();
    assert_eq!((c.compare("garden", "warning", &never), c.compare("", "ab", &never)), (Ok(4.0), Ok(2.0)));
    let t = text(vec![long, other]);
    let f = |comparator| [FieldSpec { left: 0, right: 0, comparator }];
    let c = Comparer::new(&t, None, &f(Comparator::Levenshtein { thresholds: vec![0.5, 0.6] }), &never).unwrap();
    assert_eq!(c.compare(0, 1), Ok(vec![Some(1)]));
}

/// The sort in parts: more than 2^14 items, many of them equal, and a stop within.
#[test]
fn long_lists_are_sorted() {
    let mut r = Rng(9 << 32);
    let mut truth: Vec<(u32, u32)> = (0..300u32).flat_map(|i| (0..300u32).map(move |j| (i, j))).collect();
    for k in (1..truth.len()).rev() {
        truth.swap(k, r.below(k as u64 + 1) as usize);
    }
    let p: Vec<ScoredPair> = truth.iter().map(|&(i, j)| ScoredPair { i, j, weight: ((i * j) % 7) as f64 }).collect();
    let all = sweep(&p, &truth, &never).unwrap();
    assert_eq!(all.iter().map(|e| e.threshold).collect::<Vec<_>>(), [6.0, 5.0, 4.0, 3.0, 2.0, 1.0, 0.0]);
    assert_eq!((all[6].true_positives, all[0].true_positives), (90_000, p.iter().filter(|p| p.weight == 6.0).count() as u64));
    let g = greedy(&p, 1.0, false, &never).unwrap();
    let mut slow = p.clone();
    slow.sort_by(|a, b| b.weight.total_cmp(&a.weight).then((a.i, a.j).cmp(&(b.i, b.j))));
    let (mut a, mut b, mut want) = (vec![false; 300], vec![false; 300], vec![]);
    for q in slow.iter().filter(|q| q.weight >= 1.0) {
        if !a[q.i as usize] && !b[q.j as usize] {
            (a[q.i as usize], b[q.j as usize]) = (true, true);
            want.push(*q);
        }
    }
    want.sort_by_key(|q| (q.i, q.j));
    assert_eq!(g, want);
    // each of them stops at any of its first questions
    let mass: Vec<f64> = p.iter().map(|p| 1.0 + p.weight).collect();
    let model = Model::start(&[50, 50, 50]).unwrap();
    let words = Column::Number((0..200_000).map(|x| Some(x as f64)).collect());
    type Call<'a> = (&'a str, &'a dyn Fn(Cancel) -> Result<(), Error>);
    let calls: [Call; 8] = [
        ("sweep", &|x| sweep(&p, &truth, x).map(|_| ())),
        ("evaluate", &|x| evaluate(&p, &truth, 1.0, x).map(|_| ())),
        ("greedy", &|x| greedy(&p, 1.0, false, x).map(|_| ())),
        ("clusters", &|x| clusters(300, Some(300), &p, 1.0, x).map(|_| ())),
        ("blocking_stats", &|x| blocking_stats(300, Some(300), &truth, Some(&truth), x).map(|_| ())),
        ("decision_rule", &|x| decision_rule(&mass, &mass, 0.1, 0.1, true, x).map(|_| ())),
        ("pattern_space", &|x| pattern_space(&model, usize::MAX, x).map(|_| ())),
        ("random_agreement", &|x| random_agreement(&words, None, x).map(|_| ())),
    ];
    for (name, call) in calls {
        let asked = Cell::new(0);
        assert_eq!(call(&|| { asked.set(asked.get() + 1); false }), Ok(()), "{name}");
        let all = asked.get();
        assert!(all > 0, "{name} never asks");
        for k in 1..=all {
            asked.set(0);
            assert_eq!(call(&|| { asked.set(asked.get() + 1); asked.get() >= k }), Err(Error::Cancelled), "{name} {k} of {all}");
        }
    }
}

/// Blocks in a list many times longer than the table.
#[test]
fn tokens_in_many_blocks() {
    let words: String = (0..60).map(|w| format!("w{w} ")).collect();
    let t = text((0..50).map(|i| if i % 10 == 9 { "other".into() } else { words.clone() }).collect());
    let b = Blocker::new(&t, None, &[Pass::Tokens { column: 0, max_block: usize::MAX }], &never).unwrap();
    let got = b.pairs(usize::MAX, &never).unwrap();
    let want: Vec<(u32, u32)> = (0..50).flat_map(|i| (i + 1..50).map(move |j| (i, j))).filter(|(i, j)| (i % 10 == 9) == (j % 10 == 9)).collect();
    assert_eq!(got, want);
}

/// Tokens repeated within a record, in any order, against a double loop.
#[test]
fn repeated_tokens() {
    let mut r = Rng(5 << 32);
    for t in 0..600 {
        let words: Vec<Vec<u64>> = (0..8).map(|_| (0..4).map(|_| r.below(9)).collect()).collect();
        let table = |w: &[Vec<u64>]| text(w.iter().map(|v| v.iter().map(|x| format!("w{x}")).collect::<Vec<_>>().join(" ")).collect());
        // the first five records against the last three, or all with each other
        let two = t % 2 == 1;
        let max_block = 2 + t / 2 % 4;
        let small = |x: &u64| words.iter().filter(|v| v.contains(x)).count() <= max_block;
        let mut want = Vec::new();
        for i in 0..if two { 5 } else { 8 } {
            for j in if two { 5 } else { i + 1 }..8 {
                if words[i].iter().any(|x| words[j].contains(x) && small(x)) {
                    want.push((i as u32, if two { j - 5 } else { j } as u32));
                }
            }
        }
        let (a, b) = (table(if two { &words[..5] } else { &words }), table(&words[5..]));
        let b = Blocker::new(&a, two.then_some(&b), &[Pass::Tokens { column: 0, max_block }], &never).unwrap();
        assert!(b.upper_bound() >= want.len() as u128);
        assert_eq!(b.pairs(99, &never), Ok(want), "{words:?} {max_block}");
    }
}

/// Badly scaled weights: the certificate is checked inside, brute force here.
#[test]
fn assignment_against_brute_force() {
    let mut r = Rng(7 << 32);
    for t in 0..400 {
        let n = 1 + r.below(5) as u32;
        let big = [1.0, 1e-300, 1e300, 1e-320][t % 4];
        let w: Vec<Vec<f64>> = (0..n).map(|_| (0..n).map(|_| big * (r.below(20) as f64 - 4.0) / 16.0).collect()).collect();
        let mut p = Vec::new();
        for i in 0..n {
            for j in 0..n {
                p.push(ScoredPair { i, j, weight: w[i as usize][j as usize] });
            }
        }
        fn best(w: &[Vec<f64>], i: usize, used: u32) -> f64 {
            let Some(row) = w.get(i) else { return 0.0 };
            let skip = best(w, i + 1, used);
            (0..w.len()).filter(|j| used >> j & 1 == 0).map(|j| row[j] + best(w, i + 1, used | 1 << j)).fold(skip, f64::max)
        }
        let a = one_to_one(&p, f64::NEG_INFINITY, &never).unwrap();
        let b = best(&w, 0, 0);
        assert!((a.total - b).abs() <= a.gap_bound + 1e-12 * b, "{} {b}", a.total);
    }
}

/// Any order of the input gives the same answer.
#[test]
fn order_does_not_matter() {
    let mut r = Rng(3 << 32);
    let mut p: Vec<ScoredPair> = (0..300).map(|k| ScoredPair { i: k / 20, j: k % 20, weight: r.below(6) as f64 }).collect();
    let (a, g, c) = (one_to_one(&p, 1.0, &never), greedy(&p, 1.0, false, &never), clusters(15, Some(20), &p, 5.0, &never));
    for k in (1..p.len()).rev() {
        p.swap(k, r.below(k as u64 + 1) as usize);
    }
    assert_eq!((a, g, c), (one_to_one(&p, 1.0, &never), greedy(&p, 1.0, false, &never), clusters(15, Some(20), &p, 5.0, &never)));
}

/// Extreme counts and separated classes: no panic, the likelihood never falls.
#[test]
fn em_on_random_counts() {
    let mut r = Rng(11 << 32);
    for t in 0..300 {
        let l: Vec<usize> = (0..1 + r.below(5)).map(|_| 2 + r.below(3) as usize).collect();
        let top: u64 = l.iter().map(|n| *n as u64 + 1).product();
        let mut c: Vec<(u64, f64)> = (0..1 + r.below(20)).map(|_| (r.below(top), 10f64.powi(r.below(if t % 2 == 0 { 3 } else { 250 }) as i32))).collect();
        c.sort_by_key(|x| x.0);
        c.dedup_by_key(|x| x.0);
        let x = em(&PatternCounts::new(l, c).unwrap(), &EmOptions { max_iter: 300, ..Default::default() }, &never).unwrap();
        assert!(x.log_likelihood.is_finite() && x.model.check().is_ok());
    }
}
