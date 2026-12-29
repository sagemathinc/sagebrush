//! Fixed numbers for every public function and every field it returns, with each option at each of its values. tests/data/fixed.txt is made by tools/fixed.py:
//! exact arithmetic with fractions (sizes and logarithms at 50 digits) from SPEC.md's definitions, nothing of src/. Its matrices aren't symmetric: each triangle is another
//! problem. Numbers written here are worked out by hand; the comment beside each says how.
mod common;
use common::*;
use ldl_bk::front::*;
use ldl_bk::*;
use std::collections::HashMap;
use Symmetry::*;

type Block<'a> = (Vec<&'a str>, HashMap<&'a str, Vec<f64>>);
/// The file's blocks: a head line (its words), then named lines of numbers.
fn blocks() -> Vec<Block<'static>> {
    let mut v: Vec<Block> = vec![];
    for l in include_str!("data/fixed.txt").lines().filter(|l| !l.starts_with('#')) {
        let (tag, rest) = l.split_once(' ').unwrap_or((l, ""));
        if ["matrix", "system", "factors", "backward", "certificate"].contains(&tag) {
            v.push((l.split(' ').collect(), HashMap::new()));
        } else {
            v.last_mut().unwrap().1.insert(tag, rest.split_whitespace().map(|x| x.parse().unwrap()).collect());
        }
    }
    v
}
fn mat<T: Scalar>(n: usize, x: &[f64]) -> Mat<T> {
    let w = 1 + T::COMPLEX as usize;
    Mat::new(n, x.len() / w / n, x.chunks(w).map(|c| T::from_parts(c[0], c[w - 1])).collect()).unwrap()
}
#[track_caller]
fn close(x: f64, y: f64, t: f64) {
    assert!((x - y).abs() <= t * y.abs(), "{x:e} for {y:e}");
}
/// every part to within t times the largest entry
#[track_caller]
fn near<T: Scalar>(x: &Mat<T>, y: &Mat<T>, t: f64) {
    let big = y.data().iter().fold(0.0f64, |m, y| m.max(y.re().abs()).max(y.im().abs()));
    assert_eq!((x.rows(), x.cols()), (y.rows(), y.cols()));
    for (x, y) in x.data().iter().zip(y.data()) {
        assert!((x.re() - y.re()).abs().max((x.im() - y.im()).abs()) <= t * big, "{x:?} for {y:?}");
    }
}
fn whole(x: &[f64]) -> Vec<usize> {
    x.iter().map(|x| *x as usize).collect()
}
const T: f64 = 2e-14;

fn system<T: Scalar>(a: &Mat<T>, b: &Mat<T>, lower: bool, herm: bool, v: &HashMap<&str, Vec<f64>>) -> bool {
    let n = a.rows();
    let mut found = true;
    for o in every(if herm { Hermitian } else { Symmetric }) {
        if (o.triangle == Triangle::Lower) != lower {
            continue;
        }
        let f = ldl(a, &Options { ignore_imaginary_diagonal: true, ..o }, &go).unwrap();
        near(&f.solve(b, &go).unwrap(), &mat(n, &v["x"]), 1e-13);
        near(&f.inverse(&go).unwrap(), &mat(n, &v["inverse"]), 1e-13);
        let (d, det) = (&v["det"], f.det());
        let ((s, l), z) = (det.sign_log(), det.value());
        let size = d[0].hypot(d[1]);
        assert!((z.re() - d[0]).abs().max((z.im() - d[1]).abs()) < 1e-13 * size, "{z:?} {d:?}");
        assert!((s.re() - d[2]).abs().max((s.im() - d[3]).abs()) < 1e-13 && (l - d[4]).abs() < 1e-13, "{s:?} {l} {d:?}");
        let m = det.mantissa.re().abs().max(det.mantissa.im().abs());
        assert!((1.0..2.0).contains(&m));
        close(det.mantissa.re() * 2f64.powi(det.exponent as i32), z.re(), 0.0);
        close(f.norm1(), v["norm1"][0], 1e-15);
        let q = f.rcond(&go).unwrap() / v["norm1"][1];
        found &= (q - 1.0).abs() < 1e-13;
        assert!(q > 1.0 - 1e-13 && q < 1.5, "{q}");
    }
    let s = scipy_solve(a, b, lower, herm, &go).unwrap();
    near(&s.x, &mat(n, &v["x"]), 1e-13);
    let o = Options { triangle: if lower { Triangle::Lower } else { Triangle::Upper }, order: if lower { Order::Forward } else { Order::Backward }, symmetry: if herm { Hermitian } else { Symmetric }, pivoting: Pivoting::BunchKaufman, block: 0, ignore_imaginary_diagonal: true };
    assert_eq!(s.rcond, ldl(a, &o, &go).unwrap().rcond(&go).unwrap());
    assert!(!s.ill_conditioned && s.backward_error < 1e-15);
    found
}
fn factors<T: Scalar>(a: &Mat<T>, head: &[&str], v: &HashMap<&str, Vec<f64>>) {
    let n = a.rows();
    let [lower, herm, forward, rook] = [1, 2, 3, 4].map(|i| head[i] == "1");
    let triangle = if lower { Triangle::Lower } else { Triangle::Upper };
    let pivoting = if rook { Pivoting::Rook } else { Pivoting::BunchKaufman };
    let (l, d, packed): (Mat<T>, Mat<T>, Mat<T>) = (mat(n, &v["f"]), mat(n, &v["d"]), mat(n, &v["packed"]));
    let (perm, ipiv) = (whole(&v["perm"]), v["ipiv"].iter().map(|x| *x as i64).collect::<Vec<_>>());
    for block in [0, 1, 2, 3] {
        let o = Options {
            triangle,
            symmetry: if herm { Hermitian } else { Symmetric },
            pivoting,
            order: if forward { Order::Forward } else { Order::Backward },
            block,
            ignore_imaginary_diagonal: true,
        };
        let f = ldl(a, &o, &go).unwrap();
        assert_eq!((f.n(), *f.options(), f.perm().unwrap()), (n, o, perm.clone()));
        assert_eq!(whole(&v["blocks"]), f.block_sizes().unwrap().iter().map(|x| *x as usize).collect::<Vec<_>>());
        near(&f.factor().unwrap(), &l, T);
        near(&f.d().unwrap(), &d, T);
        let column = |x: Vec<T>| Mat::new(x.len(), 1, x).unwrap();
        let (dd, sub) = ((0..n).map(|k| d.get(k, k).unwrap()).collect::<Vec<_>>(), (1..n).map(|k| d.get(k, k - 1).unwrap()).collect::<Vec<_>>());
        near(&column(f.diagonal().unwrap()), &column(dd.clone()), T);
        near(&column(f.subdiagonal().unwrap()), &column(sub.clone()), T);
        let (x, y, e) = f.scaled_d().unwrap();
        assert_eq!(e, 0);
        near(&column(x), &column(dd), T);
        near(&column(y), &column(sub), T);
        assert!(f.d_is_exact() && f.loaded_exactly() && f.zero_pivot().is_none());
        close(f.factor_max(), l.data().iter().map(|x| x.re().hypot(x.im())).fold(0.0, f64::max), T);
        match &v["inertia"][..] {
            [p, m] => assert_eq!(f.inertia().unwrap(), Inertia { positive: *p as usize, negative: *m as usize, zero: 0 }),
            _ => assert_eq!(f.inertia().err(), Some(LdlError::NotHermitian)),
        }
        let q = f.lapack().unwrap();
        near(&q.factors, &packed, T);
        assert_eq!((q.ipiv, q.info), (ipiv.clone(), 0));
    }
    if forward && herm {
        let m = matlab_ldl(a, triangle, pivoting, &go).unwrap();
        let get = |i: usize, j: usize| if lower { l.get(i, j).unwrap() } else { l.get(j, i).unwrap().conj() };
        near(&m.l, &build2(n, get), T);
        near(&m.d, &d, T);
        assert_eq!((m.p.clone(), m.triangle, m.complex_diagonal), (perm.iter().map(|p| p + 1).collect(), triangle, T::COMPLEX));
        let at = |k: usize| perm.iter().position(|p| *p == k).unwrap();
        near(&m.l_two_outputs().unwrap(), &build2(n, |i, j| if lower { get(at(i), j) } else { get(i, at(j)) }), T);
        assert_eq!(m.p_matrix().unwrap(), build2(n, |i, j| (perm[j] == i) as u8 as f64));
    }
    if forward == lower && !rook {
        let s = scipy_ldl(a, lower, herm, &go).unwrap();
        let at = |k: usize| perm.iter().position(|p| *p == k).unwrap();
        near(&s.lu, &build2(n, |i, j| l.get(at(i), j).unwrap()), T);
        near(&s.d, &d, T);
        assert_eq!((s.perm, s.complex_warning), (perm, T::COMPLEX && herm));
        if !T::COMPLEX {
            let r = r_bunch_kaufman(&Mat::new(n, n, a.data().iter().map(|x| x.re()).collect()).unwrap(), triangle, &go).unwrap();
            near(&r.factors, &Mat::new(n, n, packed.data().iter().map(|x| x.re()).collect()).unwrap(), T);
            assert_eq!((r.ipiv, r.info), (ipiv, 0));
        }
    }
}
fn build2<T: Scalar>(n: usize, f: impl Fn(usize, usize) -> T) -> Mat<T> {
    Mat::new(n, n, (0..n * n).map(|t| f(t % n, t / n)).collect()).unwrap()
}
fn backward<T: Scalar>(n: usize, head: &[&str], v: &HashMap<&str, Vec<f64>>) {
    let small = |x: &[f64]| mat::<T>(n, &x.iter().map(|x| x * 5e-324).collect::<Vec<_>>());
    let s = scipy_solve(&mat::<T>(n, &v["a"]), &small(&v["b"]), head[3] == "1", head[4] == "1", &go).unwrap();
    assert_eq!(s.x, small(&v["x"]));
    close(s.backward_error, v["error"][0], 1e-15);
}
fn certificate<T: Scalar>(n: usize, v: &HashMap<&str, Vec<f64>>) {
    let a = mat::<T>(n, &v["a"]);
    let f = ldl(&a, &Options::default(), &go).unwrap();
    assert_eq!(f.factor().unwrap(), mat(n, &v["f"]));
    let (c, b) = (certify_inertia(&a, &f, &go).unwrap(), &v["bounds"]);
    close(c.error_bound, b[0], 1e-13);
    assert_eq!(backward_error_bound(&a, &f, &go).unwrap(), c.error_bound);
    close(c.smallest_eigenvalue_bound, b[1], 1e-15);
    assert_eq!((c.certified, c.inertia), (b[2] == 1.0, f.inertia().unwrap()));
}
/// 4 matrices, 14 readings of them, 56 factorizations; 12 systems whose solution is rounded to units of 2^-1074; 7 certificates.
#[test]
fn from_exact_arithmetic() {
    let all = blocks();
    let mut count = [0; 5];
    let mut found = 0; // systems for which the estimate is the norm of the inverse itself
    let mut now = &all[0];
    for b in &all {
        let (head, v) = b;
        let u = |i: usize| head[i].parse::<usize>().unwrap();
        match head[0] {
            "matrix" => {
                now = b;
                count[0] += 1;
            }
            "system" | "factors" => {
                let n = now.0[2].parse().unwrap();
                let (a, rhs) = (&now.1["a"], &now.1["b"]);
                count[1 + (head[0] == "factors") as usize] += 1;
                match (now.0[3], head[0]) {
                    ("0", "system") => found += system::<f64>(&mat(n, a), &mat(n, rhs), head[1] == "1", head[2] == "1", v) as usize,
                    ("0", _) => factors::<f64>(&mat(n, a), head, v),
                    (_, "system") => found += system::<C64>(&mat(n, a), &mat(n, rhs), head[1] == "1", head[2] == "1", v) as usize,
                    _ => factors::<C64>(&mat(n, a), head, v),
                }
            }
            "backward" => {
                count[3] += 1;
                if u(2) == 1 { backward::<C64>(u(1), head, v) } else { backward::<f64>(u(1), head, v) }
            }
            _ => {
                count[4] += 1;
                if u(2) == 1 { certificate::<C64>(u(1), v) } else { certificate::<f64>(u(1), v) }
            }
        }
    }
    assert!(found >= 9, "{found}");
    assert_eq!(count, [4, 12, 48, 12, 7]);
}

/// |i - j|, and its congruences with the unit diagonal matrix of i^k (Hermitian and symmetric), at an order with several panels. Inverse, determinant and norms are
/// closed forms (tools/fixed.py checks them in fractions for n to 12): the inverse has 1/2 beside the diagonal and -1 on it, but for the corners.
#[test]
fn distance_matrix() {
    fn run<T: Scalar>(n: usize, s: Symmetry) {
        // i^k; for a real matrix 1
        let turn = |k: usize| if T::COMPLEX { [T::ONE, T::from_parts(0.0, 1.0), -T::ONE, T::from_parts(0.0, -1.0)][k % 4] } else { T::ONE };
        let other = |k: usize| if s == Hermitian { turn(k).conj() } else { turn(k) };
        let a = build(n, s, |i, j| (turn(i) * other(j)).scale((i - j) as f64));
        let m = (n - 1) as f64;
        // the inverse of S A S^H is S^-H A^-1 S^-1, and 1 / turn is its conjugate
        let inverse = build2(n, |i, j| {
            let x = if i.abs_diff(j) == n - 1 { 0.5 / m } else if i == j && (i == 0 || i == n - 1) { -(m - 1.0) / (2.0 * m) } else if i == j { -1.0 } else if i.abs_diff(j) == 1 { 0.5 } else { 0.0 };
            (other(i).conj() * turn(j).conj()).scale(x)
        });
        // det S^2, for the symmetric one
        let square = (0..n).fold(T::ONE, |t, k| t * turn(k) * other(k));
        for o in every(s).into_iter().filter(|o| [0, 1, 48].contains(&o.block)) {
            let f = ldl(&a, &o, &go).unwrap();
            if s == Hermitian {
                assert_eq!(f.inertia().unwrap(), Inertia { positive: 1, negative: n - 1, zero: 0 });
            }
            near(&f.inverse(&go).unwrap(), &inverse, 1e-11);
            let (sign, l) = f.det().sign_log();
            let sign = sign - if n % 2 == 1 { square } else { -square };
            assert!(sign.re().hypot(sign.im()) < 1e-12);
            // (n - 1) 2^(n - 2)
            close(l, m.ln() + (m - 1.0) * std::f64::consts::LN_2, 1e-13);
            close(f.norm1(), m * (m + 1.0) / 2.0, 1e-15);
            close(f.rcond(&go).unwrap(), 1.0 / (m * (m + 1.0)), 1e-11);
        }
    }
    run::<f64>(130, Hermitian);
    run::<C64>(125, Hermitian);
    run::<C64>(125, Symmetric);
}

fn real(n: usize, x: &[f64]) -> Mat<f64> {
    Mat::new(n, n, x.to_vec()).unwrap()
}
fn p2(e: i32) -> f64 {
    2f64.powi(e / 2) * 2f64.powi(e - e / 2)
}
/// SPEC.md, "Scaling": the exponents by hand. An entry under 2^-300 brings the largest to 2^960; an overflow brings it there, then to 2^480, then to 1.
#[test]
fn scaling_exponents() {
    let f = |x: f64, y: f64, p| ldl(&real(2, &[0.0, x, x, y]), &Options { pivoting: p, ..Options::default() }, &go).unwrap();
    for p in [Pivoting::Rook, Pivoting::BunchKaufman] {
        // [[0, x], [x, 0]] is its own D: x / 2^e = 2^960
        for (x, e) in [(p2(-300), 0), (p2(-301), -1261), (p2(-1074), -2034), (p2(1000), 0)] {
            let d = f(x, 0.0, p).scaled_d().unwrap();
            assert_eq!(d, (vec![0.0, 0.0], vec![if e == 0 { x } else { p2(960) }], e));
        }
        // a small entry beside one above 2^960 stays
        assert_eq!(f(p2(-400), p2(970), p).scaled_d().unwrap().2, 0);
    }
    // m [[1, 1], [1, -1]]: D = m diag(1, -2); -2 m is out of range for m = 2^1023, which goes to 2^960
    let m = p2(1023);
    let g = ldl(&real(2, &[m, m, m, -m]), &Options::default(), &go).unwrap();
    assert_eq!((g.scaled_d().unwrap(), g.d().err(), g.loaded_exactly()), ((vec![p2(960), -p2(961)], vec![0.0], 63), Some(LdlError::Overflow), true));
    // |A|_1 = 2^1024 is out of range too, and only as a number: 2^-1023 [[1, 1], [1, -1]] / 2 is the inverse, rcond is 1 / (2 * 1)
    assert_eq!((g.norm1(), g.rcond(&go).unwrap(), g.det()), (f64::INFINITY, 0.5, Det { mantissa: -1.0, exponent: 2047 }));
    // [[0, e, 0], [e, 0, b], [0, b, b]], b = 2^1000, e = 2^-k: L_31 = b / e and the last pivot b, so L fits at every scale or at none
    let h = |k: i32| ldl(&real(3, &[0.0, p2(-k), 0.0, p2(-k), 0.0, p2(1000), 0.0, p2(1000), p2(1000)]), &Options { pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go);
    assert_eq!(h(20).unwrap().factor_max(), p2(1020));
    assert_eq!(h(24).err(), Some(LdlError::Overflow));
    // D scaled back: 10 u - 9 u / 1 ... of 2^-1074 [[10, 3, 1], [3, 1, 0], [1, 0, 0]] isn't a multiple of u = 2^-1074
    let a = real(3, &[10., 3., 1., 3., 1., 0., 1., 0., 0.].map(|x| x * 5e-324));
    let g = ldl(&a, &Options::default(), &go).unwrap();
    assert!(!g.d_is_exact() && g.loaded_exactly());
    // D = diag(10, 1/10, -1) u exactly: 1 - 9/10, then -1/10 - (3/10)^2 / (1/10); the rule takes 10, then the pair (its 1/10 is under alpha 3/10)
    let (d, e, x) = g.scaled_d().unwrap();
    assert_eq!((g.block_sizes().unwrap(), x), (vec![1, 2, 0], -1074 + 3 - 960));
    // 10 u is 2^3 (1.25) u: brought to 1.25 2^960; the rest times 2^957 / u
    for (x, y) in d.iter().chain(&e).zip([10.0, 0.1, -0.1, 0.0, -0.3]) {
        assert!((x / p2(957) - y).abs() < 1e-15, "{d:?} {e:?}");
    }
}
/// The factors for output of 2^-1074 [[5, 0, 3], [0, 1, 0], [3, 0, 0]]: D's entries are whole units, moved away from zero (1x1 pivots) before L is made from them.
#[test]
fn output_on_the_grid() {
    let u = 5e-324;
    // 1x1 pivots 5, then -9/5 = -1.8 -> -2: under Bunch-Kaufman. 5 >= alpha 3 takes the first, and L_31 = 3/5
    let a = real(3, &[5., 0., 3., 0., 1., 0., 3., 0., 0.].map(|x| x * u));
    let s = scipy_ldl(&a, true, true, &go).unwrap();
    assert_eq!((s.d, s.lu, s.perm), (real(3, &[5. * u, 0., 0., 0., u, 0., 0., 0., -2. * u]), real(3, &[1., 0., 0.6, 0., 1., 0., 0., 0., 1.]), vec![0, 1, 2]));
    // [[8, 3, 5], [3, 1, 4], [5, 4, 1]]: after 8, the rest is [[-1/8, 17/8], [17/8, -17/8]]. |-1/8| < alpha 17/8, and 17/8 >= alpha 17/8 takes the last: -17/8 -> -3
    let s = scipy_ldl(&real(3, &[8., 3., 5., 3., 1., 4., 5., 4., 1.].map(|x| x * u)), true, true, &go).unwrap();
    assert_eq!((s.perm.clone(), s.d.get(1, 1)), (vec![0, 2, 1], Some(-3. * u)));
    // its L is (17/8) / -3 and the last pivot -1/8 + (17/8)^2 / 3 = 1.38 -> 2
    assert_eq!((s.lu.get(1, 1).unwrap(), s.d.get(2, 2)), (-17. / 24., Some(2. * u)));
    // [[8, 3, 4], [3, 1, 4], [4, 4, 2]]: the rest is [[-1/8, 5/2], [5/2, 0]], a pair: 5/2 -> 3, away from zero, and -1/8 -> 0, toward it
    let s = scipy_ldl(&real(3, &[8., 3., 4., 3., 1., 4., 4., 4., 2.].map(|x| x * u)), true, true, &go).unwrap();
    assert_eq!((s.d.get(1, 1), s.d.get(2, 1), s.d.get(1, 2), s.d.get(2, 2)), (Some(0.0), Some(3. * u), Some(3. * u), Some(0.0)));
}
/// SPEC.md, "Pivoting": the tests at their limits, on matrices whose entries are the numbers compared.
#[test]
fn pivot_tests_at_their_limits() {
    let sizes = |x: &[f64], p| ldl(&real(3, x), &Options { pivoting: p, ..Options::default() }, &go).unwrap();
    let (bk, rook) = (Pivoting::BunchKaufman, Pivoting::Rook);
    // c = 1 in row 2, g = 2 in column 2: |S_11| g >= alpha c^2 at S_11 = alpha / 2
    for (x, blocks) in [(ALPHA / 2.0, vec![1, 2, 0]), ((ALPHA / 2.0).next_down(), vec![2, 0, 1])] {
        let f = sizes(&[x, 1., 0., 1., 0., 2., 0., 2., 0.], bk);
        assert_eq!(f.block_sizes().unwrap()[..1], blocks[..1], "{x}");
        assert_eq!(f.perm().unwrap()[0], 0);
    }
    // then |S_rr| >= alpha g at S_rr = 2 alpha: the pivot is row 2, under both rules
    for p in [bk, rook] {
        let f = sizes(&[0., 1., 0., 1., 2.0 * ALPHA, 2., 0., 2., 0.], p);
        assert_eq!((f.block_sizes().unwrap()[0], f.perm().unwrap()[0]), (1, 1));
        let f = sizes(&[0., 1., 0., 1., (2.0 * ALPHA).next_down(), 2., 0., 2., 0.], p);
        assert_eq!((f.block_sizes().unwrap(), f.perm().unwrap()), if p == bk { (vec![2, 0, 1], vec![0, 1, 2]) } else { (vec![2, 0, 1], vec![1, 2, 0]) });
    }
    // Rook goes on where g is larger than c by the last bit
    let f = sizes(&[0., 1., 0., 1., 0., 1.0f64.next_up(), 0., 1.0f64.next_up(), 0.], rook);
    assert_eq!(f.perm().unwrap(), [1, 2, 0]);
    // complex: 3 + 4i is 7 for Bunch-Kaufman and 5 for Rook; 4.0 is over alpha 5 = 3.2 and under alpha 7 = 4.48
    let a = Mat::new(2, 2, vec![C64::new(4., 0.), C64::new(3., 4.), C64::new(3., -4.), C64::new(0., 0.)]).unwrap();
    for (p, blocks) in [(bk, [2, 0]), (rook, [1, 1])] {
        assert_eq!(ldl(&a, &Options { pivoting: p, ..Options::default() }, &go).unwrap().block_sizes().unwrap(), blocks);
    }
}
/// Below 2^-900 sizes are held on another scale: |S_11| / c with c ordinary and S_11 tiny, both ways round (see `Size`).
#[test]
fn sizes_on_two_scales() {
    let t = p2(-950);
    // S_11 = 2^-950, c = 1, g = 1: 2^-950 < alpha, S_22 = 0: a pair
    let f = |x: &[f64]| ldl(&real(3, x), &Options { pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go).unwrap();
    // (2^970 keeps A from being scaled up)
    let big = p2(970);
    let g = f(&[t, 1., 0., 1., 0., 0., 0., 0., big]);
    assert_eq!((g.block_sizes().unwrap(), g.perm().unwrap(), g.scaled_d().unwrap().2), (vec![2, 0, 1], vec![0, 1, 2], 0));
    // S_11 = 2^-950, c = 2^-400 in row 2 whose largest is 1: 2^-550 is under alpha 2^-400, so rows 1 and 2 are a pair
    let g = f(&[t, p2(-400), 0., p2(-400), 0., 1., 0., 1., big]);
    assert_eq!((g.block_sizes().unwrap(), g.perm().unwrap()), (vec![2, 0, 1], vec![0, 1, 2]));
    // [[x, c], [c, 0]] with one of x, c just under 2^-900 and the other not: x = c / 2 is under alpha c, x = c (1 + 2^-52) is over it
    let edge = p2(-900);
    for (x, c, blocks) in [(edge / 2.0, edge, [2, 0]), (edge * 0.75, edge, [1, 1]), (edge, edge.next_down(), [1, 1]), (edge * 1.25, edge * 0.9, [1, 1])] {
        for p in [Pivoting::BunchKaufman, Pivoting::Rook] {
            let g = ldl(&real(3, &[x, c, 0., c, 0., 0., 0., 0., big]), &Options { pivoting: p, ..Options::default() }, &go).unwrap();
            assert_eq!(g.block_sizes().unwrap()[..2], blocks, "{x:e} {c:e}");
        }
    }
    // S_11 = 2^-990, c = 2^-950 in row 2 whose largest is 1: 2^-40 >= alpha 2^-950, S_11 is taken
    let g = f(&[p2(-990), t, 0., t, 0., 1., 0., 1., big]);
    assert_eq!((g.block_sizes().unwrap()[0], g.perm().unwrap()[0], g.factor_max()), (1, 0, p2(40)));
}

/// The terms of the certificate for underflow, by hand: A = [[0, e, 0], [e, 0, 1], [0, 1, 1]], e = 2^-498, L_31 = 2^498 under Bunch-Kaufman. All other terms are
/// about 1e-14; n (8n + 16) 2^-1022 (1 + |L^H|)(1 + |L|) is 3 * 40 * 2^-1022 * 2^996.
#[test]
fn certificate_with_a_large_l() {
    let e = p2(-498);
    let a = real(3, &[0., e, 0., e, 0., 1., 0., 1., 1.]);
    let f = ldl(&a, &Options { pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go).unwrap();
    assert_eq!(f.factor_max(), p2(498));
    close(backward_error_bound(&a, &f, &go).unwrap(), 120.0 * 2f64.powi(-26), 1e-7);
}
/// Matrices for which only one of the estimator's three starts finds the norm of the inverse: the second (without it, or with other weights, rcond is 3 times too large), then the
/// third (8 times). |A|_1 = 10, |A^-1|_1 = 5 and 6, 4: the inverse of the last is [[-8, 2, 6], [2, 0, 0], [6, 0, -4]] / 4, the other's was computed in fractions.
#[test]
fn starts_of_the_estimator() {
    for (n, x, truth) in [(4, vec![0., 3., -3., 0., 3., -2., 3., 2., -3., 3., -2., -1., 0., 2., -1., 0.], 1.0 / 50.0), (3, vec![0., 2., 0., 2., -1., 3., 0., 3., -1.], 1.0 / 24.0)] {
        close(ldl(&real(n, &x), &Options::default(), &go).unwrap().rcond(&go).unwrap(), truth, 1e-14);
    }
}
/// `ill_conditioned` is rcond < 2^-52: diag(1, x) has rcond x.
#[test]
fn ill_conditioned_limit() {
    for (x, ill) in [(p2(-52), false), (p2(-52) * (1.0 - p2(-40)), true), (p2(-53), true), (p2(-51), false)] {
        let s = scipy_solve(&real(2, &[1., 0., 0., x]), &Mat::new(2, 1, vec![1., x]).unwrap(), true, true, &go).unwrap();
        close(s.rcond, x, 1e-15);
        assert_eq!((s.ill_conditioned, s.x.data(), s.backward_error), (ill, &[1., 1.][..], 0.0));
    }
}
/// `info`, `zero_pivot` and `Singular` for diag(1, 0, 2, 0): the first zero met, counted from 1 in `info` and from 0 elsewhere; the last one if elimination starts there.
#[test]
fn zero_pivots() {
    let a = build(4, Hermitian, |i, j| if i == j { [1.0, 0.0, 2.0, 0.0][i] } else { 0.0 });
    for (t, order, k) in [(Triangle::Lower, Order::Forward, 1), (Triangle::Upper, Order::Backward, 3)] {
        let f = ldl(&a, &Options { order, ..Options::default() }, &go).unwrap();
        assert_eq!((f.zero_pivot(), f.lapack().unwrap().info, f.rcond(&go).unwrap()), (Some(k), k + 1, 0.0));
        assert_eq!(f.solve(&Mat::new(4, 1, vec![1.0; 4]).unwrap(), &go).err(), Some(LdlError::Singular { pivot: k }));
        assert_eq!(f.inverse(&go).err(), Some(LdlError::Singular { pivot: k }));
        assert_eq!((f.inertia().unwrap(), f.det()), (Inertia { positive: 2, negative: 0, zero: 2 }, Det { mantissa: 0.0, exponent: 0 }));
        assert_eq!(r_bunch_kaufman(&a, t, &go).unwrap().info, k + 1);
    }
}
/// Matrices, numbers, options and messages.
#[test]
fn small_types() {
    let m = Mat::new(2, 3, vec![1, 2, 3, 4, 5, 6]).unwrap();
    assert_eq!((m.rows(), m.cols(), m.get(1, 0), m.get(0, 2), m.get(2, 0), m.get(0, 3)), (2, 3, Some(2), Some(5), None, None));
    assert_eq!((Mat::from_row_major(2, 3, &[1, 3, 5, 2, 4, 6]).unwrap(), m.data()), (m.clone(), &[1, 2, 3, 4, 5, 6][..]));
    assert_eq!((Mat::from_row_major(2, 2, &[1, 2, 3]).err(), m.into_data()), (Some(LdlError::Shape), vec![1, 2, 3, 4, 5, 6]));
    let (x, y) = (C64::new(3.0, 4.0), C64::new(1.0, -2.0));
    // (3 + 4i)(1 - 2i) = 3 + 8 + (4 - 6)i; (3 + 4i)/(1 - 2i) = (3 + 4i)(1 + 2i)/5 = (-5 + 10i)/5
    assert_eq!((x + y, x - y, x * y, -x, x.div(y)), (C64::new(4., 2.), C64::new(2., 6.), C64::new(11., -2.), C64::new(-3., -4.), C64::new(-1., 2.)));
    // (3 + 4i)/(2 + i) = (3 + 4i)(2 - i)/5 = (10 + 5i)/5: the other branch
    assert_eq!((x.div(C64::new(2., 1.)), x.scale(0.5), x.conj(), x.re(), x.im()), (C64::new(2., 1.), C64::new(1.5, 2.), C64::new(3., -4.), 3.0, 4.0));
    assert_eq!((x.mag(Norm::One), x.mag(Norm::Two), C64::from_re(2.0), C64::ONE, C64::COMPLEX), (7.0, 5.0, C64::new(2., 0.), C64::new(1., 0.), true));
    assert_eq!((C64::new(3.0 * p2(1000), 4.0 * p2(1000)).mag(Norm::Two), C64::new(3.0 * p2(-1000), 4.0 * p2(-1000)).mag(Norm::Two)), (5.0 * p2(1000), 5.0 * p2(-1000)));
    let r = -3.0f64;
    assert_eq!((r.mag(Norm::One), r.mag(Norm::Two), Scalar::re(r), Scalar::im(r), Scalar::conj(r), Scalar::scale(r, 2.0), Scalar::div(r, 2.0)), (3.0, 3.0, -3.0, 0.0, -3.0, -6.0, -1.5));
    assert_eq!((f64::from_parts(2.0, 9.0), f64::from_re(2.0), C64::from_parts(2.0, 9.0), <f64 as Scalar>::ONE, <f64 as Scalar>::COMPLEX), (2.0, 2.0, C64::new(2., 9.), 1.0, false));
    let d = Options { triangle: Triangle::Lower, symmetry: Hermitian, pivoting: Pivoting::Rook, order: Order::Forward, block: 0, ignore_imaginary_diagonal: false };
    assert_eq!(Options::default(), d);
    // 3 2^-1 and 3i 2^2: value and logarithm
    let (v, w) = (Det { mantissa: 1.5, exponent: 0 }, Det { mantissa: C64::new(0.0, -1.5), exponent: 3 });
    assert_eq!((v.value(), v.sign_log().0, w.value(), w.sign_log().0), (1.5, 1.0, C64::new(0., -12.), C64::new(0., -1.)));
    // ln 1.5, ln 12
    close(v.sign_log().1, 0.4054651081081644, 1e-15);
    close(w.sign_log().1, 2.4849066497880004, 1e-15);
    for (e, s) in [
        (LdlError::NotSquare, "the matrix must be square"),
        (LdlError::Shape, "the shape doesn't fit the data"),
        (LdlError::TooLarge, "the matrix is too large"),
        (LdlError::NotFinite, "the input has a NaN or an infinity"),
        (LdlError::ComplexDiagonal { index: 3 }, "diagonal entry 3 of a Hermitian matrix has a nonzero imaginary part"),
        (LdlError::Singular { pivot: 4 }, "the matrix is singular: pivot 4 is exactly zero"),
        (LdlError::Overflow, "a number of the answer is beyond the largest double"),
        (LdlError::Cancelled, "cancelled"),
        (LdlError::NotHermitian, "a complex symmetric matrix has no inertia"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}
