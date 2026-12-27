//! Fixed numbers for every public function and every output field; nothing here uses check/.
//! `stored`: tests/data/fixed.txt, computed from the definitions in exact fractions by tests/data/make_fixed.py.
//! `published`: the examples of the pandas 3 documentation. The others: worked out by hand from SPEC.md, as each says.
use fill::*;

const N: f64 = f64::NAN;
fn no() -> bool {
    false
}
fn floats(s: &str) -> Vec<f64> {
    s.split(',').filter(|t| !t.is_empty()).map(|t| t.parse().unwrap()).collect()
}
fn ints(s: &str) -> Vec<i64> {
    s.split(',').filter(|t| !t.is_empty()).map(|t| t.parse().unwrap()).collect()
}
/// Equal to the last bit; every NaN is the same.
fn same(a: &[f64], b: &[f64]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits() || (x.is_nan() && y.is_nan()))
}
fn letters(s: &[State]) -> String {
    s.iter().map(|s| match s { State::Known => 'K', State::Filled => 'F', State::Missing => 'M' }).collect()
}
fn end(s: &str) -> End {
    match s { "leave" => End::Leave, "hold" => End::Hold, "extrapolate" => End::Extrapolate, _ => panic!("{s}") }
}

#[test]
fn stored() {
    let mut seen = [0; 4];
    for line in include_str!("data/fixed.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split('|').collect();
        let missing: Vec<bool> = f[2].chars().map(|c| c == '1').collect();
        let (xi, xf) = (f[3].strip_prefix("i:").map(ints), f[3].strip_prefix("f:").map(floats));
        let index = match (&xi, &xf) { (Some(x), _) => Index::int(x), (_, Some(x)) => Index::float(x), _ => Index::Position };
        let codes = ints(f[4]);
        let groups = (!codes.is_empty()).then_some(Groups { codes: &codes, count: 3 });
        let rules = Rules {
            limit: f[5].parse().ok(),
            direction: match f[6] { "forward" => Direction::Forward, "backward" => Direction::Backward, "both" => Direction::Both, s => panic!("{s}") },
            area: match f[7] { "" => None, "inside" => Some(Area::Inside), "outside" => Some(Area::Outside), s => panic!("{s}") },
            max_gap: f[8].split_once(':').map(|(k, d)| match k {
                "rows" => MaxGap::Rows(d.parse().unwrap()),
                "span" => MaxGap::Span(d.parse().unwrap()),
                _ => MaxGap::SpanFloat(d.parse().unwrap()),
            }),
            below: end(f[9]),
            above: end(f[10]),
            duplicates: if f[11] == "first" { Duplicates::First } else { Duplicates::Last },
        };
        if f[0] == "source" {
            let copy = match f[12] { "previous" => Copying::Previous, "next" => Copying::Next, "lower" => Copying::Nearest(Tie::Lower), _ => Copying::Nearest(Tie::Upper) };
            assert_eq!(fill_source(&missing, index, groups, copy, &rules, &mut no), Ok(ints(f[13])), "{line}");
            seen[0] += 1;
        } else if f[0] == "int" {
            let round = match f[12] { "down" => Round::Down, "zero" => Round::TowardZero, _ => Round::NearestEven };
            let out = fill_linear_int(&ints(f[1]), &missing, index, groups, &rules, round, &mut no).unwrap();
            assert_eq!((out.values, letters(&out.state)), (ints(f[13]), f[14].to_string()), "{line}");
            seen[1] += 1;
        } else {
            let whole = f[0] == "whole";
            let (vi, vf) = if whole { (ints(f[1]), vec![]) } else { (vec![], floats(f[1])) };
            let v = if whole { Values::int(&vi) } else { Values::float(&vf) };
            let out = fill_linear(v, Some(&missing), index, groups, &rules, &mut no).unwrap();
            assert!(same(&out.values, &floats(f[13])) && letters(&out.state) == f[14], "{line}\n{out:?}");
            seen[2 + usize::from(whole)] += 1;
        }
    }
    assert_eq!(seen, [250; 4]);
}

/// pandas 3 documentation, "Examples" of Series.interpolate, Series.ffill and Series.bfill.
#[test]
fn published() {
    let line = |v: &[f64]| fill_linear(Values::float(v), None, Index::Position, None, &Rules::interpolate(), &mut no).unwrap();
    for (v, want, state) in [
        ([0.0, 1.0, N, 3.0], [0.0, 1.0, 2.0, 3.0], "KKFK"),
        ([0.0, N, 2.0, N], [0.0, 1.0, 2.0, 2.0], "KFKF"),
        ([N, 2.0, 3.0, 4.0], [N, 2.0, 3.0, 4.0], "MKKK"),
        ([-1.0, N, N, -4.0], [-1.0, -2.0, -3.0, -4.0], "KFFK"),
        ([1.0, N, 9.0, 16.0], [1.0, 5.0, 9.0, 16.0], "KFKK"),
    ] {
        let out = line(&v);
        assert!(same(&out.values, &want) && letters(&out.state) == state, "{out:?}");
    }
    let copy = |v: &[f64], c, r: &Rules| {
        let m: Vec<bool> = v.iter().map(|y| y.is_nan()).collect();
        let s = fill_source(&m, Index::Position, None, c, r, &mut no).unwrap();
        s.iter().map(|r| usize::try_from(*r).map_or(N, |r| v[r])).collect::<Vec<_>>()
    };
    let f = Rules::ffill();
    assert!(same(&copy(&[N, 3.0, N, N], Copying::Previous, &f), &[N, 3.0, 3.0, 3.0]));
    assert!(same(&copy(&[2.0, 4.0, N, 3.0], Copying::Previous, &f), &[2.0, 4.0, 4.0, 3.0]));
    let b = Rules::bfill();
    assert!(same(&copy(&[1.0, N, N, 2.0], Copying::Next, &b), &[1.0, 2.0, 2.0, 2.0]));
    assert!(same(&copy(&[1.0, N, N, 2.0], Copying::Next, &Rules { limit: Some(1), ..b }), &[1.0, N, 2.0, 2.0]));
    assert!(same(&copy(&[N, 5.0, N, 7.0], Copying::Next, &b), &[5.0, 5.0, 7.0, 7.0]));
}

/// SPEC.md, section 7, "Consequences": monotone needs an index without repeats. By B.1; pandas 3.1.2 gives the same two columns with Last.
#[test]
fn repeated_index_is_not_monotone() {
    let run = |v: &[f64], x: &[i64], duplicates| fill_linear(Values::float(v), None, Index::int(x), None, &Rules { duplicates, ..Rules::interpolate() }, &mut no).unwrap().values;
    assert_eq!(run(&[0.0, N, 5.0, 9.0], &[1, 2, 2, 2], Duplicates::Last), [0.0, 9.0, 5.0, 9.0]);
    assert_eq!(run(&[0.0, N, 5.0, 9.0], &[1, 2, 2, 2], Duplicates::First), [0.0, 5.0, 5.0, 9.0]);
    assert_eq!(run(&[0.0, 5.0, N, 9.0], &[1, 1, 1, 2], Duplicates::First), [0.0, 5.0, 0.0, 9.0]);
    assert_eq!(run(&[0.0, 5.0, N, 9.0], &[1, 1, 1, 2], Duplicates::Last), [0.0, 5.0, 5.0, 9.0]);
}

/// SPEC.md, section 4, 8: the known row at the same x counts, whatever stands beside it.
#[test]
fn known_row_at_the_same_index_beside_an_infinite_value() {
    let p = pandas_method("index").unwrap();
    let out = fill_linear(Values::float(&[1.0, 1.5, N, f64::NEG_INFINITY]), None, Index::float(&[0.0, 1.0, 1.0, 2.0]), None, &p.rules, &mut no).unwrap();
    assert_eq!((out.values, letters(&out.state)), (vec![1.0, 1.5, 1.5, f64::NEG_INFINITY], "KKFK".into()));
    let p = pandas_method("slinear").unwrap();
    let out = fill_linear(Values::float(&[1.0, 1.5, N, f64::NEG_INFINITY]), None, Index::float(&[0.0, 1.0, 1.0, 2.0]), None, &p.rules, &mut no).unwrap();
    assert_eq!((out.values, letters(&out.state)), (vec![1.0, 1.5, 1.5, f64::NEG_INFINITY], "KKFK".into()));
}

/// SPEC.md, section 2: an infinite distance is longer than any finite one, a tie follows `tie`; gap sizes in units of the index.
#[test]
fn nearest_and_spans() {
    let inf = f64::INFINITY;
    let run = |x: [f64; 3], copy, max_gap| fill_source(&[false, true, false], Index::float(&x), None, copy, &Rules { max_gap, ..Rules::interpolate() }, &mut no).unwrap();
    for (x, lower, upper) in [
        ([0.0, 1.0, inf], 0, 0),
        ([-inf, 1.0, 9.0], 2, 2),
        ([-inf, 1.0, inf], 0, 2),
        ([0.0, 1.0, 2.0], 0, 2),
        ([0.0, 1.0, 1.5], 2, 2),
        ([-1.7e308, -1e307, 1.7e308], 0, 0), // both distances above 1.5e308, one above the largest double
        ([0.5088922654582463, 0.5637961383480226, 0.6187000112377987], 2, 2), // the upper nearer by less than an ulp of x
        ([-0.37233896016781665, 2.503639319057548, 5.379617598282913], 2, 2), // the rounded distances are equal, the upper nearer
        ([0.7599565032520961, 3.720697468338483, 6.68143843342487], 0, 0),    // the same, the lower nearer
    ] {
        for (tie, want) in [(Tie::Lower, lower), (Tie::Upper, upper)] {
            assert_eq!(run(x, Copying::Nearest(tie), None), [0, want, 2], "{x:?} {tie:?}");
        }
    }
    for (d, want) in [(2.0, 0), (1.9999999999999998, -1)] {
        assert_eq!(run([0.0, 1.0, 2.0], Copying::Previous, Some(MaxGap::SpanFloat(d))), [0, want, 2]);
    }
}

/// Just above the middle of two doubles, where a lost remainder shows; a sum above the largest double; i64 values that are no doubles.
/// Values from Python's fractions.
#[test]
fn one_rounding() {
    let run = |v, x| fill_linear(v, None, x, None, &Rules::interpolate(), &mut no).unwrap().values[1];
    assert_eq!(run(Values::float(&[1.0, N, 1.0000000000000002]), Index::int(&[0, (1 << 61) + 1, 1 << 62])), 1.0000000000000002);
    assert_eq!(run(Values::float(&[1.0000000000000007, N, N, N, 6.223015277861142e-61]), Index::Position), 0.7500000000000006);
    assert_eq!(run(Values::float(&[1.7e308, N, 1.6e308]), Index::Position), 1.6499999999999999e308);
    // Between the doubles 2^53 and 2^53 + 2: 2^53 + 1 goes to the even one, 2^53 + 3/2 up.
    let mid = |y: i64| fill_linear(Values::int(&[0, 0, y]), Some(&[false, true, false]), Index::Position, None, &Rules::interpolate(), &mut no).unwrap().values[1];
    assert_eq!([mid((1 << 54) + 2), mid((1 << 54) + 3)], [9007199254740992.0, 9007199254740994.0]);
}

/// Exact values 1/2, 3/2, -1/2, -3/2, 1/3, -1/3, rounded each way.
#[test]
fn roundings() {
    let run = |y0, y1, x, round| fill_linear_int(&[y0, 0, y1], &[false, true, false], Index::int(&[0, 1, x]), None, &Rules::interpolate(), round, &mut no).unwrap().values[1];
    for (y0, y1, x, down, zero, even) in [(0, 1, 2, 0, 0, 0), (1, 2, 2, 1, 1, 2), (0, -1, 2, -1, 0, 0), (-1, -2, 2, -2, -1, -2), (0, 1, 3, 0, 0, 0), (0, -1, 3, -1, 0, 0)] {
        assert_eq!([Round::Down, Round::TowardZero, Round::NearestEven].map(|r| run(y0, y1, x, r)), [down, zero, even], "{y0} {y1} {x}");
    }
}

/// `cancel` is asked at least once per 2^16 row steps, and stopping is an error from every function.
#[test]
fn cancelling() {
    let n = 1 << 19;
    let (v, m) = (vec![1i64; n], vec![true; n]);
    let i = Rules::interpolate();
    type Run<'a> = Box<dyn Fn(&mut dyn FnMut() -> bool) -> Option<FillError> + 'a>;
    let runs: [Run; 3] = [
        Box::new(|c| fill_source(&m, Index::Position, None, Copying::Next, &Rules::bfill(), c).err()),
        Box::new(|c| fill_linear(Values::int(&v), Some(&m), Index::int(&v), None, &i, c).err()),
        Box::new(|c| fill_linear_int(&v, &m, Index::Position, None, &i, Round::Down, c).err()),
    ];
    for run in runs {
        let mut asked = 0;
        assert_eq!(run(&mut || { asked += 1; false }), None);
        assert!(asked >= 16, "{asked}"); // the output and the walk, 8 blocks of 2^16 each
        assert_eq!(run(&mut || true), Some(FillError::Cancelled));
        assert_eq!(run(&mut || { asked -= 1; asked == 0 }), Some(FillError::Cancelled)); // at the last poll
    }
}

/// Every row of the table in SPEC.md, section 3, every field.
#[test]
fn plans() {
    use {Copying::*, Direction::*, Duplicates::*, End::*, Method::*};
    let row = |method, by_index, below, above, direction, duplicates| Plan { method, by_index, rules: Rules { limit: None, direction, area: None, max_gap: None, below, above, duplicates } };
    for (name, want) in [
        ("linear", row(Linear, false, Hold, Hold, Forward, Last)),
        ("index", row(Linear, true, Hold, Hold, Forward, Last)),
        ("values", row(Linear, true, Hold, Hold, Forward, Last)),
        ("time", row(Linear, true, Hold, Hold, Forward, Last)),
        ("slinear", row(Linear, true, Leave, Leave, Forward, RefuseIfMissing)),
        ("nearest", row(Copy(Nearest(Tie::Lower)), true, Leave, Leave, Forward, First)),
        ("zero", row(Copy(Previous), true, Leave, Leave, Forward, RefuseIfMissing)),
        ("pad", row(Copy(Previous), false, Leave, Hold, Forward, Last)),
        ("ffill", row(Copy(Previous), false, Leave, Hold, Forward, Last)),
        ("bfill", row(Copy(Next), false, Hold, Leave, Backward, Last)),
        ("backfill", row(Copy(Next), false, Hold, Leave, Backward, Last)),
    ] {
        assert_eq!(pandas_method(name), Ok(want), "{name}");
    }
    for tie in [Tie::Lower, Tie::Upper] {
        for (name, want) in [
            ("previous", row(Copy(Previous), true, Leave, Hold, Both, Refuse)),
            ("next", row(Copy(Next), true, Hold, Leave, Both, Refuse)),
            ("nearest", row(Copy(Nearest(tie)), true, Hold, Hold, Both, Refuse)),
            ("linear", row(Linear, true, Extrapolate, Extrapolate, Both, Refuse)),
        ] {
            assert_eq!(matlab_method(name, tie), Ok(want), "{name}");
        }
    }
    for name in ["spline", "pchip", "makima", "constant", "movmean", "movmedian", "mean", "median", "mode", "knn"] {
        assert_eq!(matlab_method(name, Tie::Lower), Err(FillError::OtherPack(name.into())));
    }
    assert_eq!(pandas_method("previous"), Err(FillError::UnknownMethod));
}

#[test]
fn messages() {
    use FillError::*;
    for (e, want) in [
        (Length, "the arrays differ in length"),
        (IndexNaN(3), "the index is missing in row 3"),
        (GroupCode(4), "the group code in row 4 is out of range"),
        (DuplicateIndex(5), "the index of row 5 is repeated"),
        (NotSorted(6), "a largest gap in index units needs a sorted index; row 6 is out of order"),
        (MaxGap, "the largest gap must be a nonnegative number of the index's type"),
        (Extrapolate, "only linear interpolation can extrapolate"),
        (FloatIndex, "integer interpolation needs an integer index"),
        (OtherPack("spline".into()), "method spline is not a gap fill of this kernel"),
        (UnknownMethod, "unknown method"),
        (Memory, "not enough memory"),
        (Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), want);
    }
}

/// Far more groups than rows are only a matter of memory; a refused repeated index outside the fillable rows; by hand.
#[test]
fn bounds() {
    let run = |count| fill_source(&[false, true], Index::Position, Some(Groups { codes: &[0, 0], count }), Copying::Previous, &Rules::ffill(), &mut no);
    assert_eq!(run((1 << 20) + 8), Ok(vec![0, 0]));
    assert_eq!(run(1 << 22), Ok(vec![0, 0]));
    assert_eq!(run(usize::MAX), Err(FillError::Memory));
    let both = Rules { above: End::Extrapolate, ..Rules::interpolate() };
    assert_eq!(fill_source(&[false], Index::Position, None, Copying::Next, &Rules { below: End::Extrapolate, ..Rules::bfill() }, &mut no), Err(FillError::Extrapolate));
    // Beyond i64 the row stays missing, the last value inside is filled: 2^63 - 3, 2^63 - 2, then 2^63 - 1, 2^63.
    let out = fill_linear_int(&[i64::MAX - 2, i64::MAX - 1, 0, 0], &[false, false, true, true], Index::Position, None, &both, Round::Down, &mut no).unwrap();
    assert_eq!((out.values, letters(&out.state)), (vec![i64::MAX - 2, i64::MAX - 1, i64::MAX, 0], "KKFM".into()));
    // Integers without a mask: nothing is missing, 2^53 + 1 is rounded.
    let out = fill_linear(Values::int(&[1, (1 << 53) + 1]), None, Index::Position, None, &both, &mut no).unwrap();
    assert_eq!((out.values, letters(&out.state)), (vec![1.0, 9007199254740992.0], "KK".into()));
}

/// A weight of 2,099 bits (SPEC.md, section 7, 1): x1 - x0 = 2 MAX in units of 2^-1074. Values from Python's fractions.
#[test]
fn longest_arithmetic() {
    let (t, d) = (f64::MAX, 5e-324);
    let x = [-t, d, t, 1.0, -1.0];
    let run = |y0: f64, y1: f64| fill_linear(Values::float(&[y0, N, y1, N, N]), None, Index::float(&x), None, &Rules::interpolate(), &mut no).unwrap().values;
    assert!(same(&run(-t, t), &[-t, d, t, 1.0, -1.0]), "{:?}", run(-t, t));
    assert!(same(&run(t, d), &[t, t / 2.0, d, t / 2.0, t / 2.0]), "{:?}", run(t, d));
}
