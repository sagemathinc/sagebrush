//! The pack's results are accepted, and every broken one is refused.
use roll_order as p;
use roll_order_check::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64* (Vigna 2016)
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.next() >> 20) % n as u64) as usize
    }
}

fn data(g: &mut Rng, n: usize) -> Vec<f64> {
    let kind = g.below(5);
    (0..n).map(|_| match kind {
        0 => f64::from_bits(g.next()),
        1 => g.below(4) as f64,
        2 => (g.next() >> 11) as f64 / 9007199254740992.0,
        3 => [0.0, -0.0, 5e-324, -5e-324, f64::MAX, f64::MIN, f64::INFINITY, f64::NEG_INFINITY, f64::NAN, 1.0][g.below(10)],
        _ => if g.below(3) == 0 { f64::NAN } else { g.below(1000) as f64 / 10.0 },
    }).collect()
}

fn run(x: &[f64], w: &p::Windows, what: What, o: &p::Options) -> Vec<f64> {
    let c = &mut || false;
    match what {
        What::Min => p::rolling_min(x, w, o, c),
        What::Max => p::rolling_max(x, w, o, c),
        What::Median => p::rolling_median(x, w, o, c),
        What::Quantile(q, r) => {
            let how = match r {
                Rule::Linear => p::Interpolation::Linear,
                Rule::Lower => p::Interpolation::Lower,
                Rule::Higher => p::Interpolation::Higher,
                Rule::Midpoint => p::Interpolation::Midpoint,
                Rule::Nearest => p::Interpolation::Nearest,
            };
            p::rolling_quantile(x, w, q, how, o, c)
        }
        What::Rank { tie, ascending, pct, row } => {
            let ties = match tie { Tie::Average => p::Ties::Average, Tie::Min => p::Ties::Min, Tie::Max => p::Ties::Max };
            let of = if row { p::RankOf::Row } else { p::RankOf::Last };
            p::rolling_rank(x, w, &p::RankOptions { ties, ascending, pct, of }, o, c)
        }
    }.unwrap()
}

#[test]
fn accepts_the_pack_and_refuses_changes() {
    let mut g = Rng(99);
    let (mut accepted, mut refused) = (0, 0);
    for round in 0..6000 {
        let n = 1 + g.below(40);
        let x = data(&mut g, n);
        let (center, ends) = (g.below(2) == 0, [(false, true), (true, false), (true, true), (false, false)][round % 4]);
        let closed = [p::Closed::Right, p::Closed::Left, p::Closed::Both, p::Closed::Neither][round % 4];
        let (w, rows): (p::Windows, Vec<(Vec<usize>, usize)>) = if g.below(2) == 0 {
            let (size, step) = (g.below(n + 4), 1 + g.below(3));
            (p::Windows::fixed(n, size, center, closed, step).unwrap(), (0..n).step_by(step).map(|i| (fixed(n, size, center, ends, i), i)).collect())
        } else {
            let mut t: Vec<i64> = (0..n).map(|_| g.below(2 * n) as i64).collect();
            t.sort();
            let width = 1 + g.below(12) as i64;
            (p::Windows::time(&t, width, center, closed, &mut || false).unwrap(), (0..n).map(|i| (time(&t, width, center, ends, i), i)).collect())
        };
        let q = [0.0, 0.1, 0.25, 0.5, 0.9, 1.0, 1e-310, (g.next() >> 11) as f64 / 9007199254740992.0][g.below(8)];
        let rule = [Rule::Linear, Rule::Linear, Rule::Lower, Rule::Higher, Rule::Midpoint, Rule::Nearest][g.below(6)];
        let tie = [Tie::Average, Tie::Min, Tie::Max][g.below(3)];
        let what = match g.below(6) {
            0 => What::Min,
            1 => What::Max,
            2 => What::Median,
            3 | 4 => What::Quantile(q, rule),
            _ => What::Rank { tie, ascending: g.below(2) == 0, pct: g.below(2) == 0, row: g.below(2) == 0 },
        };
        let c = Case { x: &x, windows: &rows, what, min_periods: g.below(4), nan_spreads: g.below(3) == 0, infinite_is_missing: g.below(2) == 0 };
        let o = p::Options { min_periods: c.min_periods, infinite_is_missing: c.infinite_is_missing,
            missing: if c.nan_spreads { p::Missing::Propagate } else { p::Missing::Omit } };
        let out = run(&x, &w, what, &o);
        check(&c, &out).unwrap_or_else(|e| panic!("{what:?} {x:?} {w:?} {rows:?}: {e}"));
        accepted += out.len();
        // break one result at a time
        let i = g.below(out.len());
        let wrong = if out[i].is_nan() { vec![0.0, 1.0, f64::INFINITY] } else { vec![f64::NAN, out[i].next_up(), out[i].next_down(), -out[i], out[i] + 1.0] };
        for v in wrong {
            if v.to_bits() == out[i].to_bits() || (v.is_nan() && out[i].is_nan()) { continue }
            let mut b = out.clone();
            b[i] = v;
            assert!(check(&c, &b).is_err(), "{what:?} accepted {v:e} for {:e}", out[i]);
            refused += 1;
        }
        assert!(check(&c, &out[1..]).is_err());
    }
    println!("{accepted} results accepted, {refused} broken ones refused");
    assert!(refused > 15_000);
}

/// Wrong rules, each on data where it shows.
#[test]
fn refuses_wrong_rules() {
    let x = [2.0, 2.0, 1.0, 5.0];
    let w = vec![(vec![0, 1, 2, 3], 3)];
    let case = |what| Case { x: &x, windows: &w, what, min_periods: 1, nan_spreads: false, infinite_is_missing: false };
    let q = |r| case(What::Quantile(0.5, r));
    assert!(check(&q(Rule::Nearest), &[2.0]).is_ok());
    let y = [1.0, 2.0, 3.0, 4.0];
    let c = Case { x: &y, ..q(Rule::Nearest) }; // position 1.5: the even one is 2
    assert!(check(&c, &[3.0]).is_ok() && check(&c, &[2.0]).is_err());
    let z = [2.0, 1.0, 5.0, 2.0];
    let r = |tie, ascending| Case { x: &z, ..case(What::Rank { tie, ascending, pct: false, row: false }) };
    for (tie, asc, want) in [(Tie::Min, true, 2.0), (Tie::Max, true, 3.0), (Tie::Average, true, 2.5), (Tie::Min, false, 2.0), (Tie::Max, false, 3.0)] {
        for v in [1.0, 1.5, 2.0, 2.5, 3.0, 4.0] {
            assert_eq!(check(&r(tie, asc), &[v]).is_ok(), v == want);
        }
    }
    // the overflowing median of pandas, and the interpolation b - a that overflows
    let big = [1.7e308, 1.7e308];
    let two = vec![(vec![0, 1], 1)];
    let m = Case { x: &big, windows: &two, ..case(What::Median) };
    assert!(check(&m, &[f64::INFINITY]).is_err() && check(&m, &[1.7e308]).is_ok());
    let far = [-1.7e308, 1.7e308];
    let m = Case { x: &far, windows: &two, ..case(What::Quantile(0.5, Rule::Linear)) };
    assert!(check(&m, &[f64::INFINITY]).is_err() && check(&m, &[0.0]).is_ok());
}

/// Sizes past i64::MAX once wrapped around in `fixed`: the right output was refused and all NaN accepted.
#[test]
fn huge_windows_and_times() {
    let no = &mut || false;
    let x = [3.0, 1.0, 4.0, 1.5, 5.0];
    let o = p::Options::default();
    let kinds = [(p::Closed::Right, (false, true)), (p::Closed::Left, (true, false)), (p::Closed::Both, (true, true)), (p::Closed::Neither, (false, false))];
    for size in [0, 1, 4, 5, 6, 1 << 62, (1 << 63) - 1, 1 << 63, (1 << 63) + 1, usize::MAX - 1, usize::MAX] {
        for (closed, ends) in kinds {
            for center in [false, true] {
                let rows: Vec<_> = (0..5).map(|i| (fixed(5, size, center, ends, i), i)).collect();
                let w = p::Windows::fixed(5, size, center, closed, 1).unwrap();
                for (r, (got, _)) in rows.iter().enumerate() {
                    let (s, e) = w.bounds(r).unwrap();
                    assert_eq!(*got, (s..e).collect::<Vec<_>>(), "{size} {closed:?} {center} {r}");
                }
                let c = Case { x: &x, windows: &rows, what: What::Min, min_periods: 1, nan_spreads: false, infinite_is_missing: false };
                let out = run(&x, &w, What::Min, &o);
                check(&c, &out).unwrap();
                assert_eq!(check(&c, &[f64::NAN; 5]).is_ok(), rows.iter().all(|r| r.0.is_empty()));
            }
        }
    }
    let t = [i64::MIN, i64::MIN + 1, 0, i64::MAX - 1, i64::MAX];
    for width in [1, 2, 3, i64::MAX - 1, i64::MAX] {
        for (closed, ends) in kinds {
            for center in [false, true] {
                let w = p::Windows::time(&t, width, center, closed, no).unwrap();
                for i in 0..5 {
                    let (s, e) = w.bounds(i).unwrap();
                    assert_eq!(time(&t, width, center, ends, i), (s..e).collect::<Vec<_>>(), "{width} {closed:?} {center} {i}");
                }
            }
        }
    }
    let rows = [(vec![0, 1], 1)];
    for q in [-0.5, 1.5, f64::NAN, f64::INFINITY] {
        assert!(check(&Case { x: &x, windows: &rows, what: What::Quantile(q, Rule::Linear), min_periods: 1, nan_spreads: false, infinite_is_missing: false }, &[f64::NAN]).is_err());
    }
}

/// Interpolation where the pack's fast path can't be trusted: values that nearly cancel, near both ends of the doubles, and
/// carries through several words of the exact sum. Two observations: the position is q itself.
#[test]
fn hard_interpolation() {
    let mut g = Rng(48);
    let mut unit = move || (g.next() >> 11) as f64 / 9007199254740992.0;
    let rows = [(vec![0], 0), (vec![0, 1], 1)];
    let p2 = |k: f64| 2f64.powi(k as i32);
    for i in 0..12_000 {
        let (u, v, f) = (1.0 + unit(), 4.0 * (1.0 + unit()), unit());
        let (small, large) = (p2(-1015.0 + (60.0 * unit()).floor()), p2(620.0 + (390.0 * unit()).floor()));
        let (a, b, f) = match i % 6 {
            // a + (b - a) f is 0 but for rounding
            0 => (-(v * f / (1.0 - f)), v, f),
            1 => (u * small, v * small, f),
            2 => (-u * small, v * small, f),
            3 => (u * large, v * large, f),
            4 => (-u * large, v * large, f),
            // all bits of a are set, and b f starts below it
            _ => (2f64.next_down() * large, v * large, f * p2(-20.0 - (34.0 * unit()).floor())),
        };
        let what = What::Quantile(f, Rule::Linear);
        let x = [a, b];
        let out = run(&x, &p::Windows::expanding(2), what, &p::Options::default());
        let c = Case { x: &x, windows: &rows, what, min_periods: 1, nan_spreads: false, infinite_is_missing: false };
        check(&c, &out).unwrap_or_else(|e| panic!("{a:e} {b:e} {f:e}: {e}"));
    }
}

#[test]
fn refusals_next_to_what_is_allowed() {
    let no = &mut || false;
    let quantile = |q| p::rolling_quantile(&[1.0], &p::Windows::expanding(1), q, p::Interpolation::Linear, &p::Options::default(), &mut || false);
    for q in [-5e-324, -0.01, 1f64.next_up()] {
        assert_eq!(quantile(q), Err(p::Error::Quantile), "{q:e}");
    }
    assert_eq!((quantile(-0.0), quantile(1.0)), (Ok(vec![1.0]), Ok(vec![1.0])));
    assert_eq!(p::Windows::time(&[2, 1], 5, false, p::Closed::Right, no), Err(p::Error::TimesDecrease { row: 1 }));
    assert_eq!(p::Windows::listed(3, vec![0, 4], vec![1, 3], no), Err(p::Error::BoundOutside { result: 1 }));
    assert_eq!(p::Windows::listed(3, vec![1, 0], vec![1, 2], no), Err(p::Error::BoundsDecrease { result: 1 }));
}
