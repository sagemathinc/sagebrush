//! Fixed numbers for every public function and every field it returns, with the options that change them. Without the checker of `check/`:
//! - tests/fixed_values.txt: values and vectors from mpmath with 60 digits (tools/gen_fixed.py);
//! - closed forms, with their sources beside them;
//! - signs read off NumPy 2.5.1.
use svd_dense::front::*;
use svd_dense::{bidiagonal_svd, conj_transpose, singular_values, svd, Mat, Method, Scalar, Side, Svd, SvdError, Vectors, C64};

const EPS: f64 = f64::EPSILON;
const METHODS: [Method; 3] = [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi];
fn never() -> bool {
    false
}

struct Case<T> {
    name: String,
    a: Mat<T>,
    d: Vec<f64>,
    e: Vec<f64>,
    s: Vec<f64>,
    /// the first columns of U and of V
    u: Vec<Vec<T>>,
    v: Vec<Vec<T>>,
}
fn mat<T: Scalar>(m: usize, n: usize, f: impl Fn(usize, usize) -> T) -> Mat<T> {
    Mat::new(m, n, (0..m * n).map(|q| f(q % m, q / m)).collect()).unwrap()
}
/// tools/gen_fixed.py's `entry`
fn entry(i: usize, j: usize) -> f64 {
    (((i * i + 3) * (j + 7) + j * j * 5) % 1009) as f64 - 500.0
}
fn cases<T: Scalar>(kind: &str) -> Vec<Case<T>> {
    let mut all = Vec::new();
    for l in include_str!("fixed_values.txt").lines() {
        let p: Vec<&str> = l.split('|').collect();
        let h: Vec<&str> = p[0].split_whitespace().collect();
        if h[1] != kind || (h[2] == "1") != T::COMPLEX {
            continue;
        }
        let [m, n, g] = [3, 4, 5].map(|i| h[i].parse::<usize>().unwrap());
        let real = |t: &str| t.split_whitespace().map(|x| f64::from_bits(u64::from_str_radix(x, 16).unwrap())).collect::<Vec<f64>>();
        let own = |t: &str| real(t).chunks_exact(1 + T::COMPLEX as usize).map(|x| T::from_parts(x[0], x[x.len() - 1])).collect::<Vec<T>>();
        let (mut d, mut e) = (Vec::new(), Vec::new());
        let a = match kind {
            "dense" => Mat::new(m, n, own(p[1])).unwrap(),
            "formula" => mat(m, n, |i, j| T::from_parts(entry(i, j), entry(j, i + 1))),
            _ => {
                d = real(p[1]);
                e = d.split_off(n);
                mat(n, n, |i, j| T::from_re(if i == j { d[i] } else if j == i + 1 { e[i] } else { 0.0 }))
            }
        };
        let cut = |t: &str, m: usize| own(t).chunks_exact(m).map(|c| c.to_vec()).collect::<Vec<_>>();
        let (s, u, v) = (real(p[2]), cut(p[3], m), cut(p[4], n));
        assert!(s.len() == m.min(n) && u.len() == g && v.len() == g);
        all.push(Case { name: h[0].into(), a, d, e, s, u, v });
    }
    all
}
/// Values to 30 eps s_1, or closer if `tol` says so.
fn values(name: &str, got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len(), "{name}");
    for (i, (x, y)) in got.iter().zip(want).enumerate() {
        assert!((x - y).abs() <= tol * want[0], "{name}: s[{i}] = {x:e}, not {y:e}");
    }
}
/// Column i of u and of v are the i-th pair times ONE number of modulus 1, up to `tol` s_1 over the distance from s_i to its neighbours and to 0.
fn pairs<T: Scalar>(name: &str, u: &Mat<T>, v: &Mat<T>, c: (&[f64], &[Vec<T>], &[Vec<T>]), tol: f64) {
    let (s, cu, cv) = c;
    for i in 0..cu.len().min(u.cols()).min(v.cols()) {
        let above = if i > 0 { s[i - 1] - s[i] } else { f64::INFINITY };
        let gap = above.min(s[i] - s.get(i + 1).copied().unwrap_or(0.0));
        let limit = tol * s[0] / gap;
        assert!(limit < 1e-6, "{name}: the test's own case is too close");
        // (the phase from u alone; v must have the same)
        let col = |x: &Mat<T>| x.data()[i * x.rows()..(i + 1) * x.rows()].to_vec();
        let (gu, gv) = (col(u), col(v));
        let f = cu[i].iter().zip(&gu).fold(T::default(), |t, (x, y)| t + x.conj() * *y);
        assert!((f.re().hypot(f.im()) - 1.0).abs() <= limit, "{name}: u[{i}]");
        for (what, got, want) in [("u", &gu, &cu[i]), ("v", &gv, &cv[i])] {
            for (r, (x, y)) in got.iter().zip(want).enumerate() {
                let d = *x - *y * f;
                assert!(d.re().hypot(d.im()) <= 2.0 * limit, "{name}: {what}[{r}, {i}] = {x:?}, not {:?}", *y * f);
            }
        }
    }
}
/// A full factor's columns past the first k: with those, Q Q^H = I.
fn completed<T: Scalar>(name: &str, q: &Mat<T>) {
    let m = q.rows();
    assert_eq!(q.cols(), m);
    for i in 0..m {
        for j in 0..m {
            let t = (0..m).fold(T::default(), |t, l| t + q.get(i, l).unwrap() * q.get(j, l).unwrap().conj());
            let t = t - if i == j { T::ONE } else { T::default() };
            assert!(t.re().hypot(t.im()) < 1e-13, "{name}: row {i} times row {j}");
        }
    }
}
fn shape<T: Copy + Default>(a: &Mat<T>) -> (usize, usize) {
    (a.rows(), a.cols())
}

fn decompositions<T: Scalar>(kind: &str) {
    for c in cases::<T>(kind) {
        let (m, n) = shape(&c.a);
        let k = m.min(n);
        let tol = 30.0 * EPS;
        let want = (&c.s[..], &c.u[..], &c.v[..]);
        for me in METHODS {
            for v in [Vectors::None, Vectors::Thin, Vectors::Full] {
                let name = format!("{} {me:?} {v:?}", c.name);
                let r = svd(&c.a, v, me, &never).unwrap();
                values(&name, &r.s, &c.s, tol);
                assert!(!r.fallback, "{name}");
                if v == Vectors::None {
                    assert!(r.u.is_none() && r.v.is_none() && r.vh() == Ok(None));
                    continue;
                }
                let vh = r.vh().unwrap().unwrap();
                let (u, w) = (r.u.unwrap(), r.v.unwrap());
                let (cu, cv) = if v == Vectors::Full { (m, n) } else { (k, k) };
                assert_eq!((shape(&u), shape(&w), shape(&vh)), ((m, cu), (n, cv), (cv, n)), "{name}");
                pairs(&name, &u, &w, want, tol);
                assert!((0..n).all(|i| (0..cv).all(|j| vh.get(j, i) == w.get(i, j).map(|x| x.conj()))));
                if v == Vectors::Full {
                    completed(&name, &u);
                    completed(&name, &w);
                }
            }
        }
        // the front ends
        let name = &c.name;
        values(name, &singular_values(&c.a, &never).unwrap(), &c.s, tol);
        values(name, &numpy_svdvals(&c.a, &never).unwrap(), &c.s, tol);
        values(name, &matlab_svdvals(&c.a, &never).unwrap(), &c.s, tol);
        for full in [false, true] {
            let r = numpy_svd(&c.a, full, &never).unwrap();
            values(name, &r.s, &c.s, tol);
            assert_eq!((shape(&r.u), shape(&r.vh)), if full { ((m, m), (n, n)) } else { ((m, k), (k, n)) });
            pairs(name, &r.u, &conj_transpose(&r.vh).unwrap(), want, tol);
        }
        let look = |r: Svd<T>, cu: usize, cv: usize| {
            values(name, &r.s, &c.s, tol);
            assert!(!r.fallback);
            assert_eq!((r.u.as_ref().map(shape), r.v.as_ref().map(shape)), ((cu > 0).then_some((m, cu)), (cv > 0).then_some((n, cv))), "{name}");
            if let (Some(u), Some(v)) = (&r.u, &r.v) {
                pairs(name, u, v, want, tol);
            }
        };
        look(matlab_svd(&c.a, Economy::No, &never).unwrap(), m, n);
        look(matlab_svd(&c.a, Economy::Econ, &never).unwrap(), k, k);
        let (cu, cv) = if m > n { (k, k) } else { (m, n) };
        look(matlab_svd(&c.a, Economy::Zero, &never).unwrap(), cu, cv);
        look(r_svd(&c.a, None, None, &never).unwrap(), k, k);
        look(r_svd(&c.a, Some(0), None, &never).unwrap(), 0, k);
        look(r_svd(&c.a, Some(m), Some(1), &never).unwrap(), m, 1);
        look(r_svd(&c.a, Some(1), Some(n), &never).unwrap(), 1, n);
        // condition numbers: the ratio's error is its size times that of s_k
        let ratio = c.s[0] / c.s[k - 1];
        for (what, x) in [
            ("numpy", numpy_cond(&c.a, false, &never)),
            ("numpy, p = -2", numpy_cond(&c.a, true, &never).map(|x| 1.0 / x)),
            ("matlab", matlab_cond(&c.a, &never)),
            ("r", r_kappa(&c.a, &never)),
        ] {
            assert!((x.unwrap() / ratio - 1.0).abs() < 2.0 * tol * ratio, "{name}, {what}: {x:?}, not {ratio}");
        }
    }
}
#[test]
fn decompositions_real() {
    decompositions::<f64>("dense");
}
#[test]
fn decompositions_complex() {
    decompositions::<C64>("dense");
}
/// 36 to 90 rows and columns: blocked reduction, divide and conquer, QR first.
#[test]
fn decompositions_blocked() {
    decompositions::<f64>("formula");
    decompositions::<C64>("formula");
}

#[test]
fn bidiagonal() {
    for c in cases::<f64>("upper") {
        for me in METHODS {
            for side in [Side::Upper, Side::Lower] {
                let name = format!("{} {me:?} {side:?}", c.name);
                let r = bidiagonal_svd(&c.d, &c.e, side, false, me, &never).unwrap();
                values(&name, &r.s, &c.s, 30.0 * EPS);
                assert!(r.u.is_none() && r.v.is_none());
                assert_eq!(r.fallback, me == Method::Jacobi);
                let r = bidiagonal_svd(&c.d, &c.e, side, true, me, &never).unwrap();
                values(&name, &r.s, &c.s, 30.0 * EPS);
                assert_eq!(r.fallback, me == Method::Jacobi);
                // (the lower one is the transpose)
                let (u, v) = if side == Side::Upper { (&c.u, &c.v) } else { (&c.v, &c.u) };
                pairs(&name, &r.u.unwrap(), &r.v.unwrap(), (&c.s, u, v), 30.0 * EPS);
            }
        }
    }
}

/// d = e = 1, upper, n x n. With t = 2 k pi / (2 n + 1): s_k = 2 cos(t / 2), v_k(i) = c sin((n + 1 - i) t), u_k(i) = c sin((n + 1/2 - i) t), i = 1..n, c = 2 / sqrt(2 n + 1).
/// (B v = s u and B^T u = s v by the sum of two sines; at the ends v_k(n + 1) = 0 and u_k(0) = c sin((2 n + 1) t / 2) = c sin(k pi) = 0. k = 1..n are n different values.)
#[test]
fn ones_beside_ones() {
    for n in [24usize, 60, 130] {
        let (w, c) = ((2 * n + 1) as f64, 2.0 / ((2 * n + 1) as f64).sqrt());
        // (sin(q pi / w) for an integer q, taken into the first period exactly)
        let sine = |q: usize| (((q % (2 * (2 * n + 1))) as f64) / w * std::f64::consts::PI).sin();
        let s: Vec<f64> = (1..=n).map(|k| 2.0 * (k as f64 * std::f64::consts::PI / w).cos()).collect();
        let v: Vec<Vec<f64>> = (1..=n).map(|k| (1..=n).map(|i| c * sine(2 * (n + 1 - i) * k)).collect()).collect();
        let u: Vec<Vec<f64>> = (1..=n).map(|k| (1..=n).map(|i| c * sine((2 * (n - i) + 1) * k)).collect()).collect();
        for me in [Method::DivideAndConquer, Method::QrIteration] {
            for (scale, side) in [(1.0, Side::Upper), (2f64.powi(-900), Side::Lower), (2f64.powi(900), Side::Upper)] {
                let r = bidiagonal_svd(&vec![scale; n], &vec![scale; n - 1], side, true, me, &never).unwrap();
                assert!(!r.fallback);
                let name = format!("ones {n} {me:?} {side:?} {scale:e}");
                values(&name, &r.s.iter().map(|x| x / scale).collect::<Vec<_>>(), &s, 30.0 * EPS);
                let (l, m) = if side == Side::Upper { (&u, &v) } else { (&v, &u) };
                pairs(&name, &r.u.unwrap(), &r.v.unwrap(), (&s, l, m), 60.0 * EPS);
            }
        }
    }
}

/// a_ij = min(i, j), i, j = 1..n, times i^(p_i) and i^(-q_j) (powers of the imaginary unit), and [3 A; 4 A] / 5 of twice the height. min(i, j) is the inverse of the
/// tridiagonal matrix (-1, 2, -1) whose last diagonal entry is 1, so (sum of two sines again) its values are 1 / (4 sin^2(x / 2)), x = (2 k - 1) pi / (2 n + 1), with both vectors c sin(i x).
#[test]
fn smaller_of_the_indices() {
    let units = [C64::new(1.0, 0.0), C64::new(0.0, 1.0), C64::new(-1.0, 0.0), C64::new(0.0, -1.0)];
    fn run<T: Scalar>(n: usize, methods: &[Method], p: impl Fn(usize) -> T, q: impl Fn(usize) -> T) {
        let (w, c) = ((2 * n + 1) as f64, 2.0 / ((2 * n + 1) as f64).sqrt());
        let sine = |q: usize| (((q % (2 * (2 * n + 1))) as f64) / w * std::f64::consts::PI).sin();
        let s: Vec<f64> = (1..=n).map(|k| 0.25 / ((2 * k - 1) as f64 / w * std::f64::consts::FRAC_PI_2).sin().powi(2)).collect();
        // (the first 8 pairs: the others' values are too close to each other)
        let x: Vec<Vec<f64>> = (1..=8).map(|k| (1..=n).map(|i| c * sine(i * (2 * k - 1))).collect()).collect();
        let v: Vec<Vec<T>> = x.iter().map(|x| x.iter().enumerate().map(|(j, x)| q(j).scale(*x)).collect()).collect();
        let u: Vec<Vec<T>> = x.iter().map(|x| x.iter().enumerate().map(|(i, x)| p(i).scale(*x)).collect()).collect();
        let u2: Vec<Vec<T>> = u.iter().map(|u| u.iter().map(|x| x.scale(0.6)).chain(u.iter().map(|x| x.scale(0.8))).collect()).collect();
        let a = mat(n, n, |i, j| p(i) * q(j).conj() * T::from_re((i.min(j) + 1) as f64));
        let tall = mat(2 * n, n, |i, j| a.get(i % n, j).unwrap().scale(if i < n { 0.6 } else { 0.8 }));
        let tol = 2.0 * n as f64 * EPS;
        for &me in methods {
            for (a, u) in [(&a, &u), (&tall, &u2)] {
                let name = format!("min(i, j), {} x {n} {me:?}", a.rows());
                let r = svd(a, Vectors::Thin, me, &never).unwrap();
                values(&name, &r.s, &s, tol);
                pairs(&name, &r.u.unwrap(), &r.v.unwrap(), (&s, u, &v), tol);
                let r = svd(&conj_transpose(a).unwrap(), Vectors::Thin, me, &never).unwrap();
                pairs(&name, &r.u.unwrap(), &r.v.unwrap(), (&s, &v, u), tol);
            }
        }
    }
    for n in [33, 60, 140] {
        run::<f64>(n, &METHODS, |_| 1.0, |_| 1.0);
        run::<C64>(n, &METHODS, |i| units[(i * i + 1) % 4], |j| units[(3 * j + j / 7) % 4]);
    }
    // (over 400 columns the blocks of the back transformation are larger)
    run::<f64>(410, &METHODS[..1], |_| 1.0, |_| 1.0);
}

/// diag(1e300 (12 times), a 28 x 28 block of about `size`): scaled, the block's rows have norms down to the subnormal numbers, where a reflector's factor would overflow. The values are 1e300, 12 times,
/// and nothing next to it; the factors stay orthonormal.
#[test]
fn a_block_near_underflow() {
    for size in [1e-120, 1e-140, 1e-147, 1e-150, 1e-155, 1e-158, 1e-160] {
        let a = mat(40, 40, |i, j| if i.min(j) >= 12 { entry(i, j) / 500.0 * size } else if i == j { 1e300 } else { 0.0 });
        for me in METHODS {
            let r = svd(&a, Vectors::Thin, me, &never).unwrap();
            assert!(r.s[..12].iter().all(|x| (x / 1e300 - 1.0).abs() < 1e-14) && r.s[12] < 1e286, "{size:e} {me:?}: {:?}", r.s);
            completed("near underflow, U", &r.u.unwrap());
            completed("near underflow, V", &r.v.unwrap());
        }
    }
}

/// Ratios and limits that are exact numbers.
#[test]
fn condition_numbers_exactly() {
    let diag = |x: &[f64]| mat(x.len(), x.len(), |i, j| if i == j { x[i] } else { 0.0 });
    let a = diag(&[2.0, -8.0, 0.5]);
    assert_eq!((numpy_cond(&a, false, &never), numpy_cond(&a, true, &never), matlab_cond(&a, &never), r_kappa(&a, &never)), (Ok(16.0), Ok(0.0625), Ok(16.0), Ok(16.0)));
    let a = diag(&[2.0, -8.0, 0.0]);
    let inf = f64::INFINITY;
    assert_eq!((numpy_cond(&a, false, &never), numpy_cond(&a, true, &never), matlab_cond(&a, &never), r_kappa(&a, &never)), (Ok(inf), Ok(0.0), Ok(inf), Ok(4.0)));
    // SPEC.md, deviation 3: an entry counts as lost under 64 max(m, n)^2 2^-1022 after scaling. Here that is 576 2^-1022 for 2^464, or 576 2^-486 for 2^1000
    let near = |x: f64| r_kappa(&mat(3, 3, |i, j| if i == j && i < 2 { 2f64.powi(1000) } else if (i, j) == (0, 1) { x * 2f64.powi(-486) } else { 0.0 }), &never);
    assert_eq!((near(577.0), near(575.0)), (Ok(1.0), Err(SvdError::Range)));
}

const REAL: [(usize, usize, &str); 4] = [
    (57, 32, "-++-+---+++++-+-+----+-+------++"),
    (58, 32, "++---++++--+--+--+---+---++-++--"),
    (62, 32, "--+--+++++---+-+-++-+++-+--+++--"),
    (32, 62, "-+-+-++---+---++----+++--+++-++-"),
];
const COMPLEX: [(usize, usize, &str); 4] = [
    (59, 32, "-+---+++-+-+-+-++-+-+--++--+--++"),
    (60, 32, "+++++--++-+-++---+-+-++-+--+++--"),
    (66, 32, "++---+-+-++---+------+-+-+--+---"),
    (32, 66, "+-+-+-++--++---+++---+++----+--+"),
];
/// Signs of the first row of U as numpy.linalg.svd (2.5.1) gives them, for `entry`'s matrices just under and over the shapes where a QR factorization comes first: 58 x 32 real, 60 x 32 complex.
/// (No promise, SPEC.md: a change here says that the path or the steps changed.)
#[test]
fn signs_at_the_crossover_as_numpy() {
    fn signs<T: Scalar>(m: usize, n: usize) -> String {
        let r = numpy_svd(&mat(m, n, |i, j| T::from_parts(entry(i, j), entry(j, i + 1))), false, &never).unwrap();
        (0..m.min(n)).map(|k| if r.u.get(0, k).unwrap().re() < 0.0 { '-' } else { '+' }).collect()
    }
    for (m, n, want) in REAL {
        assert_eq!(signs::<f64>(m, n), want, "{m} x {n}");
    }
    for (m, n, want) in COMPLEX {
        assert_eq!(signs::<C64>(m, n), want, "{m} x {n}, complex");
    }
}

#[test]
fn matrices_and_complex_numbers() {
    let a = Mat::from_row_major(2, 3, &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0]).unwrap();
    assert_eq!((a.rows(), a.cols(), a.data()), (2, 3, &[1.0, 4.0, 2.0, 5.0, 3.0, 6.0][..]));
    assert_eq!((a.get(1, 0), a.get(0, 2), a.get(2, 0), a.get(0, 3)), (Some(4.0), Some(3.0), None, None));
    assert_eq!(a.clone(), Mat::new(2, 3, vec![1.0, 4.0, 2.0, 5.0, 3.0, 6.0]).unwrap());
    assert_eq!(conj_transpose(&a).unwrap().into_data(), [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
    assert_eq!(Mat::from_row_major(2, 3, &[1.0; 5]).unwrap_err(), SvdError::Shape);
    assert_eq!(Mat::from_row_major(0, 3, &[] as &[f64]).unwrap().cols(), 3);
    let (x, y) = (C64::new(1.0, 2.0), C64::new(3.0, -5.0));
    let z = Mat::new(1, 2, vec![x, y]).unwrap();
    assert_eq!(conj_transpose(&z).unwrap(), Mat::new(2, 1, vec![C64::new(1.0, -2.0), C64::new(3.0, 5.0)]).unwrap());
    assert_eq!((x + y, x - y, x * y, -x), (C64::new(4.0, -3.0), C64::new(-2.0, 7.0), C64::new(13.0, 1.0), C64::new(-1.0, -2.0)));
    assert_eq!((x.re(), x.im(), x.conj(), y.scale(2.0), C64::new(3.0, -4.0).recip()), (1.0, 2.0, C64::new(1.0, -2.0), C64::new(6.0, -10.0), C64::new(0.12, 0.16)));
    assert_eq!((C64::ONE, C64::COMPLEX, C64::from_re(3.0), C64::from_parts(3.0, 4.0)), (C64::new(1.0, 0.0), true, C64::new(3.0, 0.0), C64::new(3.0, 4.0)));
    assert_eq!((f64::ONE, f64::COMPLEX, f64::from_re(3.0), f64::from_parts(3.0, 4.0)), (1.0, false, 3.0, 3.0));
    assert_eq!((Scalar::re(3.0), Scalar::im(3.0), Scalar::conj(3.0), Scalar::scale(3.0, 2.0), Scalar::recip(4.0)), (3.0, 0.0, 3.0, 6.0, 0.25));
}
/// The loops that the trait shows without documenting them, in whole numbers: conj(a) . v and y + a c, at lengths on both sides of the blocks of 256.
#[test]
fn hidden_loops() {
    for n in [1usize, 2, 7, 8, 256, 257, 1001] {
        let col = |q: usize| (0..n).map(|i| ((i * (q + 3) + q) % 11) as f64 - 4.0).collect::<Vec<f64>>();
        let r = [0, 1, 2, 3, 4, 5, 6, 7].map(col);
        let z = [0, 1, 2, 3].map(|q| r[q].iter().zip(&r[q + 4]).map(|(a, b)| C64::new(*a, *b)).collect::<Vec<C64>>());
        let (v, w) = (col(8), (0..n).map(|i| C64::new(col(8)[i], col(9)[i])).collect::<Vec<C64>>());
        let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| *a as i64 * *b as i64).sum::<i64>() as f64;
        let (d, y) = (f64::dot4([&r[0], &r[1], &r[2], &r[3]], &v), col(9));
        assert_eq!(d, [0, 1, 2, 3].map(|q| dot(&r[q], &v)));
        let c = C64::dot4([&z[0], &z[1], &z[2], &z[3]], &w);
        for q in 0..4 {
            assert_eq!(c[q], C64::new(dot(&r[q], &v) + dot(&r[q + 4], &y), dot(&r[q], &y) - dot(&r[q + 4], &v)), "{n} {q}");
        }
        let mut t = y.clone();
        f64::axpy4(&mut t, [&r[0], &r[1], &r[2], &r[3]], [2.0, -3.0, 5.0, 7.0]);
        let mut u = w.clone();
        let f = [C64::new(2.0, 1.0), C64::new(-3.0, 4.0), C64::new(5.0, -2.0), C64::new(7.0, 3.0)];
        C64::axpy4(&mut u, [&z[0], &z[1], &z[2], &z[3]], f);
        for i in 0..n {
            assert_eq!(t[i], y[i] + 2.0 * r[0][i] - 3.0 * r[1][i] + 5.0 * r[2][i] + 7.0 * r[3][i]);
            let re = v[i] + 2.0 * r[0][i] - r[4][i] - 3.0 * r[1][i] - 4.0 * r[5][i] + 5.0 * r[2][i] + 2.0 * r[6][i] + 7.0 * r[3][i] - 3.0 * r[7][i];
            let im = y[i] + r[0][i] + 2.0 * r[4][i] + 4.0 * r[1][i] - 3.0 * r[5][i] - 2.0 * r[2][i] + 5.0 * r[6][i] + 3.0 * r[3][i] + 7.0 * r[7][i];
            assert_eq!(u[i], C64::new(re, im), "{n} {i}");
        }
    }
}
#[test]
fn what_the_errors_say() {
    let said = [SvdError::Shape, SvdError::TooLarge, SvdError::NotFinite, SvdError::NoConvergence, SvdError::Cancelled, SvdError::Empty, SvdError::Range].map(|e| e.to_string());
    assert_eq!(said, ["the shape doesn't fit the data", "the matrix is too large", "the matrix has a NaN or an infinity", "the SVD did not converge", "cancelled", "not defined for an empty matrix", "the entries are too far apart in size"]);
}
