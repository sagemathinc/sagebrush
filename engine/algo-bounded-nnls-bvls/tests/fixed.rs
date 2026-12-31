//! Fixed numbers for every public function and every field of `Solution`, without check/. All of them come from check/fixed.py, which
//! works from the definitions in SPEC.md in rational arithmetic (square roots to 60 digits) and calls nothing of this pack. Where
//! another source is meant (published values, by hand), the test says so.
use nnls_bvls::*;

const INF: f64 = f64::INFINITY;

struct Want<'a> {
    x: &'a [f64],
    residual: &'a [f64],
    norm: f64,
    gradient: &'a [f64],
    bound: f64,
    gap: f64,
    /// kkt_ratio, kkt_ratio_backward, change, dual_ratio
    ratios: [f64; 4],
    /// iterations, dropped
    counts: [usize; 2],
    diagonal: f64,
}

fn close(a: f64, b: f64, rel: f64) -> bool {
    (a - b).abs() <= rel * b.abs()
}

fn compare(s: &Solution, w: &Want) {
    let same = |a: &[f64], b: &[f64], what: &str| {
        assert_eq!(a.len(), b.len(), "{what}");
        assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() <= 4e-16 * b.abs()), "{what}: {a:?} {b:?}");
    };
    same(&s.x, w.x, "x");
    // (x is rounded to doubles: that moves the residual and the gradient a little)
    assert!(s.residual.iter().zip(w.residual).all(|(a, b)| (a - b).abs() < 2e-14) && s.residual.len() == w.residual.len(), "{:?}", s.residual);
    assert!(close(s.residual_norm, w.norm, 1e-15), "{:e}", s.residual_norm);
    assert!(s.gradient.iter().zip(w.gradient).all(|(a, b)| (a - b).abs() <= 1e-12 * (1.0 + b.abs())) && s.gradient.len() == w.gradient.len(), "{:?}", s.gradient);
    assert!(close(s.lower_bound, w.bound, 1e-14), "{:e}", s.lower_bound);
    assert!((s.gap - w.gap).abs() <= 1e-13 * (w.gap + w.bound), "{:e}", s.gap);
    let got = [s.kkt_ratio, s.kkt_ratio_backward, s.change, s.dual_ratio];
    for (k, (a, b)) in got.iter().zip(&w.ratios).enumerate() {
        // at an optimum the first two are the rounding of x, change that of w, and dual_ratio at most an eighth but for the rounding of r
        assert!(if *b > 0.0 { close(*a, *b, 1e-12) } else { *a < [0.1, 0.1, 1e-24, 0.3][k] }, "{k}: {a:e} {b:e}");
    }
    assert_eq!([s.iterations, s.dropped], w.counts);
    assert!(close(s.diagonal_ratio, w.diagonal, 1e-14), "{}", s.diagonal_ratio);
}

/// dual + dual_low against the residual of the exact minimiser, given as its nearest double and the rest.
fn words(s: &Solution, hi: &[f64], lo: &[f64]) {
    assert_eq!((s.dual.len(), s.dual_low.len()), (hi.len(), hi.len()));
    for i in 0..hi.len() {
        assert!(((s.dual[i] - hi[i]) + (s.dual_low[i] - lo[i])).abs() < 1e-28 * hi[i].abs().max(1.0), "{i}: {:e} {:e}", s.dual[i], s.dual_low[i]);
    }
}

const A: [f64; 20] = [3.0, 1.0, 0.0, -2.0, 1.0, 1.0, 4.0, 2.0, 0.0, -1.0, 0.0, 2.0, 5.0, 1.0, 1.0, 1.0, 0.0, 1.0, 3.0, 2.0];
const B: [f64; 5] = [7.0, -3.0, 11.0, 5.0, 2.0];
const L: [f64; 4] = [0.0, 0.0, -1.0, 0.5];
const U: [f64; 4] = [INF, 3.0, 1.0, 0.5];
const STATE: [State; 4] = [State::Free, State::AtLower, State::AtUpper, State::Fixed];

fn dense(rows: usize, cols: usize, values: &[f64]) -> Matrix<'_> {
    Matrix::Dense { rows, cols, values }
}

const BOX: Want = Want {
    x: &[0.6333333333333333, 0.0, 1.0, 0.5],
    residual: &[4.6, -5.633333333333334, 5.5, 3.7666666666666666, -0.6333333333333333],
    norm: 9.886017061149214,
    gradient: &[0.0, 6.3, -19.366666666666667, -20.133333333333333],
    bound: 48.86666666666667,
    gap: 0.0,
    ratios: [0.0; 4],
    counts: [2, 1],
    diagonal: 1.0,
};
const BOX_LOW: [f64; 5] = [3.552713678800501e-16, 4.144832625267251e-16, 0.0, 5.921189464667501e-17, -2.960594732333751e-17];

/// One variable of each state; `bvls`, `Prepared::solve` and `Gram::solve`, dense and sparse (rows in descending order).
#[test]
fn every_state() {
    let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
    for c in A.chunks(5) {
        for i in (0..5).rev().filter(|&i| c[i] != 0.0) {
            row.push(i);
            val.push(c[i]);
        }
        ptr.push(row.len());
    }
    let sparse = Matrix::Csc { rows: 5, cols: 4, colptr: &ptr, rowind: &row, values: &val };
    let o = Options::default();
    for a in [dense(5, 4, &A), sparse] {
        let p = Prepared::new(&a).unwrap();
        let g = p.gram(None).unwrap();
        for (s, normal) in [(bvls(&a, &B, &L, &U, &o), false), (p.solve(&B, &L, &U, &o), false), (g.solve(&B, &L, &U, &o), true)] {
            let s = s.unwrap();
            compare(&s, &BOX);
            words(&s, BOX.residual, &BOX_LOW);
            assert_eq!((s.status, s.unique_shown, s.normal_equations), (Status::Optimal, true, normal));
            assert_eq!(s.state, STATE);
            for (a, b) in s.uncertainty.iter().zip([2.1235605876087793e-13, 0.0, 2.220446049250313e-16, 1.1102230246251565e-16]) {
                assert!(close(*a, b, 1e-6), "{:?}", s.uncertainty);
            }
        }
    }
}

/// The same with columns in other units: x_j, the gradient and `uncertainty` follow. The largest gradient is in another column then,
/// so the way there is another one, with one change more.
#[test]
fn units_of_columns() {
    let unit = [1024.0, 1.0, 1.0 / 64.0, 8.0];
    let a: Vec<f64> = (0..20).map(|k| A[k] * unit[k / 5]).collect();
    let by = |v: &[f64]| -> Vec<f64> { v.iter().zip(unit).map(|(v, s)| v / s).collect() };
    let s = bvls(&dense(5, 4, &a), &B, &by(&L), &by(&U), &Options::default()).unwrap();
    compare(&s, &Want { x: &[0.0006184895833333333, 0.0, 64.0, 0.0625], gradient: &[0.0, 6.3, -0.3026041666666667, -161.06666666666666], counts: [3, 2], ..BOX });
    assert!(close(s.uncertainty[0], 2.0737896363366986e-16, 1e-6) && close(s.uncertainty[2], 1.4210854715202004e-14, 1e-6));
    assert_eq!((s.state.as_slice(), s.status), (&STATE[..], Status::Optimal));
}

/// `max_changes` 0 and 1: far from the optimum every ratio is a number that the data give.
#[test]
fn stopped_early() {
    let go = |k: usize| bvls(&dense(5, 4, &A), &B, &L, &U, &Options { max_changes: Some(k), ..Default::default() }).unwrap();
    let s = go(0);
    let residual = [6.5, -3.0, 10.5, 3.5, 1.0];
    compare(&s, &Want {
        x: &[0.0, 0.0, 0.0, 0.5],
        residual: &residual,
        norm: 13.219304066402286,
        gradient: &[-10.5, -14.5, -51.0, -29.5],
        bound: 0.0,
        gap: 87.375,
        ratios: [57206770593007.76, 50434810917828.39, 0.8095238095238095, 227860695432435.8],
        counts: [0, 0],
        diagonal: 1.0,
    });
    assert_eq!((s.dual.as_slice(), s.dual_low.as_slice()), (&residual[..], &[0.0; 5][..]));
    assert_eq!((s.status, &s.bound_scope, s.unique_shown), (Status::Limit, &Scope::Global, false));
    assert_eq!(s.state, [State::AtLower, State::AtLower, State::Free, State::Fixed]);
    assert_eq!(s.uncertainty, [INF; 4]);
    let s = go(1);
    compare(&s, &Want {
        x: &[0.0, 0.0, 1.0, 0.5],
        residual: &[6.5, -5.0, 5.5, 2.5, 0.0],
        norm: 10.18577439373168,
        gradient: &[-9.5, 2.5, -20.0, -19.5],
        bound: 0.0,
        gap: 51.875,
        ratios: [15319199729422.684, 10076256223274.062, 0.3220338983050847, 90644484025465.48],
        counts: [1, 1],
        diagonal: 1.0,
    });
    assert_eq!((s.status, s.state[2]), (Status::Limit, State::AtUpper));
    // Start values: the end of each box that is nearest to 0. The second variable is at its upper bound, with the wrong sign.
    let s = bvls(&dense(3, 2, &[1.0, 2.0, 2.0, 4.0, 0.0, 3.0]), &[10.0, 1.0, -1.0], &[2.0, -INF], &[INF, -1.0], &Options { max_changes: Some(0), ..Default::default() }).unwrap();
    assert_eq!(s.state, [State::AtLower, State::AtUpper]);
    compare(&s, &Want {
        x: &[2.0, -1.0],
        residual: &[12.0, -3.0, -2.0],
        norm: 12.529964086141668,
        gradient: &[-2.0, -42.0],
        bound: 0.0,
        gap: 78.5,
        ratios: [9909395790203.473, 4743238858528.091, 0.09090909090909091, 25588634246423.273],
        counts: [0, 0],
        diagonal: 1.0,
    });
}

/// Lower bounds that are neither 0 nor the value: over the box, and within |x_1| <= R where the box is open on the side that counts.
#[test]
fn bounds_with_a_gap() {
    let go = |a: &[f64], b: &[f64], l: f64, u: f64| bvls(&dense(a.len(), 1, a), b, &[l], &[u], &Options { max_changes: Some(0), ..Default::default() }).unwrap();
    let s = go(&[1.0, 2.0, -2.0, 1.0], &[6.0, 5.0, 8.0, 1.0], 0.0, 1.5);
    assert!(close(s.lower_bound, 61.5, 1e-14) && close(s.gap, 1.5, 1e-13) && s.bound_scope == Scope::Global && s.gradient == [-1.0]);
    assert!(close(s.change, 0.030303030303030304, 1e-14) && close(s.dual_ratio, 8529544748807.758, 1e-14) && close(s.kkt_ratio, 3171863655554.9473, 1e-14));
    for (last, l, u, state) in [(0.015625, 0.0, INF, State::AtLower), (-0.015625, -INF, 0.0, State::AtUpper)] {
        let s = go(&[if last > 0.0 { -1.0 } else { 1.0 }, if last > 0.0 { 1.0 } else { -1.0 }, last], &[10.0, 10.0, 0.5], l, u);
        assert!(close(s.lower_bound, 98.125, 1e-14) && close(s.gap, 2.0, 1e-13), "{s:?}");
        assert_eq!((&s.bound_scope, s.gradient[0], s.state[0]), (&Scope::Within(vec![(0, 256.0)]), -0.5 * last, state));
        assert!(close(s.change, 0.0003904724716907458, 1e-14) && close(s.kkt_ratio, 58600427507.34279, 1e-14));
    }
    // An entry below 2^-40 of its column counts as that much in R; and x = 0 passes as `OptimalBackward`, not as `Optimal`.
    let s = go(&[1.0, -1.0, 2f64.powi(-44)], &[10.0, 10.0, 1.0], 0.0, INF);
    let Scope::Within(list) = &s.bound_scope else { panic!("{s:?}") };
    assert!(list.len() == 1 && list[0].0 == 0 && close(list[0].1, 6219777023950.95, 1e-14), "{list:?}");
    assert!(close(s.lower_bound, 100.14644660940672, 1e-14) && close(s.gap, 0.3535533905932738, 1e-13));
    assert!(close(s.kkt_ratio, 0.42560398340592337, 1e-12) && close(s.change, 2.8421709430403926e-15, 1e-12) && close(s.dual_ratio, 0.8, 1e-12));
    assert_eq!((s.status, s.unique_shown), (Status::OptimalBackward, false));
}

const N: [f64; 30] = [
    1.0, 1.0, 1.0, 1.0, 2.0, 0.0, 1.0, 2.0, 4.0, 1.0, 3.0, 1.0, 2.0, 1.0, 0.0, 3.0, 1.0, 1.0, 1.0, 5.0, 1.0, 0.0, 2.0, 2.0, 0.0, 1.0, 3.0, 1.0, 1.0, 7.0,
];
const C: [f64; 6] = [6.0, 5.0, 3.0, 8.0, 1.0, 2.0];

/// Three free variables of five: `nnls`, and the order in which they are freed (it decides `diagonal_ratio`).
#[test]
fn nonnegative() {
    let want = Want {
        x: &[0.0, 0.33420101229211857, 2.4052060737527117, 0.1673174258857556, 0.0],
        residual: &[0.6880694143167028, 1.0898047722342734, 1.49587852494577, 0.4501807664497469, -2.7424439624005785, -1.0740419378163413],
        norm: 3.574352279151232,
        gradient: &[1.7609544468546638, 0.0, 0.0, 0.0, 4.233116413593637],
        bound: 6.387997107736804,
        gap: 0.0,
        ratios: [0.0; 4],
        counts: [3, 0],
        diagonal: 1.9023143038871575,
    };
    let low = [5.452375114428101e-17, -9.228578373890672e-17, 6.001465894503016e-17, 1.061254402425493e-17, 7.501029603830414e-17, -1.2587344198208571e-17];
    let s = nnls(&dense(6, 5, &N), &C, &Options::default()).unwrap();
    compare(&s, &want);
    words(&s, want.residual, &low);
    assert_eq!((s.status, s.unique_shown), (Status::Optimal, true));
    assert_eq!(s.state, [State::AtLower, State::Free, State::Free, State::Free, State::AtLower]);
    for (a, b) in s.uncertainty.iter().zip([0.0, 8.481506998070303e-14, 3.232414601078288e-13, 2.0233991523284914e-13, 0.0]) {
        assert!(close(*a, b, 1e-6), "{:?}", s.uncertainty);
    }
    // the same with 1e-150 or 2^400 as unit of b
    for e in [-400, 400] {
        let p = 2f64.powi(e);
        let t = nnls(&dense(6, 5, &N), &C.map(|v| v * p), &Options::default()).unwrap();
        assert!((0..5).all(|j| t.x[j] == s.x[j] * p && t.gradient[j] == s.gradient[j] * p && t.uncertainty[j] == s.uncertainty[j] * p));
        assert!((0..6).all(|i| t.residual[i] == s.residual[i] * p && t.dual[i] == s.dual[i] * p && t.dual_low[i] == s.dual_low[i] * p));
        assert!(t.residual_norm == s.residual_norm * p && close(t.lower_bound, s.lower_bound * p * p, 1e-15) && t.kkt_ratio == s.kkt_ratio && t.change == s.change);
    }
    // room for one free column, then for none
    let one = nnls(&dense(6, 5, &N), &C, &Options { max_storage: Some(11), ..Default::default() }).unwrap();
    // (the third column goes first; its own least squares solution, by hand)
    assert_eq!((one.status, one.iterations, one.state[2]), (Status::Storage, 1, State::Free));
    assert!(close(one.x[2], N[12..18].iter().zip(&C).map(|(a, b)| a * b).sum::<f64>() / 16.0, 1e-15));
    let none = nnls(&dense(6, 5, &N), &C, &Options { max_storage: Some(5), ..Default::default() }).unwrap();
    assert_eq!((none.status, none.iterations, none.residual_norm), (Status::Storage, 0, 11.789826122551595));
}

/// No bounds: least squares by three columns.
#[test]
fn no_bounds() {
    let want = Want {
        x: &[-1.6666666666666667, 1.0196078431372548, 2.8823529411764706],
        residual: &[0.8823529411764706, 1.7450980392156863, 0.5882352941176471, 0.0, -1.607843137254902, -1.9019607843137254],
        norm: 3.2206441932644227,
        gradient: &[0.0; 3],
        bound: 5.186274509803922,
        gap: 0.0,
        ratios: [0.0; 4],
        counts: [3, 0],
        diagonal: 3.9157800414902435,
    };
    let s = bvls(&dense(6, 3, &N[..18]), &C, &[-INF; 3], &[INF; 3], &Options::default()).unwrap();
    compare(&s, &want);
    assert_eq!((s.status, s.state.as_slice()), (Status::Optimal, &[State::Free; 3][..]));
    for (a, b) in s.uncertainty.iter().zip([7.097053525144213e-13, 3.7310698790386315e-13, 3.2832560218168554e-13]) {
        assert!(close(*a, b, 1e-6), "{:?}", s.uncertainty);
    }
}

/// `Optimal` with a value far from the optimum, 0: x = b/3 isn't a double. (The value of the double x: integers, by hand.)
#[test]
fn rounding_x_costs() {
    let s = nnls(&dense(1, 1, &[3.0]), &[1e17], &Options::default()).unwrap();
    assert_eq!((s.x[0], s.residual[0], s.status), (33333333333333332.0, 4.0, Status::Optimal));
    assert!(s.uncertainty[0] > 1.34 && s.dual_ratio <= 1.0);
}

/// Right sides of very different size: the small one is below what `residual` holds, and the status says that nothing is claimed.
#[test]
fn right_side_below_the_range() {
    let s = nnls(&dense(2, 2, &[1.0, 0.0, 0.0, 1.0]), &[1e100, 1e-290], &Options::default()).unwrap();
    assert_eq!((s.x.as_slice(), s.status, s.unique_shown), (&[1e100, 0.0][..], Status::Stalled, false));
    assert!(s.residual[0] == 0.0 && s.residual[1] > 0.0 && s.residual[1] < 1e-200);
}

/// x_1 has tiny entries in light rows that may be empty, but the first two rows decide it: the mean of their right sides. Setting it to 0
/// for the sake of the light rows is taken back, since no fewer rows are met then.
#[test]
fn a_variable_that_counts_elsewhere_stays() {
    let a = [
        1.0, 1.0, 1.563153208294862e-50, 2.7218703854619443e-55, 1.410245714509342e-32, 0.0, 0.0, 0.0, 0.0, 3.0, 0.0, 0.0, 3.0, 3.0, 2.0, 0.0, 0.0, 0.0, -2.0, 3.0,
    ];
    let b = [0.19199710353594426, 0.1918800254708874, 0.0, 1.0, 0.0];
    let s = bvls(&dense(5, 4, &a), &b, &[-INF; 4], &[INF; 4], &Options::default()).unwrap();
    assert!((s.x[0] - 0.19193856450341584).abs() < 1e-16, "{:?}", s.x);
    assert!((s.x[1] - 0.5).abs() < 1e-15 && s.x[2].abs() < 1e-40 && (s.x[3] + 0.5).abs() < 1e-15);
}

/// Sparse and dense input give the same answer beyond a few rows, too.
#[test]
fn larger_sparse() {
    let mut z = 88_172_645_463_325_252u64;
    let mut next = |n: u64| {
        z ^= z << 13;
        z ^= z >> 7;
        z ^= z << 17;
        (z >> 20) % n
    };
    for (m, n) in [(150, 60), (300, 120)] {
        let (mut full, mut ptr, mut row, mut val) = (vec![0.0; m * n], vec![0], vec![], vec![]);
        for j in 0..n {
            for i in 0..m {
                if next(8) == 0 {
                    full[i + j * m] = next(19) as f64 - 6.0;
                    row.push(i);
                    val.push(full[i + j * m]);
                }
            }
            ptr.push(row.len());
        }
        let b: Vec<f64> = (0..m).map(|_| next(100) as f64 - 20.0).collect();
        let c = Matrix::Csc { rows: m, cols: n, colptr: &ptr, rowind: &row, values: &val };
        let o = Options::default();
        let (s, t) = (nnls(&c, &b, &o).unwrap(), nnls(&dense(m, n, &full), &b, &o).unwrap());
        assert_eq!((s.status, t.status, s.state == t.state, s.unique_shown), (Status::Optimal, Status::Optimal, true, true));
        assert!(s.state.contains(&State::Free) && s.state.contains(&State::AtLower) && close(s.residual_norm, t.residual_norm, 1e-15));
        assert!((0..n).all(|j| (s.x[j] - t.x[j]).abs() <= s.uncertainty[j].min(1e-10)));
    }
}

/// Sizes have no limit but what a `usize` counts; magnitudes have one, tried on both sides.
#[test]
fn limits_of_size() {
    let o = Options::default();
    let e = |rows: usize, cols: usize| Prepared::new(&dense(rows, cols, &[])).err();
    // (an accepted size is then refused for its missing values)
    let half = usize::MAX / 2;
    assert_eq!([e(10_000, 10_001), e(10_000_001, 1), e(half, 2), e(half, 3)], [Some(Error::Dimension), Some(Error::Dimension), Some(Error::Dimension), Some(Error::TooLarge)]);
    assert_eq!(e(20_000_000, 0), None);
    let c = |rows: usize, cols: usize| Prepared::new(&Matrix::Csc { rows, cols, colptr: &[], rowind: &[], values: &[] }).err();
    assert_eq!([c(10_000_001, 10_000_001), c(1, usize::MAX)], [Some(Error::Dimension); 2]);
    // more variables than the normal equations were once held to
    let n = 10_050;
    let p = Prepared::new(&dense(0, n, &[])).unwrap();
    assert!(p.gram(Some(&|| true)).err() == Some(Error::Cancelled));
    let one = |a: f64, b: f64, x: f64| bvls(&dense(1, 1, &[a]), &[b], &[x], &[x + 1.0], &o).map(|s| s.x[0]);
    assert_eq!([one(1e140, 1e140, 0.0), one(1.0001e140, 1.0, 0.0), one(1.0, 1.0001e140, 0.0)], [Ok(1.0), Err(Error::Range), Err(Error::Range)]);
    // a forced start value: abs(x_j) norm(a_j) up to 2^499, about 1e150
    let forced = |e: i32| bvls(&dense(1, 1, &[2f64.powi(400)]), &[0.0], &[2f64.powi(e)], &[2f64.powi(e)], &o).map(|s| s.residual_norm);
    assert_eq!([forced(98), forced(99)], [Ok(2f64.powi(498)), Err(Error::Range)]);
}

#[test]
fn texts_of_errors() {
    let list = [
        (Error::Dimension, "the sizes of A, b, l and u disagree"),
        (Error::NotFinite, "A and b must be finite and the bounds not NaN"),
        (Error::Bounds(3), "the bounds of variable 3 (counted from 0) admit no value"),
        (Error::Sparse, "invalid sparse matrix: column pointers, row index or duplicate entry"),
        (Error::TooLarge, "the problem is too large"),
        (Error::Range, "magnitudes outside the supported range"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, text) in list {
        assert_eq!(e.to_string(), text);
    }
    assert_eq!(bvls(&dense(1, 2, &[1.0, 1.0]), &[1.0], &[0.0, 2.0], &[1.0, 1.0], &Options::default()).err(), Some(Error::Bounds(1)));
}

/// Published values: the two examples in the documentation of `scipy.optimize.nnls` (SciPy 1.18.1, BSD-3-Clause).
#[test]
fn examples_of_scipy() {
    let a = [1.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let s = nnls(&dense(3, 2, &a), &[2.0, 1.0, 1.0], &Options::default()).unwrap();
    assert!((s.x[0] - 1.5).abs() < 1e-15 && s.x[1] == 1.0 && (s.residual_norm - 0.7071067811865475).abs() < 2e-16);
    let s = nnls(&dense(3, 2, &a), &[-1.0; 3], &Options::default()).unwrap();
    assert_eq!((s.x.as_slice(), s.residual_norm), (&[0.0, 0.0][..], 1.7320508075688772));
}

/// Bounds a few of the smallest numbers apart: x moves by nothing that counts, but the gradient, small beside b, says at which end it is.
#[test]
fn a_box_of_the_smallest_numbers() {
    let tiny = f64::from_bits(2);
    for (l, u) in [(0.0, tiny), (-tiny, 0.0), (1e-310, 2e-310)] {
        for g in [2f64.powi(-20), 2f64.powi(-33), 2f64.powi(-40)] {
            for (sign, x, state) in [(1.0, u, State::AtUpper), (-1.0, l, State::AtLower)] {
                // the sum of the two values is sign * g * 2^60, exactly
                let b = [2f64.powi(60), (sign * g - 1.0) * 2f64.powi(60)];
                let s = bvls(&dense(2, 1, &[1.0, 1.0]), &b, &[l], &[u], &Options::default()).unwrap();
                assert_eq!((s.status, s.x[0], s.state[0]), (Status::Optimal, x, state), "{l:e} {u:e} {g:e} {sign}");
            }
        }
    }
}

/// Rows 1e16 times heavier than others, on which changes that gain only rounding follow each other without end: without a limit of the
/// caller's it stops 10 n = 50 changes after the last one that gained something, the third. The caller's own limit counts all. (Found
/// among random problems of this kind.)
#[test]
fn idle_changes_end() {
    let (p, q, r) = (132.67485553897384, 26097355.84719432, 3.2912073157037596e-8);
    let a = [-265.3497110779477, 0.0, -78292067.54158297, 0.0, 0.0, -78292067.54158297, p, 0.0, q, 265.3497110779477, 0.0, 52194711.69438864, -398.02456661692156, r, q];
    let go = |max_changes| nnls(&dense(3, 5, &a), &[-81.60069396132782, 6.793222844424731e-9, -8785896.500452248], &Options { max_changes, ..Default::default() }).unwrap();
    for (most, freed) in [(None, 53), (Some(50), 50), (Some(200), 200)] {
        let s = go(most);
        assert_eq!((s.status, s.iterations), (Status::Limit, freed));
    }
}

/// b = 0 and one variable fixed: by hand x_1 = -2/3 and residual (4, 4). A gradient that isn't exactly 0 can't be `Optimal`.
#[test]
fn right_side_of_zero() {
    let s = bvls(&dense(2, 2, &[-3.0, 3.0, 3.0, 1.0]), &[0.0; 2], &[-INF, -2.0], &[INF, -2.0], &Options::default()).unwrap();
    assert!(close(s.x[0], -2.0 / 3.0, 4e-16) && close(s.residual_norm, 32f64.sqrt(), 1e-15));
    assert!(s.gradient[0] != 0.0 && s.kkt_ratio > 1.0 && s.kkt_ratio_backward < 1.0);
    assert_eq!(s.status, Status::OptimalBackward);
    // b = (0, 1/32): the gradient that the rounding of x leaves is 1.13 times the first tolerance (in rationals, from the double x)
    let s = bvls(&dense(2, 2, &[-3.0, 3.0, 3.0, 1.0]), &[0.0, 0.03125], &[-INF, -2.0], &[INF, -2.0], &Options::default()).unwrap();
    assert!(close(s.kkt_ratio, 1.1313708498985342, 1e-12) && s.change < 1e-24 && s.dual_ratio < 0.1);
    assert_eq!(s.status, Status::OptimalBackward);
}

/// Columns (1, 1, 1) and (1 + e, 1 - e, 1), b = (3, 2, 1 + e): x_2 = 1/(2e) and x_1 = 2 + e/3 - x_2, by hand. x is called known up to a
/// relative error of 1e-3, and with the normal equations only for columns that are well separated.
#[test]
fn how_far_uniqueness_is_shown() {
    for (k, qr, normal) in [(3, true, true), (4, true, true), (8, true, false), (20, true, false), (34, true, false), (36, false, false), (40, false, false)] {
        let e = 2f64.powi(-k);
        let a = [1.0, 1.0, 1.0, 1.0 + e, 1.0 - e, 1.0];
        let p = Prepared::new(&dense(3, 2, &a)).unwrap();
        let b = [3.0, 2.0, 1.0 + e];
        let o = Options::default();
        for (s, shown) in [(p.solve(&b, &[-INF; 2], &[INF; 2], &o).unwrap(), qr), (p.gram(None).unwrap().solve(&b, &[-INF; 2], &[INF; 2], &o).unwrap(), normal)] {
            assert_eq!(s.unique_shown, shown, "2^-{k} {s:?}");
            assert!(!shown || ((s.x[1] - 0.5 / e).abs() <= s.uncertainty[1] && (s.x[0] - (2.0 - 0.5 / e + e / 3.0)).abs() <= s.uncertainty[0]));
        }
    }
}

/// Which variable goes first (seen with room for one free column): the largest gradient, here 1 against 0.8, 1.2 and 1.8, whatever
/// power of 2 a column is scaled by inside, and the smallest index on ties. By hand.
#[test]
fn first_variable() {
    let first = |a: &[f64], b: &[f64]| {
        let s = nnls(&dense(2, 2, a), b, &Options { max_storage: Some(2), ..Default::default() }).unwrap();
        assert_eq!((s.iterations, s.state.iter().filter(|s| **s == State::Free).count()), (1, 1));
        s.state.iter().position(|s| *s == State::Free)
    };
    assert_eq!(first(&[1.0, 0.0, 1.0, 1.0], &[1.0, -0.2]), Some(0));
    assert_eq!(first(&[1.0, 0.0, 1.0, 1.0], &[1.0, 0.2]), Some(1));
    assert_eq!(first(&[1.0, 0.0, 1.0, 1.0], &[1.0, 0.8]), Some(1));
    assert_eq!(first(&[1.0, 0.0, 0.0, 1.0], &[2.0, 2.0]), Some(0));
    assert_eq!(first(&[1.0, 0.0, 0.0, 8.0], &[2.0, 1.0]), Some(1));
    // (beside a column that is 1e300 times larger and has no gradient, one is still found)
    assert_eq!(first(&[1e-200, 0.0, 0.0, 1e130], &[2.0, -1.0]), Some(0));
}

/// Several minimisers: the one that the largest gradient leads to. (1 2 3) x = 4 has the gradients 4, 8 and 12. By hand.
#[test]
fn which_of_several_minimisers() {
    let s = nnls(&dense(1, 3, &[1.0, 2.0, 3.0]), &[4.0], &Options::default()).unwrap();
    assert_eq!((s.x.as_slice(), s.unique_shown), (&[0.0, 0.0, 4.0 / 3.0][..], false));
}

/// Columns (1, 0) and (1, d), b = (2, d): x = (1, 1). The normal equations take the second one as independent if d^2 > 10 n eps = 4.4e-15.
#[test]
fn dependence_by_normal_equations() {
    for (k, solved) in [(20, true), (23, true), (24, false)] {
        let d = 2f64.powi(-k);
        let a = [1.0, 0.0, 1.0, d];
        let p = Prepared::new(&dense(2, 2, &a)).unwrap();
        let s = p.gram(None).unwrap().solve(&[2.0, d], &[0.0; 2], &[INF; 2], &Options::default()).unwrap();
        assert_eq!(matches!(s.status, Status::Optimal | Status::OptimalBackward) && s.x == [1.0, 1.0], solved, "2^-{k} {s:?}");
    }
}
