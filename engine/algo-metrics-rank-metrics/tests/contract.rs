//! Errors, cancelling, invariance, exactness at the limits. The values are in values.rs.
use rank_metrics::*;

fn never() -> bool {
    false
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// Every number of a ranking, as bits.
fn everything(y: &[bool], s: &[f64], w: Option<&[f64]>) -> Vec<u64> {
    let r = Ranking::new(y, s, w, &mut never).unwrap();
    let mut out = [r.thresholds(), r.tp(), r.fp()].concat();
    for drop in [false, true] {
        let mut c = vec![r.roc(drop, &mut never).unwrap(), r.precision_recall(drop, &mut never).unwrap()];
        c.extend(r.det(drop, &mut never));
        c.iter().for_each(|c| out.extend([&c.x[..], &c.y, &c.thresholds].concat()));
    }
    out.push(r.auc(&mut never).unwrap().value);
    out.push(r.average_precision(&mut never).unwrap().value);
    let p = r.partial_auc(0.3, &mut never).unwrap();
    out.extend([p.area, p.standardized]);
    out.iter().map(|v| v.to_bits()).collect()
}

fn auc(y: &[bool], s: &[f64], w: Option<&[f64]>) -> f64 {
    Ranking::new(y, s, w, &mut never).unwrap().auc(&mut never).unwrap().value
}

#[test]
fn errors() {
    let nan = f64::NAN;
    let (t, s) = ([true, false], [1.0, 2.0]);
    let rank = |y: &[bool], s: &[f64], w: Option<&[f64]>| Ranking::new(y, s, w, &mut never).err();
    assert_eq!(rank(&t, &[nan], None), Some(Error::Length));
    assert_eq!(rank(&t, &s, Some(&[1.0])), Some(Error::Length));
    assert_eq!(rank(&t, &[1.0, nan], None), Some(Error::Nan(1)));
    assert_eq!(rank(&[], &[], None), Some(Error::Empty));
    assert_eq!(rank(&t, &s, Some(&[0.0, 0.0])), Some(Error::Empty));
    let (lo, hi) = (2f64.powi(-200), 2f64.powi(200));
    assert_eq!(rank(&t, &s, Some(&[lo, hi])), None);
    for w in [-1.0, nan, f64::INFINITY, lo * 0.999, hi * 1.001] {
        assert_eq!(rank(&t, &s, Some(&[1.0, w])), Some(Error::Weight(1)));
        let g = |g: &[f64]| dcg(g, &s, 2, None, Ties::Average, None, &mut never).err();
        assert_eq!(g(&[1.0, w]), Some(Error::Relevance(1)));
    }
    let r = Ranking::new(&t, &s, None, &mut never).unwrap();
    for f in [0.0, -1.0, nan, 1.0 + f64::EPSILON, lo * 0.999] {
        assert_eq!(r.partial_auc(f, &mut never), Err(Error::MaxFpr));
    }
    assert!(r.partial_auc(lo, &mut never).is_ok() && r.partial_auc(1.0, &mut never).is_ok());
    let one = Ranking::new(&[true, true], &s, None, &mut never).unwrap();
    assert_eq!(one.det(false, &mut never), Err(Error::OneClass));
    // shapes that can't be, without any allocation
    let how = Average::Macro;
    assert_eq!(average(&t, &s, 0, None, Measure::RocAuc, how, &mut never), Err(Error::Length));
    assert_eq!(average(&t, &s, 3, None, Measure::RocAuc, how, &mut never), Err(Error::Length));
    assert_eq!(multiclass_auc(&[0; 4], &[], usize::MAX / 2, None, Scheme::Ovo, &mut never), Err(Error::Length));
    assert_eq!(multiclass_auc(&[0], &[1.0], 1, None, Scheme::Ovo, &mut never), Err(Error::Classes));
    assert_eq!(log_loss(&[0], &[1.0], 1, None, Precision::Double, &mut never), Err(Error::Classes));
    assert_eq!(brier(&[2], &[1.0, 0.0], 2, None, Halve::No, &mut never), Err(Error::Class(0)));
    assert_eq!(binary_brier(&t, &[0.5, 1.0 + f64::EPSILON], None, &mut never), Err(Error::Probability(1)));
    assert_eq!(top_k(&[0], &s, 2, 0, Ties::First, None, &mut never), Err(Error::K));
    // the number of classes in pairs has no limit of its own: what ends it is the callback, or the memory
    let k = (1 << 14) + 1;
    let row = vec![0.0; k];
    assert_eq!(multiclass_auc(&[0], &row, k, None, Scheme::Ovo, &mut || true).err(), Some(Error::Cancelled));
    assert!(multiclass_auc(&[0], &row, k, None, Scheme::Ovr(Average::Micro), &mut never).is_ok());
}

/// The index in an error is that of the first bad entry, also behind the first 2^16 entries, which are looked at in blocks.
#[test]
fn error_positions() {
    let n = 200_000usize;
    let (y, c, one) = (vec![false; n], vec![0usize; n], vec![1.0; n]);
    for at in [0, 65_535, 65_536, 150_000, n - 1] {
        let put = |v: f64| {
            let mut x = one.clone();
            x[at] = v;
            x[n - 1] = v;
            x
        };
        let (nan, two) = (put(f64::NAN), put(2.0));
        let mut far = c[..n / 2].to_vec();
        far[at / 2] = 2;
        let f = &mut never;
        assert_eq!(Ranking::new(&y, &nan, None, f).err(), Some(Error::Nan(at)));
        assert_eq!(Ranking::new(&y, &one, Some(&nan), f).err(), Some(Error::Weight(at)));
        assert_eq!(dcg(&nan, &one, 4, None, Ties::First, None, f).err(), Some(Error::Relevance(at)));
        assert_eq!(binary_brier(&y, &two, None, f).err(), Some(Error::Probability(at)));
        assert_eq!(top_k(&far, &one, 2, 1, Ties::First, None, f).err(), Some(Error::Class(at / 2)));
    }
}

/// A row of weight 0 counts for nothing, but what stands in it is tested like the rest.
#[test]
fn rows_of_weight_0_are_checked() {
    let w = Some(&[1.0, 1.0, 0.0][..]);
    let (y, nan, big) = ([true, false, true], [1.0, 2.0, f64::NAN], [0.5, 0.5, 2.0]);
    assert_eq!(Ranking::new(&y, &nan, w, &mut never).err(), Some(Error::Nan(2)));
    assert_eq!(coverage(&y, &nan, 1, w, &mut never), Err(Error::Nan(2)));
    assert_eq!(binary_brier(&y, &big, w, &mut never), Err(Error::Probability(2)));
    assert_eq!(top_k(&[0, 1, 2], &[0.0; 6], 2, 1, Ties::First, w, &mut never), Err(Error::Class(2)));
}

/// Each error says what it is, with its position or limit.
#[test]
fn messages() {
    let all = [
        (Error::Length, "lengths"),
        (Error::TooMany, "4294967295 cells"),
        (Error::Nan(7), "score 7 is NaN"),
        (Error::Weight(7), "weight 7"),
        (Error::Relevance(7), "relevance 7"),
        (Error::Probability(7), "probability 7"),
        (Error::Class(7), "class of row 7"),
        (Error::Classes, "two classes"),
        (Error::MaxFpr, "false positive rate"),
        (Error::K, "k must"),
        (Error::Empty, "no point of positive weight"),
        (Error::OneClass, "one class"),
        (Error::Cancelled, "cancelled"),
        (Error::Memory, "out of memory"),
    ];
    for (e, part) in all {
        assert!(e.to_string().contains(part), "{e}");
    }
}

/// The same bits for any order of the points and any rising map of the scores; AUC(-s) = 1 - AUC(s); weights 1..3 are repeated points.
#[test]
fn invariance() {
    let mut r = Rng(1);
    for t in 0..400 {
        let n = 2 + r.below(60) as usize;
        let y: Vec<bool> = (0..n).map(|i| i == 0 || (i > 1 && r.below(3) == 0)).collect();
        let s: Vec<f64> = (0..n).map(|_| r.below(12) as f64 - 5.0).collect();
        let w: Vec<f64> = (0..n).map(|_| if t % 2 == 0 { 1.0 + r.below(3) as f64 } else { r.unit() + 1e-3 }).collect();
        let base = everything(&y, &s, Some(&w));
        let mut at: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            at.swap(i, r.below(i as u64 + 1) as usize);
        }
        fn pick<T: Copy>(v: &[T], at: &[usize]) -> Vec<T> {
            at.iter().map(|&i| v[i]).collect()
        }
        assert_eq!(base, everything(&pick(&y, &at), &pick(&s, &at), Some(&pick(&w, &at))));
        let a = auc(&y, &s, Some(&w));
        assert_eq!(a, auc(&y, &s.iter().map(|v| v.exp()).collect::<Vec<_>>(), Some(&w)));
        assert!((a + auc(&y, &s.iter().map(|v| -v).collect::<Vec<_>>(), Some(&w)) - 1.0).abs() < 4e-16);
        // points of weight 0 are absent
        let (mut y0, mut s0, mut w0) = (y.clone(), s.clone(), w.clone());
        for v in [100.0, 0.5] {
            y0.insert(1, v > 1.0);
            s0.insert(1, v);
            w0.insert(1, 0.0);
        }
        assert_eq!(base, everything(&y0, &s0, Some(&w0)));
        if t % 2 == 0 {
            let many: Vec<usize> = (0..n).flat_map(|i| std::iter::repeat_n(i, w[i] as usize)).collect();
            assert_eq!(base, everything(&pick(&y, &many), &pick(&s, &many), None));
        }
        // dropped points do not change the area
        let c = Ranking::new(&y, &s, Some(&w), &mut never).unwrap().roc(true, &mut never).unwrap();
        let area: f64 = (1..c.x.len()).map(|i| (c.x[i] - c.x[i - 1]) * (c.y[i] + c.y[i - 1]) / 2.0).sum();
        assert!((area - a).abs() < 1e-14);
    }
}

/// Long lists take the radix sort; the result is that of a sort by the standard library.
#[test]
fn long_lists() {
    let mut r = Rng(2);
    let n = 200_000;
    let y: Vec<bool> = (0..n).map(|_| r.below(3) == 0).collect();
    for kind in 0..4 {
        let s: Vec<f64> = (0..n)
            .map(|_| match kind {
                0 => r.unit() - 0.5,
                1 => r.below(3) as f64 - 1.0,
                2 => f64::from_bits(r.next()),
                _ => 1.0,
            })
            .map(|v| if v.is_nan() { 0.0 } else { v })
            .collect();
        let w: Vec<f64> = (0..n).map(|_| 1.0 + r.below(9) as f64).collect();
        for w in [None, Some(&w[..])] {
            let mut order: Vec<usize> = (0..n).collect();
            order.sort_by(|&a, &b| s[b].partial_cmp(&s[a]).unwrap());
            let (mut tp, mut fp, mut th) = (Vec::new(), Vec::new(), Vec::new());
            let (mut t, mut f) = (0.0, 0.0);
            for (p, &i) in order.iter().enumerate() {
                *(if y[i] { &mut t } else { &mut f }) += w.map_or(1.0, |w| w[i]);
                if p + 1 == n || s[order[p + 1]] != s[i] {
                    tp.push(t);
                    fp.push(f);
                    th.push(s[i]);
                }
            }
            let got = Ranking::new(&y, &s, w, &mut never).unwrap();
            assert!(got.thresholds() == th && got.tp() == tp && got.fp() == fp, "{kind}");
        }
        // weights that are not whole: the order of the input does not matter
        let real: Vec<f64> = w.iter().map(|w| w / 7.0).collect();
        let back = |v: &[f64]| v.iter().rev().copied().collect::<Vec<_>>();
        let z: Vec<bool> = y.iter().rev().copied().collect();
        assert_eq!(auc(&y, &s, Some(&real)).to_bits(), auc(&z, &back(&s), Some(&back(&real))).to_bits());
    }
}

/// Weights whose sum depends on the order of adding, even in double-double arithmetic: 64 times 2^-110 decide how 1 + 2^-53 is rounded, if they are added first.
#[test]
fn ties_are_summed_in_one_order() {
    // The tied group among 160000 other scores, shorter and longer than the 2^16 of the radix sort.
    for more in [0usize, 70_000] {
        let mut w = vec![1.0, 2f64.powi(-53)];
        w.extend([2f64.powi(-110); 64]);
        w.extend(vec![2f64.powi(-200); more]);
        let tied = w.len();
        w.extend(vec![1.0; 160_000]);
        let s: Vec<f64> = (0..w.len()).map(|i| if i < tied { 1e9 } else { i as f64 }).collect();
        let y: Vec<bool> = (0..w.len()).map(|i| i < tied || i % 2 == 0).collect();
        let r = Ranking::new(&y, &s, Some(&w), &mut never).unwrap();
        assert_eq!(r.tp()[0], 1.0 + f64::EPSILON, "{more}");
        let back: Vec<f64> = w.iter().rev().copied().collect();
        let (sb, yb): (Vec<f64>, Vec<bool>) = (s.iter().rev().copied().collect(), y.iter().rev().copied().collect());
        assert_eq!(everything(&y, &s, Some(&w)), everything(&yb, &sb, Some(&back)), "{more}");
    }
}

/// Whole weights up to a sum of 2^53 are exact.
#[test]
fn large_whole_weights() {
    let h = 2f64.powi(52);
    let (y, s) = ([true, false, true, false], [2.0, 2.0, 1.0, 0.0]);
    let w = [h - 1.0, h - 3.0, 1.0, 3.0];
    let (p, n) = (1u128 << 52, 1u128 << 52);
    // twice the area: the tie, then the step of the negatives of the last score
    let twice = (n - 3) * (p - 1) + 3 * 2 * p;
    let want = 0.5 + (twice as i128 - (n * p) as i128) as f64 / (2 * n * p) as f64;
    assert_eq!(auc(&y, &s, Some(&w)), want);
}

/// Cancelling at a poll ends the run there; the least number of polls is what the passes over 160000 cells need.
#[test]
fn cancelling() {
    let mut r = Rng(3);
    let n = 160_000usize;
    let y: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
    let s: Vec<f64> = (0..n).map(|_| r.unit()).collect();
    let w: Vec<f64> = (0..n).map(|_| r.unit() + 0.1).collect();
    let same = vec![0.5; n];
    let c = |k: usize| (0..n / k).map(|i| i % k).collect::<Vec<_>>();
    let ranking = Ranking::new(&y, &s, Some(&w), &mut never).unwrap();
    type Job<'a> = (&'a str, usize, Box<dyn Fn(&mut dyn FnMut() -> bool) -> Result<(), Error> + 'a>);
    let avg = |how, cols, f: &mut dyn FnMut() -> bool| average(&y, &s, cols, None, Measure::AveragePrecision, how, f).map(drop);
    let jobs: Vec<Job> = vec![
        ("ranking", 30, Box::new(|f| Ranking::new(&y, &s, None, f).map(drop))),
        ("weights", 34, Box::new(|f| Ranking::new(&y, &s, Some(&w), f).map(drop))),
        ("ties", 33, Box::new(|f| Ranking::new(&y, &same, Some(&w), f).map(drop))),
        ("roc", 2, Box::new(|f| ranking.roc(true, f).map(drop))),
        ("pr", 2, Box::new(|f| ranking.precision_recall(true, f).map(drop))),
        ("det", 2, Box::new(|f| ranking.det(true, f).map(drop))),
        ("auc", 2, Box::new(|f| ranking.auc(f).map(drop))),
        ("partial auc", 2, Box::new(|f| ranking.partial_auc(0.9, f).map(drop))),
        ("average precision", 2, Box::new(|f| ranking.average_precision(f).map(drop))),
        ("macro", 16, Box::new(|f| avg(Average::Macro, 4, f))),
        ("micro", 32, Box::new(|f| avg(Average::Micro, 4, f))),
        ("samples", 16, Box::new(|f| avg(Average::Samples, 4, f))),
        ("ovo", 24, Box::new(|f| multiclass_auc(&c(4), &s, 4, None, Scheme::Ovo, f).map(drop))),
        ("log loss", 5, Box::new(|f| log_loss(&c(4), &s, 4, None, Precision::Double, f).map(drop))),
        ("binary log loss", 4, Box::new(|f| binary_log_loss(&y, &s, None, Precision::Double, f).map(drop))),
        ("binary brier", 4, Box::new(|f| binary_brier(&y, &s, None, f).map(drop))),
        ("brier", 5, Box::new(|f| brier(&c(4), &s, 4, None, Halve::No, f).map(drop))),
        ("rows off", 4, Box::new(|f| rows_off(&s, 4, None, Precision::Double, f).map(drop))),
        ("dcg", 11, Box::new(|f| dcg(&w, &s, 4, None, Ties::Average, None, f).map(drop))),
        ("ndcg, one row", 56, Box::new(|f| ndcg(&w, &s, n, None, Ties::Average, None, f).map(drop))),
        ("top k", 4, Box::new(|f| top_k(&c(4), &s, 4, 2, Ties::Last, None, f).map(drop))),
        ("coverage", 4, Box::new(|f| coverage(&y, &s, 4, None, f).map(drop))),
        ("ranking loss", 9, Box::new(|f| ranking_loss(&y, &s, 4, None, f).map(drop))),
        ("ranking average precision", 9, Box::new(|f| ranking_average_precision(&y, &s, 4, None, f).map(drop))),
    ];
    for (name, least, job) in jobs {
        let run = |stop: usize| {
            let mut calls = 0;
            let r = job(&mut || {
                calls += 1;
                calls >= stop
            });
            (r, calls)
        };
        let (r, total) = run(usize::MAX);
        r.unwrap();
        assert!(total >= least, "{name}: {total} polls");
        for stop in [1, (total + 2) / 3, (2 * total + 2) / 3, total] {
            assert_eq!(run(stop), (Err(Error::Cancelled), stop), "{name}");
        }
    }
}

/// Any bits as scores, weights, relevances and probabilities: a result in its range, or an error.
#[test]
fn no_panic_on_any_input() {
    let special = [0.0, -0.0, 1.0, f64::INFINITY, f64::NEG_INFINITY, f64::MAX, f64::from_bits(1), 2f64.powi(200), 2f64.powi(-200), 0.5];
    let mut r = Rng(4);
    for t in 0..25_000 {
        let (rows, cols) = (1 + r.below(5) as usize, 1 + r.below(5) as usize);
        let n = rows * cols;
        let mut num = |any: u64| if r.below(any) == 0 { f64::from_bits(r.next()) } else { special[r.below(10) as usize] };
        let s: Vec<f64> = (0..n).map(|_| num(40)).collect();
        let g: Vec<f64> = (0..n).map(|_| num(40)).map(|v| if t % 2 == 0 { v.abs().min(2f64.powi(200)) } else { v }).collect();
        let p: Vec<f64> = g.iter().map(|v| if v.is_nan() { *v } else { v.min(1.0) }).collect();
        let w: Vec<f64> = (0..rows).map(|_| num(40)).map(|v| if t % 3 == 0 { v } else { v.abs().min(2f64.powi(200)) }).collect();
        let y: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
        let c: Vec<usize> = (0..rows).map(|_| r.below(cols as u64) as usize).collect();
        let w = (t % 5 != 0).then_some(&w[..]);
        let unit = |v: f64| assert!(v.is_nan() || (0.0..=1.0).contains(&v), "{v}");
        for how in [Average::Macro, Average::Weighted, Average::Micro, Average::Samples] {
            for m in [Measure::RocAuc, Measure::PartialAuc(0.25), Measure::AveragePrecision] {
                average(&y, &s, cols, w, m, how, &mut never).into_iter().for_each(|a| unit(a.mean));
            }
        }
        for scheme in [Scheme::Ovo, Scheme::OvoPrevalence, Scheme::Ovr(Average::Macro)] {
            multiclass_auc(&c, &s, cols, w, scheme, &mut never).into_iter().for_each(|a| unit(a.mean));
        }
        for ties in [Ties::Average, Ties::First, Ties::Last] {
            ndcg(&g, &s, cols, Some(2), ties, w, &mut never).into_iter().for_each(|a| unit(a.mean));
            top_k(&c, &s, cols, 2, ties, w, &mut never).into_iter().for_each(|a| unit(a.mean));
        }
        ranking_loss(&y, &s, cols, w, &mut never).into_iter().for_each(|a| unit(a.mean));
        ranking_average_precision(&y, &s, cols, w, &mut never).into_iter().for_each(|a| unit(a.mean));
        coverage(&y, &s, cols, w, &mut never).into_iter().for_each(|a| assert!(a.mean <= cols as f64));
        log_loss(&c, &p, cols, w, Precision::Single, &mut never).into_iter().for_each(|a| assert!(a.mean >= 0.0 && a.mean < 16.0));
        brier(&c, &p, cols, w, Halve::No, &mut never).into_iter().for_each(|a| assert!(a.mean >= 0.0 && a.mean <= cols as f64));
    }
}

/// Fewer than two classes, beside two.
#[test]
fn top_k_needs_two_classes() {
    for (y, s, k) in [(&[0, 0][..], &[1.0, 2.0][..], 1), (&[], &[], 0)] {
        let e = top_k(y, s, k, 1, Ties::First, None, &mut never).unwrap_err();
        assert_eq!(e, Error::Classes);
        assert!(e.to_string().contains("two classes"), "{e}");
    }
    let r = top_k(&[0, 0], &[2.0, 1.0, 1.0, 2.0], 2, 1, Ties::First, None, &mut never).unwrap();
    assert_eq!((r.rows, r.mean), (vec![1.0, 0.0], 0.5));
}

/// One-vs-one with a class whose rows all have weight 0: as if those rows were not there, so the pairs of that class are undefined. By hand, for classes 0
/// and 1 (rows 0 and 2, weights 1 and 3, against rows 1 and 3, weights 2 and 2): column 0 has 14 of 16 pairs right, column 1 has 8 and a tie of 2, so 9 of 16.
#[test]
fn one_vs_one_with_a_class_of_weight_0() {
    let y = [0, 1, 0, 1, 2, 2];
    let s = [0.5, 0.2, 0.3, 0.6, 0.7, 0.1, 0.9, 0.4, 0.8, 0.1, 0.2, 0.7, 0.3, 0.5, 0.9, 0.8, 0.6, 0.2];
    let w = [1.0, 2.0, 3.0, 2.0, 0.0, 0.0];
    for (scheme, weights) in [(Scheme::Ovo, [1.0, 1.0, 1.0]), (Scheme::OvoPrevalence, [1.0, 0.5, 0.5])] {
        let all = multiclass_auc(&y, &s, 3, Some(&w), scheme, &mut never).unwrap();
        let without = multiclass_auc(&y[..4], &s[..12], 3, Some(&w[..4]), scheme, &mut never).unwrap();
        for got in [all, without] {
            assert_eq!(got.parts[0], 23.0 / 32.0, "{scheme:?}");
            assert!(got.parts[1].is_nan() && got.parts[2].is_nan() && got.mean.is_nan(), "{scheme:?} {got:?}");
            assert_eq!((&got.weights[..], got.flagged), (&weights[..], 2), "{scheme:?}");
        }
        // any weight brings the class back
        let some = multiclass_auc(&y, &s, 3, Some(&[1.0, 2.0, 3.0, 2.0, 0.0, 1.0]), scheme, &mut never).unwrap();
        assert!(some.flagged == 0 && some.parts[0] == 23.0 / 32.0 && some.mean.is_finite(), "{scheme:?} {some:?}");
    }
}
