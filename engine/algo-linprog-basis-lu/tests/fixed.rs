//! Fixed numbers for every public function, every output field and every option. Those marked (check) were computed by
//! `check/fixed.py`, in exact rationals and rounded once; that program shares no code with the pack. The others are small
//! enough to be done by hand; the reason stands beside them.
use lp_basis_lu::*;
use std::cell::Cell;

const NEVER: &dyn Fn() -> bool = &|| false;
type Col = Vec<(usize, f64)>;

fn matrix(m: usize, cols: &[Col]) -> ColMatrix {
    let mut p = vec![0];
    cols.iter().for_each(|c| p.push(p[p.len() - 1] + c.len()));
    let (r, v): (Vec<usize>, Vec<f64>) = cols.iter().flatten().copied().unzip();
    ColMatrix::new(m, cols.len(), &p, &r, &v).unwrap()
}

fn with(cols: &[Col], opts: Options) -> BasisLu {
    BasisLu::factor(&matrix(cols.len(), cols), &(0..cols.len()).collect::<Vec<_>>(), opts, NEVER).unwrap()
}

fn factor(cols: &[Col]) -> BasisLu {
    with(cols, Options::default())
}

/// Columns of a matrix given by its rows, without the zeros.
fn by_rows<const N: usize>(rows: [[f64; N]; N]) -> Vec<Col> {
    (0..N).map(|j| (0..N).map(|i| (i, rows[i][j])).filter(|e| e.1 != 0.0).collect()).collect()
}

fn unit(m: usize) -> Vec<Col> {
    (0..m).map(|j| vec![(j, 1.0)]).collect()
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-14 * b.abs().max(1.0)
}

fn near(a: &[f64], b: &[f64]) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(x, y)| close(*x, *y)), "{a:?} is not {b:?}");
}

fn dense(m: usize, s: &SparseSolution) -> Vec<f64> {
    let mut d = vec![0.0; m];
    s.idx.iter().zip(&s.val).for_each(|(&i, &v)| d[i as usize] = v);
    d
}

fn same_line(a: &[(u32, f64)], b: &[(u32, f64)]) {
    let mut a = a.to_vec();
    a.sort_by_key(|e| e.0);
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.0 == y.0 && close(x.1, y.1)), "{a:?} is not {b:?}");
}

fn same_l(a: &[(u32, Vec<(u32, f64)>)], b: &[(u32, Vec<(u32, f64)>)]) {
    assert_eq!(a.len(), b.len());
    for (x, y) in a.iter().zip(b) {
        assert_eq!(x.0, y.0);
        same_line(&x.1, &y.1);
    }
}

fn same_u(a: &[(u32, f64, Vec<(u32, f64)>)], b: &[(u32, f64, Vec<(u32, f64)>)]) {
    assert_eq!(a.len(), b.len());
    for (x, y) in a.iter().zip(b) {
        assert!(x.0 == y.0 && close(x.1, y.1), "{x:?} is not {y:?}");
        same_line(&x.2, &y.2);
    }
}

/// A is 5 x 5 with an unused column, and the basis has the slack of row 0. (check)
fn main_example() -> (ColMatrix, BasisLu) {
    let a = matrix(5, &[
        vec![(2, 4.0), (3, 1.0), (4, 2.0), (0, 3.0)],
        vec![(2, 1.0), (3, 5.0), (4, 1.0)],
        vec![(2, 2.0), (3, 1.0), (4, 7.0), (0, -1.0)],
        vec![(1, 8.0), (2, 1.0), (4, -3.0)],
        vec![(0, 1.0)],
    ]);
    let lu = BasisLu::factor(&a, &[3, 0, 5, 2, 1], Options::default(), NEVER).unwrap();
    (a, lu)
}

#[test]
fn a_fresh_factorisation() {
    let (a, mut lu) = main_example();
    assert_eq!((a.rows(), a.cols()), (5, 5));
    assert_eq!(a.column(3), Some((&[1, 2, 4][..], &[8.0, 1.0, -3.0][..])));
    assert_eq!(a.column(5), None);
    assert_eq!(matrix(2, &[vec![], vec![], vec![]]).cols(), 3);
    let info = FactorInfo { column_singletons: 1, row_singletons: 1, nucleus: 3, tau: 0.1, basis_entries: 15, factor_entries: 15 };
    assert_eq!(lu.info(), info);
    assert_eq!((lu.size(), lu.rank(), lu.updates(), lu.entries()), (5, 5, 0, 15));
    assert!(lu.unpivoted_rows().is_empty() && lu.dependent_slots().is_empty() && lu.slack_repair().is_empty());
    let f = lu.factors();
    assert_eq!(f.order, [(0, 2), (1, 0), (4, 3), (3, 4), (2, 1)]);
    assert!(f.etas.is_empty());
    same_l(&f.l, &[
        (1, vec![(2, 0.125), (4, -0.375)]),
        (4, vec![(2, 0.2857142857142857), (3, 0.14285714285714285)]),
        (3, vec![(2, 0.14705882352941177)]),
    ]);
    same_u(&f.u, &[
        (0, 1.0, vec![(1, 3.0), (3, -1.0)]),
        (1, 8.0, vec![]),
        (4, 7.0, vec![(1, 2.0), (4, 1.0)]),
        (3, 4.857142857142857, vec![(1, 0.7142857142857143)]),
        (2, 3.323529411764706, vec![]),
    ]);
    let rhs = [1.0, 2.0, -3.0, 4.0, 5.0];
    near(&lu.ftran(&rhs, NEVER).unwrap().x, &[0.25, -1.6128318584070795, 6.993362831858407, 1.154867256637168, 0.8915929203539823]);
    near(&lu.btran(&rhs, NEVER).unwrap().x, &[-3.0, -0.5497787610619469, 3.0088495575221237, 0.5575221238938053, -0.7964601769911505]);
    let s = lu.ftran_sparse(&[2], &[7.0], NEVER).unwrap();
    assert_eq!(s.idx.len(), 4);
    near(&dense(5, &s), &[0.0, 2.106194690265487, -6.876106194690266, -0.5575221238938053, -0.30973451327433627]);
    let s = lu.btran_sparse(&[2], &[7.0], NEVER).unwrap();
    near(&dense(5, &s), &[7.0, 1.9280973451327434, -6.876106194690266, 0.8053097345132744, 2.849557522123894]);
}

/// Two updates, one through `prepare` and `replace`, and `refactor`. (check)
#[test]
fn updates() {
    let (_, mut lu) = main_example();
    let e = lu.prepare(&[1, 2, 4], &[2.0, 1.0, 6.0], NEVER).unwrap();
    near(&dense(5, e.alpha()), &[0.25, -0.31194690265486724, 2.0110619469026547, 1.075221238938053, -0.15265486725663716]);
    assert!(e.alpha().quality.relative < 1e-15 && !e.alpha().quality.refined);
    let u = lu.replace(3, &e, NEVER).unwrap();
    assert!(close(u.pivot, 7.5265486725663715) && u.disagreement < 1e-14 && !u.refactor());
    assert_eq!((lu.updates(), lu.entries()), (1, 17));
    let e = lu.prepare(&[0, 2, 3], &[1.0, 3.0, -2.0], NEVER).unwrap();
    near(&dense(5, e.alpha()), &[0.047325102880658436, 0.9320987654320988, -1.7962962962962963, -0.18930041152263374, -0.5864197530864198]);
    let u = lu.update(0, &[0, 2, 3], &[1.0, 3.0, -2.0], NEVER).unwrap();
    assert!(close(u.pivot, 0.3786008230452675) && u.disagreement < 1e-14 && !u.refactor());
    assert_eq!((lu.updates(), lu.entries()), (2, 21));
    let f = lu.factors();
    assert_eq!(f.order, [(0, 2), (3, 4), (2, 1), (4, 3), (1, 0)]);
    same_l(&f.etas, &[(4, vec![(2, 0.5575221238938053), (3, 0.20588235294117646)]), (1, vec![(4, 0.2657260435038213)])]);
    same_u(&f.u, &[
        (0, 1.0, vec![(0, 1.0), (1, 3.0)]),
        (3, 4.857142857142857, vec![(0, -2.0), (1, 0.7142857142857143), (3, -0.9642857142857143)]),
        (2, 3.323529411764706, vec![(0, 3.2941176470588234), (3, -1.036764705882353)]),
        (4, 7.5265486725663715, vec![(0, -1.424778761061947)]),
        (1, 0.3786008230452675, vec![]),
    ]);
    let rhs = [1.0, 2.0, -3.0, 4.0, 5.0];
    for fresh in [false, true] {
        if fresh {
            lu.refactor(NEVER).unwrap();
            assert_eq!((lu.updates(), lu.info().basis_entries, lu.factors().etas.len()), (0, 14, 0));
        }
        near(&lu.ftran(&rhs, NEVER).unwrap().x, &[-0.391304347826087, -0.9130434782608695, 4.130434782608695, 1.0, 0.8260869565217391]);
        near(&lu.btran(&rhs, NEVER).unwrap().x, &[-3.0, -6.043478260869565, 1.4782608695652173, 0.21739130434782608, 2.4347826086956523]);
    }
}

/// Rows 1 and 3 are empty, and so are slots 0 and 2.
#[test]
fn a_singular_basis() {
    let lu = factor(&[vec![], vec![(2, 3.0)], vec![], vec![(0, 5.0), (2, 1.0)]]);
    assert_eq!((lu.rank(), lu.size(), lu.entries()), (2, 4, 3));
    assert_eq!(lu.unpivoted_rows(), [1, 3]);
    assert_eq!(lu.dependent_slots(), [0, 2]);
    assert_eq!(lu.slack_repair(), [(0, 1), (2, 3)]);
}

#[test]
fn constants_options_and_messages() {
    assert_eq!((MAX_ROWS, ASK_UPDATES, MAX_UPDATES), ((1 << 31) - 2, 100, 1 << 31));
    assert_eq!(Options::default(), Options { tau: 0.1, rank_tol: 1e-13, max_entries: usize::MAX });
    let a = matrix(1, &[vec![(0, 2.0)]]);
    let ok = |o| BasisLu::factor(&a, &[0], o, NEVER).is_ok();
    let o = Options::default();
    assert!(ok(Options { tau: 1.0, ..o }) && ok(Options { rank_tol: 0.1, ..o }) && ok(Options { rank_tol: 0.0, ..o }) && ok(Options { max_entries: 1, ..o }));
    assert!(!ok(Options { tau: 1.01, ..o }) && !ok(Options { rank_tol: 0.101, ..o }) && !ok(Options { rank_tol: -1e-9, ..o }));
    for (e, text) in [
        (Error::IndexOutOfRange { index: 4, limit: 3 }, "index 4 is not below 3"),
        (Error::RepeatedIndex { index: 4 }, "index 4 is repeated"),
        (Error::NonFinite, "an entry is not finite"),
        (Error::Shape("s"), "bad shape: s"),
        (Error::BadOption("s"), "bad option: s"),
        (Error::TooLarge { size: 5, limit: 4 }, "size 5 is over the limit 4"),
        (Error::Singular { rank: 2 }, "the basis is singular (rank 2)"),
        (Error::ZeroPivot { pivot: 0.0 }, "the new pivot 0e0 is zero or can't be told from zero"),
        (Error::Overflow, "the result leaves the range of double precision"),
        (Error::Residual { relative: 0.5 }, "the relative residual 5e-1 is too large"),
        (Error::UpdateLimit, "too many updates; factor again"),
        (Error::Stale, "the entering column was prepared with other factors"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), text);
    }
    let none = UpdateInfo { pivot: 1.0, disagreement: 0.0, ask_disagreement: false, ask_small_pivot: false, ask_fill: false, ask_count: false };
    assert!(!none.refactor());
    assert!(UpdateInfo { ask_disagreement: true, ..none }.refactor() && UpdateInfo { ask_small_pivot: true, ..none }.refactor());
    assert!(UpdateInfo { ask_fill: true, ..none }.refactor() && UpdateInfo { ask_count: true, ..none }.refactor());
}

/// Two rows with different rounding errors: `relative` divides by the larger t_i, `rowwise` by each. (check, in doubles)
#[test]
fn quality_fields() {
    let a = [99.0, 1001.0];
    let relative = 5.678663222857944e-17;
    let rowwise = 7.177199351112124e-17;
    let s = factor(&[vec![(0, 49.0)], vec![(1, 1000.0)]]).ftran(&a, NEVER).unwrap();
    assert_eq!(s.quality, Quality { relative, rowwise, refined: false });
}

/// No flag is up, and the norm of |B^-1| |B| is at most 10^6, but the first solution has an error of 5e-6 to 3e-4 beside its largest component. It is refined, since `rowwise` is large,
/// and the refined one is right. `rowwise` is near 1 before and after, as the true terms of some row are all 0: it must not decide which is kept.
/// Each case: the basis that is factored, the updates (slot, column), whether it is `btran`, the right-hand side, the exact solution. (check)
#[test]
#[allow(clippy::type_complexity)]
fn the_refined_solution_is_kept() {
    let cases: Vec<(Vec<Col>, Vec<(usize, Col)>, bool, Vec<f64>, Vec<f64>)> = vec![
        (vec![vec![(0, 1.0)], vec![(1, 1.0)]], vec![(1, vec![(0, 7000000.0), (1, -5.0)]), (0, vec![(0, -700.0), (1, -30.0)]), (1, vec![(1, -7000000.0)]), (0, vec![(0, 1.0)]), (0, vec![(0, 1.0)])], false, vec![0.0, 1.0], vec![0.0, -1.4285714285714285e-07]),
        (vec![vec![(2, 1.0), (1, -4.0)], vec![(1, -600.0), (2, 4000000.0), (0, 1.0)], vec![(1, -500.0), (2, -600.0)]], vec![(0, vec![(0, 7000000.0)])], false, vec![1.0, 0.0, 0.0], vec![1.4285714285714285e-07, 0.0, 0.0]),
        (vec![vec![(1, -3.0), (0, 1000000.0)], vec![(2, 3.0), (3, 2.0), (1, 3.0)], vec![(2, 1000000.0), (1, 1000000.0), (0, -2.0), (3, 4.0)], vec![(0, -1000000.0), (2, -1000000.0), (3, -1000000.0), (1, -1000000.0)]], vec![(3, vec![(1, -1000000.0), (0, -1.0)])], false, vec![0.0, 3.0, 0.0, 0.0], vec![-2.999999999991e-12, 0.0, 0.0, -2.999999999991e-06]),
        (vec![vec![(2, 1.0), (0, -1.0), (1, 2.0)], vec![(0, 1.0), (1, 1.0), (2, -1000000.0), (3, 2.0)], vec![(3, 3.0), (2, 1.0)], vec![(3, -1000000.0), (1, -1.0)]], vec![(2, vec![(0, -3.0)])], true, vec![0.0, 2.0, 0.0, 1.0], vec![0.0, 1.00000050000075e-06, -2.0000010000015e-06, -1.0000010000005e-06]),
        (vec![vec![(1, 1000000.0)], vec![(1, 1.0), (0, 1000000.0)], vec![(1, 1000000.0), (0, 1.0), (3, -2.0), (2, -1000000.0)], vec![(2, -4.0), (1, 1000000.0)]], vec![(0, vec![(1, 4.0), (3, -4.0)]), (3, vec![(2, -1000000.0)])], true, vec![0.0, 3.0, 3.0, 0.0], vec![2.999996999997e-06, 3.000003000009e-06, 0.0, 3.000003000009e-06]),
        // here the first solution is wrong by 28 to 4e8 times the largest component, and its own terms are so large that its residual looks small beside them;
        // in the last one the refined solution is still wrong by 24 % after one step, and by 1.4e-10 after the second
        (vec![vec![(3, 3000000.0), (4, 7.0)], vec![(0, 1000000.0)], vec![(5, 7000000.0), (3, 1.0)], vec![(1, 1.0)], vec![(0, 3000000.0), (2, 1.0)], vec![(1, 1.0), (2, 1000000.0), (5, 7.0)]], vec![(3, vec![(4, 3000000.0)])], false, vec![0.0, 0.0, 0.0, 0.0, -1.0, 0.0], vec![0.0, 0.0, 0.0, -3.3333333333333335e-07, 0.0, 0.0]),
        (vec![vec![(0, 8000000.0), (8, -1.0)], vec![(1, 9.0), (7, 6000000.0), (8, -2.0)], vec![(2, 5000000.0)], vec![(3, 7.0), (8, -2.0)], vec![(4, -6.0), (9, 8.0)], vec![(5, -6.0), (1, 2000000.0)], vec![(6, 5.0)], vec![(7, -4.0), (4, 6000000.0), (2, -9.0)], vec![(8, 2000000.0), (6, 6.0)], vec![(9, 1.0), (8, -3000000.0)]], vec![(2, vec![(5, -3.0), (6, 7.0), (0, 1.0)])], false, vec![0.0, -2.0, 0.0, 0.0, 0.0, -3.0, 0.0, 0.0, 0.0, 0.0], vec![-1.2500025e-07, 0.0, 1.000002, 0.0, 0.0, -1e-06, -1.400002799999925, 0.0, -6.2500125e-14, 0.0]),
        (vec![vec![(0, 4000000.0), (7, 4.0)], vec![(1, -2000000.0), (2, -4.0)], vec![(2, -6.0)], vec![(3, -2.0), (8, 8000000.0)], vec![(4, -7.0), (1, -1.0), (3, 7000000.0)], vec![(5, -1.0), (1, -5000000.0)], vec![(6, 1000000.0), (3, -7.0)], vec![(7, 2.0), (8, -4000000.0), (6, -2.0)], vec![(8, 8.0), (0, -9.0), (5, -2000000.0)]], vec![(0, vec![(4, -9.0)])], false, vec![0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 4.0, 0.0, 0.0], vec![0.111111111108, -2e-18, 1.3333333333333334e-18, 0.0, 4e-12, 0.0, 4e-06, 0.0, 0.0]),
        (vec![vec![(0, -5.0), (3, 9.0)], vec![(1, 9.0)], vec![(2, 5.0), (8, -5000000.0), (7, -9.0)], vec![(3, -4.0)], vec![(4, 1.0)], vec![(5, 6000000.0), (7, -8.0), (1, 2.0)], vec![(6, 6.0), (3, -5000000.0)], vec![(7, 6.0), (3, 3000000.0)], vec![(8, 4.0)]], vec![(7, vec![(3, -2.0), (2, 2000000.0), (5, 2000000.0)]), (3, vec![(7, -2.0), (8, -4.0)]), (2, vec![(8, 8.0), (6, 5000000.0)]), (7, vec![(7, -4000000.0), (2, -1.0)])], false, vec![0.0, 0.0, 0.0, 0.0, 0.0, 1.0, -1.0, 0.0, 0.0], vec![0.0, -3.7037037037037036e-08, -2e-07, -6.666666666666667e-07, 0.0, 1.6666666666666668e-07, 0.0, 0.0, -2.6666666666666667e-07]),
    ];
    for (k, (cols, steps, trans, rhs, want)) in cases.into_iter().enumerate() {
        let m = cols.len();
        let most = if k == 8 { 1e-9 } else { 1e-14 };
        let mut lu = factor(&cols);
        for (p, c) in steps {
            let (i, v): (Vec<u32>, Vec<f64>) = c.iter().map(|&(i, v)| (i as u32, v)).unzip();
            assert!(!lu.update(p, &i, &v, NEVER).unwrap().refactor());
        }
        let (i, v): (Vec<u32>, Vec<f64>) = rhs.iter().enumerate().filter(|e| *e.1 != 0.0).map(|(i, &v)| (i as u32, v)).unzip();
        let mut got = if trans {
            let s = lu.btran_sparse(&i, &v, NEVER).unwrap();
            vec![(dense(m, &s), s.quality), lu.btran(&rhs, NEVER).map(|s| (s.x, s.quality)).unwrap()]
        } else {
            let s = lu.ftran_sparse(&i, &v, NEVER).unwrap();
            vec![(dense(m, &s), s.quality), lu.ftran(&rhs, NEVER).map(|s| (s.x, s.quality)).unwrap()]
        };
        if !trans {
            let e = lu.prepare(&i, &v, NEVER).unwrap();
            got.push((dense(m, e.alpha()), e.alpha().quality));
        }
        let top = want.iter().fold(0.0f64, |a, x| a.max(x.abs()));
        for (x, q) in got {
            assert!(q.refined && q.relative < 1e-15, "{q:?}");
            assert!(x.iter().zip(&want).all(|(x, w)| (x - w).abs() <= most * top), "{x:?} is not {want:?}");
        }
    }
}

/// Row 0 has the entries a in slot 0 and 0.9 in slot 1; both columns have an entry 10. With merit 3 against 6 elsewhere the
/// first pivot is (0, 0) as long as a >= tau 10.
#[test]
fn tau_decides_the_first_pivot() {
    let first = |a: f64, tau: f64| {
        let cols = by_rows([[a, 0.9, 0.0, 0.0], [10.0, 1.0, 2.0, 7.0], [1.0, 10.0, 1.0, 3.0], [2.0, 3.0, 8.0, 1.0]]);
        let lu = with(&cols, Options { tau, ..Options::default() });
        assert_eq!((lu.rank(), lu.info().tau), (4, tau));
        lu.factors().order[0]
    };
    assert_eq!(first(1.0, 0.1), (0, 0));
    // without row 0 the least merit is 6, in the columns 2 and 3 of 3 entries; the largest entry there is the 8
    assert_eq!(first(0.99, 0.1), (3, 2));
    assert_eq!(first(0.99, 0.099), (0, 0));
    assert_eq!(first(1.0, 0.5), (3, 2));
}

/// Six columns of two entries, all of merit 1: the search ends after four of them and takes the largest entry seen.
#[test]
fn four_lines_are_searched() {
    let cols: Vec<Col> = (0..6).map(|j| vec![(j, 3.0 + j as f64), ((j + 1) % 6, 1.0)]).collect();
    assert_eq!(factor(&cols).factors().order[0], (3, 3));
}

/// Ties go to the smaller row, then the smaller slot.
#[test]
fn ties() {
    let lu = factor(&by_rows([[1.0, 3.0, 2.0], [3.0, 1.0, 1.0], [2.0, 1.0, 3.0]]));
    assert_eq!(lu.factors().order[0], (0, 1));
}

/// One elimination leaves 1 + d - 1 = d beside numbers of size 1 + d: a pivot if d > rank_tol (1 + d).
#[test]
fn rank_tolerance() {
    let rank = |d: f64, rank_tol: f64| with(&by_rows([[1.0, 1.0], [1.0, 1.0 + d]]), Options { rank_tol, ..Options::default() }).rank();
    assert_eq!((rank(0.98e-13, 1e-13), rank(1.02e-13, 1e-13)), (1, 2));
    assert_eq!((rank(0.98e-13, 0.9e-13), rank(1.02e-13, 1.1e-13)), (2, 1));
    // what is at most 2^-50 of the larger operand becomes 0, whatever rank_tol is
    let u = f64::EPSILON;
    assert_eq!((rank(4.0 * u, 0.0), rank(5.0 * u, 0.0)), (1, 2));
}

/// These have rank 3 with rank_tol = 0.05, and would have rank 4 if one part of the rule for g_ij were left out: |l| g_rj,
/// |a_rj| g_ic / |p|, |a_rj| |l| g_rc / |p|, the multipliers that are 0 although g_ic > 0, or all of it for fill. (check)
#[test]
fn each_part_of_the_magnitudes() {
    for rows in [
        [[100.0, 10.0, 10.0, 10.0], [10.0, 0.0, 3.0, 1.0], [30.0, -1.0, 3.0, 4.0], [-30.0, -4.0, 0.0, -3.0]],
        [[100.0, 20.0, -10.0, 50.0], [40.0, 9.0, -4.0, 21.0], [-20.0, -2.0, 2.0, -7.0], [20.0, 5.0, -1.0, 10.0]],
        [[5.0, 66.0, 33.0, 56.0], [-10.0, -27.0, -35.0, -18.0], [-6.0, 7.0, -16.0, 13.0], [6.0, 55.0, 29.0, 49.0]],
        [[100.0, 40.0, 10.0, 20.0], [-20.0, -8.0, -3.0, -8.0], [-30.0, -12.0, -2.0, -3.0], [20.0, 9.0, 3.0, 4.0]],
        [[1000.0, 400.0, 500.0, 300.0], [500.0, 260.0, 255.0, 90.0], [0.0, 2.0, 0.0, 2.0], [0.0, 2.0, 0.0, 3.0]],
    ] {
        assert_eq!(with(&by_rows(rows), Options { rank_tol: 0.05, ..Options::default() }).rank(), 3);
    }
}

/// Exactly singular bases with entries of up to 10^6 that were called nonsingular (the first three), or repaired to a
/// singular one (the last), when the uncertainty of the multipliers was not counted. Column 1 + column 2 = 2 column 0 in the first.
#[test]
fn dependences_beside_big_entries() {
    let bases: [Vec<Col>; 4] = [
        vec![vec![(0, -2.0), (2, -2.0)], vec![(0, -4.0), (1, 1e6), (2, 1e6)], vec![(1, -1e6), (2, -1000004.0)]],
        vec![vec![(0, -4.0), (1, 1.0)], vec![(0, 1e5), (1, 2.0), (2, -1e5)], vec![(0, -100008.0), (2, 1e5)]],
        vec![vec![(0, 3.0), (1, 2.0), (2, 1.0)], vec![(0, 1e4), (1, 4.0), (2, 1e4)], vec![(0, -9994.0), (2, -9998.0)]],
        vec![vec![(0, -4.0), (1, 2.0)], vec![(1, -1e6), (4, -2.0)], vec![(2, -1.0), (4, -1e6)], vec![(0, -8.0), (1, 1000004.0), (4, 2.0)],
            vec![(4, 1.0), (2, -1.0), (0, 1.0)]],
    ];
    for (k, mut cols) in bases.into_iter().enumerate() {
        let m = cols.len();
        for tau in [0.1, 0.5, 0.9] {
            let mut lu = with(&cols, Options { tau, ..Options::default() });
            assert_eq!(lu.rank(), m - 1);
            assert_eq!(lu.ftran(&vec![1.0; m], NEVER), Err(Error::Singular { rank: m - 1 }));
        }
        let fix = factor(&cols).slack_repair();
        if k == 3 {
            // slot 3 = 2 slot 0 - slot 1, and slots 2 and 4 are independent of them; the determinants are not 0 for row 3 only
            assert!(fix.len() == 1 && fix[0].1 == 3 && [0, 1, 3].contains(&fix[0].0), "{fix:?}");
        }
        cols[fix[0].0] = vec![(fix[0].1, 1.0)];
        assert_eq!(factor(&cols).rank(), m);
    }
}

/// Here the g_ij reject every entry of the last column that is left, and B itself decides. The last entry, s in (row i, slot c), is a
/// pivot if |s| > rank_tol |y|'|B||z|; the fourth number is |s| / |y|'|B||z|. (check)
#[test]
fn the_second_look() {
    for (cols, c, i, ratio) in [
        (vec![vec![(0, 30.0), (1, -30.0), (3, 30.0)], vec![(1, 2.0), (0, -30.0), (3, 3.0)], vec![(2, 3.0), (0, 1.0), (1, 30.0)], vec![(3, 3.0), (0, -30.0), (1, 3.0)]], 3, 1, 0.052132701421800945),
        (vec![vec![(0, -3.0), (3, -1.0), (4, -3.0)], vec![(1, -1.0), (0, -1.0)], vec![(2, 2.0), (3, 2.0), (1, -1.0)], vec![(3, -3.0), (4, 1.0), (2, -3.0)], vec![(4, 2.0), (1, -2.0)]], 2, 4, 0.06666666666666667),
        (vec![vec![(0, -3.0), (5, -1.0), (1, 3.0), (4, -1.0)], vec![(1, 1.0), (2, -30.0), (4, 30.0)], vec![(2, -1.0), (5, 1.0), (1, 3.0), (0, -3.0)], vec![(3, 1.0)], vec![(4, 1.0), (2, -1.0), (3, -3.0)], vec![(5, 30.0), (4, -1.0)]], 2, 4, 0.010638297872340425),
        (vec![vec![(0, -1.0), (1, -1.0), (2, -1.0)], vec![(1, 2.0), (2, -30.0), (4, 2.0)], vec![(2, 30.0), (0, -3.0), (1, -30.0), (4, -30.0)], vec![(3, 2.0), (2, 3.0), (4, -30.0)], vec![(4, 2.0), (1, -1.0), (0, -2.0), (2, 30.0)]], 1, 1, 0.022247905229702398),
        (vec![vec![(0, -30.0), (1, -3.0)], vec![(1, -3.0), (0, -30.0), (2, 2.0)], vec![(2, -30.0), (0, 30.0), (3, 30.0)], vec![(3, -1.0), (4, -30.0), (1, -2.0), (2, 2.0)], vec![(4, -3.0), (3, -3.0), (2, 3.0)]], 3, 1, 0.039647577092511016),
    ] {
        let m = cols.len();
        let go = |rank_tol| with(&cols, Options { rank_tol, ..Options::default() });
        let (mut full, less) = (go(ratio * (1.0 - 1e-9)), go(ratio * (1.0 + 1e-9)));
        assert_eq!((full.rank(), less.rank(), less.slack_repair()), (m, m - 1, vec![(c, i)]));
        // B (1, .., 1) and back
        let mut a = vec![0.0; m];
        cols.iter().flatten().for_each(|e| a[e.0] += e.1);
        assert!(full.ftran(&a, NEVER).unwrap().x.iter().all(|x| (x - 1.0).abs() < 1e-12));
    }
}

/// The last pivot is far below the numbers it comes from, and the elimination has it wrong by a tenth. The second look computes it from B. (check)
#[test]
fn the_second_look_replaces_the_entry() {
    let cols: Vec<Col> = vec![vec![(0, -100000000.0), (4, -100000000.0), (6, -1.0), (3, 1.0)], vec![(1, 100000000.0), (5, 3.0), (2, 2.0)], vec![(2, -2.0), (6, 3.0), (0, 100000000.0)], vec![(3, 1.0), (2, -100000000.0), (6, 3.0)], vec![(4, 1.0), (0, -1.0), (6, -1.0)], vec![(5, 100000000.0), (3, 1.0)], vec![(6, -2.0), (0, -100000000.0), (1, 1.0), (5, -1.0)]];
    let f = factor(&cols).factors();
    assert_eq!(f.order[6], (3, 2));
    let s = -4.0000001099999996e-16;
    assert!((f.u[6].1 / s - 1.0).abs() < 1e-8, "{:e}", f.u[6].1);
}

/// These would have full rank if a place where l or u has cancelled, and which was empty, did not keep its g_ij. (check)
#[test]
fn places_without_an_entry_have_magnitudes() {
    for (cols, rank_tol) in [
        (vec![vec![(0, -1.0), (2, -30.0)], vec![(1, -90.0), (2, 60.0), (3, -90.0)], vec![(2, -2.0), (0, -2.0), (1, 4.0)], vec![(3, 4.0), (1, 4.0)]], 0.05),
        (vec![vec![(0, -2.0), (1, 1.0)], vec![(1, -2.0), (3, 4.0)], vec![(2, 4.0), (3, -4.0)], vec![(3, 90.0), (2, -90.0), (0, -4.0)], vec![(4, 30.0), (2, 1.0)]], 0.05),
        (vec![vec![(0, 3.0), (1, 6.0)], vec![(1, 4.0), (4, -3.0), (0, 2.0)], vec![(2, 2.0), (3, -30.0), (0, 2.0)], vec![(3, 3.0), (2, -90.0)], vec![(4, -2.0), (2, -2.0)]], 0.01),
        (vec![vec![(0, -2.0), (1, 2.0)], vec![(1, 2.0), (3, -3.0)], vec![(2, -60.0)], vec![(3, -90.0), (2, 1.0), (4, 30.0), (0, -2.0)], vec![(4, 30.0), (3, -90.0), (2, 2.0)]], 0.05),
        (vec![vec![(0, 4.0), (1, -30.0)], vec![(1, 2.0), (4, 1.0)], vec![(2, -2.0), (1, 4.0), (0, -2.0), (3, 60.0)], vec![(3, 4.0), (2, -60.0), (0, -2.0)], vec![(4, -30.0), (3, 2.0), (1, -60.0), (2, 1.0)]], 0.01),
        (vec![vec![(0, 30.0), (1, 1.0), (3, 1.0), (2, 30.0)], vec![(1, -1.0), (3, -3.0), (4, -4.0)], vec![(2, -2.0), (0, -2.0)], vec![(3, -2.0), (1, 30.0), (4, 3.0), (2, 2.0)], vec![(4, -1.0), (2, -2.0)]], 0.1),
    ] {
        assert_eq!(with(&cols, Options { rank_tol, ..Options::default() }).rank(), cols.len() - 1);
    }
}

/// Of determinant 14000001400000000000000 (check), but so many multiples of 10^7 meet that the g_ij reject the last entry.
#[test]
fn a_sound_basis_of_near_multiples() {
    let e = 1e7;
    let cols: Vec<Col> = vec![
        vec![(0, -e - 1.0), (3, e)],
        vec![(0, -e - 1.0), (1, -2.0 * e), (3, e)],
        vec![(0, -e - 1.0), (1, 2.0), (2, -2.0), (3, e - 1.0)],
        vec![(0, e + 1.0), (1, 2.0 - 3.0 * e), (2, e), (3, 1.0 - e), (4, e + 1.0)],
        vec![(0, 2.0), (1, e), (2, -e), (4, -e)],
    ];
    for tau in [0.1, 0.5, 0.9] {
        assert_eq!(with(&cols, Options { tau, ..Options::default() }).rank(), 5);
    }
}

/// Row 0 is a singleton beside an entry `big` of its column; the 2 x 2 rest is full.
#[test]
fn the_largest_multiplier_of_peeling() {
    let kinds = |big: f64| {
        let i = factor(&[vec![(0, 1.0), (1, big)], vec![(1, 1.0), (2, 3.0)], vec![(1, 2.0), (2, 1.0)]]).info();
        (i.row_singletons, i.nucleus)
    };
    assert_eq!((kinds(0.99e100), kinds(1.01e100)), ((1, 2), (0, 3)));
}

/// The first pivot is p = (0, 0) with merit 3, and column 1 grows from p to 1, by 1/p. Column 3 is twice column 2, so a pivot is
/// missing; the attempt counts only if nothing grew by more than 1e6.
#[test]
fn growth_with_a_missing_pivot() {
    let tau = |p: f64| {
        let cols = by_rows([[p, p, 0.0, 0.0], [1.0, p / 2.0, 1.0, 2.0], [1.0, p / 4.0, 3.0, 6.0], [1.0, p / 8.0, 4.0, 8.0]]);
        let lu = with(&cols, Options { tau: 1e-7, ..Options::default() });
        assert_eq!(lu.rank(), 3);
        lu.info().tau
    };
    assert_eq!((tau(1.02e-6), tau(0.98e-6)), (1e-7, 0.5));
}

/// The first pivot is the p of (0, 0) with merit 1. It leaves 0.3 - 1/p in row 1, which loses digits of the 0.3, so solutions have
/// residuals of about 2^-53 / p. Above 1e-10 the attempt doesn't count. (The places where that begins were found by trying.)
#[test]
fn a_bad_residual_raises_tau() {
    let tau = |p: f64| {
        let cols = by_rows([[p, 1.0, 0.0, 0.0], [1.0, 0.3, 1.1, 2.7], [0.0, 0.7, 3.1, 0.9], [0.0, 0.9, 4.3, 7.1]]);
        with(&cols, Options { tau: 1e-12, ..Options::default() }).info().tau
    };
    assert_eq!([1e-6, 1e-7, 6.31e-8].map(tau), [1e-12; 3]);
    assert_eq!([3.16e-8, 1e-8, 1e-9].map(tau), [0.5; 3]);
}

/// Here the threshold 0.1 gives factors with which B x = B v for signs v has a solution far larger than 1, with a residual of 1.7e-9 beside |B||v|. Beside its own
/// terms that is 3e-17, but the attempt doesn't count. The exact solution of the last system is all 1.
#[test]
fn a_huge_wrong_probe_raises_tau() {
    let cols: Vec<Col> = vec![vec![(7, 7.0), (4, -4.0)], vec![(7, 8.0), (0, 1.0)], vec![(0, 2.0), (3, 9.0)], vec![(1, -3e8), (0, 1e8), (5, -2.0)], vec![(2, -9.0), (7, 5.0), (6, 6e8), (5, 6.0)], vec![(3, 6e8), (1, 5.0)], vec![(0, 3.0), (6, -4.0), (5, -8e8), (3, 8.0)], vec![(0, -8.0), (1, -7.0), (3, 9e8)]];
    let mut lu = factor(&cols);
    assert_eq!((lu.rank(), lu.info().tau), (8, 0.5));
    let mut a = vec![0.0; 8];
    cols.iter().flatten().for_each(|e| a[e.0] += e.1);
    assert!(lu.ftran(&a, NEVER).unwrap().x.iter().all(|x| (x - 1.0).abs() < 1e-12));
}

/// 2k columns: k of a chain, {j: d, j + 1: 1}, and k that fill row e and all below. Taking the d as pivots multiplies entries by 1/d
/// at each of the k steps; a tau above d forbids it.
fn chain(k: usize, d: f64) -> Vec<Col> {
    let mut cols: Vec<Col> = (0..k).map(|j| vec![(j, d), (j + 1, 1.0)]).collect();
    let mut x = 8u64;
    let mut digit = || { x ^= x << 13; x ^= x >> 7; x ^= x << 17; (1 + (x >> 11) % 9) as f64 };
    cols.extend((0..k).map(|e| (e..2 * k).map(|i| (i, digit())).collect::<Col>()));
    cols
}

/// With d = 0.55 only the third threshold, 0.9, helps: 0.55^-50 = 1e13.
#[test]
fn the_third_threshold() {
    let lu = factor(&chain(50, 0.55));
    assert_eq!((lu.rank(), lu.info().tau), (100, 0.9));
}

/// A chain with d = 0.9 grows by 0.9^-200 = 1.4e9 for every threshold, so no attempt is good. The one beside it with d = 0.1 adds a
/// growth of 1e14 at tau = 0.1 only, so a later attempt has the smaller residual and is kept.
#[test]
fn the_best_of_bad_attempts() {
    let mut cols = chain(14, 0.1);
    cols.extend(chain(200, 0.9).into_iter().map(|c| c.into_iter().map(|(i, v)| (28 + i, v)).collect::<Col>()));
    let lu = factor(&cols);
    assert_eq!(lu.rank(), 428);
    assert!(lu.info().tau > 0.1);
}

/// A cycle of four columns (1, -1) has 8 entries and rank 3. The first two pivots make one new entry each, so 10 places are needed; the
/// last entry cancels, and only 9 numbers are stored.
#[test]
fn the_entry_limit_of_the_elimination() {
    let cols: Vec<Col> = (0..4).map(|j| vec![(j, 1.0), ((j + 1) % 4, -1.0)]).collect();
    let go = |max_entries| BasisLu::factor(&matrix(4, &cols), &[0, 1, 2, 3], Options { max_entries, ..Options::default() }, NEVER).map(|f| f.rank());
    assert_eq!((go(10), go(9)), (Ok(3), Err(Error::TooLarge { size: 10, limit: 9 })));
}

/// I_2, then full columns in turn: 2 entries at first, so the flag is up above 6. (check)
#[test]
fn fill_flag() {
    let mut lu = factor(&unit(2));
    let got: Vec<(usize, bool)> = (0..5)
        .map(|k| {
            let x = k as f64;
            let v = if k % 2 == 1 { [2.0 + x, 3.0 - x] } else { [3.0 + x, 1.0 + x] };
            let u = lu.update(k % 2, &[0, 1], &v, NEVER).unwrap();
            (lu.entries(), u.ask_fill)
        })
        .collect();
    assert_eq!(got, [(3, false), (4, false), (5, false), (6, false), (7, true)]);
}

/// Slot 0 of I_2 becomes (d, 1), or slot 1 becomes (1, d): the pivot is d, and the largest entry of the spike is 1, wherever it stands.
#[test]
fn small_pivot_flag() {
    let info = |d: f64| factor(&unit(2)).update(0, &[0, 1], &[d, 1.0], NEVER).unwrap();
    let small = UpdateInfo { pivot: 0.99e-11, disagreement: 0.0, ask_disagreement: false, ask_small_pivot: true, ask_fill: false, ask_count: false };
    assert_eq!(info(0.99e-11), small);
    assert_eq!(info(1.01e-11), UpdateInfo { pivot: 1.01e-11, ask_small_pivot: false, ..small });
    assert_eq!(factor(&unit(2)).update(1, &[0, 1], &[1.0, 0.99e-11], NEVER), Ok(small));
}

/// B = [1 0; 1 1], and slot 1 becomes (1, 1 + d): the pivot is 1 + d - 1 = d, exactly for the d used here.
/// It counts as zero up to 1e-13 (1 + d). The uncertainty of alpha_1 = d: B alpha - a is 0 as computed, t = (2, 2 + 2d) and
/// rho = (-1, 1), which gives 2^-52 (4 + 2d); that is 1e-7 d at d = 8.88e-9.
#[test]
fn zero_pivot_and_uncertainty() {
    let go = |k: f64| {
        let d = k * f64::EPSILON;
        (d, factor(&[vec![(0, 1.0), (1, 1.0)], vec![(1, 1.0)]]).update(1, &[0, 1], &[1.0, 1.0 + d], NEVER))
    };
    let (d, r) = go(450.0); // 0.9992e-13
    assert_eq!(r, Err(Error::ZeroPivot { pivot: d }));
    // the new basis has the determinant d, so it is nonsingular; `factor` finds the same
    assert_eq!(factor(&[vec![(0, 1.0), (1, 1.0)], vec![(0, 1.0), (1, 1.0 + d)]]).rank(), 1);
    let (d, r) = go(451.0); // 1.0014e-13
    let up = UpdateInfo { pivot: d, disagreement: 0.0, ask_disagreement: true, ask_small_pivot: true, ask_fill: false, ask_count: false };
    assert_eq!(r, Ok(up));
    let (d, r) = go(39_900_000.0); // 8.86e-9
    assert_eq!(r, Ok(UpdateInfo { pivot: d, ask_small_pivot: false, ..up }));
    let (d, r) = go(40_100_000.0); // 8.90e-9
    assert_eq!(r, Ok(UpdateInfo { pivot: d, ask_small_pivot: false, ask_disagreement: false, ..up }));
}

/// B = L U with L = [1; 1/2 1; 1/2 q 1], q = 2^-10, and slot 2 becomes L (1, 1, d). Its last entry falls from 1/2 + q + d to d in two
/// steps; the terms are 1/2 and then q. The first counts: d = 2^-45 is below 1e-13 (1/2 + q), and 2^-44 above.
/// In the second example the 1 of 1 + d is lost in the first of two row etas; the second eta is empty and must not hide that.
#[test]
fn the_largest_term_is_remembered() {
    let q = 1.0 / 1024.0;
    let rows = [[8.0, 1.0, 1.0], [4.0, 4.5, 1.5], [4.0, 0.5 + 4.0 * q, 1.5 + q]];
    let go = |d: f64| factor(&by_rows(rows)).update(2, &[0, 1, 2], &[1.0, 1.5, 0.5 + q + d], NEVER).map(|u| u.pivot);
    let d = 2f64.powi(-45);
    assert_eq!((go(d), go(2.0 * d)), (Err(Error::ZeroPivot { pivot: d }), Ok(2.0 * d)));

    let mut lu = factor(&[vec![(0, 1.0), (1, 1.0)], vec![(1, 1.0)]]);
    lu.update(1, &[1], &[1.0], NEVER).unwrap();
    lu.update(1, &[1], &[1.0], NEVER).unwrap();
    assert_eq!(lu.factors().etas, [(1, vec![(0, 1.0)]), (1, vec![])]);
    let d = 450.0 * f64::EPSILON;
    assert_eq!(lu.update(1, &[0, 1], &[1.0, 1.0 + d], NEVER), Err(Error::ZeroPivot { pivot: d }));
}

/// The entry d of the new column is small itself, but terms +-1/2 (in L) or +-1 (in a row eta) cancel on it. These count for `ZeroPivot`: d must be
/// above 1e-13 of them. L = [1; 1/2 1; 1/2 q 1] with q = 2^-10, and the spike is (1, -512, d).
#[test]
fn terms_that_cancel_on_a_small_entry() {
    let q = 1.0 / 1024.0;
    let go = |d: f64| factor(&by_rows([[1.0, 0.0, 0.5], [0.5, 1.0, 0.5], [0.5, q, 1.0]])).update(2, &[0, 1, 2], &[1.0, -511.5, d], NEVER).map(|u| u.pivot);
    let d = 2f64.powi(-45);
    assert_eq!((go(d), go(2.0 * d)), (Err(Error::ZeroPivot { pivot: d }), Ok(2.0 * d)));

    let go = |d: f64| {
        let mut lu = factor(&[vec![(0, 1.0), (2, 1.0)], vec![(1, 1.0), (2, 1.0)], vec![(2, 1.0)]]);
        lu.update(2, &[2], &[1.0], NEVER).unwrap();
        assert_eq!(lu.factors().etas.len(), 1);
        same_line(&lu.factors().etas[0].1, &[(0, 1.0), (1, 1.0)]);
        lu.update(2, &[0, 1, 2], &[1.0, -1.0, d], NEVER).map(|u| u.pivot)
    };
    let u = f64::EPSILON;
    assert_eq!((go(450.0 * u), go(452.0 * u)), (Err(Error::ZeroPivot { pivot: 450.0 * u }), Ok(452.0 * u)));
}

/// The row eta has the entries 1, 1, 1, and its terms are 1, -1 and q = 2^-20 in any order. The new column has q + d in row 3, so d is left. It must be
/// above 1e-13 of the largest term, wherever that stands: 2^-44 is not, 2^-43 is.
#[test]
fn the_largest_term_of_a_row_eta() {
    let q = 2f64.powi(-20);
    for t in [[q, 1.0, -1.0], [1.0, q, -1.0], [1.0, -1.0, q]] {
        let go = |d: f64| {
            let mut lu = factor(&[vec![(0, 1.0), (3, 1.0)], vec![(1, 1.0), (3, 1.0)], vec![(2, 1.0), (3, 1.0)], vec![(3, 1.0)]]);
            lu.update(3, &[3], &[1.0], NEVER).unwrap();
            same_line(&lu.factors().etas[0].1, &[(0, 1.0), (1, 1.0), (2, 1.0)]);
            lu.update(3, &[0, 1, 2, 3], &[t[0], t[1], t[2], q + d], NEVER).map(|u| u.pivot)
        };
        let d = 2f64.powi(-44);
        assert_eq!((go(d), go(2.0 * d)), (Err(Error::ZeroPivot { pivot: d }), Ok(2.0 * d)));
    }
}

/// The columns (1, 1, 0), (0, 1, 1) and (0, 0, 1). Putting slot 1 in again leaves the eta 1 in row 1. Slot 2 := (1, 1 + q, q + d) with q = 2^-20 has q in row 1 of
/// the spike, left of 1 + q, and the pivot is q + d - q = d. Not the q but the 1 behind it counts for `ZeroPivot`.
#[test]
fn terms_behind_the_spike() {
    let q = 2f64.powi(-20);
    let go = |d: f64| {
        let mut lu = factor(&[vec![(0, 1.0), (1, 1.0)], vec![(1, 1.0), (2, 1.0)], vec![(2, 1.0)]]);
        lu.update(1, &[1, 2], &[1.0, 1.0], NEVER).unwrap();
        assert_eq!(lu.factors().etas, [(1, vec![(0, 1.0)])]);
        lu.update(2, &[0, 1, 2], &[1.0, 1.0 + q, q + d], NEVER).map(|u| u.pivot)
    };
    let d = 2f64.powi(-44);
    assert_eq!((go(d), go(2.0 * d)), (Err(Error::ZeroPivot { pivot: d }), Ok(2.0 * d)));
}

/// `ask_count` goes up at the 100th update; it is advice, and the updates after it are made.
#[test]
fn update_counts() {
    let mut lu = factor(&unit(1));
    let up: Vec<bool> = (0..1000).map(|_| lu.update(0, &[0], &[2.0], NEVER).unwrap().ask_count).collect();
    assert_eq!((up.iter().position(|&x| x), up.iter().filter(|&&x| x).count()), (Some(99), 901));
    assert_eq!((lu.updates(), lu.ftran(&[4.0], NEVER).unwrap().x), (1000, vec![2.0]));
}

/// Slots j < n are e_j + e_n, slot n is e_n and becomes (1, -1, 1, -1, .., d): the pivot is d, beside n terms +-1 that cancel.
/// For n = 2 the terms decide: 0.9992e-13 is too small. For n = 1000 the uncertainty of alpha_n = d does: t_i = 2 in n rows and 1000 + 2d
/// in the last, with rho = (-1, .., -1, 1), which gives 3000 2^-52 = 6.66e-13.
#[test]
fn many_terms_that_cancel() {
    let go = |n: usize, d: f64| {
        let cols: Vec<Col> = (0..=n).map(|j| if j == n { vec![(n, 1.0)] } else { vec![(j, 1.0), (n, 1.0)] }).collect();
        let v: Vec<f64> = (0..=n).map(|i| if i == n { d } else if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
        factor(&cols).update(n, &(0..=n as u32).collect::<Vec<_>>(), &v, NEVER).map(|u| u.pivot)
    };
    let u = f64::EPSILON;
    assert_eq!((go(2, 450.0 * u), go(2, 452.0 * u)), (Err(Error::ZeroPivot { pivot: 450.0 * u }), Ok(452.0 * u)));
    assert_eq!((go(1000, 2048.0 * u), go(1000, 4096.0 * u)), (Err(Error::ZeroPivot { pivot: 2048.0 * u }), Ok(4096.0 * u)));
}

/// B = [1 0; 1024 1]. After slot 1 := (0, 1), which leaves the eta 1024, slot 1 := (1, 1024 + d) has the spike (1, d). A pivot is
/// small beside the largest entry of the spike, 1, not beside the 1024 it was computed from: d = 2^-30 = 9.3e-10 raises no such flag.
#[test]
fn small_beside_the_spike() {
    let mut lu = factor(&[vec![(0, 1.0), (1, 1024.0)], vec![(1, 1.0)]]);
    lu.update(1, &[1], &[1.0], NEVER).unwrap();
    let d = 2f64.powi(-30);
    let u = lu.update(1, &[0, 1], &[1.0, 1024.0 + d], NEVER).unwrap();
    assert_eq!((u.pivot, u.disagreement, u.ask_small_pivot), (d, 0.0, false));
}

/// I_2, then slot 0 := (d, 1), slot 1 := (1, 0), slot 0 := (1, 1). The factors hold 1 - 1/d, which has lost digits of the 1, so
/// the last pivot is d only up to rounding, while alpha_0 = 1 exactly. (check, in doubles)
#[test]
fn disagreement() {
    for (d, pivot, gap, up) in [
        (1e-10, 1.000000082740371e-10, 8.274036411668976e-08, false),
        (3e-10, 2.9999991379980884e-10, 2.8733397053597833e-07, true),
        (1e-09, 1.000000082740371e-09, 8.274036409084036e-08, false),
        (3e-09, 3.000000026176508e-09, 8.725502621262334e-09, false),
    ] {
        let mut lu = factor(&unit(2));
        lu.update(0, &[0, 1], &[d, 1.0], NEVER).unwrap();
        lu.update(1, &[0], &[1.0], NEVER).unwrap();
        let u = lu.update(0, &[0, 1], &[1.0, 1.0], NEVER).unwrap();
        assert_eq!((u.pivot, u.disagreement, u.ask_disagreement), (pivot, gap, up));
        // U gets the pivot, not alpha_p d
        assert_eq!(lu.factors().u[1].1, pivot);
    }
}

/// Each solve, `prepare` and `replace` polls `cancel` once for so little work.
#[test]
fn polls() {
    let n = Cell::new(0);
    let count = || { n.set(n.get() + 1); false };
    let mut lu = BasisLu::factor(&matrix(2, &unit(2)), &[0, 1], Options::default(), &count).unwrap();
    lu.ftran(&[1.0, 2.0], &count).unwrap();
    lu.btran(&[1.0, 2.0], &count).unwrap();
    lu.ftran_sparse(&[1], &[2.0], &count).unwrap();
    lu.btran_sparse(&[1], &[2.0], &count).unwrap();
    let e = lu.prepare(&[1], &[2.0], &count).unwrap();
    lu.replace(1, &e, &count).unwrap();
    lu.update(1, &[1], &[3.0], &count).unwrap();
    lu.refactor(&count).unwrap();
    assert_eq!(n.get(), 10);
    // factors made by `refactor` are other factors
    let e = lu.prepare(&[1], &[2.0], NEVER).unwrap();
    lu.refactor(NEVER).unwrap();
    assert_eq!(lu.replace(1, &e, NEVER), Err(Error::Stale));
}

/// Three limits of SPEC.md, each with every flag down: the residual is within the guarantee and the solution is wrong. These are no wishes: if one of them comes out
/// right one day, SPEC.md ("Not claimed") is to be changed with it. Each case: the basis that is factored, the updates (slot, column), whether it is `btran`, the
/// right-hand side, the exact solution. (check)
#[test]
#[allow(clippy::type_complexity)]
fn wrong_solutions_within_the_guarantee() {
    let cases: Vec<(Vec<Col>, Vec<(usize, Col)>, bool, Vec<f64>, Vec<f64>)> = vec![
        // not refined, since `rowwise` is 3.4e-12, and wrong by 1.5 times the largest component; the norm of |B^-1| |B| is 9e11
        (vec![vec![(0, 1.0), (2, -9.0)], vec![(0, 3.0), (1, 4.0), (2, 2.0)], vec![(1, 4.0)]], vec![(0, vec![(2, 6.0)]), (1, vec![(0, -4000000.0), (2, 9.0)]), (0, vec![(0, 7.0), (1, 4.0)]), (2, vec![(0, 3.0), (1, 7000000.0), (2, -8.0)]), (0, vec![(0, -4.0), (1, -4000000.0), (2, -2000000.0)]), (2, vec![(0, -2.0)])], false, vec![0.0, 2.0, 1.0], vec![-5e-07, 0.0, 1e-06]),
        // the refinement doesn't help and `rowwise` is 1; wrong by 10 times the largest component; the norm is 3e8
        (vec![vec![(0, 8.0)], vec![(1, -5.0), (3, 7.0)], vec![(2, 200000000.0), (3, 8.0)], vec![(3, -4.0)]], vec![(1, vec![(3, 4.0), (1, -4.0)]), (0, vec![(2, -400000000.0), (0, -2.0)]), (3, vec![(2, -6.0)]), (2, vec![(0, -600000000.0), (3, 8.0)]), (1, vec![(1, 4.0), (0, 4.0)]), (0, vec![(1, 9.0)])], true, vec![1.0, 0.0, 0.0, 3.0], vec![-0.1111111111111111, 0.1111111111111111, -0.5, -8333333.333333333]),
        // fresh factors of a basis whose norm is 1.000002, with entries from 1e-79 to 1e89
        (vec![vec![(0, 7e+89), (1, 3e+61), (2, -3e-79)], vec![(2, -5e-61), (1, -6e+79), (0, -9e+42)], vec![(1, 5e-24), (2, -6e-55)]], vec![], false, vec![7e-27, 0.0, 0.0], vec![1e-116, 5.000000000000001e-135, -9.166666666666667e-141]),
    ];
    for (k, (cols, steps, trans, rhs, want)) in cases.into_iter().enumerate() {
        let mut lu = factor(&cols);
        for (p, c) in steps {
            let (i, v): (Vec<u32>, Vec<f64>) = c.iter().map(|&(i, v)| (i as u32, v)).unzip();
            assert!(!lu.update(p, &i, &v, NEVER).unwrap().refactor());
        }
        let solve = |lu: &mut BasisLu| if trans { lu.btran(&rhs, NEVER) } else { lu.ftran(&rhs, NEVER) }.unwrap();
        let error = |s: &Solution| {
            let top = want.iter().fold(0.0f64, |a, x| a.max(x.abs()));
            s.x.iter().zip(&want).fold(0.0f64, |a, (x, w)| a.max((x - w).abs())) / top
        };
        let s = solve(&mut lu);
        assert!(s.quality.relative <= 0.7e-9 && error(&s) > 1.4, "{k}: {s:?}");
        assert_eq!((s.quality.rowwise <= 1e-11, s.quality.rowwise > 0.5), (k == 0, k > 0), "{:?}", s.quality);
        // `refactor` cures the two that come from updates
        lu.refactor(NEVER).unwrap();
        let s = solve(&mut lu);
        assert_eq!(error(&s) < 1e-14, k < 2, "{k}: {s:?}");
    }
}

/// `rowwise` when numbers leave the range. B = (1, 1e-200), (0, 1) and a = (1e-200, 0): x = a, and row 1 has the one term 1e-400, so |r_1| / t_1 is 1, but the term
/// underflows and 0 is returned. B' = (1, 1), (1e308, -1e308) and c = (1.7e308, 1.7e308): y_0 = 8.5e307 + 0.85, y_1 = 8.5e307 - 0.85, and row 1 has terms above the
/// range, so `rowwise` and the residual are infinite. Then there is no refinement, and the second test, which scales, accepts.
#[test]
fn quality_outside_the_range() {
    let s = factor(&[vec![(0, 1.0), (1, 1e-200)], vec![(1, 1.0)]]).ftran(&[1e-200, 0.0], NEVER).unwrap();
    assert_eq!(s, Solution { x: vec![1e-200, 0.0], quality: Quality { relative: 0.0, rowwise: 0.0, refined: false } });
    let s = factor(&[vec![(0, 1.0), (1, 1.0)], vec![(0, 1e308), (1, -1e308)]]).btran(&[1.7e308, 1.7e308], NEVER).unwrap();
    assert_eq!(s, Solution { x: vec![8.5e307, 8.5e307], quality: Quality { relative: 0.0, rowwise: f64::INFINITY, refined: false } });
}

/// Updates whose numbers leave the range. In the first the row (1, 1e200) of U is removed with the pivot 1e-200, so mu is 1e400. In the others alpha = (1, 1, 1)
/// solves B alpha = a exactly, but row 1 has the terms 1e308 and -1e308, so t_1 is infinite as computed. For slot 0 that makes the uncertainty of alpha_0 infinite, and
/// for slot 2, where row 1 has the weight 0, it is 0 times infinity. Neither says that the pivot is 0, so both updates are made, with the flag up. The new pivot is
/// alpha_p = 1 times the old one.
#[test]
fn updates_outside_the_range() {
    let mut lu = factor(&[vec![(0, 1.0)], vec![(0, 1e200), (1, 1e-200)]]);
    let before = lu.factors();
    assert_eq!(lu.update(0, &[0], &[2.0], NEVER), Err(Error::Overflow));
    assert_eq!(lu.factors(), before);
    let b = [vec![(0, 1.0), (1, 1e308)], vec![(0, 1.0), (1, -1e308)], vec![(2, 1.0)]];
    for (p, pivot) in [(0, 1e308), (2, 1.0)] {
        let u = factor(&b).update(p, &[0, 2], &[2.0, 1.0], NEVER).unwrap();
        assert_eq!(u, UpdateInfo { pivot, disagreement: 0.0, ask_disagreement: true, ask_small_pivot: false, ask_fill: false, ask_count: false });
    }
}

/// `cancel` is polled within the triangular solves: a full lower triangle with m = 1000 has 500 500 entries, which `ftran` reads once in L and once in the residual
/// test, and `btran` too. Two million units of work would be 15 polls; one million, at most 2^17 + 1000 between two polls, is 7, and one more at the start.
#[test]
fn long_solves_poll() {
    let m = 1000;
    let mut lu = factor(&(0..m).map(|j| (j..m).map(|i| (i, if i == j { 1.0 } else { 1.0 / 1024.0 })).collect()).collect::<Vec<Col>>());
    let n = Cell::new(0);
    let count = || { n.set(n.get() + 1); false };
    lu.ftran(&vec![1.0; m], &count).unwrap();
    assert!(n.get() >= 8, "{} polls", n.get());
    n.set(0);
    lu.btran(&vec![1.0; m], &count).unwrap();
    assert!(n.get() >= 8, "{} polls", n.get());
}

/// B = (d) and a = MAX, the largest double. alpha = MAX / d is rounded up for this d, so alpha d is above the range, while the new pivot is a itself. Nothing can be
/// said of the disagreement then, and it is infinite.
#[test]
fn a_disagreement_outside_the_range() {
    let d = 3.0;
    assert_eq!(f64::MAX / d * d, f64::INFINITY);
    let u = factor(&[vec![(0, d)]]).update(0, &[0], &[f64::MAX], NEVER).unwrap();
    assert_eq!((u.pivot, u.disagreement, u.ask_disagreement), (f64::MAX, f64::INFINITY, true));
}
