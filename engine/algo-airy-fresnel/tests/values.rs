//! Values against check/ (through w(z)), against each other, and at special points.
use fresnel_check as fc;
use spf_fresnel::*;

/// Linear congruential generator modulo 2^64 (PROVENANCE.md): only to spread the points
struct Rng(u64);
impl Rng {
    fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / 9007199254740992.0
    }
    fn range(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.unit()
    }
    fn sign(&mut self) -> f64 {
        if self.unit() < 0.5 { 1.0 } else { -1.0 }
    }
    fn log(&mut self, a: f64, b: f64) -> f64 {
        self.sign() * 10f64.powf(self.range(a, b))
    }
}
fn points(n: usize) -> usize {
    std::env::var("POINTS").ok().and_then(|s| s.parse().ok()).unwrap_or(n)
}
/// `FULL=1 cargo test` runs the whole lists.
fn full() -> bool {
    std::env::var_os("FULL").is_some()
}
fn two(v: C64) -> [f64; 2] {
    [v.re, v.im]
}
fn status(v: &Complex) {
    let inf = v.value.re.is_infinite() || v.value.im.is_infinite();
    assert_eq!(v.status, if inf { Status::Overflow } else { Status::Ok }, "{v:?}");
}
fn at(x: f64, y: f64) -> (Complex, Complex) {
    let (c, s) = fresnel(C64::new(x, y));
    assert!(fc::fresnel(x, y, two(c.value), two(c.err), two(s.value), two(s.err)), "{x:e} {y:e}: {c:?} {s:?}");
    status(&c);
    status(&s);
    (c, s)
}
fn real(x: f64) {
    let (f, g) = auxiliary(x);
    assert!(fc::auxiliary(x, f.value, f.err, g.value, g.err), "{x:e}: {f:?} {g:?}");
    assert!(f.status == Status::Ok && g.status == Status::Ok);
    let m = modified_plus(x);
    assert!(x == 0.0 || fc::modified_plus(x, two(m.f.value), two(m.f.err), two(m.k.value), two(m.k.err)), "{x:e}: {m:?}");
    status(&m.f);
    status(&m.k);
    let n = modified_minus(x);
    for (a, b) in [(m.f, n.f), (m.k, n.k)] {
        assert_eq!((a.value.re.to_bits(), a.value.im.to_bits(), a.err), (b.value.re.to_bits(), (-b.value.im).to_bits(), b.err));
    }
}

#[test]
fn random_points() {
    let mut r = Rng(1);
    for i in 0..points(700) {
        let (x, y) = match i % 7 {
            0 => (r.range(-2.0, 2.0), r.range(-2.0, 2.0)),
            1 => (r.range(-10.0, 10.0), r.range(-10.0, 10.0)),
            2 => (r.range(-17.0, 17.0), r.range(-17.0, 17.0)),
            3 => (r.range(-100.0, 100.0), r.range(-1.0, 1.0)),
            4 => (r.log(-60.0, 1.0), r.log(-60.0, 1.0)),
            5 => (r.log(1.0, 6.0), r.log(-8.0, 0.0)),
            _ => (r.log(6.0, 300.0), r.log(-300.0, 1.0)),
        };
        if r.unit() < 0.5 { at(x, y) } else { at(y, x) };
    }
}

#[test]
fn hard_points() {
    let tiny = f64::from_bits(1);
    let max = f64::MAX;
    let mut list = vec![(tiny, tiny), (1.0, tiny), (2.0, tiny), (7.0, tiny), (8.0, tiny), (9.0, tiny), (31.0, 1e-300), (32.0, 1e-300), (101.0, 1e-200),
        (max, tiny), (max, max), (max, 1.0), (1e200, 1e-200), (1e154, 1e-154), (1.0, 1.0), (5.0, 5.0), (15.0, 15.0), (1e5, 1e5), (1e150, 1e150),
        (1e-108, 3e-109), (1e-150, 1e-20), (2e-103, 1e-103), (1.0, 1e-9), (1e-300, 2.0), (3.0, 1e-160), (40.0, 5.65), (40.0, 5.64), (40.0, 5.7),
        (1e9 + 1.0, 1e-7), (1e9 + 1.0, 2.3e-7), (6.0, 1e-5), (f64::MIN_POSITIVE, 1.0), (0.5, 1e-320), (1048576.0, 0.333772107), (1048576.0, 0.4)];
    for z in [(1.743667486182003, 0.30573506362964936), (2.009257011822007, 0.28854789733343966), (3.8757344884478235, 0.20474747055009476), (63.2455570919721, 0.026632855870228636)] {
        list.push(z); // zeros
    }
    for (i, (x, y)) in list.into_iter().enumerate() {
        for (j, (x, y)) in [(x, y), (y, -x), (f64::from_bits(x.to_bits() ^ 1), y), (-x, -y * (1.0 - 1e-15))].into_iter().enumerate() {
            if full() || j == 0 || j == 1 + i % 3 {
                at(x, y);
            }
        }
    }
}

#[test]
fn symmetries_to_the_last_bit() {
    let mut r = Rng(2);
    let bits = |v: Complex, a: f64, b: f64| [(v.value.re * a).to_bits(), (v.value.im * b).to_bits(), v.err.re.to_bits(), v.err.im.to_bits()];
    for i in 0..200 {
        let (x, y) = if i < 20 { ([0.3, 1.0, 1.5, 1.9, 2.0][i % 5], 0.0) } else { (r.range(0.0, 9.0), r.range(0.0, 9.0)) };
        let (c, s) = fresnel(C64::new(x, y));
        for (a, b) in [(1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let (c1, s1) = fresnel(C64::new(a * x, b * y));
            assert_eq!((bits(c1, a, b), bits(s1, a, b)), (bits(c, 1.0, 1.0), bits(s, 1.0, 1.0)), "{x} {y} {a} {b}");
        }
        // C(iz) = i C(z), S(iz) = -i S(z)
        let (c1, s1) = fresnel(C64::new(-y, x));
        let turn = |v: Complex, k: f64| [(-v.value.im * k).to_bits(), (v.value.re * k).to_bits(), v.err.im.to_bits(), v.err.re.to_bits()];
        assert_eq!((bits(c1, 1.0, 1.0), bits(s1, 1.0, 1.0)), (turn(c, 1.0), turn(s, -1.0)), "{x} {y}");
    }
}

/// On the real axis: the values from nu.sf-faddeeva, and imaginary zeros with the sign that they have beside the axis.
#[test]
fn on_the_axes() {
    let mut r = Rng(3);
    let mut list = vec![1.0, 2.0, 3.0, 4.0, 1e9 + 1.0, 1e300, f64::from_bits(1), 1e-200, 1.7320508075688772, 1.4142135623730951, f64::MAX];
    list.extend((0..60).map(|i| if i % 2 == 0 { r.range(0.0, 9.0) } else { r.log(-5.0, 9.0).abs() }));
    for x in list {
        let (c, s) = at(x, 0.0);
        at(0.0, -x);
        assert_eq!((c.value.im, s.value.im, c.err.im, s.err.im), (0.0, 0.0, 0.0, 0.0));
        let y = if x < 1e-150 { x * 1e-10 } else { (1e-9 / x).min(1e-9 * x).max(1e-200) };
        let (c1, s1) = fresnel(C64::new(x, y));
        assert_eq!([c.value.im, s.value.im].map(f64::is_sign_negative), [c1.value.im, s1.value.im].map(f64::is_sign_negative), "{x:e}");
    }
    for (x, y) in [(0.0, 0.0), (-0.0, 0.0), (0.0, -0.0), (-0.0, -0.0)] {
        let (c, s) = at(x, y);
        // C = z, S = pi z^3/6: S(x + 0i) has the sign of x and, beside the axis, of 3 x^2 y - y^3
        assert_eq!([c.value.re, c.value.im, s.value.re, s.value.im].map(f64::to_bits), [x, y, x, -y].map(f64::to_bits));
    }
}

#[test]
fn real_functions() {
    let mut r = Rng(4);
    let mut list = vec![0.0, 1.0, 2.0, 3.0, 1e8, 1e8 + 1.0, 1e80, 1e-80, 1e-300, f64::from_bits(1), 1e154, 1e300, f64::MAX, 6.0, 7.0, 7.3, 7.5, 8.0, 9.0];
    for i in 0..points(250) {
        list.push(match i % 4 { 0 => r.range(0.0, 2.0), 1 => r.range(0.0, 11.0), 2 => r.range(0.0, 100.0), _ => r.log(-9.0, 12.0).abs() });
    }
    for x in list {
        real(x);
        real(-x);
    }
}

/// Next to 0, on both sides. By hand: f(x) = 1/2 - pi x^2/4 + ... and g(x) = 1/2 - x + pi x^2/4 - ..., and at x = 2^-30 the squares
/// (6.8e-19) are below half a unit.
#[test]
fn auxiliary_next_to_zero() {
    for k in 1..=39 {
        for m in [1.0, 2.7] {
            let x = m * 10f64.powi(-k);
            real(x);
            real(-x);
        }
    }
    let x = 2f64.powi(-30);
    for x in [x, -x] {
        let (f, g) = auxiliary(x);
        assert_eq!((f.value, g.value), (0.5, 0.5 - x));
    }
}

#[test]
fn special_arguments() {
    let (inf, nan, tie) = (f64::INFINITY, f64::NAN, (std::f64::consts::PI / 2.0).sqrt());
    let v = |x: f64, y: f64| { let (c, s) = fresnel(C64::new(x, y)); [c.value.re, c.value.im, s.value.re, s.value.im].map(|t| if t.is_nan() { 99.0f64 } else { t }.to_bits()) };
    let b = |a: [f64; 4]| a.map(f64::to_bits);
    assert_eq!(v(inf, 0.0), b([0.5, 0.0, 0.5, 0.0]));
    assert_eq!(v(-inf, -0.0), b([-0.5, -0.0, -0.5, -0.0]));
    assert_eq!(v(0.0, inf), b([0.0, 0.5, -0.0, -0.5]));
    assert_eq!(v(-0.0, -inf), b([-0.0, -0.5, 0.0, 0.5]));
    for (x, y) in [(inf, 1.0), (1.0, inf), (inf, inf), (-inf, inf), (nan, 0.0), (0.0, nan), (nan, 1.0), (2.0, nan), (inf, nan), (nan, -inf), (nan, nan)] {
        assert_eq!(v(x, y), b([99.0; 4]), "{x} {y}");
        assert_eq!(fresnel(C64::new(x, y)).0.status, Status::Undefined);
    }
    let exact = |r: Real, v: f64| assert!(r.value.to_bits() == v.to_bits() && r.err == 0.0 && r.status == Status::Ok, "{r:?}");
    for (x, w) in [(0.0, 0.5), (-0.0, 0.5), (inf, 0.0)] {
        let (f, g) = auxiliary(x);
        exact(f, w);
        exact(g, w);
    }
    for x in [-inf, nan] {
        let (f, g) = auxiliary(x);
        assert!(f.value.is_nan() && g.value.is_nan() && f.status == Status::Undefined && f.err == inf);
    }
    let m = modified_plus(inf);
    assert_eq!([two(m.f.value), two(m.k.value)].map(|v| v.map(f64::to_bits)), [[0; 2]; 2]);
    let m = modified_plus(-inf);
    assert!((m.f.value.re - tie).abs() < 1e-15 && m.f.value.im == m.f.value.re && m.f.err.re > 0.0 && m.k.value.re.is_nan() && m.k.value.im.is_nan() && m.k.status == Status::Undefined);
    let m = modified_plus(nan);
    assert!(m.f.value.re.is_nan() && m.f.value.im.is_nan() && m.k.value.re.is_nan() && m.k.value.im.is_nan());
    for x in [0.0, -0.0] {
        let m = modified_plus(x);
        assert!((m.f.value.re - tie / 2.0).abs() < 1e-15 && m.f.value.re == m.f.value.im && m.k.value.re == 0.5 && m.k.value.im.to_bits() == f64::to_bits(x) && m.k.err.im == 0.0);
    }
}

#[test]
fn zeros_are_zeros() {
    let kinds = [(Kind::C, fc::Kind::C), (Kind::S, fc::Kind::S), (Kind::Sum, fc::Kind::Difference)];
    let list: &[u64] = if full() { &[1, 2, 3, 4, 5, 6, 7, 8, 50, 333, 1_000_000_007, MAX_INDEX] } else { &[1, 2, 50] };
    for (kind, theirs) in kinds {
        let mut last = 0.0;
        for &n in list {
            let z = zero(kind, n).unwrap();
            let s = if kind == Kind::Sum { -1.0 } else { 1.0 };
            assert!(z.status == Status::Ok && fc::zero(theirs, [z.value.re, s * z.value.im], two(z.err)), "{kind:?} {n} {z:?}");
            // Re z^2 = 4n - c - (2/pi)(arg z + ...) belongs to this n alone
            let c = match kind { Kind::C => 1.0, Kind::S => 0.0, Kind::Sum => 0.5 };
            let r = (z.value.re - z.value.im.abs()) * (z.value.re + z.value.im.abs()) - (4 * n) as f64 + c;
            assert!(r > -0.6 && r < 0.1 || n > 1 << 40, "{kind:?} {n} {r}");
            assert!(z.value.re >= last && s * z.value.im > 0.0);
            last = z.value.re;
        }
    }
}

/// Large numbers, where the rectangle of the bounds is up to about 2^51 times as wide as high.
#[test]
fn check_accepts_zeros_with_large_numbers() {
    for (kind, theirs, list) in [
        (Kind::C, fc::Kind::C, [4503599560261632, 2251799813685247, 4503599627370495]),
        (Kind::S, fc::Kind::S, [2914131727638425, 4503599560261633, 4503599627370495]),
        (Kind::Sum, fc::Kind::Difference, [4503599560261632, 2251799813685247, 4503599627370495]),
    ] {
        for n in list.into_iter().take(if full() { 3 } else { 1 }) {
            let z = zero(kind, n).unwrap();
            assert!(fc::zero(theirs, [z.value.re, z.value.im.abs()], two(z.err)), "{kind:?} {n}");
        }
    }
}

#[test]
fn many_zeros_and_limits() {
    let never = &mut || false;
    let mut asked = 0;
    let v = zeros(Kind::S, 3, 20, &mut || { asked += 1; false }).unwrap();
    assert_eq!((v.len(), asked), (20, 20));
    assert!(v.iter().zip(3..).all(|(a, n)| *a == zero(Kind::S, n).unwrap()));
    let mut asked = 0;
    assert_eq!(zeros(Kind::C, 1, 20, &mut || { asked += 1; asked == 7 }), Err(Error::Stopped));
    assert_eq!(asked, 7);
    // (no limit on how many: only Stop ends it)
    assert_eq!(zeros(Kind::C, 1, 1 << 30, &mut || true), Err(Error::Stopped));
    assert_eq!(users::scipy::fresnel_zeros(1 << 30, &mut || true), Err(Error::Stopped));
    assert_eq!(zeros(Kind::C, 0, 2, never), Err(Error::Index));
    assert_eq!(zeros(Kind::C, MAX_INDEX, 2, &mut || panic!("asked before the range was looked at")), Err(Error::Index));
    assert_eq!(zeros(Kind::C, u64::MAX, 2, never), Err(Error::Index));
    assert_eq!(zeros(Kind::C, MAX_INDEX, 1, never).unwrap().len(), 1);
    assert_eq!(zeros(Kind::C, 5, 0, &mut || true), Ok(vec![]));
    assert_eq!((zero(Kind::C, 0), zero(Kind::S, MAX_INDEX + 1)), (Err(Error::Index), Err(Error::Index)));
}

#[test]
fn as_scipy_and_matlab_give_them() {
    use users::{matlab, scipy};
    let z = C64::new(0.7, -0.3);
    let (c, s) = fresnel(z);
    assert_eq!(scipy::fresnel_c(z), (s.value, c.value));
    assert_eq!((matlab::fresnelc(z), matlab::fresnels(z)), (c.value, s.value));
    let (c, s) = fresnel(C64::new(0.7, 0.0));
    assert_eq!(scipy::fresnel(0.7), (s.value.re, c.value.re));
    let (p, m) = (modified_plus(0.7), modified_minus(0.7));
    assert_eq!((scipy::modfresnelp(0.7), scipy::modfresnelm(0.7)), ((p.f.value, p.k.value), (m.f.value, m.k.value)));
    let (a, b) = scipy::fresnel_zeros(3, &mut || false).unwrap();
    assert_eq!((a.len(), b.len()), (3, 3));
    assert_eq!((a[2], b[2]), (zero(Kind::S, 3).unwrap().value, zero(Kind::C, 3).unwrap().value));
    assert_eq!(scipy::fresnel_zeros(0, &mut || false), Err(Error::Count));
    assert_eq!(scipy::fresnel_zeros(2, &mut || true), Err(Error::Stopped));
    // our own points; C(z) from its power series, summed with 70 digits, of which 50 are right, and rounded here
    for (z, re, im) in [
        (C64::new(-1.625, 0.0), -0.3507834847808872, 0.0),
        (C64::new(0.0078125, 0.0), 0.007812499992818918, 0.0),
        (C64::new(0.875, 0.4375), 1.0122331833381595, 0.2558489268479504),
        (C64::new(-0.5625, 1.25), 0.6792021756653894, 1.4277210549792634),
    ] {
        let v = matlab::fresnelc(z);
        assert!((v.re - re).abs() <= 3e-16 * re.abs() && (v.im - im).abs() <= 3e-16 * im.abs(), "{v:?}");
    }
    let n = matlab::fresnelc(C64::new(f64::NAN, 0.0));
    assert!(n.re.is_nan() && n.im.is_nan());
}
