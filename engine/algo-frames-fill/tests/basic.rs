//! By hand: definitions, errors, names, cancelling, and a plain quadratic reference.
mod common;
use common::*;
use fill::*;

const N: f64 = f64::NAN;
fn go() -> impl FnMut() -> bool {
    || false
}
fn lin(v: &[f64], x: Index, r: &Rules) -> Vec<f64> {
    fill_linear(Values::Float(v), None, x, None, r, &mut go()).unwrap().values
}
fn same(a: &[f64], b: &[f64]) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits() || (x.is_nan() && y.is_nan())), "{a:?} {b:?}");
}

#[test]
fn spec_examples() {
    let i = Rules::interpolate();
    same(&lin(&[-1.7e308, N, 1.7e308], Index::Position, &i), &[-1.7e308, 0.0, 1.7e308]);
    let b = 1i64 << 62;
    same(&lin(&[0.0, N, 10.0], Index::Int(&[b, b + 1, b + 2]), &i), &[0.0, 5.0, 10.0]);
    same(&lin(&[f64::INFINITY, N, 1.0, N, f64::NEG_INFINITY, N, f64::INFINITY], Index::Position, &i), &[f64::INFINITY, f64::INFINITY, 1.0, f64::NEG_INFINITY, f64::NEG_INFINITY, N, f64::INFINITY]);
    same(&lin(&[0.0, N, 8.0], Index::Float(&[0.0, 1.0, f64::INFINITY]), &i), &[0.0, 0.0, 8.0]);
    same(&lin(&[-0.0, N, -0.0], Index::Position, &i), &[-0.0, -0.0, -0.0]);
    same(&lin(&[-0.0, N, 0.0, N, 5e-324, N, -5e-324], Index::Position, &i), &[-0.0, 0.0, 0.0, 0.0, 5e-324, 0.0, -5e-324]);
    same(&lin(&[], Index::Position, &i), &[]);
    same(&lin(&[N, N], Index::Position, &i), &[N, N]);
}

#[test]
fn matlab_gap_sizes_and_ends() {
    let mut p = matlab_method("linear", Tie::Upper).unwrap();
    let v = [25.0, N, N, 100.0];
    for (d, want) in [(3, [25.0, 50.0, 75.0, 100.0]), (2, [25.0, N, N, 100.0])] {
        p.rules.max_gap = Some(MaxGap::Span(d));
        same(&lin(&v, Index::Position, &p.rules), &want);
    }
    p.rules.max_gap = Some(MaxGap::Span(0));
    same(&lin(&[N, 1.0, 3.0, N], Index::Position, &p.rules), &[-1.0, 1.0, 3.0, 5.0]);
    let two = [N, N, 1.0, 3.0, N, N];
    p.rules.max_gap = Some(MaxGap::Span(1));
    same(&lin(&two, Index::Position, &p.rules), &two);
    p.rules.max_gap = Some(MaxGap::Span(2));
    same(&lin(&two, Index::Position, &p.rules), &[-3.0, -1.0, 1.0, 3.0, 5.0, 7.0]);
}

#[test]
fn infinite_index_against_overflowing_distance() {
    let inf = f64::INFINITY;
    let r = Rules { direction: Direction::Both, below: End::Hold, ..Rules::ffill() };
    for tie in [Tie::Lower, Tie::Upper] {
        for (x, want) in [([-inf, -1e308, 1.7e308], 2), ([-1.7e308, 1e308, inf], 0), ([-inf, 0.0, inf], if tie == Tie::Lower { 0 } else { 2 }), ([-1.7e308, 1e307, 1.7e308], 2), ([-f64::MAX, 1.0, f64::MAX], 2)] {
            assert_eq!(fill_source(&[false, true, false], Index::Float(&x), None, Copying::Nearest(tie), &r, &mut go()).unwrap()[1], want, "{x:?}");
        }
    }
    // The size of a gap: 2 MAX is above MAX, an infinite one only within infinity.
    for (x, d, want) in [([-f64::MAX, 0.0, f64::MAX], f64::MAX, -1), ([-inf, 0.0, 1.0], f64::MAX, -1), ([-inf, 0.0, 1.0], inf, 0), ([0.0, 1.0, f64::MAX], f64::MAX, 0)] {
        let r = Rules { max_gap: Some(MaxGap::SpanFloat(d)), ..Rules::ffill() };
        assert_eq!(fill_source(&[false, true, false], Index::Float(&x), None, Copying::Previous, &r, &mut go()).unwrap()[1], want, "{x:?} {d}");
    }
}

#[test]
fn repeated_index_in_a_complete_column() {
    let (v, x) = ([1.0, 2.0, 3.0], [0, 0, 1]);
    for m in ["slinear", "zero"] {
        let p = pandas_method(m).unwrap();
        same(&lin(&v, Index::Int(&x), &p.rules), &v);
        assert_eq!(fill_source(&[false; 3], Index::Int(&x), None, Copying::Previous, &p.rules, &mut go()), Ok(vec![0, 1, 2]));
        assert_eq!(fill_source(&[false, false, true], Index::Int(&x), None, Copying::Previous, &p.rules, &mut go()), Err(FillError::DuplicateIndex(1)));
        assert_eq!(fill_source(&[false, true, false], Index::Int(&x), None, Copying::Previous, &p.rules, &mut go()), Ok(vec![0, 0, 2]));
    }
    let p = matlab_method("linear", Tie::Lower).unwrap();
    assert_eq!(fill_linear(Values::Float(&v), None, Index::Int(&x), None, &p.rules, &mut go()), Err(FillError::DuplicateIndex(1)));
}

#[test]
fn names() {
    for m in ["spline", "pchip", "akima", "polynomial", "quadratic", "cubic", "cubicspline", "krogh", "barycentric", "piecewise_polynomial", "from_derivatives"] {
        assert_eq!(pandas_method(m), Err(FillError::OtherPack(m.into())));
    }
    for m in ["spline", "pchip", "makima", "movmean", "knn", "constant"] {
        assert_eq!(matlab_method(m, Tie::Lower), Err(FillError::OtherPack(m.into())));
    }
    assert_eq!(pandas_method("bogus"), Err(FillError::UnknownMethod));
    assert_eq!(matlab_method("Linear", Tie::Lower), Err(FillError::UnknownMethod));
    assert_eq!(pandas_method("backfill"), pandas_method("bfill"));
}

#[test]
fn errors() {
    let m = [false, true, false];
    let f = Rules::ffill();
    let src = |x: Index, g: Option<Groups>, r: &Rules| fill_source(&m, x, g, Copying::Previous, r, &mut || false).unwrap_err();
    assert_eq!(src(Index::Int(&[1]), None, &f), FillError::Length);
    assert_eq!(src(Index::Float(&[1.0]), None, &f), FillError::Length);
    assert_eq!(src(Index::Float(&[1.0, N, 2.0]), None, &f), FillError::IndexNaN(1));
    assert_eq!(src(Index::Position, Some(Groups { codes: &[0], count: 1 }), &f), FillError::Length);
    assert_eq!(src(Index::Position, Some(Groups { codes: &[0, 1, 2], count: 2 }), &f), FillError::GroupCode(2));
    assert_eq!(src(Index::Position, Some(Groups { codes: &[0, 1, 2], count: usize::MAX }), &f), FillError::Memory);
    assert_eq!(src(Index::Int(&[4, 5, 4]), None, &Rules { duplicates: Duplicates::Refuse, ..f }), FillError::DuplicateIndex(2));
    assert_eq!(src(Index::Int(&[4, 5, 4]), None, &Rules { max_gap: Some(MaxGap::Span(1)), ..f }), FillError::NotSorted(2));
    for (x, g) in [(Index::Position, MaxGap::SpanFloat(1.0)), (Index::Float(&[1.0, 2.0, 3.0]), MaxGap::Span(1)), (Index::Float(&[1.0, 2.0, 3.0]), MaxGap::SpanFloat(-1.0)), (Index::Float(&[1.0, 2.0, 3.0]), MaxGap::SpanFloat(N))] {
        assert_eq!(src(x, None, &Rules { max_gap: Some(g), ..f }), FillError::MaxGap);
    }
    assert_eq!(src(Index::Position, None, &Rules { above: End::Extrapolate, ..f }), FillError::Extrapolate);
    assert_eq!(fill_linear_int(&[1, 2, 3], &m, Index::Float(&[1.0, 2.0, 3.0]), None, &f, Round::Down, &mut || false), Err(FillError::FloatIndex));
    assert_eq!(fill_linear_int(&[1, 2], &m, Index::Position, None, &f, Round::Down, &mut || false), Err(FillError::Length));
    assert_eq!(fill_linear(Values::Int(&[1, 2]), Some(&m), Index::Position, None, &f, &mut || false), Err(FillError::Length));
}

/// The three questions of SPEC.md, section 2, in the plainest code: position index, no groups, i128 arithmetic.
#[test]
fn plain_reference() {
    let mut r = Rng(9);
    for _ in 0..60_000 {
        let n = r.below(12) as usize;
        let m: Vec<bool> = (0..n).map(|_| r.below(3) > 0).collect();
        let v: Vec<i64> = (0..n).map(|_| r.next() as i64).collect();
        let (limit, dir, area) = (1 + r.below(4) as usize, r.pick(&[Direction::Forward, Direction::Backward, Direction::Both]), r.pick(&[None, Some(Area::Inside), Some(Area::Outside)]));
        let rules = Rules { limit: Some(limit as u64), direction: dir, area, ..Rules::interpolate() };
        let out = fill_linear_int(&v, &m, Index::Position, None, &rules, Round::Down, &mut || false).unwrap();
        for i in 0..n {
            let b = (0..i).rev().find(|j| !m[*j]);
            let a = (i + 1..n).find(|j| !m[*j]);
            let near = (dir != Direction::Backward && b.is_some_and(|b| i - b <= limit)) || (dir != Direction::Forward && a.is_some_and(|a| a - i <= limit));
            let area_ok = area.is_none_or(|s| (s == Area::Inside) == (a.is_some() && b.is_some()));
            let want = if !m[i] {
                Some(v[i])
            } else if !near || !area_ok {
                None
            } else {
                match (b, a) {
                    (Some(b), Some(a)) => Some((v[b] as i128 + ((v[a] as i128 - v[b] as i128) * (i - b) as i128).div_euclid((a - b) as i128)) as i64),
                    (x, y) => x.or(y).map(|j| v[j]),
                }
            };
            assert_eq!((out.state[i] != State::Missing).then_some(out.values[i]), want, "{i} {v:?} {m:?} {rules:?}");
        }
    }
}

#[test]
fn cancelling_stops_at_every_poll() {
    let n = 150_000;
    let mut r = Rng(3);
    let x: Vec<i64> = (0..n).map(|_| r.next() as i64).collect();
    let xf: Vec<f64> = x.iter().map(|v| *v as f64).collect();
    let m: Vec<bool> = (0..n).map(|i| i % 3 != 0).collect();
    let g: Vec<i64> = (0..n).map(|_| r.below(5) as i64).collect();
    let rules = Rules { direction: Direction::Both, above: End::Extrapolate, ..Rules::interpolate() };
    type Run<'a> = Box<dyn Fn(&mut dyn FnMut() -> bool) -> Option<FillError> + 'a>;
    let gr = Some(Groups { codes: &g, count: 5 });
    let f = Rules::ffill();
    let runs: Vec<Run> = vec![
        Box::new(|c| fill_source(&m, Index::Position, None, Copying::Previous, &f, c).err()),
        Box::new(|c| fill_source(&m, Index::Int(&x), gr, Copying::Nearest(Tie::Lower), &f, c).err()),
        Box::new(|c| fill_linear(Values::Int(&x), Some(&m), Index::Float(&xf), None, &rules, c).err()),
        Box::new(|c| fill_linear_int(&x, &m, Index::Int(&x), gr, &rules, Round::Down, c).err()),
    ];
    for run in runs {
        let mut total = 0;
        assert_eq!(run(&mut || { total += 1; false }), None);
        assert!(total >= 2 * n / (1 << 16));
        for stop in 1..=total {
            let mut k = 0;
            assert_eq!(run(&mut || { k += 1; k >= stop }), Some(FillError::Cancelled));
            assert_eq!(k, stop);
        }
    }
}
