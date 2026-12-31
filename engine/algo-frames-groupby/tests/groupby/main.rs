//! Every public function against fixed numbers: by hand, from the entry, or from check/make_fixed.py.
mod fixed;
use sagebrush_groupby::*;
use std::cell::Cell;

pub enum Want {
    F(&'static [Option<f64>]),
    I(&'static [Option<i64>]),
}

const O: AggOptions = AggOptions { propagate: false, min_count: 0 };
const C: Cancel = &never;

fn ints(c: &Column) -> Vec<Option<i64>> {
    let get = |i: usize| match &c.data {
        Data::I64(v) => v[i],
        Data::Bool(v) => v[i] as i64,
        Data::F64(_) => panic!("floats"),
    };
    (0..c.len()).map(|i| c.valid[i].then(|| get(i))).collect()
}

fn floats(c: &Column) -> Vec<Option<f64>> {
    let Data::F64(v) = &c.data else { panic!("not floats") };
    v.iter().zip(&c.valid).map(|(&x, &ok)| {
        assert_eq!(ok, !x.is_nan());
        ok.then_some(x)
    }).collect()
}

fn same(name: &str, c: &Column, want: &Want) {
    match want {
        Want::I(w) => assert_eq!(&ints(c)[..], *w, "{name}"),
        Want::F(w) => {
            let got = floats(c);
            assert_eq!(got.len(), w.len(), "{name}");
            for (a, b) in got.iter().zip(*w) {
                let ok = match (a, b) {
                    (Some(a), Some(b)) => (a - b).abs() <= 1e-15 * b.abs().max(0.1),
                    (a, b) => a == b,
                };
                assert!(ok, "{name}: {got:?} for {w:?}");
            }
        }
    }
}

const TEXT: [u32; 14] = [0, 1, 0, 9, 1, 2, 0, 1, 2, 0, 1, 0, 9, 1];
const LEVELS: [&str; 3] = ["b", "a", "b"];
const NAN: f64 = f64::NAN;
const NUM: [f64; 14] = [1.5, -0.0, 1.5, 2.0, 0.0, 1.5, NAN, 0.0, NAN, 1.5, 0.0, 1.5, 2.0, 7.0];

/// Everything on one data set: the first value column x, the second y.
fn check(want: &[(&str, Want)], g: &Grouping, p: &Product, x: Values, y: Values, ddof: u32, k: i64, o: AggOptions) {
    let ps = [0.1, 0.7];
    let q = quantiles(g, x, &ps, &o, C).unwrap();
    let (m, count) = mode(g, x, &o, C).unwrap();
    let r = ragged(g, C).unwrap();
    let col = |v: Vec<i64>| Column { valid: vec![true; v.len()], data: Data::I64(v) };
    let agg = |a| aggregate(g, x, a, &o, C).unwrap();
    let cum = |f| cumulative(g, x, f, C).unwrap();
    for (name, w) in want {
        let rk = |m| rank(g, x, m, name.ends_with("_desc"), C).unwrap();
        let c = match *name {
            "ids" => col(g.ids().iter().map(|&i| i as i64).collect()),
            "rep" => col(g.rep().iter().map(|&i| i as i64).collect()),
            "perm" => col(r.perm.iter().map(|&i| i as i64).collect()),
            "offsets" => col(r.offsets.iter().map(|&i| i as i64).collect()),
            "product" => col(p.grouping.ids().iter().map(|&i| i as i64).collect()),
            "product_rep" => col(p.grouping.rep().iter().map(|&i| if i == NO_ROW { -1 } else { i as i64 }).collect()),
            "size" => agg(Agg::Size),
            "count" => agg(Agg::Count),
            "sum" => agg(Agg::Sum),
            "prod" => agg(Agg::Prod),
            "mean" => agg(Agg::Mean),
            "var" => agg(Agg::Var { ddof }),
            "sd" => agg(Agg::Sd { ddof }),
            "min" => agg(Agg::Min),
            "max" => agg(Agg::Max),
            "idxmin" => agg(Agg::IdxMin),
            "idxmax" => agg(Agg::IdxMax),
            "first" => agg(Agg::First),
            "last" => agg(Agg::Last),
            "nth" => agg(Agg::Nth(k)),
            "nthrow" => agg(Agg::NthRow(k)),
            "any" => agg(Agg::Any),
            "all" => agg(Agg::All),
            "median" => agg(Agg::Median),
            "nunique" => agg(Agg::Nunique),
            "skew" => agg(Agg::Skew),
            "mode" => {
                assert_eq!(format!("{m:?}"), format!("{:?}", agg(Agg::Mode)));
                m.clone()
            }
            "mode_count" => col(count.clone()),
            "quantile0" | "quantile1" => {
                let j = (*name == "quantile1") as usize;
                same(name, &agg(Agg::Quantile(ps[j])), w);
                q[j].clone()
            }
            "cov" => covariance(g, x, y, ddof, &o, C).unwrap(),
            "corr" => correlation(g, x, y, &o, C).unwrap(),
            "t_mean" => transform(g, x, Agg::Mean, &o, C).unwrap(),
            "t_max" => broadcast(g, &agg(Agg::Max), C).unwrap(),
            "zscore" => zscore(g, x, ddof, &o, C).unwrap(),
            "cumsum" => cum(Cum::Sum),
            "cumprod" => cum(Cum::Prod),
            "cummin" => cum(Cum::Min),
            "cummax" => cum(Cum::Max),
            "cumcount" => cumcount(g, C).unwrap(),
            "shift" => shift(g, x, k, C).unwrap(),
            "diff" => diff(g, x, k, C).unwrap(),
            "pct" => pct_change(g, x, k, C).unwrap(),
            "rank_average" | "rank_average_desc" => rk(RankMethod::Average),
            "rank_min" | "rank_min_desc" => rk(RankMethod::Min),
            "rank_max" | "rank_max_desc" => rk(RankMethod::Max),
            "rank_dense" | "rank_dense_desc" => rk(RankMethod::Dense),
            "rank_ordinal" | "rank_ordinal_desc" => rk(RankMethod::Ordinal),
            _ => panic!("no such output: {name}"),
        };
        same(name, &c, w);
    }
    assert_eq!(want.len(), 53);
}

#[test]
fn fixed_numbers() {
    let tv: Vec<bool> = TEXT.iter().map(|&c| c != 9).collect();
    let keys = [KeyColumn { key: Key::Text { codes: &TEXT, levels: &LEVELS }, valid: Some(&tv) }, Key::F64(&NUM).into()];
    let set = |opts: GroupOptions| (group(14, &keys, &opts, C).unwrap(), group_product(14, &keys, &opts, 100, C).unwrap());
    let (sorted, all) = set(GroupOptions { order: Order::Sorted, ..Default::default() });
    let (first, all_first) = set(GroupOptions::default());
    let (kept, all_kept) = set(GroupOptions { nulls: Nulls::Drop, nan_is_null: true, ..Default::default() });
    let x = [2.5, 1.0, NAN, 4.0, 6.25, 2.5, -3.0, 0.5, 8.0, -1.75, 6.25, 9.0, 4.5, 3.0];
    let y = [3, 1, 4, 1, -5, 9, 99, 6, 5, 3, 5, -8, 9, 7];
    let yv: Vec<bool> = y.iter().map(|&v| v != 99).collect();
    let z = [3, 1, 99, 1, -5, 9, 2, 6, 5, 3, 1, -8, 9, 7];
    let zv: Vec<bool> = z.iter().map(|&v| v != 99).collect();
    let w = [1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1].map(|b| b == 1);
    let (x, y, z) = (Values::f64(&x), Values::i64(&y).with_valid(&yv), Values::i64(&z).with_valid(&zv));
    let w = Values::bool(&w).with_valid(&zv);
    check(fixed::FLOAT_SORTED, &sorted, &all, x, y, 1, 1, O);
    check(fixed::FLOAT_FIRST_DROP, &kept, &all_kept, x, y, 0, -2, AggOptions { propagate: true, min_count: 0 });
    check(fixed::FLOAT_MIN_COUNT, &sorted, &all, x, y, 2, 2, AggOptions { propagate: false, min_count: 3 });
    check(fixed::INT_SORTED, &sorted, &all, z, x, 0, -1, O);
    check(fixed::BOOL_FIRST, &first, &all_first, w, z, 1, 0, O);
}

/// All rows in one group.
fn one(n: usize) -> Grouping {
    Grouping::from_ids(vec![0; n], 1, C).unwrap()
}

fn f(x: &[f64], a: Agg) -> f64 {
    let c = aggregate(&one(x.len()), Values::f64(x), a, &O, C).unwrap();
    let Data::F64(v) = c.data else { panic!() };
    v[0]
}

#[test]
fn the_entry_by_hand() {
    // keys a, b, a, null, b; x = 1, 2, missing, 4, 6
    let levels = ["a", "b"];
    let ok = [true, true, true, false, true];
    let key = [KeyColumn { key: Key::Text { codes: &[0, 1, 0, 7, 1], levels: &levels }, valid: Some(&ok) }];
    let g = group(5, &key, &GroupOptions::default(), C).unwrap();
    assert_eq!((g.ids(), g.rep(), g.groups(), g.rows()), (&[0, 1, 0, 2, 1][..], &[0, 1, 3][..], 3, 5));
    let x = [1.0, 2.0, 0.0, 4.0, 6.0];
    let xv = [true, true, false, true, true];
    let v = Values::f64(&x).with_valid(&xv);
    let agg = |a| aggregate(&g, v, a, &O, C).unwrap();
    assert_eq!(ints(&agg(Agg::Size)), [Some(2), Some(2), Some(1)]);
    assert_eq!(ints(&agg(Agg::Count)), [Some(1), Some(2), Some(1)]);
    assert_eq!(floats(&agg(Agg::Sum)), [Some(1.0), Some(8.0), Some(4.0)]);
    assert_eq!(floats(&agg(Agg::Sd { ddof: 1 })), [None, Some(2.8284271247461903), None]);
    let g = group(5, &key, &GroupOptions { nulls: Nulls::Drop, ..Default::default() }, C).unwrap();
    assert_eq!((g.ids(), g.groups()), (&[0, 1, 0, -1, 1][..], 2));
}

#[test]
fn hard_sums_and_variances() {
    assert_eq!(f(&[1e16, 1.0, -1e16], Agg::Sum), 1.0);
    assert_eq!(f(&[1e16, 1.0, -1e16], Agg::Mean), 1.0 / 3.0);
    let shifted = [1e9 + 4.0, 1e9 + 7.0, 1e9 + 13.0, 1e9 + 16.0];
    assert_eq!(f(&shifted, Agg::Var { ddof: 1 }), 30.0);
    assert_eq!(f(&shifted, Agg::Var { ddof: 0 }), 22.5);
    // partial sums and squares beyond the range
    assert_eq!(f(&[1.5e308, 1.5e308, -1.5e308], Agg::Sum), 1.5e308);
    assert_eq!(f(&[1.5e308; 3], Agg::Mean), 1.5e308);
    assert_eq!(f(&[1.5e308; 3], Agg::Sum), f64::INFINITY);
    assert_eq!(f(&[1e200, 3e200], Agg::Sd { ddof: 1 }), 1.414213562373095e200);
    assert_eq!(f(&[1e200, 3e200], Agg::Var { ddof: 1 }), f64::INFINITY);
    assert_eq!(f(&[1e-200, 3e-200], Agg::Sd { ddof: 0 }), 1e-200);
    assert_eq!(f(&[5e-324, 1.5e-323], Agg::Sd { ddof: 0 }), 5e-324);
    assert_eq!(f(&[0.1; 7], Agg::Var { ddof: 1 }), 0.0);
    assert!(f(&[0.1; 7], Agg::Skew).is_nan());
    // two cells have no G1, also when rounding leaves a third moment
    for i in 1..200 {
        assert!(f(&[0.1 * i as f64, 1.0 / i as f64 + 7.3], Agg::Skew).is_nan());
    }
    // the smallest possible spread
    let e = f64::EPSILON;
    assert_eq!(f(&[1.0, 1.0 + e], Agg::Var { ddof: 1 }), e * e / 2.0);
    // products whose partial products leave the range
    assert_eq!(f(&[1e200, 1e200, 1e-300], Agg::Prod), 1e100);
    assert_eq!(f(&[1e-200, 1e-200, 1e300, 0.5], Agg::Prod), 5e-101);
    assert_eq!(f(&[-1e200, 1e200], Agg::Prod), f64::NEG_INFINITY);
    assert_eq!(f(&[5e-324, 2.0], Agg::Prod), 1e-323);
    // the larger term second
    assert_eq!(f(&[1.0, 1e100, 1.0, -1e100], Agg::Sum), 2.0);
    // infinities
    let inf = f64::INFINITY;
    assert_eq!(f(&[1.0, inf], Agg::Quantile(0.25)), inf);
    assert_eq!(f(&[-inf, 1.0], Agg::Quantile(0.25)), -inf);
    assert!(f(&[-inf, inf], Agg::Quantile(0.25)).is_nan());
    assert_eq!(f(&[inf, 1.0], Agg::Sum), inf);
    assert_eq!(f(&[-inf, 1.0], Agg::Mean), -inf);
    assert!(f(&[inf, -inf], Agg::Sum).is_nan());
    assert!(f(&[inf, 1.0], Agg::Var { ddof: 0 }).is_nan());
    assert!(f(&[inf, 0.0], Agg::Prod).is_nan());
    assert_eq!(f(&[-inf, 2.0], Agg::Prod), -inf);
    assert_eq!(f(&[1.5e308, 1.7e308], Agg::Median), 1.6e308);
    assert_eq!(f(&[-inf, 2.0], Agg::Median), -inf);
    assert_eq!(f(&[-1.7e308, 1.7e308], Agg::Quantile(0.75)), 8.5e307);
    let x = [1e308, 1e308, -1e308, -1e308, 7.0];
    let c = cumulative(&one(5), Values::f64(&x), Cum::Sum, C).unwrap();
    assert_eq!(floats(&c), [Some(1e308), Some(inf), Some(1e308), Some(0.0), Some(7.0)]);
    let c = pct_change(&one(4), Values::f64(&[-1e308, 1e308, -0.0, 5.0]), 1, C).unwrap();
    assert_eq!(floats(&c), [None, Some(-2.0), Some(-1.0), Some(inf)]);
    // a difference of integers beyond i64: (2^64 - 1) / -2^63 and (1 - 2^64) / (2^63 - 1)
    let c = pct_change(&one(3), Values::i64(&[i64::MIN, i64::MAX, i64::MIN]), 1, C).unwrap();
    assert_eq!(floats(&c), [None, Some(-2.0), Some(-2.0)]);
}

#[test]
fn large_integers() {
    let (lo, hi, b) = (i64::MIN, i64::MAX, 1i64 << 60);
    let v = |x: &[i64], a| aggregate(&one(x.len()), Values::i64(x), a, &O, C);
    assert_eq!(ints(&v(&[hi, 1, -1], Agg::Sum).unwrap()), [Some(hi)]);
    assert_eq!(v(&[hi, 1], Agg::Sum), Err(Error::Overflow { group: 0 }));
    assert_eq!(ints(&v(&[1 << 62, 2, -1], Agg::Prod).unwrap()), [Some(lo)]);
    assert_eq!(v(&[1 << 62, 2], Agg::Prod), Err(Error::Overflow { group: 0 }));
    assert_eq!(ints(&v(&[hi, hi, hi, 0], Agg::Prod).unwrap()), [Some(0)]);
    // f64 can't tell these cells apart
    assert_eq!(floats(&v(&[b, b + 1], Agg::Var { ddof: 1 }).unwrap()), [Some(0.5)]);
    assert_eq!(floats(&v(&[lo, hi], Agg::Mean).unwrap()), [Some(-0.5)]);
    let tie = (1i64 << 53) + 1;
    assert_eq!(floats(&v(&[tie], Agg::Mean).unwrap()), [Some(9007199254740992.0)]);
    assert_eq!(floats(&v(&[lo, hi], Agg::Median).unwrap()), [Some(-0.5)]);
    assert_eq!(floats(&v(&[lo, hi], Agg::Quantile(0.25)).unwrap()), [Some(-4611686018427387904.0)]);
    assert_eq!(ints(&v(&[b, b + 1, b], Agg::Nunique).unwrap()), [Some(2)]);
    let r = |x: &[i64], c| cumulative(&one(x.len()), Values::i64(x), c, C);
    assert_eq!(r(&[hi, 1, -1], Cum::Sum), Err(Error::Overflow { group: 0 }));
    assert_eq!(r(&[hi, 2, 0], Cum::Prod), Err(Error::Overflow { group: 0 }));
    // the smallest group with an overflow is named, not the first one met
    let g = Grouping::from_ids(vec![1, 1, 0, 0], 2, C).unwrap();
    let x = [hi, 1, hi, 1];
    let e = Err(Error::Overflow { group: 0 });
    assert_eq!(aggregate(&g, Values::i64(&x), Agg::Sum, &O, C), e);
    assert_eq!(cumulative(&g, Values::i64(&x), Cum::Sum, C), e);
    for k in [2, 9] {
        // rows 0 and k in group 1, 1 and k + 1 in group 0
        let ids: Vec<i32> = (0..2 * k).map(|i| 1 - (i % 2) as i32).collect();
        let g = Grouping::from_ids(ids, 2, C).unwrap();
        let x: Vec<i64> = (0..2 * k).map(|i| if i < 2 { lo } else { 1 }).collect();
        assert_eq!(diff(&g, Values::i64(&x), k as i64 - 1, C), e);
    }
    let x = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
    let d = |k| ints(&diff(&one(11), Values::i64(&x), k, C).unwrap()).into_iter().flatten().collect::<Vec<_>>();
    assert_eq!(d(3), [7, 14, 28, 56, 112, 224, 448, 896]);
    assert_eq!(d(-8), [-255, -510, -1020]);
    assert_eq!(d(9), [511, 1022]);
    assert_eq!(d(-9), [-511, -1022]);
}

#[test]
fn products_of_levels() {
    // a factor with 3 levels, 1 unused; a bool; nulls
    let ok = [true, true, false, true];
    let keys = [KeyColumn { key: Key::Code { codes: &[2, 0, 5, 2], levels: 3 }, valid: Some(&ok) }, Key::Bool(&[true, true, true, false]).into()];
    let p = group_product(4, &keys, &GroupOptions { order: Order::Sorted, ..Default::default() }, 8, C).unwrap();
    assert_eq!(p.levels, [vec![Level::Row(1), Level::Unused(1), Level::Row(0), Level::Null(2)], vec![Level::Row(3), Level::Row(0)]]);
    assert_eq!(p.grouping.ids(), [5, 1, 7, 4]);
    assert_eq!(p.grouping.rep(), [NO_ROW, 1, NO_ROW, NO_ROW, 3, 0, NO_ROW, 2]);
    let p = group_product(4, &keys, &GroupOptions::default(), 8, C).unwrap();
    assert_eq!(p.levels[0], [Level::Row(0), Level::Row(1), Level::Null(2), Level::Unused(1)]);
    assert_eq!(p.grouping.ids(), [0, 2, 4, 1]);
    assert_eq!(group_product(4, &keys, &GroupOptions::default(), 7, C), Err(Error::TooManyGroups { limit: 7 }));
    // empty groups
    let g = &p.grouping;
    let agg = |a| aggregate(g, Values::i64(&[1, 2, 3, 4]), a, &O, C).unwrap();
    assert_eq!(ints(&agg(Agg::Sum))[5], Some(0));
    assert_eq!(ints(&agg(Agg::Prod))[5], Some(1));
    assert_eq!(ints(&agg(Agg::Max))[5], None);
    assert_eq!(floats(&agg(Agg::Median))[5], None);
    // 16 keys with 2^32 - 1 levels: refused before anything is allocated
    let huge = [KeyColumn::from(Key::Code { codes: &[0], levels: u32::MAX as usize }); 16];
    assert_eq!(group_product(1, &huge, &GroupOptions::default(), usize::MAX, C), Err(Error::TooManyGroups { limit: MAX_ROWS }));
}

#[test]
fn keys_order_and_equality() {
    let sorted = GroupOptions { order: Order::Sorted, ..Default::default() };
    let odd_nan = f64::from_bits(0xfff8_0000_0000_1234);
    let x = [NAN, 1.0, -0.0, f64::INFINITY, 0.0, odd_nan, -5e-324, f64::NEG_INFINITY];
    let g = group(8, &[Key::F64(&x).into()], &sorted, C).unwrap();
    assert_eq!(g.ids(), [5, 3, 2, 4, 2, 5, 1, 0]);
    let g = group(8, &[Key::F64(&x).into()], &GroupOptions { nan_is_null: true, nulls: Nulls::Drop, ..sorted }, C).unwrap();
    assert_eq!(g.ids(), [-1, 3, 2, 4, 2, -1, 1, 0]);
    let g = group(3, &[Key::I64(&[i64::MAX, i64::MIN, 0]).into()], &sorted, C).unwrap();
    assert_eq!(g.ids(), [2, 0, 1]);
    let g = group(3, &[Key::Bool(&[true, true, false]).into(), Key::I64(&[3, 1, 2]).into()], &sorted, C).unwrap();
    assert_eq!((g.ids(), g.rep()), (&[2, 1, 0][..], &[2, 1, 0][..]));
}

#[test]
fn errors() {
    let x = [1i64, 2];
    let k = KeyColumn::from(Key::I64(&x));
    let d = GroupOptions::default();
    assert_eq!(group(2, &[], &d, C), Err(Error::KeyCount));
    // as many keys as the caller likes: 40 bits of a number, the last key alone telling two rows apart
    let bits: Vec<Vec<bool>> = (0..40).map(|b| [0u64, 1 << 39, 5, 5 | 1 << 39, 5].iter().map(|x| x >> b & 1 == 1).collect()).collect();
    let many: Vec<KeyColumn> = bits.iter().map(|b| Key::Bool(b).into()).collect();
    assert_eq!(group(5, &many, &d, C).unwrap().ids(), [0, 1, 2, 3, 2]);
    let sorted = GroupOptions { order: Order::Sorted, ..d };
    assert_eq!(group(5, &many, &sorted, C).unwrap().ids(), [0, 1, 2, 3, 2]);
    assert_eq!(group(3, &[k], &d, C), Err(Error::Length { expected: 3, got: 2 }));
    assert_eq!(group(MAX_ROWS + 1, &[k], &d, C), Err(Error::TooManyRows));
    assert_eq!(group(MAX_ROWS, &[k], &d, C), Err(Error::Length { expected: MAX_ROWS, got: 2 }));
    let code = KeyColumn::from(Key::Code { codes: &[0, 3], levels: 3 });
    assert_eq!(group(2, &[k, code], &d, C), Err(Error::BadCode { key: 1, row: 1 }));
    assert_eq!(Grouping::from_ids(vec![0, -2], 1, C), Err(Error::BadId { row: 1 }));
    assert_eq!(Grouping::from_ids(vec![0, 1], 1, C), Err(Error::BadId { row: 1 }));
    assert_eq!(Grouping::from_ids(vec![], MAX_ROWS + 1, C), Err(Error::TooManyRows));
    assert_eq!(Grouping::from_ids(vec![-1, 1, 1], 3, C).unwrap().rep(), [NO_ROW, 1, NO_ROW]);
    let g = one(2);
    let v = Values::i64(&x);
    for p in [-0.1, 1.1, NAN] {
        assert_eq!(aggregate(&g, v, Agg::Quantile(p), &O, C), Err(Error::BadProbability));
        assert_eq!(quantiles(&g, v, &[0.5, p], &O, C), Err(Error::BadProbability));
    }
    let short = Err(Error::Length { expected: 2, got: 1 });
    assert_eq!(aggregate(&g, Values::i64(&x[..1]), Agg::Sum, &O, C), short);
    assert_eq!(aggregate(&g, v.with_valid(&[true]), Agg::Sum, &O, C), short);
    assert_eq!(broadcast(&g, &Column { data: Data::I64(vec![]), valid: vec![] }, C), Err(Error::Length { expected: 1, got: 0 }));
    assert_eq!(Error::Overflow { group: 3 }.to_string(), "integer overflow in group 3");
    for k in [i64::MIN, i64::MAX] {
        assert_eq!(ints(&shift(&g, v, k, C).unwrap()), [None, None]);
        assert_eq!(ints(&aggregate(&g, v, Agg::Nth(k), &O, C).unwrap()), [None]);
        assert_eq!(ints(&aggregate(&g, v, Agg::NthRow(k), &O, C).unwrap()), [None]);
    }
    // no rows
    let e = group(0, &[Key::I64(&[]).into()], &d, C).unwrap();
    assert_eq!((e.groups(), aggregate(&e, Values::f64(&[]), Agg::Median, &O, C).unwrap().is_empty()), (0, true));
}

fn noise(n: usize) -> Vec<i64> {
    let mut s = 1u64;
    (0..n).map(|_| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 20) as i64
    }).collect()
}

/// The last bits: correctly rounded values (check/make_fixed.py).
#[test]
fn last_bits() {
    let fives = |n: usize| Grouping::from_ids((0..n).map(|i| (i / 5) as i32).collect(), n / 5, C).unwrap();
    let near = |v: Values, n: usize, a: Agg, want: &[f64], ulps: f64| {
        let got = floats(&aggregate(&fives(n), v, a, &O, C).unwrap());
        assert_eq!(got.len(), want.len());
        for (g, (a, b)) in got.iter().zip(want).enumerate() {
            let a = a.unwrap();
            let ulp = f64::from_bits(b.abs().to_bits() + 1) - b.abs();
            assert!((a - b).abs() <= ulps * ulp, "group {g}: {a:e} for {b:e}");
        }
    };
    let (f, i) = (Values::f64(&fixed::CELLS_F), Values::i64(&fixed::CELLS_I));
    let (nf, ni) = (fixed::CELLS_F.len(), fixed::CELLS_I.len());
    near(f, nf, Agg::Sum, &fixed::SUM_F, 0.0);
    near(f, nf, Agg::Var { ddof: 1 }, &fixed::VAR_F, 0.0);
    near(f, nf, Agg::Var { ddof: 0 }, &fixed::VAR0_F, 0.0);
    near(i, ni, Agg::Var { ddof: 2 }, &fixed::VAR2_I, 0.0);
    near(f, nf, Agg::Prod, &fixed::PROD_F, 0.0);
    near(f, nf, Agg::Quantile(0.3), &fixed::QUANT_F, 0.0);
    near(f, nf, Agg::Skew, &fixed::SKEW_F, 4.0);
    let mut next = fixed::CELLS_F;
    next.rotate_left(1);
    let c = floats(&covariance(&fives(nf), f, Values::f64(&next), 1, &O, C).unwrap());
    assert_eq!(c, fixed::COV_F.map(Some));
    near(i, ni, Agg::Mean, &fixed::MEAN_I, 0.0);
    near(i, ni, Agg::Var { ddof: 1 }, &fixed::VAR_I, 0.0);
    near(i, ni, Agg::Quantile(0.3), &fixed::QUANT_I, 0.0);
    near(i, ni, Agg::Skew, &fixed::SKEW_I, 4.0);
}

/// Sizes that use the merges, the selection rounds and the growing hash table, against plain sorts.
#[test]
fn large_groups() {
    let n = 300_000;
    let x = noise(n);
    let g = one(n);
    let mut s = x.clone();
    s.sort_unstable();
    let v = Values::i64(&x);
    let mid = |a: usize| (s[a] as i128 + s[a + 1] as i128) as f64 / 2.0;
    assert_eq!(floats(&aggregate(&g, v, Agg::Median, &O, C).unwrap()), [Some(mid(n / 2 - 1))]);
    assert_eq!(floats(&quantiles(&g, v, &[0.5], &O, C).unwrap()[0]), [Some(mid(n / 2 - 1))]);
    assert_eq!(ints(&aggregate(&g, v, Agg::Nunique, &O, C).unwrap()), [Some(n as i64)]);
    // the order statistic is the first of a block of equal cells
    let block: Vec<i64> = (0..100_001).map(|i| (i * 7 % 100_001 >= 40_000) as i64).collect();
    assert_eq!(floats(&aggregate(&one(100_001), Values::i64(&block), Agg::Quantile(0.4), &O, C).unwrap()), [Some(1.0)]);
    // and the first after the block of the pivot
    let block: Vec<i64> = (0..100_001).map(|i| (i * 7 % 100_001 >= 60_000) as i64).collect();
    assert_eq!(floats(&aggregate(&one(100_001), Values::i64(&block), Agg::Quantile(0.6), &O, C).unwrap()), [Some(1.0)]);
    let few: Vec<i64> = x.iter().map(|a| a % 3).collect();
    assert_eq!(floats(&aggregate(&g, Values::i64(&few), Agg::Median, &O, C).unwrap()), [Some(1.0)]);
    let r = ints(&rank(&g, v, RankMethod::Ordinal, false, C).unwrap());
    assert!((0..n).all(|i| s[r[i].unwrap() as usize - 1] == x[i]));
    let g = group(n, &[Key::I64(&x).into()], &GroupOptions { order: Order::Sorted, ..Default::default() }, C).unwrap();
    assert_eq!(g.groups(), n);
    assert!((0..n).all(|i| s[g.ids()[i] as usize] == x[i]));
}

/// Every function stops, wherever the request comes, and no loop forgets to ask: the number of questions is fixed.
/// (These numbers were read off a run; `questions_asked` below has some that are derived.)
#[test]
fn cancelling() {
    let n = 200_000;
    let x = noise(n);
    let few: Vec<i64> = x.iter().map(|a| a % 5).collect();
    let fl: Vec<f64> = x.iter().map(|&a| a as f64).collect();
    let big: Vec<f64> = few.iter().map(|&a| if a > 2 { 1.7e308 } else { -1.7e308 }).collect();
    let yes: Vec<bool> = few.iter().map(|&a| a > 1).collect();
    let g = Grouping::from_ids(few.iter().map(|&a| a as i32).collect(), 5, C).unwrap();
    let (v, w, b, h) = (Values::i64(&few), Values::f64(&fl), Values::bool(&yes), Values::f64(&big));
    let codes: Vec<u32> = few.iter().map(|&a| a as u32).collect();
    let text = ["c", "b", "a", "b", "e"];
    let keys = [Key::I64(&x).into(), Key::Text { codes: &codes, levels: &text }.into(), Key::Code { codes: &codes, levels: 7 }.into()];
    let d = GroupOptions { order: Order::Sorted, ..Default::default() };
    let one = one(n);
    let agg = |g, v, a| move |c: Cancel| aggregate(g, v, a, &O, c).err();
    let cum = |g, v, f| move |c: Cancel| cumulative(g, v, f, c).err();
    type Call<'a> = Box<dyn Fn(Cancel) -> Option<Error> + 'a>;
    let calls: Vec<(usize, Call)> = vec![
        (130, Box::new(|c| group(n, &keys, &d, c).err())),
        (37, Box::new(|c| group(n, &keys[1..], &GroupOptions::default(), c).err())),
        (65, Box::new(|c| group_product(n, &keys[1..], &d, 99, c).err())),
        (9, Box::new(|c| ragged(&g, c).err())),
        (4, Box::new(|c| Grouping::from_ids(g.ids().to_vec(), 5, c).err())),
        (4, Box::new(agg(&g, w, Agg::Size))),
        (5, Box::new(agg(&g, w, Agg::Count))),
        (7, Box::new(agg(&g, w, Agg::Sum))),
        (5, Box::new(agg(&g, v, Agg::Sum))),
        (11, Box::new(agg(&one, h, Agg::Mean))),
        (6, Box::new(agg(&g, v, Agg::Mean))),
        (6, Box::new(agg(&g, w, Agg::Prod))),
        (9, Box::new(agg(&one, b, Agg::Prod))),
        (13, Box::new(agg(&g, w, Agg::Skew))),
        (12, Box::new(agg(&g, v, Agg::Var { ddof: 1 }))),
        (13, Box::new(agg(&g, w, Agg::Sd { ddof: 1 }))),
        (23, Box::new(agg(&one, w, Agg::Median))),
        (33, Box::new(agg(&g, w, Agg::Nunique))),
        (11, Box::new(agg(&g, w, Agg::Nth(-2)))),
        (11, Box::new(agg(&g, w, Agg::NthRow(1)))),
        (6, Box::new(agg(&g, w, Agg::Last))),
        (10, Box::new(agg(&g, b, Agg::Max))),
        (5, Box::new(agg(&g, w, Agg::IdxMin))),
        (6, Box::new(agg(&g, w, Agg::Any))),
        (29, Box::new(|c| quantiles(&one, w, &[0.1], &O, c).err())),
        (26, Box::new(|c| quantiles(&g, b, &[0.1], &O, c).err())),
        (24, Box::new(|c| mode(&g, v, &O, c).err())),
        (29, Box::new(|c| mode(&one, v, &O, c).err())),
        (31, Box::new(|c| correlation(&g, v, w, &O, c).err())),
        (38, Box::new(|c| covariance(&g, b, b, 1, &O, c).err())),
        (14, Box::new(|c| transform(&g, w, Agg::Max, &O, c).err())),
        (20, Box::new(|c| zscore(&g, w, 1, &O, c).err())),
        (19, Box::new(|c| zscore(&g, v, 1, &O, c).err())),
        (4, Box::new(cum(&g, v, Cum::Sum))),
        (12, Box::new(cum(&g, h, Cum::Sum))),
        (8, Box::new(cum(&g, w, Cum::Prod))),
        (8, Box::new(cum(&g, b, Cum::Prod))),
        (8, Box::new(cum(&g, w, Cum::Max))),
        (4, Box::new(|c| cumcount(&g, c).err())),
        (17, Box::new(|c| shift(&g, w, 9, c).err())),
        (12, Box::new(|c| shift(&g, b, -1, c).err())),
        (4, Box::new(|c| diff(&g, v, 1, c).err())),
        (8, Box::new(|c| diff(&g, w, 1, c).err())),
        (8, Box::new(|c| pct_change(&g, w, 1, c).err())),
        (8, Box::new(|c| pct_change(&g, v, 1, c).err())),
        (34, Box::new(|c| rank(&one, w, RankMethod::Dense, true, c).err())),
        (31, Box::new(|c| rank(&g, v, RankMethod::Average, false, c).err())),
    ];
    for (j, (want, call)) in calls.iter().enumerate() {
        let asked = Cell::new(0);
        assert_eq!(call(&|| { asked.set(asked.get() + 1); false }), None);
        let total = asked.get();
        assert_eq!(total, *want, "call {j}");
        for at in [1, total / 2, total] {
            let asked = Cell::new(0);
            assert_eq!(call(&|| { asked.set(asked.get() + 1); asked.get() >= at }), Some(Error::Cancelled), "call {j}");
        }
    }
}

/// Every loop asks: the exact number of questions of some calls, so that a loop that stops asking is seen.
/// Each loop over m cells asks ceil(m / 2^16) times.
#[test]
fn questions_asked() {
    const S: usize = 1 << 16;
    let asked = |call: &dyn Fn(Cancel)| {
        let n = Cell::new(0);
        call(&|| {
            n.set(n.get() + 1);
            false
        });
        n.get()
    };
    let d = GroupOptions::default();
    let sorted = GroupOptions { order: Order::Sorted, ..d };
    // distinct keys: smallest and largest code 5, numbers 5, output 5, and the table rehashes
    // 2^10, 2^12, 2^14, 2^16 and 2^18 entries: 1 + 1 + 1 + 1 + 4
    let x = noise(5 * S);
    assert_eq!(asked(&|c| drop(group(x.len(), &[Key::I64(&x).into()], &d, c).unwrap())), 23);
    // a row and many levels: 14 loops, of which those over the
    // levels (the unused codes, the positions, the result) ask 10 times instead of once
    let code = [Key::Code { codes: &[1], levels: 10 * S }.into()];
    let first = asked(&|c| drop(group_product(1, &code, &d, usize::MAX, c).unwrap()));
    let none = [Key::Code { codes: &[1], levels: 2 }.into()];
    let few = asked(&|c| drop(group_product(1, &none, &d, usize::MAX, c).unwrap()));
    assert_eq!((few, first), (14, 14 + 3 * 9));
    // many used levels: the loops over them ask too
    let codes: Vec<u32> = (0..3 * S as u32).collect();
    let code = [Key::Code { codes: &codes, levels: 3 * S }.into()];
    assert_eq!(asked(&|c| drop(group_product(3 * S, &code, &d, usize::MAX, c).unwrap())), 14 * 3);
    // equal texts: 7 loops over the one row or group, the pieces 3, the merges 1 + 2, the ranks 3
    let text = vec!["a"; 3 * S];
    let key = [Key::Text { codes: &[7], levels: &text }.into()];
    assert_eq!(asked(&|c| drop(group(1, &key, &sorted, c).unwrap())), 7 + 3 + 3 + 3);
    // bool columns: to numbers, the pass, the result (here 2 loops over the one group)
    let yes = vec![true; 3 * S];
    let g = one(3 * S);
    let v = Values::bool(&yes);
    assert_eq!(asked(&|c| drop(aggregate(&g, v, Agg::Max, &O, c).unwrap())), 3 + 3 + 2);
    assert_eq!(asked(&|c| drop(cumulative(&g, v, Cum::Max, c).unwrap())), 3 + 3 + 3);
    let f = vec![1.0; 3 * S];
    // the pass, the flags
    assert_eq!(asked(&|c| drop(shift(&g, Values::f64(&f), 1, c).unwrap())), 3 + 3);
    // mean, moments, result, flags, and 4 loops over the group
    assert_eq!(asked(&|c| drop(zscore(&g, Values::f64(&f), 1, &O, c).unwrap())), 4 * 3 + 4);
    // one block of ties: to numbers 3, gather 3 + 1 + 3, start 2, pieces 3, merges 3, the block 3, its ranks 3, the result 3 + 3
    assert_eq!(asked(&|c| drop(rank(&g, v, RankMethod::Min, false, c).unwrap())), 30);
    // groups of 40000 cells: two of them are more than 2^16, so each group asks: counts 3, gather 3 + 1 + 3,
    // sorting 5, runs 5, the result 2
    let ids = (0..3 * S).map(|i| (i / 40000) as i32).collect();
    let g = Grouping::from_ids(ids, 5, C).unwrap();
    assert_eq!(asked(&|c| drop(mode(&g, Values::f64(&f), &O, c).unwrap())), 22);
    // groups without rows: the offsets 3 S + 1, and a turn for each group
    let g = Grouping::from_ids(vec![], 3 * S, C).unwrap();
    assert_eq!(asked(&|c| drop(shift(&g, Values::f64(&[]), 9, c).unwrap())), 4 + 3);
}

/// A median, quantile or mode that is zero is +0.0, also when a negative value underflows.
#[test]
fn zeros_are_positive() {
    let tiny = 5e-324;
    let g = one(2);
    for (x, p) in [([-tiny, 0.0], 0.5), ([-tiny, 0.0], 0.75), ([-tiny, tiny], 0.3), ([-0.0, -0.0], 0.5), ([-0.0, -0.0], 0.3)] {
        let v = Values::f64(&x);
        let q = aggregate(&g, v, Agg::Quantile(p), &O, C).unwrap();
        for c in [&q, &quantiles(&g, v, &[p], &O, C).unwrap()[0]] {
            let Data::F64(c) = &c.data else { panic!() };
            assert_eq!(c[0].to_bits(), 0, "{x:?} {p}");
        }
    }
    assert_eq!(f(&[-tiny, 0.0], Agg::Median).to_bits(), 0);
    assert_eq!(f(&[-0.0, -0.0], Agg::Mode).to_bits(), 0);
    // these give a cell as it is, the first one among equals
    let minus = (-0.0f64).to_bits();
    for a in [Agg::Min, Agg::Max, Agg::First] {
        assert_eq!((f(&[-0.0, 0.0], a).to_bits(), f(&[0.0, -0.0], a).to_bits()), (minus, 0), "{a:?}");
    }
}

#[test]
fn infinite_changes() {
    let inf = f64::INFINITY;
    let x = [1.0, inf, 1.0, -inf, -inf, 0.0, inf];
    let v = Values::f64(&x);
    let c = floats(&pct_change(&one(7), v, 1, C).unwrap());
    assert_eq!(c, [None, Some(inf), None, Some(-inf), None, None, Some(inf)]);
    let c = floats(&cumulative(&one(3), Values::f64(&x[..3]), Cum::Sum, C).unwrap());
    assert_eq!(c, [Some(1.0), Some(inf), Some(inf)]);
    let b = 1i64 << 60;
    assert_eq!(ints(&diff(&one(2), Values::i64(&[b, b + 1]), 1, C).unwrap()), [None, Some(1)]);
    assert_eq!(ints(&shift(&one(2), Values::i64(&[b + 1, b]), 1, C).unwrap()), [None, Some(b + 1)]);
}

#[test]
fn names_and_columns() {
    assert_eq!((MAX_ROWS, NO_ROW, never()), (2_147_483_646, 4_294_967_295, false));
    for (e, t) in [
        (Error::KeyCount, "group by needs at least one key column"),
        (Error::Length { expected: 3, got: 2 }, "a column has 2 cells, expected 3"),
        (Error::TooManyRows, "too many rows or groups (the limit is 2147483646)"),
        (Error::BadCode { key: 1, row: 2 }, "key 1, row 2: the code has no level"),
        (Error::BadId { row: 4 }, "row 4: group number out of range"),
        (Error::BadProbability, "a probability must be in [0, 1]"),
        (Error::TooManyGroups { limit: 5 }, "the product of the levels has more than 5 groups"),
        (Error::OutOfMemory, "out of memory"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), t);
    }
    // the columns themselves: what a missing cell holds, and a column as input
    let ok = [true, false];
    let g = Grouping::from_ids(vec![0, 1], 2, C).unwrap();
    let c = aggregate(&g, Values::i64(&[5, 6]).with_valid(&ok), Agg::Max, &O, C).unwrap();
    assert_eq!(c, Column { data: Data::I64(vec![5, 0]), valid: ok.to_vec() });
    let c = aggregate(&g, Values::bool(&[true, true]).with_valid(&ok), Agg::Last, &O, C).unwrap();
    assert_eq!((c.len(), c.is_empty()), (2, false));
    assert_eq!(c, Column { data: Data::Bool(vec![true, false]), valid: ok.to_vec() });
    assert_eq!(ints(&aggregate(&g, c.as_values(), Agg::Count, &O, C).unwrap()), [Some(1), Some(0)]);
}

/// Groups without a valid cell, for every aggregate (the table in SPEC.md): group 1 has a missing cell, group 2 no row.
#[test]
fn empty_groups() {
    let g = Grouping::from_ids(vec![0, 1, -1], 3, C).unwrap();
    assert_eq!(g.rep(), [0, 1, NO_ROW]);
    let ok = [true, false, true];
    let (i, f, b) = ([7, 8, 9], [7.0, 8.0, 9.0], [true; 3]);
    use Agg::*;
    for v in [Values::i64(&i), Values::f64(&f), Values::bool(&b)] {
        let v = v.with_valid(&ok);
        for a in [Mean, Var { ddof: 0 }, Sd { ddof: 0 }, Min, Max, IdxMin, IdxMax, First, Last, Nth(0), Nth(-1), NthRow(0), Median, Quantile(0.3), Mode, Skew] {
            let c = aggregate(&g, v, a, &O, C).unwrap();
            assert_eq!(c.valid, [a != Skew, false, false], "{a:?}");
            let zeros = match &c.data {
                Data::I64(x) => x[1..] == [0, 0],
                Data::F64(x) => x[1].is_nan() && x[2].is_nan(),
                Data::Bool(x) => x[1..] == [false, false],
            };
            assert!(zeros, "{a:?}");
        }
        for (a, w) in [(Count, 0), (Sum, 0), (Prod, 1), (Any, 0), (All, 1), (Nunique, 0)] {
            let c = aggregate(&g, v, a, &O, C).unwrap();
            let x = if let Data::F64(x) = &c.data { x[1..].iter().map(|&x| Some(x as i64)).collect() } else { ints(&c)[1..].to_vec() };
            assert_eq!(x, [Some(w); 2], "{a:?}");
        }
        assert_eq!(ints(&aggregate(&g, v, Size, &O, C).unwrap()), [Some(1), Some(1), Some(0)]);
        assert_eq!(mode(&g, v, &O, C).unwrap().1, [1, 0, 0]);
        assert_eq!(quantiles(&g, v, &[0.3], &O, C).unwrap()[0].valid, [true, false, false]);
        assert_eq!(covariance(&g, v, v, 0, &O, C).unwrap().valid, [true, false, false]);
        assert_eq!(correlation(&g, v, v, &O, C).unwrap().valid, [false; 3]);
    }
}

/// Cases that the tests above leave out; the numbers are by hand unless said otherwise.
#[test]
fn corners() {
    let inf = f64::INFINITY;
    // three cells have a G1: 1.63005... from 40 digits (mpmath)
    assert!((f(&[1.0, 2.0, 9.0], Agg::Skew) - 1.6300591617118863).abs() < 1e-15);
    // the end points don't look at the next cell
    let q = quantiles(&one(2), Values::f64(&[1.0, inf]), &[0.0, 1.0], &O, C).unwrap();
    assert_eq!((floats(&q[0]), floats(&q[1])), (vec![Some(1.0)], vec![Some(inf)]));
    // one infinite side, one constant side
    let (x, y, z) = ([1.0, inf, 3.0], [1.0, 2.0, 4.0], [0.1; 3]);
    let pair = |x, y| {
        let (x, y) = (Values::f64(x), Values::f64(y));
        [covariance(&one(3), x, y, 0, &O, C), correlation(&one(3), x, y, &O, C)].map(|c| floats(&c.unwrap())[0])
    };
    assert_eq!([pair(&x, &y), pair(&y, &x)], [[None, None]; 2]);
    assert_eq!([pair(&z, &y), pair(&y, &z)], [[Some(0.0), None]; 2]);
    // partial sums that overflow, beside a dropped row and another group
    let g = Grouping::from_ids(vec![-1, 0, 1, 0, 0], 2, C).unwrap();
    let v = Values::f64(&[5.0, 1.5e308, 2.0, 1.5e308, -1.5e308]);
    assert_eq!(floats(&aggregate(&g, v, Agg::Sum, &O, C).unwrap()), [Some(1.5e308), Some(2.0)]);
    // deviations on both sides of 2^53: 2 (2^56)^2 / 2
    let (a, d) = (1i64 << 60, 1i64 << 56);
    let c = aggregate(&one(3), Values::i64(&[a - d, a, a + d]), Agg::Var { ddof: 1 }, &O, C).unwrap();
    assert_eq!(floats(&c), [Some(2f64.powi(112))]);
    // nulls among keys that need the hash table
    let far = [1i64 << 40, 0, 7, 0, 1 << 40];
    let key = [KeyColumn { key: Key::I64(&far), valid: Some(&[true, false, true, false, true]) }];
    let g = group(5, &key, &GroupOptions::default(), C).unwrap();
    assert_eq!((g.ids(), g.rep()), (&[0, 1, 2, 1, 0][..], &[0, 1, 2][..]));
    // as many levels as allowed
    let key = [Key::Code { codes: &[0], levels: 3 }.into()];
    assert_eq!(group_product(1, &key, &GroupOptions::default(), 3, C).unwrap().grouping.groups(), 3);
    // running extremes keep the first of equal cells
    let zeros = Values::f64(&[-0.0, 0.0]);
    for f in [Cum::Min, Cum::Max] {
        let Data::F64(c) = cumulative(&one(2), zeros, f, C).unwrap().data else { panic!() };
        assert_eq!(c[1].to_bits(), (-0.0f64).to_bits());
    }
}

/// By hand: truth is "not 0", also below 0, and as many cells or pairs as ddof give no variance.
#[test]
fn signs_and_ddof() {
    let g = Grouping::from_ids(vec![0, 0, 1, 1], 2, C).unwrap();
    for v in [Values::i64(&[0, -3, -1, -2]), Values::f64(&[-0.0, -3.0, -1.0, f64::NEG_INFINITY])] {
        assert_eq!(ints(&aggregate(&g, v, Agg::Any, &O, C).unwrap()), [Some(1), Some(1)]);
        assert_eq!(ints(&aggregate(&g, v, Agg::All, &O, C).unwrap()), [Some(0), Some(1)]);
    }
    let (x, y) = (Values::f64(&[1.0, 2.0, 1.0, 2.0]), Values::i64(&[3, 5, 5, 3]));
    for (ddof, cov, var) in [(0, Some(0.5), Some(0.25)), (1, Some(1.0), Some(0.5)), (2, None, None), (3, None, None)] {
        assert_eq!(floats(&covariance(&g, x, y, ddof, &O, C).unwrap()), [cov, cov.map(|c: f64| -c)]);
        assert_eq!(floats(&aggregate(&g, x, Agg::Var { ddof }, &O, C).unwrap()), [var; 2]);
        assert_eq!(zscore(&g, x, ddof, &O, C).unwrap().valid, [var.is_some(); 4]);
    }
}

/// By hand: halves and quarters are taken only where a sum or difference overflows, as the smallest cells would vanish.
#[test]
fn smallest_cells() {
    let u = 5e-324;
    assert_eq!(f(&[u, u], Agg::Median), u);
    assert_eq!(f(&[u, 3.0 * u], Agg::Median), 2.0 * u);
    let c = pct_change(&one(3), Values::f64(&[2.0 * u, u, 3.0 * u]), 1, C).unwrap();
    assert_eq!(floats(&c), [None, Some(-0.5), Some(2.0)]);
}

/// What isn't looked at gives no error (SPEC.md, section 7): the code under a null, and the overflow of a missing result.
#[test]
fn errors_that_do_not_count() {
    let ok = [true, false, true];
    for key in [Key::Code { codes: &[0, 9, 1], levels: 2 }, Key::Text { codes: &[0, 9, 1], levels: &["a", "b"] }] {
        let numbers = |nulls| group(3, &[KeyColumn { key, valid: Some(&ok) }], &GroupOptions { nulls, ..Default::default() }, C).unwrap().ids().to_vec();
        assert_eq!((numbers(Nulls::Own), numbers(Nulls::Drop)), (vec![0, 1, 2], vec![0, -1, 1]));
        assert_eq!(group(3, &[key.into()], &GroupOptions::default(), C), Err(Error::BadCode { key: 0, row: 1 }));
    }
    // both groups overflow; group 0 has a missing cell as well
    let g = Grouping::from_ids(vec![0, 0, 0, 1, 1], 2, C).unwrap();
    let v = Values::i64(&[i64::MAX, 2, 0, i64::MAX, 3]).with_valid(&[true, true, false, true, true]);
    for a in [Agg::Sum, Agg::Prod] {
        let run = |propagate, min_count| aggregate(&g, v, a, &AggOptions { propagate, min_count }, C);
        assert_eq!(run(false, 2), Err(Error::Overflow { group: 0 }));
        assert_eq!(run(true, 0), Err(Error::Overflow { group: 1 }));
        assert_eq!(ints(&run(false, 3).unwrap()), [None, None]);
    }
}

/// Cells that are all zeros give exact zeros, with the signs that SPEC.md, section 3 names (by hand).
#[test]
fn sums_and_products_of_zeros() {
    let (p, m) = (0.0f64.to_bits(), (-0.0f64).to_bits());
    let g = Grouping::from_ids(vec![0, 0, 1, 1], 3, C).unwrap();
    let bits = |c: Column| match c.data {
        Data::F64(v) => v.iter().map(|x| x.to_bits()).collect::<Vec<_>>(),
        _ => panic!("not floats"),
    };
    for x in [[-0.0, -0.0, 0.0, -0.0], [1.5, -1.5, -5e-324, 5e-324]] {
        let v = Values::f64(&x);
        assert_eq!(bits(aggregate(&g, v, Agg::Sum, &O, C).unwrap()), [p; 3], "{x:?}");
        assert_eq!(bits(aggregate(&g, v, Agg::Mean, &O, C).unwrap())[..2], [p; 2], "{x:?}");
        let c = bits(cumulative(&g, v, Cum::Sum, C).unwrap());
        assert_eq!((c[1], c[3]), (p, p), "{x:?}");
    }
    let v = Values::f64(&[-0.0, -0.0, 0.0, -2.0]);
    assert_eq!(bits(cumulative(&g, v, Cum::Sum, C).unwrap())[..2], [p; 2]);
    assert_eq!(bits(aggregate(&g, v, Agg::Prod, &O, C).unwrap()), [p, m, 1.0f64.to_bits()]);
    assert_eq!(bits(cumulative(&g, v, Cum::Prod, C).unwrap()), [m, p, p, m]);
    // a negative mean or product that underflows keeps its sign
    assert_eq!(f(&[-5e-324, 0.0], Agg::Mean).to_bits(), m);
    assert_eq!(f(&[-1e-200, 1e-200], Agg::Prod).to_bits(), m);
}

/// Two last bits; the exact values are from check/reference.py (rational arithmetic, 120 digits).
#[test]
fn clipped_and_scaled() {
    // 1 - r = 4e-34 here, and the plain quotient is 1 + 2^-52
    let (x, y) = ([42.3, 50.9, 64.8], [127.39999999999999, 153.2, 194.89999999999998]);
    let r = correlation(&one(3), Values::f64(&x), Values::f64(&y), &O, C).unwrap();
    assert_eq!(floats(&r), [Some(1.0)]);
    let y = y.map(|v| -v);
    let r = correlation(&one(3), Values::f64(&x), Values::f64(&y), &O, C).unwrap();
    assert_eq!(floats(&r), [Some(-1.0)]);
    // subnormal cells
    let x = [9.119588136673e-311, 1.585943698883e-311, 3.555720448494e-311, 8.547520637512e-311];
    assert_eq!(f(&x, Agg::Quantile(0.58)), 7.2496525883677e-311);
}
