//! Fixed numbers for every public function and every field of the results. tests/common/values.rs is written by tools/fixed.py: 60-digit numbers computed from SPEC.md's definitions by other
//! formulas than src/'s, and what SciPy 1.18.1 returned ("scipy.*"). Values that need no computation are written out here.
mod common;
#[path = "common/values.rs"]
mod values;
use common::*;
use rrqr_check as ck;
use strong_rrqr::front::*;
use strong_rrqr::*;

fn want(name: &str) -> &'static [f64] {
    values::VALUES.iter().find(|v| v.0 == name).unwrap_or_else(|| panic!("no value {name}")).1
}
/// Equal to 1e-13 of the largest number of the list, and each to 1e-12 of itself if it isn't tiny beside that.
fn near(name: &str, got: &[f64]) {
    let w = want(name);
    assert_eq!(got.len(), w.len(), "{name}");
    let top = w.iter().filter(|x| x.is_finite()).fold(0.0f64, |a, x| a.max(x.abs()));
    for (l, (g, w)) in got.iter().zip(w).enumerate() {
        assert!(g == w || (g - w).abs() <= 1e-13 * top.max(1.0), "{name}[{l}]: {g:e}, not {w:e}");
    }
}
fn flat<T: Scalar>(a: &Mat<T>) -> Vec<f64> {
    a.data().iter().flat_map(|x| if T::COMPLEX { vec![x.re(), x.im()] } else { vec![x.re()] }).collect()
}
fn matrix<T: Scalar>(name: &str, a: &Mat<T>) {
    near(name, &flat(a));
}
fn list(name: &str, a: &[usize]) {
    assert_eq!(a.iter().map(|x| *x as f64).collect::<Vec<_>>(), want(name), "{name}");
}
/// Each field to 1e-12 of itself (the remainders that are 0 but for rounding: to 1e-14 of A's norm, at most 100 here).
fn quality(name: &str, q: &Quality) {
    let got = [q.strong as u8 as f64, q.rho, q.swaps as f64, q.k_pivoted as f64, q.g, q.g_measured, q.rest_fro, q.rest_rel, q.rest_norm_estimate, q.sigma_low];
    for (l, (g, w)) in got.iter().zip(want(name)).enumerate() {
        assert!(g == w || (g - w).abs() <= 1e-12 * w.abs() || *w == 0.0 && g.abs() < 1e-12, "{name}[{l}]: {g:e}, not {w:e}");
    }
}
fn error(name: &str, e: &Error) {
    for (g, w) in [e.fro, e.rel, e.norm_estimate].iter().zip(want(name)) {
        assert!((g / w - 1.0).abs() < 1e-12, "{name}: {g:e}, not {w:e}");
    }
}
fn a() -> Mat<f64> {
    Mat::new(7, 6, want("a").to_vec()).unwrap()
}
fn z() -> Mat<Z> {
    Mat::new(6, 5, want("z").chunks(2).map(|x| C64::new(x[0], x[1])).collect()).unwrap()
}
/// A^H
fn turned<T: Scalar>(a: &Mat<T>) -> Mat<T> {
    mat(a.cols(), a.rows(), |i, j| a.get(j, i).unwrap().conj())
}
fn f(f: f64) -> Options {
    Options::with_f(f)
}
const INF: f64 = f64::INFINITY;

fn strong<T: Scalar>(name: &str, a: &Mat<T>, pick: Pick, o: Options) {
    let x = strong_rrqr(a, pick, o, &never).unwrap();
    list(&format!("{name}.perm"), x.perm());
    matrix(&format!("{name}.t"), x.t());
    quality(&format!("{name}.quality"), x.quality());
    assert!(x.f() == o.f && (x.rows(), x.cols(), x.k()) == (a.rows(), a.cols(), x.t().rows()));
    if values::VALUES.iter().all(|v| v.0 != format!("{name}.q")) {
        return;
    }
    matrix(&format!("{name}.r11"), &x.r11().unwrap());
    matrix(&format!("{name}.r12"), &x.r12().unwrap());
    matrix(&format!("{name}.r22"), &x.r22().unwrap());
    let q = x.q(a.rows(), &never).unwrap();
    matrix(&format!("{name}.q"), &q);
    // fewer columns are the first ones, and Q C and Q^H C are products with that Q
    let near = |x: &Mat<T>, y: &Mat<T>| assert!(x.rows() == y.rows() && x.cols() == y.cols() && x.data().iter().zip(y.data()).all(|(x, y)| (*x - *y).re().abs().max((*x - *y).im().abs()) < 1e-12), "{name}");
    near(&x.q(2, &never).unwrap(), &mat(a.rows(), 2, |i, j| q.get(i, j).unwrap()));
    near(&x.apply_q(false, a, &never).unwrap(), &times(&q, a));
    near(&x.apply_q(true, a, &never).unwrap(), &times(&turned(&q), a));
}
#[test]
fn factorizations() {
    let (a, z) = (a(), z());
    // interchanges: none at infinity, one at 2, two at 1
    strong("a.inf", &a, Pick::Rank(4), f(INF));
    strong("a.f2", &a, Pick::Rank(4), Options::default());
    strong("a.f1", &a, Pick::Rank(4), f(1.0));
    strong("z.inf", &z, Pick::Rank(3), f(INF));
    strong("z.f1", &z, Pick::Rank(3), f(1.0));
    for l in [0, 1] {
        strong(&format!("a.stop{l}"), &a, Pick::Rank(4), Options { f: 1.0, max_swaps: Some(l) });
    }
    // an interchange brings the remainder over the tolerance, and one more column is taken
    strong("a.tol", &a, Pick::Tol(0.45), f(1.0));
    strong("a.tol2", &a, Pick::Tol(0.25), Options::default());
    strong("a.diag", &a, Pick::Diagonal(0.25), Options::default());
    strong("z.tol", &z, Pick::Tol(0.25), Options::default());
    strong("z.diag", &z, Pick::Diagonal(0.5), Options::default());
}
/// Each rule just under and just over its limit, with the fixed numbers of the pivoted factorization.
#[test]
fn where_the_rules_change() {
    let a = a();
    let q = want("a.inf.quality");
    let (rho, rest) = (q[1], q[7]);
    // an interchange from f (1 + 2^-34) on, 2^-34 = 5.8e-11
    let go = |f: f64| *strong_rrqr(&a, Pick::Rank(4), Options::with_f(f), &never).unwrap().quality();
    let (x, y) = (go(rho / (1.0 + 1e-9)), go(rho / (1.0 + 1e-11)));
    assert!(x.swaps == 1 && y.swaps == 0 && y.strong && y.rho > rho / (1.0 + 1e-11));
    // ||R22||_F <= eps ||A||_F, and |R_kk| > eps |R_11|
    // (k_pivoted too: a pivoting that stopped too early would be made good by one more column afterwards)
    let k = |p| {
        let x = strong_rrqr(&a, p, f(INF), &never).unwrap();
        assert_eq!(x.k(), x.quality().k_pivoted);
        x.k()
    };
    assert_eq!((k(Pick::Tol(rest * (1.0 + 1e-6))), k(Pick::Tol(rest * (1.0 - 1e-6)))), (4, 5));
    let r = want("a.inf.r11");
    let last = (r[15] / r[0]).abs();
    assert_eq!((k(Pick::Diagonal(last * (1.0 + 1e-6))), k(Pick::Diagonal(last * (1.0 - 1e-6)))), (3, 4));
    assert_eq!([1.0 + 1e-6, 1.0 - 1e-6].map(|s| scipy_estimate_rank(&a, last * s, &never).unwrap()), [3, 4]);
}
/// Twelve copies of the matrix along a diagonal, a little apart in size: at f = 2 each needs its one interchange, of gain 2.26, and none of these counts as failed (ten failures would end it).
#[test]
fn interchanges_that_gain_little() {
    let a = a();
    let b = mat(84, 72, |i, j| if i / 7 == j / 6 { a.get(i % 7, j % 6).unwrap() * (1.0 + (i / 7) as f64 / 1024.0) } else { 0.0 });
    let x = strong_rrqr(&b, Pick::Rank(48), Options::default(), &never).unwrap();
    assert!(x.quality().strong && x.quality().swaps == 12 && (x.quality().rho / want("a.f2.quality")[1] - 1.0).abs() < 1e-12, "{:?}", x.quality());
}
#[test]
fn by_columns_and_by_rows() {
    fn one<T: Scalar>(name: &str, a: &Mat<T>, k: usize, o: Options) {
        let d = interp(a, Pick::Rank(k), o, &never).unwrap();
        list(&format!("{name}.idx"), &d.idx);
        matrix(&format!("{name}.t"), &d.t);
        error(&format!("{name}.error"), &d.error);
        quality(&format!("{name}.quality"), &d.quality);
        assert!(d.k == k && d.sketch.is_none());
    }
    one("id.a", &a(), 4, f(1.0));
    one("id.a2", &a(), 3, Options::default());
    one("id.z", &z(), 3, f(1.0));
    fn rows<T: Scalar>(name: &str, a: &Mat<T>, k: usize) {
        let d = interp_rows(&turned(a), Pick::Rank(k), f(1.0), &never).unwrap();
        list(&format!("{name}.idx"), &d.idx);
        matrix(&format!("{name}.t"), &turned(&d.s));
        error(&format!("{name}.error"), &d.error);
        quality(&format!("{name}.quality"), &d.quality);
        assert!(d.k == k);
    }
    rows("rows.a", &a(), 4);
    rows("rows.z", &z(), 3);
}
#[test]
fn skeletons() {
    fn one<T: Scalar>(name: &str, a: &Mat<T>, pick: Pick, o: Options, k: usize) {
        let d = skeleton(a, pick, o, &never).unwrap();
        list(&format!("{name}.cols"), &d.cols);
        list(&format!("{name}.rows"), &d.rows);
        matrix(&format!("{name}.core"), &d.core);
        matrix(&format!("{name}.s"), &d.s);
        matrix(&format!("{name}.t"), &d.t);
        error(&format!("{name}.error"), &d.error);
        quality(&format!("{name}.col_quality"), &d.col_quality);
        quality(&format!("{name}.row_quality"), &d.row_quality);
        assert_eq!(d.k, k);
    }
    one("skel.a", &a(), Pick::Rank(4), f(1.0), 4);
    one("skel.at", &turned(&a()), Pick::Tol(0.25), Options::default(), 4);
    one("skel.z", &z(), Pick::Rank(3), f(1.0), 3);
}
#[test]
fn curs() {
    fn one<T: Scalar>(name: &str, a: &Mat<T>, k: usize, o: Options) {
        let d = cur(a, Pick::Rank(k), o, &never).unwrap();
        list(&format!("{name}.cols"), &d.cols);
        list(&format!("{name}.rows"), &d.rows);
        matrix(&format!("{name}.u"), &d.u);
        error(&format!("{name}.error"), &d.error);
        // (U is the best one, so A - C U R is A less both projections)
        error(&format!("{name}.error"), &d.projection_error);
        near(&format!("{name}.cond"), &[d.cond_c, d.cond_r]);
        quality(&format!("{name}.col_quality"), &d.col_quality);
        quality(&format!("{name}.row_quality"), &d.row_quality);
        // what is added for rounding (SPEC.md, "The error's own rounding": 160 u and 4 (k + l + 4) u S); the plain norm has nothing added
        let (n, over) = (want(&format!("{name}.error")), want(&format!("{name}.over"))[0]);
        for (e, w) in [(d.error.fro, n[0]), (d.error.rel, n[1])] {
            assert!((e / w - 1.0 - over).abs() < 5e-15, "{name}: {:e} {over:e}", e / w - 1.0);
        }
        assert!((d.projection_error.fro / n[0] - 1.0).abs() < 5e-15);
    }
    let (a, z) = (a(), z());
    one("cur.a", &a, 4, f(1.0));
    one("cur.at", &turned(&a), 4, f(1.0));
    one("cur.at2", &turned(&a), 4, Options::default());
    one("cur.z", &z, 3, f(1.0));
    one("cur.zh", &turned(&z), 3, f(1.0));
}
/// The numbers of the sketch are fixed too: the generator, its order, 10 rows more than k, and for a tolerance 32 rows, then twice as many, and half the tolerance that failed.
#[test]
fn sketches_by_seed() {
    fn one<T: Scalar>(name: &str, a: &Mat<T>, pick: Pick, seed: u64, k: usize) {
        let d = interp_random(a, pick, seed, Options::default(), &never).unwrap();
        list(&format!("{name}.idx"), &d.idx);
        matrix(&format!("{name}.t"), &d.t);
        error(&format!("{name}.error"), &d.error);
        quality(&format!("{name}.quality"), &d.quality);
        assert!(d.k == k && d.sketch == Some(want(&format!("{name}.sketch"))[0] as usize));
    }
    let g = |i: usize, j: usize| 1.0 / (1 + i + 2 * j) as f64;
    one("sketch.b", &mat(14, 15, g), Pick::Rank(3), 5, 3);
    one("sketch.c", &mat(15, 14, |i, j| C64::new(g(i, j), 1.0 / (2 + 3 * i + j) as f64)), Pick::Rank(3), 6, 3);
    one("sketch.d", &mat(40, 36, |i, j| 1.0 / (1.0 + (i as f64 - j as f64).powi(2) / 8.0)), Pick::Tol(0.1), 4, 15);
    // rank 30: 32 rows aren't 30 + 10
    let mut r = Rng(3);
    let (x, y): (Mat<f64>, Mat<f64>) = (mat(80, 30, |_, _| r.int(4)), mat(30, 70, |_, _| r.int(4)));
    let d = interp_random(&times(&x, &y), Pick::Tol(1e-8), 1, Options::default(), &never).unwrap();
    assert_eq!((d.k, d.sketch), (30, Some(64)));
}
#[test]
fn scipys_own_numbers() {
    fn one<T: Scalar>(name: &str, a: &Mat<T>) {
        for (what, x) in [("tol", 0.5), ("rank", 2.0)] {
            let d = scipy_interp_decomp(a, x, None, &never).unwrap();
            list(&format!("scipy.{name}.{what}.idx"), &[&[d.k][..], &d.idx].concat());
            matrix(&format!("scipy.{name}.{what}.proj"), &d.t);
            if what == "rank" {
                let b = scipy_reconstruct_skel_matrix(a, d.k, &d.idx).unwrap();
                matrix(&format!("scipy.{name}.skel"), &b);
                matrix(&format!("scipy.{name}.interp"), &scipy_reconstruct_interp_matrix(&d.idx, &d.t).unwrap());
                matrix(&format!("scipy.{name}.id"), &scipy_reconstruct_matrix_from_id(&b, &d.idx, &d.t, &never).unwrap());
            }
        }
        assert_eq!(scipy_estimate_rank(a, 0.5, &never).unwrap() as f64, want(&format!("scipy.{name}.tol.idx"))[0]);
        let e = [1, 3].map(|its| scipy_estimate_spectral_norm(a, its, 9, &never).unwrap());
        near(&format!("norm.{name}"), &e);
    }
    one("a", &a());
    one("z", &z());
    // a sketch for a rank, by its seed; A itself for a tolerance
    let b = mat(14, 15, |i, j| 1.0 / (1 + i + 2 * j) as f64);
    let d = scipy_interp_decomp(&b, 3.7, Some(5), &never).unwrap();
    list("sketch.b.idx", &d.idx);
    assert!(d.sketch == Some(13) && scipy_interp_decomp(&b, 0.1, Some(5), &never).unwrap().sketch.is_none());
}
/// k past the rank, with U of the size 1e32 or so: what is added is 8 N^2 u^2 S, S from the factors returned and A - C U R from check/'s integers.
#[test]
fn what_pairs_of_doubles_can_hide() {
    // rank 1, rows and columns far apart
    let (a, k) = (mat(2, 2, |i, j| [two(1.0, -15), two(3.0, 26)][i] * [two(1.0, -24), two(1.0, 29)][j]), 2);
    let c = cur(&a, Pick::Rank(k), Options::default(), &never).unwrap();
    let (x, z) = (mat(a.rows(), k, |i, j| a.get(i, c.cols[j]).unwrap()), mat(k, a.cols(), |i, j| a.get(c.rows[i], j).unwrap()));
    let abs = |x: &Mat<f64>| mat(x.rows(), x.cols(), |i, j| x.get(i, j).unwrap().abs());
    let (xy, z1) = (times(&abs(&x), &abs(&c.u)), abs(&z));
    let norm = |v: Vec<f64>| v.iter().map(|x| x * x).sum::<f64>().sqrt();
    let na = norm(a.data().to_vec());
    let s = 2f64.sqrt() * na + (0..k).map(|p| norm((0..a.rows()).map(|i| xy.get(i, p).unwrap()).collect()) * norm((0..a.cols()).map(|j| z1.get(p, j).unwrap()).collect())).sum::<f64>();
    let true_one = ck::exact_difference(&m(&a), &m(&x), &m(&c.u), &m(&z)).norm().over(ck::Ext::new(1.0, 0));
    let second = 8.0 * (2 * k + 2).pow(2) as f64 * 2f64.powi(-106) * s;
    println!("said {:e}, true {true_one:e}, second {second:e}", c.error.fro);
    assert!(second > 10.0 * true_one && ((c.error.fro - true_one) / second - 1.0).abs() < 1e-6);
}
/// The parts that only hold or name things.
#[test]
fn matrices_numbers_and_names() {
    let a = Mat::from_row_major(2, 3, &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0]).unwrap();
    assert!((a.rows(), a.cols()) == (2, 3) && a.data() == [1.0, 4.0, 2.0, 5.0, 3.0, 6.0] && a.get(1, 0) == Some(4.0) && a.get(0, 2) == Some(3.0));
    assert!(a.get(2, 0).is_none() && a.get(0, 3).is_none() && a.clone().into_data() == a.data() && Mat::new(2, 3, a.data().to_vec()).unwrap() == a);
    assert_eq!(Mat::from_row_major(2, 3, &[1.0; 5]).err(), Some(RqError::Shape));
    let (x, y) = (C64::new(1.0, 2.0), C64::new(3.0, -5.0));
    assert!(x + y == C64::new(4.0, -3.0) && x - y == C64::new(-2.0, 7.0) && x * y == C64::new(13.0, 1.0) && -x == C64::new(-1.0, -2.0) && C64::default() == C64::new(0.0, 0.0));
    assert!(x.conj() == C64::new(1.0, -2.0) && x.scale(3.0) == C64::new(3.0, 6.0) && C64::new(0.0, 2.0).recip() == C64::new(0.0, -0.5) && (x.re(), x.im()) == (1.0, 2.0));
    assert!(C64::ONE == C64::new(1.0, 0.0) && C64::from_re(2.0) == C64::new(2.0, 0.0) && C64::from_parts(1.0, 2.0) == x && C64::COMPLEX && !f64::COMPLEX);
    assert!(f64::from_parts(1.0, 2.0) == 1.0 && f64::from_re(2.0) == 2.0 && 2.0f64.recip() == 0.5 && Scalar::conj(3.0) == 3.0 && Scalar::scale(3.0, 2.0) == 6.0 && f64::ONE == 1.0 && (3.0f64.re(), 3.0f64.im()) == (3.0, 0.0));
    assert!(Pick::rank(3) == Pick::Rank(3) && Pick::tolerance(0.5) == Pick::Tol(0.5) && Pick::diagonal(0.5) == Pick::Diagonal(0.5));
    assert!(Options::default() == Options { f: 2.0, max_swaps: None } && Options::with_f(3.0) == Options { f: 3.0, max_swaps: None } && MAX_ELEMS == 2147483646);
    for (e, s) in [
        (RqError::Shape, "shapes"), (RqError::TooLarge, "too large"), (RqError::NotFinite, "infinity in the matrix"), (RqError::Cancelled, "cancelled"), (RqError::Tolerance, "tolerance"),
        (RqError::Rank, "min(m, n)"), (RqError::Factor, "factor f"), (RqError::Index, "permutation"), (RqError::Overflow, "largest double"), (RqError::Range, "2^1800"),
    ] {
        assert!(e.to_string().contains(s), "{e}");
    }
}
/// Every number in the file is used: a name that no test asks for would hide a missing test.
#[test]
fn every_value_has_a_test() {
    let known = ["a", "z", "a.f1", "a.f2", "a.inf", "z.f1", "z.inf", "a.stop0", "a.stop1", "a.tol", "a.tol2", "a.diag", "z.tol", "z.diag", "id.a", "id.a2", "id.z", "rows.a", "rows.z", "skel.a", "skel.at", "skel.z",
        "cur.a", "cur.at", "cur.at2", "cur.z", "cur.zh", "norm", "sketch.b", "sketch.c", "sketch.d", "scipy.a", "scipy.a.tol", "scipy.a.rank", "scipy.z", "scipy.z.tol", "scipy.z.rank"];
    for (name, v) in values::VALUES {
        assert!(!v.is_empty() && (known.contains(name) || known.contains(&name.rsplit_once('.').unwrap().0)), "{name}");
    }
}
