//! Extreme magnitudes: whole problems scaled by 1e-300 to 1e300, and entries of very different sizes.
mod common;
use common::*;
use front::*;
use ldl_bk::*;
use Symmetry::*;

fn p10(e: i32) -> f64 {
    format!("1e{e}").parse().unwrap()
}
const TENS: [i32; 8] = [-307, -300, -160, -80, 80, 160, 300, 306];

fn scaled<T: Scalar>(s: Symmetry) {
    let mut r = Rng(41);
    for n in if wide() { vec![1, 2, 3, 12, 60, 130] } else { vec![1, 2, 12, 50] } {
        let a0 = random::<T>(&mut r, n, s);
        for e in TENS {
            let a = build(n, s, |i, j| a0.get(i, j).unwrap().scale(p10(e)));
            for o in every(s).into_iter().filter(|o| o.block == 0) {
                let f = ldl(&a, &o, &go).unwrap();
                let g = ldl(&a0, &o, &go).unwrap();
                claim(&a, &f).verify(tol(n)).unwrap_or_else(|x| panic!("{n} {e} {o:?} {x:?}"));
                assert!(f.loaded_exactly());
                assert_eq!((f.perm(), f.block_sizes(), f.inertia()), (g.perm(), g.block_sizes(), g.inertia()));
                // rcond doesn't depend on the scale (the scaled matrix is rounded, so not to the last bit)
                let (x, y) = (f.rcond(&go).unwrap(), g.rcond(&go).unwrap());
                assert!((x / y - 1.0).abs() < 1e-9 / y.min(1.0).sqrt() * 1e-3 + 1e-9, "{n} {e} {x} {y}");
                // log |det| moves by n ln(10^e)
                let d = f.det().sign_log().1 - g.det().sign_log().1 - n as f64 * p10(e).ln();
                assert!(d.abs() < 1e-7 * n as f64, "{d}");
                if s == Hermitian {
                    let (p, q) = (certify_inertia(&a, &f, &go).unwrap(), certify_inertia(&a0, &g, &go).unwrap());
                    assert_eq!(p.certified, q.certified, "{n} {e}");
                    assert!(p.certified || n > 100);
                }
            }
            // right-hand sides of every size too; the answer is 10^(k - e) times that of the unscaled problem
            for k in TENS {
                let b = Mat::new(n, 2, (0..2 * n).map(|_| T::from_parts(r.unit(), r.unit()).scale(p10(k))).collect()).unwrap();
                match scipy_solve(&a, &b, true, s == Hermitian, &go) {
                    Ok(x) => {
                        assert!(x.x.data().iter().all(|x| x.re().is_finite() && x.im().is_finite()));
                        // (a solution under 1e-307 is rounded to subnormal numbers)
                        assert!(x.backward_error <= tol(n) || k - e < -300, "{n} {e} {k} {}", x.backward_error);
                    }
                    Err(x) => assert!(x == LdlError::Overflow && k - e > 300, "{n} {e} {k} {x}"),
                }
            }
        }
    }
}
#[test]
fn scaled_real() {
    scaled::<f64>(Hermitian);
}
#[test]
fn scaled_hermitian() {
    scaled::<C64>(Hermitian);
}
#[test]
fn scaled_complex_symmetric() {
    scaled::<C64>(Symmetric);
}
/// A zero is counted only for a pivot that is exactly zero: entries are not lost beside large ones.
#[test]
fn small_entries_count() {
    for (d, i) in [
        (vec![1e300, 1e-300], (2, 0, 0)),
        (vec![1e307, 5e-324, -5e-324], (2, 1, 0)),
        (vec![f64::MAX, 5e-324, f64::MIN], (2, 1, 0)),
        (vec![-1e-300, 0.0, 1e300, 1.0], (2, 1, 1)),
        (vec![5e-324, -5e-324, 0.0], (1, 1, 1)),
        (vec![1e-160, -1e160], (1, 1, 0)),
    ] {
        let n = d.len();
        for o in every(Hermitian) {
            let f = ldl(&build(n, Hermitian, |i, j| if i == j { d[i] } else { 0.0 }), &o, &go).unwrap();
            assert_eq!(f.inertia().unwrap(), Inertia { positive: i.0, negative: i.1, zero: i.2 }, "{d:?}");
            assert!(f.loaded_exactly());
        }
    }
    // blocks [[0, x], [x, 0]] of sizes 1e300 and 1e-300
    for o in every(Hermitian) {
        let a = build(4, Hermitian, |i, j| if (i, j) == (1, 0) { 1e300 } else if (i, j) == (3, 2) { 1e-300 } else { 0.0 });
        let f = ldl(&a, &o, &go).unwrap();
        assert_eq!(f.inertia().unwrap(), Inertia { positive: 2, negative: 2, zero: 0 });
        assert_eq!(claim(&a, &f).verify(0.0), Ok(0.0));
        // (1e300 and 1e-300 are rounded, so their product squared isn't 1)
        assert!((f.det().value() - 1.0).abs() < 1e-15);
    }
    // elimination passes the largest double, so A has to be scaled down and its smallest entry is lost: that is said
    let f = ldl(&build(3, Hermitian, |i, j| if i == 2 { if j == 2 { 5e-324 } else { 0.0 } } else if (i, j) == (1, 1) { -f64::MAX } else { f64::MAX }), &Options::default(), &go).unwrap();
    assert!(!f.loaded_exactly());
    assert_eq!(f.inertia().unwrap(), Inertia { positive: 1, negative: 1, zero: 1 });
}
/// The 2x2 pivot's solve and determinant with entries of very different size.
#[test]
fn two_by_two() {
    let mut r = Rng(42);
    let mut pairs = 0;
    for _ in 0..20000 {
        let z = |r: &mut Rng| r.unit() * 2f64.powi(r.below(1900) as i32 - 950);
        let (a, b, c) = (if r.below(4) == 0 { 0.0 } else { z(&mut r) }, if r.below(4) == 0 { 0.0 } else { z(&mut r) }, z(&mut r));
        let m = Mat::new(2, 2, vec![a, c, c, b]).unwrap();
        for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
            let f = match ldl(&m, &Options { pivoting, ..Options::default() }, &go) {
                Ok(f) => f,
                Err(e) => panic!("{a:e} {b:e} {c:e} {pivoting:?} {e}"),
            };
            claim(&m, &f).verify(1e-15).unwrap();
            if f.block_sizes().unwrap() == [2, 0] {
                pairs += 1;
                // (a b - c^2) / c^2 = (a/c)(b/c) - 1, a b being under 0.42 c^2
                let d = f.det();
                let (s, l) = d.sign_log();
                assert_eq!(s, -1.0);
                assert!((l - 2.0 * c.abs().ln() - (1.0 - a / c * (b / c)).ln()).abs() < 1e-12);
                // A x = (c, 0): x = (b c, -c^2) / (a b - c^2), entries at most 1/0.58
                let x = f.solve(&Mat::new(2, 1, vec![c, 0.0]).unwrap(), &go).unwrap();
                let t = a / c * (b / c) - 1.0;
                assert!((x.data()[0] - b / c / t).abs() < 1e-15 && (x.data()[1] + 1.0 / t).abs() < 1e-15);
            }
        }
    }
    assert!(pairs > 5000, "{pairs}");
}
/// The factors that `scipy_ldl` returns, at A's size: A = lu d lu^H but for `unit`, under sqrt 2 units of 2^-1074 at the (at most 2 n)
/// entries of D, relative to |A|.
fn returned<T: Scalar>(a: &Mat<T>, upper: bool, hermitian: bool, unit: f64) {
    let f = match scipy_ldl(a, !upper, hermitian, &go) {
        Err(LdlError::Overflow) => return,
        f => f.unwrap(),
    };
    let n = a.rows();
    let (d, lu) = (pairs(&f.d), pairs(&f.lu));
    let blocks = (0..n).map(|k| if k + 1 < n && d[k + 1 + k * n] != (0.0, 0.0) { 2 } else { (k == 0 || d[k + (k - 1) * n] == (0.0, 0.0)) as u8 }).collect();
    let g = (0..n * n).map(|t| lu[f.perm[t % n] + t / n * n]).collect();
    let c = ldl_check::Claim { n, a: pairs(a), f: g, d, p: f.perm.clone(), blocks, hermitian, upper, rook: false };
    c.structure().unwrap();
    let (r, g) = c.measure();
    assert!(r <= tol(n) * g.max(1.0) + unit && g <= 100.0 * n as f64 + unit, "returned: {r} {g} {unit} {a:?}");
}
/// The checker's verdict on A(p, p) = F D F^H with D as it was computed: D / 2^e against A / 2^e, so nothing is allowed for rounding D on
/// the subnormal grid, however large F is.
fn strict<T: Scalar>(a: &Mat<T>, f: &Ldl<T>) -> Result<f64, ldl_check::Refusal> {
    let n = f.n();
    let (d, s, e) = f.scaled_d().unwrap();
    let mut c = ldl_check::Claim { d: vec![(0.0, 0.0); n * n], ..claim_without_d(a, f) };
    for k in 0..n {
        c.d[k + k * n] = (d[k].re(), d[k].im());
        if k + 1 < n {
            c.d[k + 1 + k * n] = (s[k].re(), s[k].im());
            c.d[k + (k + 1) * n] = (s[k].re(), if c.hermitian { -s[k].im() } else { s[k].im() });
        }
    }
    let big = c.a.iter().fold(0.0f64, |m, x| m.max(x.0.abs()).max(x.1.abs()));
    // 2^-1074 over |A|, both times 2^1000 as it may underflow
    let unit = |k: f64| if big > 0.0 { k * 2f64.powi(-74) / (big * 2f64.powi(1000)).min(f64::MAX) } else { 0.0 };
    let o = f.options();
    if o.pivoting == Pivoting::Rook {
        // D as `d` returns it: rounded, by at most 17 n units in an entry of the product as |F| < 2.79
        if let Ok(d) = f.d() {
            let r = ldl_check::Claim { d: pairs(&d), ..c.clone() }.measure().0;
            assert!(r <= tol(n) + unit(17.0 * (n * n) as f64), "D as returned: {r} {big:e} {o:?}");
        }
    } else if (o.triangle == Triangle::Lower) == (o.order == Order::Forward) {
        returned(a, c.upper, c.hermitian, unit(2.0 * (n as f64).sqrt()));
    }
    c.a.iter_mut().for_each(|x| *x = (by2(x.0, -e), by2(x.1, -e)));
    if f.options().pivoting == Pivoting::Rook { c.verify(tol(n)) } else { c.verify_growth(tol(n)) }
}
/// x 2^e, rounded only at the end
fn by2(x: f64, e: i64) -> f64 {
    let (mut x, mut e) = (x, e as i32);
    while e > 1000 {
        x *= 2f64.powi(1000);
        e -= 1000;
    }
    // (down: the exponent is split so that a normal number is left before the last step)
    if e < -1000 {
        x *= 2f64.powi(-900);
        e += 900;
    }
    x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)
}
/// The bound on |L| under rook pivoting, separately from the residual.
fn bounded<T: Scalar>(f: &Ldl<T>) {
    assert!(f.options().pivoting == Pivoting::BunchKaufman || f.factor_max() < 2.79, "|L| = {}", f.factor_max());
}

/// Entries of random exponents over the whole range, many zeros. Rook pivoting always answers; Bunch-Kaufman answers or says that L overflows.
fn wild<T: Scalar>(s: Symmetry) {
    let mut r = Rng(43);
    let (mut good, mut over) = (0, 0);
    for t in 0..some(3000, 80) {
        let n = 1 + r.below(if t % 10 == 0 { 90 } else if t % 3 == 0 { 25 } else { 9 });
        let span = [2097, 1000, 100, 60][r.below(4)];
        let base = -1074 + r.below(2097 - span + 1) as i32;
        // entries of random size, or graded: z_ij 2^(e_i + e_j)
        let graded = t % 2 == 0;
        let g: Vec<i32> = (0..n).map(|_| (base + r.below(span) as i32) / 2).collect();
        let z = |r: &mut Rng, i: usize, j: usize| {
            let (e, f) = if graded { (g[i], g[j]) } else { let e = base + r.below(span) as i32; (e / 2, e - e / 2) };
            r.unit() * 2f64.powi(e) * 2f64.powi(f)
        };
        let dense = r.below(3) > 0;
        let a = build(n, s, |i, j| if dense || r.below(4) == 0 { T::from_parts(z(&mut r, i, j), z(&mut r, i, j)) } else { T::default() });
        for o in every(s).into_iter().step_by(3) {
            match ldl(&a, &o, &go) {
                Ok(f) => {
                    good += 1;
                    strict(&a, &f).unwrap_or_else(|e| panic!("{n} {e:?} |L| = {} {o:?} {a:?}", f.factor_max()));
                    bounded(&f);
                    if f.d_is_exact() {
                        claim(&a, &f).verify(tol(n)).unwrap();
                    }
                    let b = Mat::new(n, 1, (0..n).map(|i| T::from_re(z(&mut r, i, i))).collect()).unwrap();
                    match f.solve(&b, &go) {
                        Ok(x) => assert!(x.data().iter().all(|x| x.re().is_finite() && x.im().is_finite())),
                        Err(e) => assert!(matches!(e, LdlError::Overflow | LdlError::Singular { .. })),
                    }
                    let q = f.rcond(&go).unwrap();
                    assert!((0.0..=1.0 + 1e-10).contains(&q), "{q}");
                }
                Err(e) => {
                    over += 1;
                    assert_eq!((e, o.pivoting), (LdlError::Overflow, Pivoting::BunchKaufman), "{a:?}");
                }
            }
        }
    }
    println!("{good} answered, {over} overflowed");
    assert!(good > 15 * over);
}
#[test]
fn wild_real() {
    wild::<f64>(Hermitian);
}
#[test]
fn wild_hermitian() {
    wild::<C64>(Hermitian);
}
#[test]
fn wild_complex_symmetric() {
    wild::<C64>(Symmetric);
}

/// x / d from the bottom to the top of the range, both parts of random exponents: q d = x to a few units, checked on
/// numbers scaled exactly to about 1. And z / z = 1.
#[test]
fn division() {
    let mut r = Rng(51);
    let e = |x: C64| {
        let m = x.re.abs().max(x.im.abs());
        let mut e = 0;
        while by2(m, -e) >= 2.0 { e += 1 + (e < 900 && by2(m, -e) > 1e30) as i64 * 90 }
        while by2(m, -e) < 1.0 { e -= 1 }
        e
    };
    let unit = |x: C64, e: i64| C64::new(by2(x.re, -e), by2(x.im, -e));
    let mut in_range = 0;
    let cases = some(60000, 6000);
    for t in 0..cases {
        // (both ends of the range often)
        let mut z = || {
            let k = match r.below(4) { 0 => 1023, 1 => -1074 + r.below(12) as i32, _ => r.below(2098) as i32 - 1074 };
            let l = if t % 3 == 0 { k - r.below(60) as i32 } else { k };
            let p = |u: f64, k: i32| { let v = by2(1.0 + u.abs(), k.max(-1074) as i64); if u < 0.0 { -v } else { v } };
            C64::new(p(r.unit(), k), p(r.unit(), l))
        };
        let (x, d) = (z(), z());
        let one = d.div(d);
        assert!((one.re - 1.0).hypot(one.im) < 5e-16, "{d:?} {one:?}");
        let q = x.div(d);
        let (ex, ed) = (e(x), e(d));
        let (y, c) = (unit(x, ex), unit(d, ed));
        // the quotient y / c, of modulus between 1/3 and 3, by multiplying with the conjugate
        let m = c.re * c.re + c.im * c.im;
        let w = C64::new((y.re * c.re + y.im * c.im) / m, (y.im * c.re - y.re * c.im) / m);
        if !(-1000..1022).contains(&(ex - ed)) {
            continue;
        }
        in_range += 1;
        let p = unit(q, ex - ed);
        assert!((p.re - w.re).hypot(p.im - w.im) < 1e-15 * w.re.hypot(w.im), "{x:?} / {d:?} = {q:?}");
    }
    assert!(in_range > cases / 3);
}

/// What the reviewers of round 1 found with a tiny off-diagonal pivot entry under Bunch-Kaufman, and its relatives: [[0, e', 0], [e, 0, v],
/// [0, v, w]] with e a few units of the smallest number up to 2^-900, v and w of any size with v / e in range, permuted into a larger matrix.
#[test]
fn tiny_pivots() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) {
        let mut r = Rng(seed);
        let mut answered = 0;
        let cases = some(4000, 300);
        for t in 0..cases {
            let u = 2f64.powi(-(1000 + r.below(75) as i32).min(1074) / 2);
            let k = [3, 40, 5000][r.below(3)];
            let int = |r: &mut Rng| (r.below(2 * k + 1) as f64 - k as f64) * u * u;
            let v = 2f64.powi(-(60 + r.below(400) as i32));
            let n = 3 + r.below(4);
            let mut p: Vec<usize> = (0..n).collect();
            for i in (1..n).rev() {
                p.swap(i, r.below(i + 1));
            }
            let mut low = vec![T::default(); n * n];
            for i in 0..n {
                for j in 0..=i {
                    low[i + j * n] = match (i, j) {
                        (1, 0) | (0, 0) => T::from_parts(int(&mut r), int(&mut r)),
                        (1, 1) if t % 2 == 0 => T::from_parts(int(&mut r), int(&mut r)),
                        (_, 0) if t % 3 > 0 => T::from_parts(int(&mut r), int(&mut r)),
                        (_, 0) => T::default(),
                        _ => T::from_parts(r.unit() * v, r.unit() * v),
                    };
                }
            }
            // (the first rows stay first in half of the cases)
            let q = |i: usize| if t % 4 < 2 { i } else { p[i] };
            let full = build(n, s, |i, j| low[i + j * n]);
            let a = build(n, s, |i, j| full.get(q(i), q(j)).unwrap());
            for o in every(s).into_iter().filter(|o| o.triangle == Triangle::Lower && o.block < 3) {
                match ldl(&a, &o, &go) {
                    Ok(f) => {
                        answered += 1;
                        strict(&a, &f).unwrap_or_else(|e| panic!("{e:?} |L| = {} {o:?} {a:?}", f.factor_max()));
                        bounded(&f);
                    }
                    Err(e) => assert_eq!((e, o.pivoting), (LdlError::Overflow, Pivoting::BunchKaufman)),
                }
            }
        }
        assert!(answered > 6 * cases, "{answered}");
    }
    run::<f64>(Hermitian, 52);
    run::<C64>(Hermitian, 53);
    run::<C64>(Symmetric, 54);
}

/// The rook bound where the Schur complement is a few units of the smallest number, beside an entry of any size, as 2^-1074
/// has it exactly: with it (the matrix is scaled up) and with an entry so large that it can't be.
#[test]
fn rook_bound_on_the_subnormal_grid() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) -> f64 {
        let mut r = Rng(seed);
        let mut most = 0.0f64;
        for t in 0..some(60000, 15000) {
            let k = [3, 6, 12, 30][r.below(4)];
            let int = |r: &mut Rng| T::from_parts((r.below(2 * k + 1) as f64 - k as f64) * 5e-324, (r.below(2 * k + 1) as f64 - k as f64) * 5e-324);
            let n = 4 + t % 2;
            let big = [1.0, 1e-200, 1e300, 1.7e308][r.below(4)];
            let a = build(n, s, |i, j| if i == n - 1 { if i == j { T::from_re(big) } else { T::default() } } else { int(&mut r) });
            for block in [0, 1] {
                let f = ldl(&a, &Options { symmetry: s, block, ..Options::default() }, &go).unwrap();
                bounded(&f);
                assert!(f.loaded_exactly());
                most = most.max(f.factor_max());
            }
        }
        most
    }
    // (they do come near the bound)
    for m in [run::<f64>(Hermitian, 55), run::<C64>(Hermitian, 56), run::<C64>(Symmetric, 57)] {
        assert!(m > 2.2, "{m}");
    }
}

/// The largest doubles: either an answer the checker accepts, with the inertia of A / 2^1000 when that is certified, or `Overflow`.
#[test]
fn top_of_the_range() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) {
        let mut r = Rng(seed);
        let (mut verified, mut certified) = (0, 0);
        let cases = some(6000, 120);
        for t in 0..cases {
            let n = 1 + r.below(if t % 20 == 0 { 70 } else { 6 });
            let m = [1.797e308, 1.7e308, 1.2e308, 9e307][r.below(4)];
            let kind = r.below(3);
            let z = |r: &mut Rng| match kind {
                0 => r.unit() * m,
                1 => [m, -m, 0.0][r.below(3)],
                _ => [m, -m, r.unit() * 1e300, 0.0][r.below(4)],
            };
            let a = build(n, s, |_, _| { let x = z(&mut r); T::from_parts(x, z(&mut r)) });
            let small = build(n, s, |i, j| a.get(i, j).unwrap().scale(2f64.powi(-1000)));
            for o in every(s).into_iter().filter(|o| o.block < 8).step_by(3) {
                let f = ldl(&a, &o, &go).unwrap();
                strict(&a, &f).unwrap_or_else(|e| panic!("{e:?} {o:?} {a:?}"));
                bounded(&f);
                verified += 1;
                let g = ldl(&small, &o, &go).unwrap();
                if s == Hermitian {
                    let c = certify_inertia(&small, &g, &go).unwrap();
                    if c.certified {
                        certified += 1;
                        assert_eq!(f.inertia().unwrap(), c.inertia, "{o:?} {a:?}");
                    }
                }
                let (p, q) = (f.rcond(&go).unwrap(), g.rcond(&go).unwrap());
                // (two estimates, of two rounded factorizations: each held against the norm of the inverse at the harmless scale)
                let norm = |m: &Mat<T>| m.data().chunks(n).map(|c| c.iter().map(|x| x.re().hypot(x.im())).sum::<f64>()).fold(0.0, f64::max);
                let truth = if q > 0.0 { 1.0 / (norm(&small) * norm(&g.inverse(&go).unwrap())) } else { 0.0 };
                for (v, o) in [(p, "top"), (q, "small")] {
                    assert!(v <= 1.0 + 1e-12 && v >= truth - 1e-13 && v <= 10.0 * truth + 1e-13, "{o} {v} {truth} {a:?}");
                }
                // A x = b for b = A y: x is y, to the condition number
                if q > 1e-6 {
                    let y: Vec<T> = (0..n).map(|_| T::from_parts(r.unit(), r.unit())).collect();
                    let b: Vec<T> = (0..n).map(|i| (0..n).fold(T::default(), |t, j| t + a.get(i, j).unwrap().scale(1.0 / 512.0) * y[j])).collect();
                    let x = f.solve(&Mat::new(n, 1, b).unwrap(), &go).unwrap();
                    let w = x.data().iter().zip(&y).map(|(x, y)| (x.re() * 512.0 - y.re()).hypot(x.im() * 512.0 - y.im())).fold(0.0, f64::max); assert!(w < 1e-13 * n as f64 / q, "{w:e} {q:e} {o:?} {a:?}");
                }
            }
        }
        assert!(verified == cases * 11 && (s == Symmetric || certified > 5 * cases), "{verified} {certified}");
    }
    run::<f64>(Hermitian, 58);
    run::<C64>(Hermitian, 59);
    run::<C64>(Symmetric, 60);
}

/// An overflow inside a panel: m [[0, 1], [1, 0]] blocks, then rows whose sums over them pass the largest double with both signs, so that inf - inf arises
/// in columns that are zero otherwise. Values and permutations vary; the truth is the certified inertia of A / 2^1000.
#[test]
fn overflow_inside_a_panel() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) {
        let mut r = Rng(seed);
        let mut certified = 0;
        let cases = some(1500, 60);
        for t in 0..cases {
            let blocks = 2 + r.below(6);
            let tail = 2 + r.below(4);
            let n = 2 * blocks + tail;
            let m = 1.7e308 / (1.0 + r.below(3) as f64);
            let unit = |r: &mut Rng| if T::COMPLEX { [T::ONE, -T::ONE, T::from_parts(0.0, 1.0), T::from_parts(0.0, -1.0)][r.below(4)] } else { [T::ONE, -T::ONE][r.below(2)] };
            let mut p: Vec<usize> = (0..n).collect();
            for i in (1..n).rev() {
                p.swap(i, r.below(i + 1));
            }
            let a = build(n, s, |i, j| {
                if j < 2 * blocks {
                    if i < 2 * blocks {
                        return if i == j + 1 && j % 2 == 0 { T::from_re(m) } else { T::default() };
                    }
                    if r.below(4) > 0 && (i + j) % 2 == 0 { unit(&mut r).scale(m) } else { T::default() }
                } else if r.below(3) == 0 { unit(&mut r).scale(m / 2.0) } else { T::default() }
            });
            let a = if t % 2 == 0 { a } else { build(n, s, |i, j| a.get(p[i], p[j]).unwrap()) };
            let small = build(n, s, |i, j| a.get(i, j).unwrap().scale(2f64.powi(-1000)));
            for o in every(s).into_iter().filter(|o| o.triangle == Triangle::Lower) {
                let f = ldl(&a, &o, &go).unwrap();
                strict(&a, &f).unwrap_or_else(|e| panic!("{e:?} {o:?} {a:?}"));
                if s == Hermitian {
                    let c = certify_inertia(&small, &ldl(&small, &o, &go).unwrap(), &go).unwrap();
                    if c.certified {
                        certified += 1;
                        assert_eq!(f.inertia().unwrap(), c.inertia);
                    }
                }
            }
        }
        assert!(s == Symmetric || certified > 3 * cases, "{certified}");
    }
    run::<f64>(Hermitian, 61);
    run::<C64>(Hermitian, 62);
    run::<C64>(Symmetric, 63);
}
/// The matrix of the hostile review: inertia (5, 5, 0).
#[test]
fn overflow_witness() {
    for m in [1.7e308, 9.5e307, 8e307, 1.0, 1e-300] {
        let a = build(10, Hermitian, |i, j| match (i, j) {
            (9, 8) => m / 2.0,
            (8, j) if j % 2 == 0 && j < 8 => m,
            (9, j) if j % 2 == 1 && j < 8 => if j < 4 { m } else { -m },
            (i, j) if i < 8 && j % 2 == 0 && i == j + 1 => m,
            _ => 0.0,
        });
        for o in every(Hermitian) {
            let f = ldl(&a, &o, &go).unwrap();
            assert_eq!(f.inertia().unwrap(), Inertia { positive: 5, negative: 5, zero: 0 });
            strict(&a, &f).unwrap();
            assert!((f.rcond(&go).unwrap() * 49.5 - 1.0).abs() < 1e-12);
            assert!(f.solve(&Mat::new(10, 1, vec![m / 4.0; 10]).unwrap(), &go).is_ok());
        }
    }
}

/// rcond of diagonal matrices, and of [[0, x], [x', 0]] blocks beside them, is the smallest size over the largest, whatever they are: also when
/// the inverse is out of range. 0 only if that ratio is.
#[test]
fn rcond_over_the_range() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) {
        let mut r = Rng(seed);
        let (mut far, mut zero) = (0, 0);
        for t in 0..6000 {
            let n = 1 + r.below(6);
            let span = [2098, 1200, 300][r.below(3)];
            let base = -1074 + r.below(2098 - span + 1) as i64;
            let mut size = vec![0.0f64; n];
            let mut at = vec![T::default(); n * n];
            let mut k = 0;
            while k < n {
                let x = by2(1.0 + r.unit().abs() * 0.99, base + r.below(span) as i64);
                let two = t % 2 == 1 && k + 1 < n && r.below(2) == 0;
                // (modulus exactly x: on an axis)
                let z = if T::COMPLEX && (two || s == Symmetric) && r.below(2) == 0 { T::from_parts(0.0, x) } else { T::from_re(if r.below(2) == 0 { x } else { -x }) };
                if two {
                    at[k + 1 + k * n] = z;
                    (size[k], size[k + 1]) = (x, x);
                    k += 2;
                } else {
                    at[k + k * n] = z;
                    size[k] = x;
                    k += 1;
                }
            }
            let a = build(n, s, |i, j| at[i + j * n]);
            let (lo, hi) = size.iter().fold((f64::INFINITY, 0.0f64), |m, x| (m.0.min(*x), m.1.max(*x)));
            let truth = lo / hi;
            far += (truth < 1e-150 && truth > 0.0) as usize;
            zero += (truth == 0.0) as usize;
            for o in every(s).into_iter().filter(|o| o.block < 2).step_by(3) {
                let q = ldl(&a, &o, &go).unwrap().rcond(&go).unwrap();
                assert!((q - truth).abs() <= 1e-13 * truth + 5e-324, "{q:e} {truth:e} {size:?}");
            }
        }
        assert!(far > 500 && zero > 100, "{far} {zero}");
    }
    run::<f64>(Hermitian, 64);
    run::<C64>(Hermitian, 65);
    run::<C64>(Symmetric, 66);
}
/// A pivot that would underflow in A as given: [[x, y], [y, 0]] with y^2 / x out of range has inertia (1, 1, 0) and is not singular.
#[test]
fn small_pivots_are_kept() {
    let mut r = Rng(67);
    for _ in 0..3000 {
        let ex = -(r.below(500) as i64);
        // y^2 / x between 2^-1500 and 2^-1100
        let ey = (ex - 1100 - r.below(400) as i64) / 2;
        let (x, y) = (by2(1.0 + r.unit().abs(), ex), by2(1.0 + r.unit().abs(), ey));
        let a = Mat::new(2, 2, vec![x, y, y, 0.0]).unwrap();
        for o in every(Hermitian).into_iter().filter(|o| o.block < 2) {
            let f = ldl(&a, &o, &go).unwrap();
            assert_eq!(f.inertia().unwrap(), Inertia { positive: 1, negative: 1, zero: 0 }, "{x:e} {y:e}");
            // |A^-1|_1 = (x + y) / y^2
            let truth = y / (x + y) * (y / (x + y));
            assert!((f.rcond(&go).unwrap() - truth).abs() <= 1e-12 * truth + 5e-324);
            // A (0, 1) = (y, 0)
            assert_eq!(f.solve(&Mat::new(2, 1, vec![y, 0.0]).unwrap(), &go).unwrap().data(), [0.0, 1.0]);
        }
    }
}
/// D returned at the scale of a tiny A can lose what was computed; that is said, and `scaled_d` has it.
#[test]
fn d_on_the_subnormal_grid() {
    let a = Mat::new(3, 3, [10., 3., 1., 3., 1., 0., 1., 0., 0.].map(|x| x * 5e-324).to_vec()).unwrap();
    let f = ldl(&a, &Options::default(), &go).unwrap();
    assert!(!f.d_is_exact());
    strict(&a, &f).unwrap();
    assert_eq!(f.inertia().unwrap(), Inertia { positive: 2, negative: 1, zero: 0 });
    let f = ldl(&build(3, Hermitian, |i, j| a.get(i, j).unwrap() / 5e-324), &Options::default(), &go).unwrap();
    assert!(f.d_is_exact());
    let (d, e, x) = f.scaled_d().unwrap();
    assert_eq!((d, e, x), (f.diagonal().unwrap(), f.subdiagonal().unwrap(), 0));
}

/// The reviewers' matrices with subnormal entries: rook pivoting gave |L| = 4.279 on the first, Bunch-Kaufman a residual of 0.2 on the second.
#[test]
fn subnormal_witnesses() {
    let u = 5e-324;
    let z = |x: f64, y: f64| C64::new(x * u, y * u);
    let o = C64::default();
    let a = build(4, Symmetric, |i, j| match (i, j) {
        (0, 0) | (1, 1) => z(-1., 2.),
        (1, 0) => z(-2., 3.),
        (2, 0) => z(2., 3.),
        (2, 1) => z(-3., -2.),
        (3, 3) => C64::new(1., 0.),
        _ => o,
    });
    for o in every(Symmetric) {
        let f = ldl(&a, &o, &go).unwrap();
        strict(&a, &f).unwrap();
        bounded(&f);
    }
    for e in [z(2., 1.), z(1000., 777.), z(1., 1.), z(0., 1.)] {
        for k in [60, 100, 200, 350] {
            let v = C64::new(2f64.powi(-k), 0.0);
            for s in [Hermitian, Symmetric] {
                let a = build(3, s, |i, j| match (i, j) { (1, 0) => e, (2, 1) | (2, 2) => v, _ => o });
                for o in every(s) {
                    let f = ldl(&a, &o, &go).unwrap();
                    strict(&a, &f).unwrap_or_else(|x| panic!("{e:?} {k} {o:?} {x:?}"));
                    bounded(&f);
                }
            }
        }
    }
}
/// n = 1, 2, 3 with entries whose modulus or its square is out of range: solve, inverse and rcond, of [z], [[0, z*], [z, 0]] and that beside [|z|].
#[test]
fn small_orders_at_the_ends() {
    let mut r = Rng(71);
    let mut sizes = vec![C64::new(1.2e308, 1.2e308), C64::new(1.27e308, 1.27e308), C64::new(1.7e308, -1.7e308), C64::new(1e-307, 1e-307), C64::new(-3e-308, 5e-308)];
    for _ in 0..400 {
        let k = if r.below(2) == 0 { 1023 - r.below(3) as i32 } else { -1021 + r.below(3) as i32 };
        sizes.push(C64::new((1.0 + r.unit().abs() * 0.99) * 2f64.powi(k), (1.0 + r.unit().abs() * 0.99) * 2f64.powi(k)));
    }
    for z in sizes {
        // (1 / z, from z / 2^k with the modulus about 1)
        let k = if z.re.abs() > 1.0 { 1000 } else { -1000 };
        let w = C64::new(by2(z.re, -k), by2(z.im, -k));
        let m = w.re * w.re + w.im * w.im;
        let inv = C64::new(by2(w.re / m, -k), by2(-w.im / m, -k));
        let near = |x: C64, y: C64, t: f64| (x.re - y.re).abs().max((x.im - y.im).abs()) <= t;
        for s in [Hermitian, Symmetric] {
            for n in 1..=3 {
                if n == 1 && s == Hermitian {
                    continue;
                }
                let c = z.re.abs();
                let a = build(n, s, |i, j| if n == 1 || (i, j) == (1, 0) { z } else if (i, j) == (2, 2) { C64::new(c, 0.0) } else { C64::default() });
                for o in every(s).into_iter().filter(|o| o.block < 2) {
                    let f = ldl(&a, &o, &go).unwrap();
                    strict(&a, &f).unwrap();
                    // the right-hand side is a sum of columns: the solution is ones
                    let ones = |i: usize| (0..n).fold(C64::default(), |t, j| t + a.get(i, j).unwrap());
                    let x = f.solve(&Mat::new(n, 1, (0..n).map(ones).collect()).unwrap(), &go).unwrap();
                    assert!(x.data().iter().all(|x| near(*x, C64::new(1.0, 0.0), 2e-15)), "{z:?} {n} {x:?}");
                    let i = f.inverse(&go).unwrap();
                    let (r, c) = if n == 1 { (0, 0) } else { (0, 1) };
                    let t = 4e-15 * inv.re.abs().max(inv.im.abs()) + 1e-323;
                    let got = i.get(r, c).unwrap();
                    assert!(near(got, inv, t), "{z:?} {got:?} {inv:?}");
                    let truth = if n < 3 { 1.0 } else { (w.re / w.re.hypot(w.im)).abs() };
                    let q = f.rcond(&go).unwrap();
                    assert!((q - truth).abs() < 1e-14, "{z:?} {n} {q} {truth}");
                }
            }
        }
    }
}

/// 2^e M for M of integers: exactly the factorization of M, however small, so the same pivots, L, inertia, rcond and solutions, to the bit. Under both rules,
/// and through `scipy_solve`.
#[test]
fn near_the_smallest_number_as_at_one() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) {
        let mut r = Rng(seed);
        let (mut unlike, mut ties) = (0, 0);
        let cases = some(6000, 800);
        for t in 0..cases {
            let n = 1 + r.below(if t % 50 == 0 { 80 } else { 8 });
            let k = [6, 9, 100, 10000, 100000000][r.below(5)];
            let few = r.below(2) == 0;
            let big = r.below(n);
            let int = |r: &mut Rng, k: usize| r.below(2 * k + 1) as f64 - k as f64;
            let m = build(n, s, |i, j| {
                let k = if few && (j == 0 || i == big) { 3 } else { k };
                T::from_parts(int(&mut r, k), int(&mut r, k))
            });
            let e = if t % 3 == 0 { -330 - r.below(744) as i64 } else { -1074 };
            let a = build(n, s, |i, j| { let x = m.get(i, j).unwrap(); T::from_parts(by2(x.re(), e), by2(x.im(), e)) });
            let v: Vec<T> = (0..n).map(|_| T::from_parts(r.unit(), r.unit())).collect();
            let rhs = |e: i64| Mat::new(n, 1, v.iter().map(|x| T::from_parts(by2(x.re(), e), by2(x.im(), e))).collect()).unwrap();
            for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
                let o = Options { symmetry: s, pivoting, ..Options::default() };
                let (f, g) = (ldl(&m, &o, &go).unwrap(), ldl(&a, &o, &go).unwrap());
                if T::COMPLEX && pivoting == Pivoting::Rook && f.perm() != g.perm() {
                    // (two entries of equal modulus: which one is found larger depends on how the squares round at each scale)
                    ties += 1;
                    strict(&a, &g).unwrap();
                    bounded(&g);
                    assert!(s == Symmetric || !certify_inertia(&m, &f, &go).unwrap().certified || f.inertia() == g.inertia());
                    continue;
                }
                assert_eq!((f.perm(), f.block_sizes(), f.zero_pivot(), g.loaded_exactly()), (g.perm(), g.block_sizes(), g.zero_pivot(), true), "{pivoting:?} {e} {m:?}");
                assert_eq!(f.factor().unwrap().data(), g.factor().unwrap().data(), "{pivoting:?} {m:?}");
                assert_eq!(f.inertia(), g.inertia());
                let (p, q) = (f.rcond(&go).unwrap(), g.rcond(&go).unwrap());
                assert!((p - q).abs() <= 1e-14 * p, "{p} {q} {m:?}");
                unlike += (!g.d_is_exact()) as usize;
                if f.zero_pivot().is_none() && p > 1e-12 {
                    // x is that of M times 2^74
                    let (x, y) = (f.solve(&rhs(0), &go).unwrap(), g.solve(&rhs(e + 74), &go).unwrap());
                    let y = Mat::new(n, 1, y.data().iter().map(|x| x.scale(2f64.powi(-74))).collect()).unwrap();
                    assert_eq!(x.data(), y.data(), "{pivoting:?} {m:?}");
                }
            }
            let (x, y) = (scipy_solve(&m, &rhs(0), t % 2 == 0, s == Hermitian, &go), scipy_solve(&a, &rhs(e + 74), t % 2 == 0, s == Hermitian, &go));
            match (x, y) {
                (Ok(x), Ok(y)) => {
                    assert!((x.rcond - y.rcond).abs() <= 1e-14 * x.rcond && x.ill_conditioned == y.ill_conditioned, "{m:?}");
                    assert!(y.backward_error <= tol(n) * 100.0, "{} {m:?}", y.backward_error);
                }
                (x, y) => assert_eq!(x.err(), y.err()),
            }
        }
        assert!(unlike > cases / 6 && ties < cases / 6, "{unlike} {ties}");
    }
    run::<f64>(Hermitian, 101);
    run::<C64>(Hermitian, 102);
    run::<C64>(Symmetric, 103);
}
/// Complex 2x2 pivots that |re| + |im| lets through with |c|^2 - a b as small as 0.09 |c|^2: L reaches 14 under Bunch-Kaufman though no
/// entry of the columns is larger than c. At a few hundred units of 2^-1074 the factors returned must fit all the same. The two reviewers' matrices, and their kind.
#[test]
fn complex_two_by_two_pivots_near_the_smallest_number() {
    let of = |n: usize, low: &[(f64, f64)]| build(n, Hermitian, |i, j| { let x = low[i * (i + 1) / 2 + j]; C64::new(x.0 * 5e-324, x.1 * 5e-324) });
    let mut all = vec![
        of(4, &[(6023., 0.), (-29., 211.), (-1273., 0.), (-232., -103.), (998., 1009.), (-1269., 0.), (-169., 110.), (5., 2005.), (2005., -7.), (7., 0.)]),
        of(4, &[(227., 0.), (-7., -7.), (124., 0.), (-3., -6.), (-101., 101.), (127., 0.), (-1., -7.), (0., -191.), (191., 0.), (-137., 0.)]),
    ];
    let mut r = Rng(111);
    for _ in 0..some(6000, 500) {
        let n = 4 + r.below(3);
        let k = [100.0, 300.0, 1000.0, 1e5][r.below(4)];
        let sign = |r: &mut Rng| if r.below(2) == 0 { 1.0 } else { -1.0 };
        let s = sign(&mut r);
        all.push(build(n, Hermitian, |i, j| {
            let mut near = |x: f64, y: f64| C64::new((x * k + 9.0 * r.unit()).round() * 5e-324, (y * k + 9.0 * r.unit()).round() * 5e-324);
            match (i, j) {
                (0, 0) => near(3.0, 0.0),
                (1, 1) | (2, 2) => near(1.27 * s, 0.0),
                (2, 1) => near(1.0, 1.0),
                (_, 1) if i > 2 => near(0.0, 2.0),
                (_, 2) if i > 2 => near(2.0, 0.0),
                _ => near(0.1, 0.1),
            }
        }));
    }
    let mut most = 0.0f64;
    for a in &all {
        for o in every(Hermitian).into_iter().filter(|o| o.block < 2) {
            let f = ldl(a, &o, &go).unwrap();
            strict(a, &f).unwrap();
            bounded(&f);
            most = most.max(f.factor_max());
        }
    }
    assert!(most > 10.0, "{most}");
}

/// SPEC.md, "Ties": under Rook complex entries of equal modulus and different parts, here 1 + i and others beside them, are a tie at scale 1 that rounding decides far from
/// it. The pivots of this matrix and of 2^-505 times it differ; both factorizations are right, with the same certified inertia. Bunch-Kaufman's sizes are sums and keep the rule.
#[test]
fn equal_moduli_far_from_one() {
    let z = C64::new;
    let low = [z(1., 0.), z(-1., -1.), z(-1., 0.), z(0., 0.), z(1., 1.), z(-1., 0.), z(0., 1.), z(0., 0.), z(0., 1.), z(1., 0.), z(1., 0.), z(1., 0.), z(-1., 0.), z(1., 1.), z(0., 0.)];
    let a = build(5, Hermitian, |i, j| low[i * (i + 1) / 2 + j]);
    let b = build(5, Hermitian, |i, j| a.get(i, j).unwrap().scale(2f64.powi(-505)));
    let run = |a: &Mat<C64>, pivoting| {
        let f = ldl(a, &Options { pivoting, ..Options::default() }, &go).unwrap();
        strict(a, &f).unwrap();
        let c = certify_inertia(a, &f, &go).unwrap();
        assert!(c.certified && c.inertia == Inertia { positive: 3, negative: 2, zero: 0 });
        f.perm().unwrap()
    };
    assert_eq!(run(&a, Pivoting::Rook), [0, 1, 4, 3, 2]);
    assert_eq!(run(&b, Pivoting::Rook), [0, 1, 3, 4, 2]);
    assert_eq!(run(&a, Pivoting::BunchKaufman), run(&b, Pivoting::BunchKaufman));
}
/// SPEC.md, "Scaling": an L that overflows with A as given and fits once A is scaled down and small entries are lost. The answer is the factorization of that matrix.
/// `loaded_exactly` says so; the results of the front ends have no such field. This A, [[0, -2^981, -2^-570], [., -2^-990, 2^-1062], [., ., 0]], isn't singular.
#[test]
fn front_ends_after_scaling_down() {
    let v = [0., -by2(1., 981), -by2(1., -570), -by2(1., 981), -by2(1., -990), by2(1., -1062), -by2(1., -570), by2(1., -1062), 0.];
    let a = Mat::new(3, 3, v.to_vec()).unwrap();
    let mirrored = Mat::new(3, 3, v.iter().rev().copied().collect()).unwrap();
    let o = Options { triangle: Triangle::Upper, order: Order::Backward, pivoting: Pivoting::BunchKaufman, ..Options::default() };
    let f = ldl(&a, &o, &go).unwrap();
    assert_eq!((f.loaded_exactly(), f.zero_pivot(), f.inertia().unwrap()), (false, Some(2), Inertia { positive: 1, negative: 1, zero: 1 }));
    let big = -by2(1., 981);
    let s = scipy_ldl(&a, false, true, &go).unwrap();
    assert_eq!((s.d.data(), s.perm), (&[0., big, 0., big, 0., 0., 0., 0., 0.][..], vec![0, 1, 2]));
    let l = r_bunch_kaufman(&a, Triangle::Upper, &go).unwrap();
    assert_eq!((l.ipiv, l.info), (vec![-1, -1, 3], 3));
    let m = matlab_ldl(&mirrored, Triangle::Lower, Pivoting::BunchKaufman, &go).unwrap();
    assert_eq!((m.d.data(), m.p), (&[0., 0., 0., 0., 0., big, 0., big, 0.][..], vec![1, 2, 3]));
    assert_eq!(scipy_solve(&a, &Mat::new(3, 1, vec![1.0; 3]).unwrap(), false, true, &go).err(), Some(LdlError::Singular { pivot: 2 }));
}
