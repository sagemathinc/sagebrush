//! Fixed numbers for every public function and every output field. Where nothing else is said, the numbers were computed
//! independently of src/ with mpmath in 80 digits from the definitions in SPEC.md (`tools/refs_fixed.py` prints them); the
//! order of the roots is that of numpy.roots 2.5.1. The rest are exact by a line of algebra, given where they stand.
mod common;
use common::*;
use polyroots::*;

const RAW: Options = Options { method: Method::Auto, polish: false };
fn z(re: f64, im: f64) -> C64 {
    C64::new(re, im)
}
/// Equal to a relative `tol`.
fn near(a: f64, b: f64, tol: f64, what: &str) {
    assert!((a - b).abs() <= tol * b.abs(), "{what}: {a:e}, right value {b:e}");
}
fn same(r: &[C64], t: &[(f64, f64)], tol: f64, what: &str) {
    assert_eq!(r.len(), t.len(), "{what}");
    for (a, &(x, y)) in r.iter().zip(t) {
        assert!((*a - z(x, y)).abs() <= tol * x.hypot(y), "{what}: {a:?}, right value ({x:e}, {y:e})");
    }
}
const QUARTIC: [f64; 5] = [2.0, -3.0, 1.0, 5.0, -7.0];
const QUARTIC_ROOTS: [(f64, f64); 4] = [
    (-1.2834744177230468, 0.0),
    (0.7578362922322063, 1.2556392318281522),
    (0.7578362922322063, -1.2556392318281522),
    (1.2678018332586343, 0.0),
];
const QUARTIC_CONDITION: [f64; 4] = [0.7134115552587401, 1.4713118645604384, 1.4713118645604384, 2.207323574797508];
fn complex() -> [C64; 4] {
    [z(1.0, 2.0), z(-3.0, 0.0), z(0.0, 0.5), z(4.0, -1.0)]
}
const COMPLEX_ROOTS: [(f64, f64); 3] = [
    (0.47420532757043166, -1.8171772854301547),
    (-0.880450176190326, 0.3070535018327201),
    (1.0062448486198943, 0.3101237835974345),
];
const COMPLEX_CONDITION: [f64; 3] = [1.3126822609298314, 0.9091602941297637, 1.0867692404381357];

#[test]
fn every_method_and_option() {
    let sorted = |v: &[(f64, f64)]| {
        let mut v = v.to_vec();
        v.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        v
    };
    for (m, used) in [(Method::Auto, Method::Dense), (Method::Dense, Method::Dense), (Method::Structured, Method::Structured), (Method::Polygon, Method::Polygon)] {
        for polish in [true, false] {
            if m == Method::Polygon && !polish {
                continue;
            }
            for (c, t, k) in [(re(&QUARTIC), &QUARTIC_ROOTS[..], &QUARTIC_CONDITION[..]), (complex().to_vec(), &COMPLEX_ROOTS, &COMPLEX_CONDITION)] {
                let what = format!("{m:?} {polish}");
                let r = roots_complex(&c, opts(m, polish), None).unwrap();
                assert_eq!((r.method, r.polished, r.converged, r.degree), (used, polish, true, Some(t.len())), "{what}");
                let v: Vec<(f64, f64)> = r.roots.iter().map(|z| (z.re, z.im)).collect();
                let tol = if polish { 2.3e-16 } else { 3e-15 };
                if used == Method::Dense {
                    same(&r.roots, t, tol, &what);
                    for (a, b) in r.condition.iter().zip(k) {
                        near(*a, *b, 1e-13, "condition");
                    }
                } else {
                    let s: Vec<C64> = sorted(&v).iter().map(|&(x, y)| z(x, y)).collect();
                    // (equal real parts: sorted by the imaginary part)
                    for s in s {
                        assert!(t.iter().any(|&(x, y)| (s - z(x, y)).abs() <= tol * x.hypot(y)), "{what} {s:?}");
                    }
                }
                assert_eq!((&r.multiplicity, r.cluster.len()), (&vec![1; t.len()], t.len()));
                assert!(r.cluster.iter().enumerate().all(|(i, c)| *c == i), "{:?}", r.cluster);
            }
        }
    }
    // the polygon alone, not refined: the points of SPEC.md §3 for x^2 + 4, 2 exp(i (0.7 + pi k)), the last first
    let r = roots_real(&[1.0, 0.0, 4.0], opts(Method::Polygon, false), None).unwrap();
    let (c, s) = (2.0 * 0.7f64.cos(), 2.0 * 0.7f64.sin());
    same(&r.roots, &[(-c, -s), (c, s)], 1e-15, "polygon");
    let d = Options::default();
    assert_eq!((d.method, d.polish), (Method::Auto, true));
    assert_eq!(roots_real(&QUARTIC, d, None).unwrap(), roots_complex(&re(&QUARTIC), d, None).unwrap());
}
#[test]
fn limits() {
    assert_eq!(DENSE_LIMIT, 75);
    for (n, m) in [(75usize, Method::Dense), (76, Method::Structured)] {
        // x^n - 2^n: moduli 2
        let mut a = vec![0.0; n + 1];
        (a[0], a[n]) = (1.0, -2f64.powi(n as i32));
        let r = roots_real(&a, Options::default(), None).unwrap();
        assert_eq!(r.method, m, "{n}");
        assert!(r.roots.iter().all(|z| (z.abs() - 2.0).abs() < 1e-15));
        a[n] = -1.0;
        let r = roots_real(&a, RAW, None).unwrap();
        assert_eq!(r.method, m, "{n}");
        assert!(r.roots.iter().all(|z| (z.abs() - 1.0).abs() < 1e-14));
    }
    let stop = || true;
    for r in [numpy_roots(&complex(), Some(&stop)), matlab_roots(&complex(), Some(&stop)), numpy_polyroots(&complex(), Some(&stop)), r_polyroot(&complex(), Some(&stop))] {
        assert_eq!(r, Err(Error::Cancelled));
    }
    assert_eq!(poly_from_roots(&complex(), Some(&stop)), Err(Error::Cancelled));
}
/// x^2 - 2 and x^2 - 1: every error field.
#[test]
fn error_fields() {
    let r = roots_real(&[1.0, 0.0, -2.0], Options::default(), None).unwrap();
    same(&r.roots, &[(-(2f64.sqrt()), 0.0), (2f64.sqrt(), 0.0)], 0.0, "x^2 - 2");
    for i in 0..2 {
        near(r.backward_error[i], 6.835808657661923e-17, 1e-12, "eta");
        near(r.radius[i], 9.667293313452913e-17, 1e-12, "radius");
        near(r.condition[i], 1.0, 1e-15, "kappa");
    }
    near(r.set_backward_error, 1.367161731532385e-16, 1e-12, "beta");
    // the values are exact, the computed p is 0: what is left is the rounding term 12 (n+4) 2^-106 S / |a_n (r_1 - r_2)|
    let r = roots_real(&[1.0, 0.0, -1.0], Options::default(), None).unwrap();
    for i in 0..2 {
        assert_eq!((r.roots[i].re.abs(), r.backward_error[i], r.condition[i]), (1.0, 0.0, 1.0));
        near(r.radius[i], 8.874685183736383e-31, 1e-12, "rounding term");
    }
    near(r.set_backward_error, 1.7749370367472766e-30, 1e-12, "beta, rounding term");
    // proved multiple roots, and roots at 0: (x-1)^2 x^2 (x+3)
    let r = roots_real(&[1.0, 1.0, -5.0, 3.0, 0.0, 0.0], Options::default(), None).unwrap();
    let of = |v: f64| r.roots.iter().position(|z| *z == C64::new(v, 0.0)).unwrap();
    let (a, b) = (of(1.0), of(-3.0));
    assert_eq!((r.radius[a], r.multiplicity[a], r.condition[a], r.backward_error[a]), (0.0, 2, f64::INFINITY, 0.0));
    // S/(|z||p'|) at -3 for x^3 + x^2 - 5x + 3: (27 + 9 + 15 + 3)/(3 * 16)
    near(r.condition[b], 1.125, 1e-15, "kappa at -3");
    assert_eq!((r.degree, &r.multiplicity[3..], &r.radius[3..], &r.condition[3..]), (Some(5), &[2, 2][..], &[0.0, 0.0][..], &[0.0, 0.0][..]));
    assert!(r.cluster[3] == r.cluster[4] && r.cluster[3] != r.cluster[a] && r.cluster[b] != r.cluster[a]);
    // a root below the subnormals: 0, eta 1
    let r = roots_real(&[1e200, 1e200, 1e-200], Options::default(), None).unwrap();
    assert_eq!((r.roots[1], r.backward_error[1]), (C64::ZERO, 1.0));
}
/// Wilkinson's polynomial of degree 20, coefficients rounded to binary64: the roots of the rounded polynomial, and
/// condition numbers up to 5e13, which need p' in double-word arithmetic.
#[test]
fn wilkinson_20() {
    const T: [(f64, f64); 20] = [
        (20.0000002235464, 137846340038.2285),
        (18.999996997743892, 1378481764818.2244),
        (18.00001875170604, 6379481962523.6455),
        (16.99992773461773, 18134735039991.637),
        (16.000192083038474, 35397686367923.91),
        (14.999626582170547, 50369804605357.83),
        (14.0005479886738, 53947560355394.32),
        (12.999380734557898, 44422961907748.25),
        (12.000543743635912, 28455925438394.64),
        (10.999628430240644, 14214582277424.637),
        (10.000196964905369, 5553000686948.679),
        (8.999920011868348, 1681802370332.65),
        (8.000024432568939, 391556039050.89294),
        (6.999994555448452, 68838751963.59163),
        (6.000000845716607, 8923747021.910952),
        (4.9999999147341425, 823727160.976758),
        (4.000000004959441, 51482971.575109415),
        (2.9999999998663998, 2018939.9979411159),
        (2.0000000000009597, 43890.00000043232),
        (1.0000000000000013, 420.0000000000049),
    ];
    let c = poly_from_roots(&(1..=20).map(|k| z(k as f64, 0.0)).collect::<Vec<_>>(), None).unwrap();
    assert_eq!((c[1].re, c[20].re), (-210.0, 2432902008176640000.0));
    let r = roots_complex(&c, Options::default(), None).unwrap();
    for (i, &(x, k)) in T.iter().enumerate() {
        assert!(r.roots[i].im == 0.0);
        near(r.roots[i].re, x, 2.3e-16, "root");
        // (the condition at the rounded root: k u |p''/p'| off)
        near(r.condition[i], k, 2e-2, "condition");
    }
    // kappa of a close pair: x^2 - 2x + 1 - 2^-52, the roots 1 +- 2^-26 (exact in binary64): S/(|z| |p'|)
    let d = 2f64.powi(-26);
    let r = roots_real(&[1.0, -2.0, 1.0 - d * d], Options::default(), None).unwrap();
    same(&r.roots, &[(1.0 + d, 0.0), (1.0 - d, 0.0)], 0.0, "close pair");
    for (r, k) in r.roots.iter().zip(&r.condition) {
        let r = r.re;
        near(*k, (r * r + 2.0 * r + 1.0 - d * d) / (r * 2.0 * d), 1e-12, "condition of a close pair");
    }
    // S/(|z||p'|) for (x - 2^41)(x - 2^40) at 2^40: 6 2^80 / (2^40 2^40)
    let r = roots_real(&[1.0, -3.0 * 2f64.powi(40), 2f64.powi(81)], Options::default(), None).unwrap();
    same(&r.roots, &[(2f64.powi(41), 0.0), (2f64.powi(40), 0.0)], 0.0, "2^40, 2^41");
    near(r.condition[1], 6.0, 1e-15, "condition at 2^40");
}
#[test]
fn raw_eigenvalues() {
    // entries above 2^459, where the matrix is scaled: (x - 2e130)(x - 1e130)
    let r = roots_real(&[1.0, -3e130, 2e260], RAW, None).unwrap();
    same(&r.roots, &[(2e130, 0.0), (1e130, 0.0)], 1e-14, "scaled matrix");
    // 2 +- 3i, with entries of the matrix that are not of one size
    let r = roots_real(&[1.0, -4.0, 13.0], RAW, None).unwrap();
    same(&r.roots, &[(2.0, 3.0), (2.0, -3.0)], 1e-15, "2 +- 3i");
    // the structured method after x = sigma y (constant above 1e18): (x - 1e5)(x - 2e5)...(x - 5e5)
    let p = [1.0, -15e5, 85e10, -225e15, 274e20, -120e25];
    let r = roots_real(&p, opts(Method::Structured, false), None).unwrap();
    assert_eq!((r.method, r.polished), (Method::Structured, false));
    let mut v: Vec<f64> = r.roots.iter().map(|z| z.re).collect();
    v.sort_by(f64::total_cmp);
    for (k, x) in v.iter().enumerate() {
        near(*x, 1e5 * (k + 1) as f64, 1e-11, "structured, scaled");
    }
    // out of range for either matrix (SPEC.md §7.7)
    for m in [Method::Auto, Method::Dense] {
        assert_eq!(roots_real(&[1.0, 1e-300], opts(m, false), None), Err(Error::NoConvergence));
    }
    let r = roots_real(&[1.0, 1e-300], Options::default(), None).unwrap();
    assert_eq!((r.roots[0], r.method), (z(-1e-300, 0.0), Method::Polygon));
}
#[test]
fn conventions() {
    let c = complex();
    let low: Vec<C64> = c.iter().rev().copied().collect();
    for r in [numpy_roots(&c, None).unwrap(), matlab_roots(&c, None).unwrap()] {
        assert!(r.polished);
        same(&r.roots, &COMPLEX_ROOTS, 2.3e-16, "highest first");
    }
    let [a, b, d] = COMPLEX_ROOTS;
    let r = numpy_polyroots(&low, None).unwrap();
    same(&r.roots, &[b, a, d], 2.3e-16, "polyroots");
    near(r.condition[0], COMPLEX_CONDITION[1], 1e-13, "condition goes with its root");
    // moduli 0.932, 1.053, 1.878
    let r = r_polyroot(&low, None).unwrap();
    same(&r.roots, &[b, d, a], 2.3e-16, "polyroot");
    near(r.condition[2], COMPLEX_CONDITION[0], 1e-13, "condition goes with its root");
    // equal real parts: by the imaginary part; equal moduli: +im first
    let [x, u, v, y] = QUARTIC_ROOTS;
    let low: Vec<C64> = re(&QUARTIC).into_iter().rev().collect();
    same(&numpy_polyroots(&low, None).unwrap().roots, &[x, v, u, y], 2.3e-16, "polyroots, real");
    same(&r_polyroot(&low, None).unwrap().roots, &[y, x, u, v], 2.3e-16, "polyroot, real");
    // the position of a NaN is counted in the caller's order
    let bad = [C64::ONE, z(f64::NAN, 0.0), C64::ONE, C64::ONE];
    for (r, i) in [(numpy_roots(&bad, None), 1), (matlab_roots(&bad, None), 1), (numpy_polyroots(&bad, None), 1), (r_polyroot(&bad, None), 1)] {
        assert_eq!(r, Err(Error::NonFinite { index: i }));
    }
}
#[test]
fn poly_from_fixed_roots() {
    let c = poly_from_roots(&re(&[0.1, 0.2, 0.3, 0.7]), None).unwrap();
    assert_eq!(c, re(&[1.0, -1.3, 0.53, -0.083, 0.0042]));
    let c = poly_from_roots(&[z(0.1, 0.2), z(-0.3, 0.7), z(1.5, -0.4)], None).unwrap();
    assert_eq!(c, [z(1.0, 0.0), z(-1.3, -0.49999999999999994), z(-0.10999999999999997, 1.44), z(0.251, -0.083)]);
}
#[test]
fn reordered_and_all_real() {
    // made up: every field differs between the entries
    let r = Roots {
        roots: vec![z(1.0, 0.0), z(2.0, 5.0), z(3.0, 0.0)],
        radius: vec![0.1, 0.2, 0.3],
        cluster: vec![0, 1, 2],
        multiplicity: vec![4, 5, 6],
        backward_error: vec![0.4, 0.5, 0.6],
        condition: vec![7.0, 8.0, 9.0],
        set_backward_error: 0.25,
        degree: Some(3),
        converged: true,
        method: Method::Structured,
        polished: true,
    };
    let q = r.reordered(&[2, 0, 1]);
    let want = Roots {
        roots: vec![z(3.0, 0.0), z(1.0, 0.0), z(2.0, 5.0)],
        radius: vec![0.3, 0.1, 0.2],
        cluster: vec![2, 0, 1],
        multiplicity: vec![6, 4, 5],
        backward_error: vec![0.6, 0.4, 0.5],
        condition: vec![9.0, 7.0, 8.0],
        ..r.clone()
    };
    assert_eq!(q, want);
    for bad in [&[0, 1][..], &[0, 1, 1], &[0, 1, 3], &[0, 1, 2, 2]] {
        assert_eq!(r.reordered(bad), r);
    }
    assert!(!r.all_real() && numpy_roots(&re(&[1.0, -3.0, 2.0]), None).unwrap().all_real());
    // a purely imaginary pair is not real
    assert!(!numpy_roots(&re(&[1.0, 0.0, 1.0]), None).unwrap().all_real());
}
#[test]
fn complex_numbers() {
    let (a, b) = (z(3.0, 1.0), z(1.0, 3.0));
    assert_eq!((a + b, a - b, a * b, -a), (z(4.0, 4.0), z(2.0, -2.0), z(0.0, 10.0), z(-3.0, -1.0)));
    assert_eq!((a.conj(), a.scale(2.0), a.abs1(), z(3.0, -4.0).abs()), (z(3.0, -1.0), z(6.0, 2.0), 4.0, 5.0));
    assert!(z(1e300, 1e300).abs().is_finite() && z(0.0, 0.0).is_zero() && !z(0.0, 1.0).is_zero() && !z(1.0, 0.0).is_zero());
    assert!(a.is_finite() && !z(f64::NAN, 0.0).is_finite() && !z(0.0, f64::INFINITY).is_finite());
    assert_eq!((C64::ZERO, C64::ONE, C64::default()), (z(0.0, 0.0), z(1.0, 0.0), z(0.0, 0.0)));
    // both branches of the quotient; both half planes of the root, above and below the cut
    same(&[a.div(b), a.div(z(3.0, -1.0))], &[(0.6, -0.8), (0.8, 0.6)], 2.3e-16, "quotient");
    same(&[z(-3.0, -4.0).sqrt(), z(-3.0, 4.0).sqrt(), z(3.0, 4.0).sqrt()], &[(1.0, -2.0), (1.0, 2.0), (2.0, 1.0)], 2.3e-16, "square root");
    same(&[z(-2.0, 1.0).sqrt(), C64::ZERO.sqrt()], &[(0.34356074972251244, 1.455346690225355), (0.0, 0.0)], 4e-16, "square root");
}
#[test]
fn messages() {
    let t = [
        (Error::NonFinite { index: 3 }, "coefficient 3 is NaN or infinite"),
        (Error::TooLarge { degree: 9, limit: 5 }, "degree 9 is above the limit 5"),
        (Error::RootOverflow, "a root is too large for binary64"),
        (Error::NoConvergence, "the root iterations did not converge"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, s) in t {
        assert_eq!(e.to_string(), s);
    }
}
/// Inputs where LAPACK's QR takes both exceptional shifts for one eigenvalue, the 10th and the 20th iteration: other shifts
/// give another order. (numpy.roots 2.5.1 gives this order also after changes of the coefficients by a few ulps.)
#[test]
fn order_after_exceptional_shifts() {
    // x^14 + 1000 x^8 - 3
    let mut a = [0.0; 15];
    (a[0], a[6], a[14]) = (1.0, 1000.0, -3.0);
    let t = [
        (-2.73861292445647, 1.5811387510273311),
        (-2.73861292445647, -1.5811387510273311),
        (0.0, 3.162277502054413),
        (0.0, -3.162277502054413),
        (2.73861292445647, 1.5811387510273311),
        (2.73861292445647, -1.5811387510273311),
        (-0.48377058813583373, 0.0),
        (-0.3420774633910092, 0.34207855963218),
        (-0.3420774633910092, -0.34207855963218),
        (0.0, 0.4837721384549663),
        (0.0, -0.4837721384549663),
        (0.3420774633910092, 0.34207855963218),
        (0.3420774633910092, -0.34207855963218),
        (0.48377058813583373, 0.0),
    ];
    same(&numpy_roots(&re(&a), None).unwrap().roots, &t, 2.3e-16, "real");
    // x^7 + 1000 x^4 + i
    let mut a = [C64::ZERO; 8];
    (a[0], a[3], a[7]) = (C64::ONE, z(1000.0, 0.0), z(0.0, 1.0));
    let t = [
        (-10.000000000000055, -3.3333333333331864e-07),
        (5.0000000000000275, -8.660254371177672),
        (5.0000000000000275, 8.660253704511005),
        (0.06805180683304643, 0.1642918450039066),
        (0.1642915950003348, -0.06805155683452595),
        (-0.16429159500033477, 0.06805205683452592),
        (-0.06805180683304646, -0.16429134500390657),
    ];
    same(&numpy_roots(&a, None).unwrap().roots, &t, 2.3e-16, "complex");
}
