//! The checker accepts right results made by hand and refuses broken ones.
use qz_check::*;

const TOL: f64 = 1e-14;

/// A = Q S Z^T, B = Q T Z^T with rotations by a (planes 0, 1) and b (planes 1, 2): a real form of order 4 with the
/// eigenvalues 2 / 1, the pair of [[0, 1], [-4, 0]] - w diag(1, 1), and infinity.
struct Form {
    a: Mat,
    b: Mat,
    s: Mat,
    t: Mat,
    q: Mat,
    z: Mat,
    al: Vec<Z>,
    be: Vec<f64>,
}

fn mul(x: &Mat, y: &Mat) -> Mat {
    let n = x.n;
    let mut d = vec![[0.0; 2]; n * n];
    for j in 0..n {
        for i in 0..n {
            for k in 0..n {
                let (p, q) = (x.at(i, k), y.at(k, j));
                d[i + j * n][0] += p[0] * q[0] - p[1] * q[1];
                d[i + j * n][1] += p[0] * q[1] + p[1] * q[0];
            }
        }
    }
    Mat { n, d }
}
fn adj(x: &Mat) -> Mat {
    let n = x.n;
    Mat { n, d: (0..n * n).map(|k| x.at(k / n, k % n)).map(|z| [z[0], -z[1]]).collect() }
}
fn turn(n: usize, i: usize, t: f64) -> Mat {
    let mut m = Mat { n, d: (0..n * n).map(|k| [f64::from(u8::from(k % (n + 1) == 0)), 0.0]).collect() };
    let (s, c) = t.sin_cos();
    m.d[i + i * n][0] = c;
    m.d[i + 1 + (i + 1) * n][0] = c;
    m.d[i + 1 + i * n][0] = s;
    m.d[i + (i + 1) * n][0] = -s;
    m
}
fn form(scale: f64) -> Form {
    let n = 4;
    let mut s = Mat::real(n, &[2.0, 0.0, 0.0, 0.0, 1.0, 0.0, -4.0, 0.0, 0.5, 1.0, 0.0, 0.0, 3.0, 1.0, 1.0, 5.0]);
    let mut t = Mat::real(n, &[1.0, 0.0, 0.0, 0.0, 0.25, 1.0, 0.0, 0.0, 2.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0]);
    let q = mul(&mul(&turn(n, 0, 0.7), &turn(n, 1, 1.1)), &turn(n, 2, -0.4));
    let z = mul(&mul(&turn(n, 2, 0.3), &turn(n, 0, 2.1)), &turn(n, 1, 0.9));
    for m in [&mut s, &mut t] {
        m.d.iter_mut().for_each(|v| v[0] *= scale);
    }
    let of = |m: &Mat| mul(&mul(&q, m), &adj(&z));
    let (a, b) = (of(&s), of(&t));
    // the block [0 1; -4 0], T = I: w = +-2i, null vector (1, 2i): ||T x|| / ||x|| = 1
    let al = vec![[2.0, 0.0], [0.0, 2.0], [0.0, -2.0], [5.0, 0.0]].into_iter().map(|v| v.map(|x: f64| x * scale)).collect();
    let be = [1.0, 1.0, 1.0, 0.0].map(|x| x * scale).to_vec();
    Form { a, b, s, t, q, z, al, be }
}
fn go(f: &Form) -> Result<Measured, String> {
    schur(&f.a, &f.b, &f.s, &f.t, &f.q, &f.z, &f.al, &f.be, true, TOL)
}

#[test]
fn accepts() {
    for scale in [1.0, 1e-300, 1e300, 1e-160, 1e160] {
        let m = go(&form(scale)).unwrap();
        assert!(m.a < 1e-15 && m.b < 1e-15 && m.q < 2e-15 && m.z < 2e-15, "{m:?}");
    }
    let e = Mat { n: 0, d: vec![] };
    schur(&e, &e, &e, &e, &e, &e, &[], &[], true, TOL).unwrap();
}

#[test]
fn refuses_broken_forms() {
    type Break = (&'static str, fn(&mut Form));
    let breaks: Vec<Break> = vec![
        ("an entry of S", |f| f.s.d[12][0] *= 1.0 + 1e-13),
        ("an entry of T", |f| f.t.d[8][0] *= 1.0 + 1e-13),
        ("a diagonal entry of S with its alpha", |f| {
            f.s.d[0][0] *= 1.0 + 1e-13;
            f.al[0] = f.s.d[0];
        }),
        ("an entry of Q", |f| f.q.d[5][0] += 1e-13),
        ("an entry of Z", |f| f.z.d[2][0] -= 1e-13),
        ("a column of Q doubled, S halved", |f| {
            for i in 0..4 {
                f.q.d[i][0] *= 2.0;
                f.s.d[4 * i][0] *= 0.5;
                f.t.d[4 * i][0] *= 0.5;
            }
            f.al[0][0] *= 0.5;
            f.be[0] *= 0.5;
        }),
        ("Q and Z exchanged", |f| std::mem::swap(&mut f.q, &mut f.z)),
        ("Q transposed", |f| f.q = adj(&f.q)),
        ("a NaN in S", |f| f.s.d[12][0] = f64::NAN),
        ("an infinity in Z", |f| f.z.d[0][0] = f64::INFINITY),
        ("a NaN in alpha", |f| f.al[1][0] = f64::NAN),
        ("T below the diagonal", |f| f.t.d[1][0] = 1e-300),
        ("S below its first subdiagonal", |f| f.s.d[2][0] = 1e-300),
        ("overlapping blocks", |f| f.s.d[1][0] = 1e-300),
        ("a negative diagonal of T", |f| {
            for i in 0..4 {
                f.z.d[i][0] *= -1.0;
            }
            f.s.d[0][0] *= -1.0;
            f.t.d[0][0] *= -1.0;
            f.al[0][0] *= -1.0;
            f.be[0] *= -1.0;
        }),
        ("a negative S beside a zero of T", |f| {
            for i in 0..4 {
                f.z.d[12 + i][0] *= -1.0;
                f.s.d[12 + i][0] *= -1.0;
                f.t.d[12 + i][0] *= -1.0;
            }
            f.al[3][0] *= -1.0;
        }),
        ("alpha of another position", |f| f.al.swap(0, 3)),
        ("beta of another position", |f| f.be.swap(0, 3)),
        ("the pair in the wrong order", |f| f.al.swap(1, 2)),
        ("a wrong eigenvalue of the pair", |f| f.al[1][1] *= 1.0 + 1e-9),
        ("a pair scaled", |f| {
            f.al[1][1] *= 1.01;
            f.be[1] *= 1.01;
        }),
        ("a real part in the pair", |f| f.al[2][0] = 1e-9 * f.al[1][1]),
        ("too short", |f| {
            f.al.pop();
        }),
        ("an imaginary entry in a real form", |f| f.s.d[12][1] = 1e-300),
        ("A of another problem", |f| {
            // 1e-13 of the largest entry (entry 7 itself is small)
            let m = f.a.d.iter().fold(0.0f64, |m, v| m.max(v[0].abs()));
            f.a.d[7][0] += 1e-13 * m;
        }),
    ];
    for scale in [1.0, 1e-160, 1e300] {
        for (name, g) in &breaks {
            let mut f = form(scale);
            // (entries of 1e-300 are meant beside entries near 1)
            if scale != 1.0 && ["T below", "S below", "overlapping", "an imaginary"].iter().any(|x| name.starts_with(x)) {
                continue;
            }
            g(&mut f);
            assert!(go(&f).is_err(), "accepted at scale {scale:e}: {name}");
        }
    }
    // no tolerance that accepts anything
    let f = form(1.0);
    for tol in [f64::NAN, f64::INFINITY, 1.0, 0.0, -1.0] {
        assert!(schur(&f.a, &f.b, &f.s, &f.t, &f.q, &f.z, &f.al, &f.be, true, tol).is_err());
    }
    // a complex form has no 2 x 2 blocks
    assert!(schur(&f.a, &f.b, &f.s, &f.t, &f.q, &f.z, &f.al, &f.be, false, TOL).is_err());
}

#[test]
fn blocks_that_are_not_standard() {
    let i2 = Mat::real(2, &[1.0, 0.0, 0.0, 1.0]);
    let run = |s: [f64; 4], t: [f64; 4], al: [Z; 2], be: [f64; 2]| {
        let (s, t) = (Mat::real(2, &s), Mat::real(2, &t));
        schur(&s, &t, &s, &t, &i2, &i2, &al, &be, true, TOL)
    };
    let pair = [[0.0, 1.0], [0.0, -1.0]];
    run([0.0, -1.0, 1.0, 0.0], [1.0, 0.0, 0.0, 1.0], pair, [1.0; 2]).unwrap();
    // real eigenvalues 1, -1
    assert!(run([0.0, 1.0, 1.0, 0.0], [1.0, 0.0, 0.0, 1.0], [[1.0, 0.0], [-1.0, 0.0]], [1.0; 2]).is_err());
    assert!(run([0.0, 1.0, 1.0, 0.0], [1.0, 0.0, 0.0, 1.0], pair, [1.0; 2]).is_err());
    // T not diagonal; its diagonal ascending; negative; 0
    for t in [[1.0, 0.0, 0.1, 1.0], [1.0, 0.0, 0.0, 2.0], [1.0, 0.0, 0.0, -1.0], [1.0, 0.0, 0.0, 0.0]] {
        assert!(run([0.0, -1.0, 1.0, 0.0], t, pair, [1.0; 2]).is_err(), "{t:?}");
    }
}

#[test]
fn eigenvectors() {
    // A = diag(1, 2), B = diag(1, 0): x = e1 for 1, e2 for infinity
    let (a, b) = (Mat::real(2, &[1.0, 0.0, 0.0, 2.0]), Mat::real(2, &[1.0, 0.0, 0.0, 0.0]));
    let (al, be) = ([[1.0, 0.0], [2.0, 0.0]], [1.0, 0.0]);
    let v = |d: [f64; 4]| Mat::real(2, &d);
    let ok = |m: &Mat, max: bool| vectors(&a, &b, &al, &be, m, false, max, TOL).is_ok();
    assert!(ok(&v([1.0, 0.0, 0.0, 1.0]), false) && ok(&v([1.0, 0.0, 0.0, 1.0]), true));
    for d in [[0.0, 1.0, 1.0, 0.0], [1.0, 1e-13, 0.0, 1.0], [-1.0, 0.0, 0.0, 1.0], [2.0, 0.0, 0.0, 1.0], [0.0, 0.0, 0.0, 1.0], [f64::NAN, 0.0, 0.0, 1.0]] {
        assert!(!ok(&v(d), false), "{d:?}");
    }
    // left and right differ: A = [1 1; 0 2], B = I; left vector of 1: (1, -1)/sqrt 2
    let (a, b) = (Mat::real(2, &[1.0, 0.0, 1.0, 2.0]), Mat::real(2, &[1.0, 0.0, 0.0, 1.0]));
    let (al, be, h) = ([[1.0, 0.0], [2.0, 0.0]], [1.0, 1.0], 0.5f64.sqrt());
    let (r, l) = (v([1.0, 0.0, h, h]), v([h, -h, 0.0, 1.0]));
    assert!(vectors(&a, &b, &al, &be, &r, false, false, TOL).is_ok() && vectors(&a, &b, &al, &be, &l, true, false, TOL).is_ok());
    assert!(vectors(&a, &b, &al, &be, &r, true, false, TOL).is_err() && vectors(&a, &b, &al, &be, &l, false, false, TOL).is_err());
    // a complex pair: the left vector belongs to y^H A = w y^H B
    let i = Mat::real(2, &[1.0, 0.0, 0.0, 1.0]);
    let a = Mat::real(2, &[0.0, -1.0, 4.0, 0.0]);
    let (al, be, h) = ([[0.0, 2.0], [0.0, -2.0]], [1.0, 1.0], 0.2f64.sqrt());
    // A = [0 4; -1 0]: x = (2, i), y = (1, 2i), up to a factor
    let x = Mat::complex(2, &[[2.0 * h, 0.0], [0.0, h], [2.0 * h, 0.0], [0.0, -h]]);
    let y = Mat::complex(2, &[[0.0, -h], [2.0 * h, 0.0], [0.0, h], [2.0 * h, 0.0]]);
    assert!(vectors(&a, &i, &al, &be, &x, false, false, TOL).is_ok(), "{:?}", vectors(&a, &i, &al, &be, &x, false, false, TOL));
    assert!(vectors(&a, &i, &al, &be, &y, true, false, TOL).is_ok(), "{:?}", vectors(&a, &i, &al, &be, &y, true, false, TOL));
    let conj = |m: &Mat| Mat { n: 2, d: m.d.iter().map(|z| [z[0], -z[1]]).collect() };
    assert!(vectors(&a, &i, &al, &be, &conj(&x), false, false, TOL).is_err() && vectors(&a, &i, &al, &be, &conj(&y), true, false, TOL).is_err());
}

/// Overflow inside the checker is a reason to refuse: f64::max drops a NaN, and such residuals once counted as 0.
#[test]
fn overflow_is_refused() {
    let m = |x: f64| Mat::real(1, &[x]);
    let go = |a: f64, s: f64, q: f64| schur(&m(a), &m(1.0), &m(s), &m(1.0), &m(q), &m(1.0), &[[s, 0.0]], &[1.0], true, TOL);
    assert!(go(1.0, 1.0, 1.0).is_ok());
    assert!(go(1e-300, 1e300, 1.0).is_err());
    assert!(go(1e-10, 1e300, 1.0).is_err());
    assert!(go(1.0, 1e-200, 1e200).is_err());
    assert!(!(orthogonality(&m(1e200)) <= 1e300));
    assert!(!(residual(&m(1e-300), &m(1.0), &m(1e300), &m(1.0)) <= 1e300));
    let one = |a: f64, b: f64, w: f64| quotients(&[[a, 0.0]], &[b], &[[w, 0.0]]);
    let (inf, tiny) = (f64::INFINITY, f64::from_bits(1));
    for (a, b, w) in [(6.0, 2.0, 3.0), (1e300, 1e-300, inf), (-1e300, 1e-300, -inf), (1.0, 1e-310, inf), (1e-10, 1e-310, 1e300), (1e-300, 1e300, 0.0), (1e-300, 1e10, 1e-310), (4.0 * tiny, 2.0 * tiny, 2.0)] {
        assert!(one(a, b, w).is_ok(), "{a:e} / {b:e} = {w:e}");
    }
    for (a, b, w) in [(6.0, 2.0, 7.0), (1e300, 1e-300, 7.0), (1e300, 1e-300, -inf), (1.0, 1e-310, 7.0), (1e-10, 1e-310, 1.01e300), (1e-300, 1e300, 1.0), (1e-300, 1e8, -5e-308), (1.0, 1.0, f64::NAN), (1e300, 1e-300, f64::NAN)] {
        assert!(one(a, b, w).is_err(), "{a:e} / {b:e} = {w:e}");
    }
    // T's zero with the wrong sign: S/T would be -infinity
    let zero = |t: f64, b: f64| schur(&m(2.0), &m(0.0), &m(2.0), &m(t), &m(1.0), &m(1.0), &[[2.0, 0.0]], &[b], true, TOL);
    assert!(zero(0.0, 0.0).is_ok() && zero(-0.0, 0.0).is_err() && zero(0.0, -0.0).is_err());
}

#[test]
fn quotients_and_order() {
    let inf = f64::INFINITY;
    let (al, be) = ([[1.0, 0.0], [0.0, 0.0], [3.0, 4.0]], [0.0, 0.0, 2.0]);
    assert!(quotients(&al, &be, &[[inf, 0.0], [f64::NAN, 0.0], [1.5, 2.0]]).is_ok());
    for w in [
        [[-inf, 0.0], [f64::NAN, 0.0], [1.5, 2.0]],
        [[1e308, 0.0], [f64::NAN, 0.0], [1.5, 2.0]],
        [[inf, 0.0], [0.0, 0.0], [1.5, 2.0]],
        [[inf, 0.0], [f64::NAN, 0.0], [1.5, 2.0 + 1e-14]],
        [[inf, 0.0], [f64::NAN, 0.0], [f64::NAN, 2.0]],
    ] {
        assert!(quotients(&al, &be, &w).is_err(), "{w:?}");
    }
    assert!(sorted(&[true, true, false], 2).is_ok() && sorted(&[true, false, true], 2).is_err() && sorted(&[true, true, false], 1).is_err());
}

#[test]
fn verdicts() {
    let t = 1e-14;
    let i = Mat::real(2, &[1.0, 0.0, 0.0, 1.0]);
    let zero_row = Mat::real(2, &[1.0, 0.0, 2.0, 0.0]);
    let other = Mat::real(2, &[3.0, 0.0, 1.0, 0.0]);
    assert!(verdict(&i, &zero_row, false, t).is_ok() && verdict(&i, &zero_row, true, t).is_err());
    assert!(verdict(&zero_row, &other, true, t).is_ok() && verdict(&zero_row, &other, false, t).is_err());
    // 1/||M^-1||: M = sin(x) I/sqrt 2 - cos(x) 0
    let z = Mat::real(2, &[0.0; 4]);
    let x = 1.0f64;
    assert!((smallest(&i, &z, x) - x.sin() / 2.0).abs() < 1e-15);
}
