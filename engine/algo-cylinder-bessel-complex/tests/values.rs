//! Fixed values. tests/ref.txt: enclosures of the independent check (check/examples/gen_ref.rs, to about 90 bits), all twelve functions in
//! every region; tests/ref_big.txt: orders 1e4 to 2^44, by mpmath at 90 digits (tools/big_order.py). `published` has the values printed in Amos's report, the rest is computed as said there.
use spf_bessel_complex as b;
use spf_bessel_complex::{Complex, Status, Value};

type G = fn(f64, Complex) -> Value;
fn by_name(f: &str) -> G {
    match f {
        "j" => b::j,
        "y" => b::y,
        "i" => b::i,
        "k" => b::k,
        "h1" => b::h1,
        "h2" => b::h2,
        "je" => b::j_scaled,
        "ye" => b::y_scaled,
        "ie" => b::i_scaled,
        "ke" => b::k_scaled,
        "h1e" => b::h1_scaled,
        "h2e" => b::h2_scaled,
        _ => panic!("{f}"),
    }
}
fn ulp(v: f64) -> f64 {
    let v = v.abs().max(f64::MIN_POSITIVE);
    f64::from_bits(v.to_bits() + 1) - v
}
/// The claim of SPEC.md: each part within half a unit in its last place and 2^-57 S; a part whose reference is 0 is 0 by definition, and
/// must be 0 exactly
fn compare(file: &str, least: usize) {
    let (mut n, mut small) = (0, 0);
    for l in file.lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let g: Vec<f64> = t[1..].iter().map(|s| f64::from_bits(u64::from_str_radix(s, 16).unwrap())).collect();
        let v = by_name(t[0])(g[0], Complex::new(g[1], g[2]));
        assert!(v.status == Status::Ok, "{l}: {v:?}");
        for (x, h, r) in [(v.value.re, g[3], g[4]), (v.value.im, g[5], g[6])] {
            let e = ((x - h) - r).abs();
            assert!(h != 0.0 || x == 0.0, "{l}: {x:e} for 0");
            assert!(e <= 0.5 * ulp(h) + g[7] * 2f64.powi(-57), "{} nu={} z=({}, {}): {x:e} for {h:e}, {:.2} ulp", t[0], g[0], g[1], g[2], e / ulp(h));
        }
        // (for J and I at small z S is larger than it need be, up to hundreds of times |f|: SPEC.md, "Claimed". There 0.75 eps of |f| holds)
        if matches!(t[0], "j" | "i" | "je" | "ie") && g[0] >= 0.0 && g[1].hypot(g[2]) < 1.0 {
            let (e, f) = (((v.value.re - g[3]) - g[4]).hypot((v.value.im - g[5]) - g[6]), g[3].hypot(g[5]));
            assert!(e <= 0.75 * f64::EPSILON * f, "{l}: {:.2} eps", e / f / f64::EPSILON);
            small += 1;
        }
        n += 1;
    }
    assert!(n >= least && (small >= 112 || least < 1000), "{n} {small}");
}
#[test]
fn stored_references() {
    compare(include_str!("ref.txt"), 5788);
}
#[test]
fn large_orders() {
    compare(include_str!("ref_big.txt"), 72);
}

fn z(re: f64, im: f64) -> Complex {
    Complex::new(re, im)
}
fn near(a: Complex, w: (f64, f64)) {
    let s = w.0.abs().max(w.1.abs());
    assert!((a.re - w.0).abs() <= 1e-15 * s && (a.im - w.1).abs() <= 1e-15 * s, "{a:?} for {w:?}");
}
/// D. E. Amos, SAND85-1018 (1985), section 11: the third complex zero of Y_1 and Y_0 there, and the fourth complex zero of Y_4
#[test]
fn published() {
    let near = |v: Complex, re: f64, im: f64, e: f64| assert!((v.re - re).abs() < e && (v.im - im).abs() < e, "{v:?}");
    let a = z(-7.015903683, 0.553393046);
    near(b::y(1.0, a).value, 0.0, 0.0, 1e-9);
    near(b::y(0.0, a).value, -0.020126949, 0.518642533, 1e-9);
    near(b::y(4.0, z(-3.4307435178, 1.3945703562)).value, 0.0, 0.0, 1e-9);
}
/// Every function under every name, order 1.25 at 3 - 2i, plain and scaled (mpmath, 40 digits)
#[test]
fn names_of_the_systems() {
    use b::{matlab as m, scipy as s};
    type P = fn(f64, Complex) -> Complex;
    type M = fn(f64, Complex, bool) -> Complex;
    let h = |k: i32| move |n: f64, z: Complex, e: bool| m::besselh(n, k, z, e).unwrap();
    let w = z(3.0, -2.0);
    let rows: [(G, G, P, P, (f64, f64), (f64, f64)); 6] = [
        (b::j, b::j_scaled, s::jv, s::jve, (1.104016039861065, 0.9364132522502416), (0.14941232345236072, 0.1267297527198041)),
        (b::y, b::y_scaled, s::yv, s::yve, (0.9419075805860367, -1.0410026834975041), (0.12747332920132387, -0.1408843930212086)),
        (b::i, b::i_scaled, s::iv, s::ive, (-0.9579062237994809, -3.4767488860440317), (-0.047691342654307134, -0.17309713448736902)),
        (b::k, b::k_scaled, s::kv, s::kve, (-0.0272922709015687, 0.026229866267829163), (0.7071784552777599, 0.27921539243686466)),
        (b::h1, b::h1_scaled, s::hankel1, s::hankel1e, (2.145018723358569, 1.8783208328362784), (-0.2515184301270279, -0.29262581868312815)),
        (b::h2, b::h2_scaled, s::hankel2, s::hankel2e, (0.06301335636356092, -0.005494328335795092), (-0.4552204632312576, 0.10589839428011136)),
    ];
    for (f, g, p, q, plain, scaled) in rows {
        assert_eq!(f(1.25, w).status, Status::Ok);
        near(f(1.25, w).value, plain);
        near(p(1.25, w), plain);
        near(g(1.25, w).value, scaled);
        near(q(1.25, w), scaled);
    }
    for (f, r) in [m::besselj as M, m::bessely, m::besseli, m::besselk].iter().zip(&rows) {
        near(f(1.25, w, false), r.4);
        near(f(1.25, w, true), r.5);
    }
    for k in [1, 2] {
        near(h(k)(1.25, w, false), rows[3 + k as usize].4);
        near(h(k)(1.25, w, true), rows[3 + k as usize].5);
    }
    // the order -2.75 in the second quadrant: the reflection, the continuation and each factor (mpmath, 50 digits)
    let u = z(-1.5, 4.0);
    let rows: [(P, P, (f64, f64), (f64, f64)); 6] = [
        (s::jv, s::jve, (-3.8834178304229248, -2.054504138853216), (-0.07112727863609784, -0.037629555902645294)),
        (s::yv, s::yve, (2.0653034851020475, -3.8932540054479245), (0.037827352828773295, -0.07130743446590213)),
        (s::iv, s::ive, (0.6008190846529481, -0.27296414539522085), (0.13406085857884534, -0.06090653347681491)),
        (s::kv, s::kve, (1.9730826539854467, 0.9230650394672694), (-0.13189557680968317, -0.46781233989461557)),
        (s::hankel1, s::hankel1e, (0.00983617502499994, 0.010799346248831273), (-0.5501588181904068, 0.5774000498986286)),
        (s::hankel2, s::hankel2e, (-7.776671835870849, -4.119807623955263), (-0.08534332118940731, 0.13674030166747597)),
    ];
    for (n, (p, q, plain, scaled)) in rows.into_iter().enumerate() {
        near(p(-2.75, u), plain);
        near(q(-2.75, u), scaled);
        let f = [m::besselj as M, m::bessely, m::besseli, m::besselk];
        for (e, w) in [(false, plain), (true, scaled)] {
            near(if n < 4 { f[n](-2.75, u, e) } else { h(n as i32 - 3)(-2.75, u, e) }, w);
        }
    }
    assert!(m::besselh(1.25, 3, w, false).is_none() && m::besselh(1.25, 0, w, true).is_none());
    assert_eq!(w.conj(), z(3.0, 2.0));
}

/// The corner with the largest known error, 2^-57.97 S (SPEC.md, "Where to switch"): nu just below 25, |z| = 30 next to the Stokes line.
/// The claim of 2^-57 S leaves a factor of 2 there. The points at |z| = 29 notice a switch moved inwards. Values and S by mpmath at 60
/// to 110 digits, as a double and the rest
#[test]
fn the_worst_corner() {
    for (f, nu, w, re, im, size) in [
        (b::i_scaled as G, 24.999989195927668, z(30.000699737087146, 2.05e-8), (3.172215927647563e-6, 7.386923969555559e-23), (8.401462329455216e-14, -2.4760086400430383e-30), 3.1722159276475645e-6),
        (b::h2, 24.999999996658783, z(5.58e-11, 30.00028), (0.360779033514745, 2.6233694587416478e-17), (67809725.0931654, 5.142100698861949e-9), 67809725.0931654),
        // inside the switch, where the series is used: Hankel's expansion would be off by about 2^-54 S
        (b::i_scaled, 24.999989195927668, z(29.0, 2.05e-8), (2.3470414994275763e-06, -1.4976698541660952e-22), (6.305257102069744e-14, -6.280498590648089e-30), 2.347041499427577e-06),
        (b::h2, 24.999999996658783, z(5.58e-11, 29.0), (0.09820210055014533, 6.495433031402337e-18), (18453852.215726342, -6.657541032763048e-10), 18453852.215726342),
    ] {
        let v = f(nu, w).value;
        for (x, t) in [(v.re, re), (v.im, im)] {
            assert!(((x - t.0) - t.1).abs() <= 0.5 * ulp(t.0) + 2f64.powf(-57.9) * size, "{nu}: {x:e} for {t:?}");
        }
    }
}
/// Where a product inside falls below 2^-970 a build with FMA differs in the last bit. True (mpmath, 700 digits): ..5415 and ..297d
#[test]
fn edge_with_fma() {
    let v = b::j(5.347123084e-315, z(1.3086802819600499e-231, -4.706685124162234e-178)).value;
    assert!(v.re == 1.0 && [0x8000000065545415, 0x8000000065545416].contains(&v.im.to_bits()), "{v:?}");
    let v = b::i(-0.0, z(-6.2380311966157494e-307, -15.218068453187827)).value;
    assert!(v.re.to_bits() == 0xbfadaaaec2d028b5 && [0x0035c9edd1fa297c, 0x0035c9edd1fa297d].contains(&v.im.to_bits()), "{v:?}");
}

/// On the real axis the values are those of spf.bessel-int (another code: 0.54 ulp of its own), the parts that vanish exactly 0
#[test]
fn real_axis() {
    use spf_bessel_int as r;
    let big = 2f64.powi(44);
    let orders = [0.0, 1.0, 0.5, 2.3, 17.0, 24.7, 25.0, 99.5, 1000.25, 123456.0, 2f64.powi(40), big, -0.5, -1.0, -1.3, -7.0, -24.6, -55.5, -321.0];
    for &nu in &orders {
        let a = f64::abs(nu).max(1.0);
        for t in [1e-3, 0.2, 0.9, 1.0, 1.0 + 1e-3, 1.5, 3.0, 5.0, 40.0, 1e6, 1e290] {
            let x = a * t;
            let same = |v: Value, w: r::Value, size: f64| {
                if w.value.is_infinite() || w.value.abs() < 1e-300 {
                    assert!(v.value.re == w.value || v.value.re.abs() < 1e-300, "nu={nu} x={x} {v:?} {w:?}");
                    return;
                }
                assert!((v.value.re - w.value).abs() <= 1.1 * ulp(w.value) + 2f64.powi(-55) * size, "nu={nu} x={x}: {v:?} {w:?}");
            };
            let (j, y) = (r::j(nu, x), r::y(nu, x));
            let m = if x > a || nu < 0.0 { j.value.abs() + y.value.abs().min(1e300) } else { 0.0 };
            for (f, w) in [(b::j as G, j), (b::y, y), (b::i, r::i(nu, x)), (b::k, r::k(nu, x)), (b::j_scaled, j), (b::y_scaled, y), (b::i_scaled, r::i_scaled(nu, x)), (b::k_scaled, r::k_scaled(nu, x))] {
                let v = f(nu, z(x, 0.0));
                assert!(v.value.im == 0.0, "nu={nu} x={x} {v:?}");
                same(v, w, m);
            }
            let (h1, h2) = (b::h1(nu, z(x, 0.0)).value, b::h2(nu, z(x, 0.0)).value);
            assert!(h1.re == h2.re && h1.im == -h2.im && h1.re == b::j(nu, z(x, 0.0)).value.re && h1.im == b::y(nu, z(x, 0.0)).value.re, "nu={nu} x={x}");
        }
    }
}

/// The cut: arg z = pi for both signs of a zero imaginary part. J_n is real there
#[test]
fn the_cut() {
    for (f, up) in [(b::y as G, true), (b::k, false), (b::h1, true), (b::h2, false), (b::j, true), (b::i, true)] {
        for nu in [0.3, 2.0, 30.7] {
            let v = f(nu, z(-9.0, 0.0));
            assert_eq!(v, f(nu, z(-9.0, -0.0)));
            // next to it from above
            let w = f(nu, z(-9.0, 1e-13)).value;
            assert!((v.value.re - w.re).hypot(v.value.im - w.im) <= 1e-10 * v.value.re.hypot(v.value.im), "{nu} {up}");
        }
    }
    assert_eq!(b::j(3.0, z(-9.0, 0.0)).value.im, 0.0);
    assert_eq!(b::i(4.0, z(-9.0, 0.0)).value.im, 0.0);
}

/// z = 0: the limits along the positive axis
#[test]
fn at_zero() {
    let inf = f64::INFINITY;
    let o = z(0.0, -0.0);
    let is = |v: Value, re: f64, im: f64, s: Status| assert!(v.value.re == re && v.value.im == im && v.status == s, "{v:?} for {re} {im}");
    for f in [b::j as G, b::i, b::j_scaled, b::i_scaled] {
        is(f(0.0, o), 1.0, 0.0, Status::Ok);
        is(f(0.7, o), 0.0, 0.0, Status::Ok);
        is(f(-3.0, o), 0.0, 0.0, Status::Ok);
        is(f(-0.7, o), inf, 0.0, Status::Pole);
        is(f(-1.7, o), -inf, 0.0, Status::Pole);
        is(f(-2.7, o), inf, 0.0, Status::Pole);
    }
    is(b::y(0.0, o), -inf, 0.0, Status::Pole);
    is(b::y(2.5, o), -inf, 0.0, Status::Pole);
    is(b::y(-0.3, o), -inf, 0.0, Status::Pole);
    is(b::y(-0.7, o), inf, 0.0, Status::Pole);
    is(b::y(-1.0, o), inf, 0.0, Status::Pole);
    is(b::y(-1.5, o), 0.0, 0.0, Status::Ok);
    is(b::k(0.0, o), inf, 0.0, Status::Pole);
    is(b::k(-4.0, o), inf, 0.0, Status::Pole);
    is(b::h1(0.0, o), 1.0, -inf, Status::Pole);
    is(b::h2(0.0, o), 1.0, inf, Status::Pole);
    is(b::h1(2.0, o), 0.0, -inf, Status::Pole);
    is(b::h2(-1.0, o), 0.0, -inf, Status::Pole);
    is(b::h1(-0.5, o), inf, 0.0, Status::Pole);
    for nu in [0.0, 1.5, -0.25, -1.0, -1.25, -3.5] {
        assert_eq!(b::j(nu, o).value.re, spf_bessel_int::j(nu, 0.0).value);
        assert_eq!(b::y(nu, o).value.re, spf_bessel_int::y(nu, 0.0).value);
        assert_eq!(b::i(nu, o).value.re, spf_bessel_int::i(nu, 0.0).value);
    }
}

/// The other functions at 0, with the scaled names (the factor is 1 there)
#[test]
fn at_zero_scaled() {
    let inf = f64::INFINITY;
    let o = z(0.0, 0.0);
    for (f, nu, re, im) in [
        (b::y_scaled as G, 1.0, -inf, 0.0),
        (b::y_scaled, -2.0, -inf, 0.0),
        (b::k_scaled, 0.5, inf, 0.0),
        (b::h1_scaled, 0.0, 1.0, -inf),
        (b::h2_scaled, 0.0, 1.0, inf),
        (b::h1_scaled, -1.25, -inf, inf),
        (b::h2_scaled, -1.25, -inf, -inf),
    ] {
        let v = f(nu, o);
        assert!(v.value.re == re && v.value.im == im && v.status == Status::Pole, "{nu} {v:?}");
    }
}

/// Next to the least and the largest doubles: rounded once, to the double (or subnormal) nearest to the value of mpmath at 70 digits
#[test]
fn ends_of_the_range() {
    for (f, nu, w, re, im, s) in [
        (b::j as G, 3.0, z(1.1e-107, 1.3e-107), -9e-323, 5.4e-323, Status::Underflow),
        (b::i, 40.0, z(3e-7, 2e-7), -8.861e-320, -2.116617e-318, Status::Underflow),
        (b::k, 2.0, z(740.0, 3.0), -2e-323, -5e-324, Status::Underflow),
        (b::h1, 2.0, z(3.0, 741.0), 0.0, -5e-324, Status::Underflow),
        (b::k, 2.0, z(700.0, 3.0), -4.6376532182347556e-306, -6.5089060823442295e-307, Status::Ok),
        (b::j, 2.0, z(3.0, 712.0), 2.4361049069502456e307, 3.5246877605807815e306, Status::Ok),
        (b::k, 60.0, z(1e-3, 2e-3), -7.708933321988884e256, 3.776055347678167e256, Status::Ok),
        (b::i, -1.5, z(700.0, 20.0), 6.428569059020525e301, 1.3848939782581033e302, Status::Ok),
        (b::y, 100.0, z(0.05, 0.01), -f64::INFINITY, f64::INFINITY, Status::Overflow),
    ] {
        let v = f(nu, w);
        let near = |a: f64, t: f64| a == t || (a - t).abs() <= ulp(t) && t.abs() > 1e-300;
        assert!(near(v.value.re, re) && near(v.value.im, im) && v.status == s, "{nu} {w:?}: {v:?}");
    }
    // (twice such an argument in an exponent: the values are sqrt(2/(pi |z|)) and sqrt(pi/(2 |z|)) in size)
    let (h, k) = (b::h1_scaled(30.0, z(1.0, -1.7e308)).value, b::k_scaled(30.0, z(-1.7e308, 1.0)).value);
    assert!((h.re.abs().max(h.im.abs()) / 6.119495232776587e-155 - 1.0).abs() < 1e-14, "{h:?}");
    assert!((k.re.abs().max(k.im.abs()) / 9.612480633484344e-155 - 1.0).abs() < 1e-14, "{k:?}");
}

/// A part that is lost beside the other comes back as 0 with `Underflow`, also where it is a normal double: J_0(z) = 1 - z^2/4 + .. has
/// the imaginary part -5e-203, H1_(3/2)(x) e^(-ix) = -sqrt(2/(pi x)) (1 + i/x). A part that is 0 by definition is `Ok`
#[test]
fn lost_parts() {
    let zero_im = |v: Value, s: Status| assert!(v.value.im == 0.0 && v.value.re != 0.0 && v.status == s, "{v:?}");
    let t = z(1e-101, 1e-101);
    for f in [b::j as G, b::i, b::j_scaled, b::i_scaled] {
        zero_im(f(0.0, t), Status::Underflow);
        zero_im(f(0.0, z(5e-324, -5e-324)), Status::Underflow);
        zero_im(f(0.0, z(1e-101, 0.0)), Status::Ok);
        zero_im(f(0.0, z(0.0, 1e-101)), Status::Ok);
        zero_im(f(2.0, z(-3.0, 0.0)), Status::Ok);
    }
    zero_im(b::h1_scaled(1.5, z(1e300, 0.0)), Status::Underflow);
    zero_im(b::h2_scaled(-1.5, z(-1e300, 0.0)), Status::Underflow);
    zero_im(b::k(0.3, z(2.0, 0.0)), Status::Ok);
    // J, Y, I, K are real for z > 0, at every order: at odd multiples of 1/4 two roundings of cos(pi/4) meet
    for f in [b::j as G, b::y, b::i, b::k, b::j_scaled, b::y_scaled, b::i_scaled, b::k_scaled] {
        for n in -260..260 {
            for t in [0.3, 1.1, 25.1, 70.0, 300.0] {
                assert!(f(n as f64 / 4.0, z(t, 0.0)).value.im == 0.0, "{n}/4, {t}");
            }
        }
    }
    // on the positive imaginary axis H1_n is real or imaginary (DLMF 10.27.8), on the negative one H2_n
    for (f, y) in [(b::h1 as G, 3.0), (b::h1_scaled, 90.0), (b::h2, -3.0), (b::h2_scaled, -90.0)] {
        for nu in [1.0, -3.0, 41.0] {
            zero_im(f(nu, z(0.0, y)), Status::Ok);
        }
        let v = f(30.0, z(0.0, y));
        assert!(v.value.re == 0.0 && v.value.im != 0.0 && v.status == Status::Ok, "{v:?}");
    }
}

/// Infinities have the sign of the true part (that of the scaled value, whose factor is positive), and the statuses
#[test]
fn out_of_range() {
    for nu in [0.0, 0.5, -0.4, 7.0, 40.0] {
        for (x, y) in [(3.0, 800.0), (-2.0, 1e5), (1.0, -1e300), (2e3, -900.0), (-7e3, 1e4)] {
            for (f, g) in [(b::j as G, b::j_scaled as G), (b::y, b::y_scaled)] {
                let (v, s) = (f(nu, z(x, y)), g(nu, z(x, y)));
                assert_eq!((v.status, s.status), (Status::Overflow, Status::Ok));
                assert!(v.value.re == s.value.re.signum() * f64::INFINITY && v.value.im == s.value.im.signum() * f64::INFINITY, "{nu} {x} {y} {v:?} {s:?}");
            }
            let v = b::i(nu, z(y, x));
            assert!(v.status == Status::Overflow && v.value.re.is_infinite());
            let k = b::k(nu, z(y.abs(), x));
            assert!(k.status == Status::Underflow && k.value.re.abs() < 1e-300 && k.value.im.abs() < 1e-300, "{k:?}");
            let k = b::k_scaled(nu, z(y.abs(), x)).value; // (the imaginary part may underflow)
            assert!(k.re > 1e-160 && k.re < 0.2);
        }
    }
    // the scaled forms next to the largest and the least arguments: e^z K_0(z) -> sqrt(pi/(2 z)), J_0 -> 1, K_1 -> 1/z
    let k = b::k_scaled(0.0, z(1.7e308, 0.0)).value;
    assert!((k.re * k.re * 1.7e308 / std::f64::consts::FRAC_PI_2 - 1.0).abs() < 1e-14 && k.im == 0.0);
    let m = f64::MAX;
    for f in [b::j_scaled as G, b::y_scaled, b::i_scaled, b::k_scaled, b::h1_scaled, b::h2_scaled] {
        let v = f(3.5, z(-m, m)).value;
        assert!(v.re.abs() < 1e-153 && v.im.abs() < 1e-153 && v.re.hypot(v.im) > 1e-155, "{v:?}");
    }
    assert_eq!(b::j(0.0, z(5e-324, 5e-324)).value, z(1.0, -0.0));
    near(b::k(1.0, z(0.0, 1e-300)).value, (-0.0, -1e300));
    assert_eq!(b::k(1.0, z(0.0, 5e-324)).value.im, f64::NEG_INFINITY);
    assert_eq!(b::k(2.0, z(1e-200, 0.0)).status, Status::Overflow);
    assert_eq!(b::j(3.0, z(1e-200, 0.0)).status, Status::Underflow);
}

#[test]
fn refused() {
    let bad = |v: Value, s: Status| assert!(v.status == s && v.value.re.is_nan() && v.value.im.is_nan(), "{v:?}");
    let (n, i) = (f64::NAN, f64::INFINITY);
    for f in [b::j as G, b::y, b::i, b::k, b::h1, b::h2, b::j_scaled, b::y_scaled, b::i_scaled, b::k_scaled, b::h1_scaled, b::h2_scaled] {
        bad(f(n, z(1.0, 1.0)), Status::Nan);
        bad(f(1.0, z(n, i)), Status::Nan);
        bad(f(1.0, z(1.0, n)), Status::Nan);
        bad(f(i, z(1.0, 1.0)), Status::Infinite);
        bad(f(-i, z(0.0, 0.0)), Status::Infinite);
        bad(f(1.0, z(-i, 1.0)), Status::Infinite);
        bad(f(1.0, z(1.0, i)), Status::Infinite);
        bad(f(17592186044416.004, z(1.0, 1.0)), Status::NoPrecision);
        bad(f(-1e300, z(0.0, 0.0)), Status::NoPrecision);
        assert!(f(17592186044416.0, z(1.7e13, 1.0)).status != Status::NoPrecision);
    }
}

/// Any bits: no panic, NaN only with its status, and f(conj z) = conj f(z) with H1 and H2 exchanged
#[test]
fn any_input() {
    let mut s = 1u64;
    let mut next = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    let pairs = [(b::j as G, b::j as G), (b::y, b::y), (b::i, b::i), (b::k, b::k), (b::h1, b::h2), (b::j_scaled, b::j_scaled), (b::k_scaled, b::k_scaled), (b::h1_scaled, b::h2_scaled)];
    for n in 0..40000 {
        let (a, x, y) = (f64::from_bits(next()), f64::from_bits(next()), f64::from_bits(next()));
        // half of them with orders and arguments of everyday size
        let small = |v: u64, r: f64| (v >> 11) as f64 / 9007199254740992.0 * 2.0 * r - r;
        let (a, x, y) = if n % 2 == 0 { (a, x, y) } else { (small(next(), 40.0), small(next(), 60.0), small(next(), 60.0)) };
        let (f, g) = pairs[n % pairs.len()];
        let v = f(a, z(x, y));
        let nan = matches!(v.status, Status::Nan | Status::Infinite | Status::NoPrecision);
        assert!(v.value.re.is_nan() == nan && v.value.im.is_nan() == nan, "{a:e} {x:e} {y:e} {v:?}");
        if !nan && y != 0.0 {
            let w = g(a, z(x, -y));
            assert!(v.value.re == w.value.re && v.value.im == -w.value.im && v.status == w.status, "{a:e} {x:e} {y:e} {v:?} {w:?}");
        }
    }
}
