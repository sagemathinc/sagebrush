use hyp2f1_check::{check, Verdict};
use spf_hyp2f1::*;

struct Rng(u64);
impl Rng {
    fn u(&mut self, a: f64, b: f64) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        a + (b - a) * ((self.0 >> 11) as f64 / (1u64 << 53) as f64)
    }
}

/// `count` points: every value accepted (or undecided, rarely); the same
/// value a little wrong refused.
fn sweep(seed: u64, count: usize, z: impl Fn(&mut Rng) -> (f64, f64)) {
    let mut r = Rng(seed);
    let (mut yes, mut unsure, mut refused, mut tried) = (0, 0, 0, 0);
    for i in 0..count {
        let (mut a, mut b, mut c) = (r.u(-8., 8.), r.u(-8., 8.), r.u(-8., 8.));
        match i % 5 {
            0 => c = a + b + r.u(-3., 3.).round(),
            1 => b = a + r.u(-3., 3.).round(),
            2 => (a, b, c) = ((2. * a).round() / 2., (2. * b).round() / 2., (2. * c).round() / 2. + 0.25),
            _ => {}
        }
        let z = z(&mut r);
        let v = complex(a, b, c, z.0, z.1);
        assert_eq!(v.status, Status::Ok, "{a:?} {b:?} {c:?} {z:?}");
        let side = if z.1.is_sign_negative() { -1.0 } else { 1.0 };
        let ask = |re: f64, im: f64| check(a, b, c, z, side, (re, im), (v.err_re, v.err_im));
        match ask(v.re, v.im) {
            Verdict::Accept => yes += 1,
            Verdict::Undecided => {
                unsure += 1;
                continue;
            }
            x => panic!("{x:?} for {a:?} {b:?} {c:?} {z:?}: {v:?}"),
        }
        // two ulps away, a few hundred, the wrong sign, the other side of the cut
        for w in [f64::from_bits(v.re.to_bits() + 2), v.re * (1.0 - 5e-14), -v.re] {
            tried += 1;
            refused += matches!(ask(w, v.im), Verdict::Refuse(..)) as usize;
        }
        if v.im != 0.0 {
            tried += 1;
            refused += matches!(ask(v.re, -v.im), Verdict::Refuse(..)) as usize;
        }
    }
    println!("accepted {yes}, undecided {unsure}, wrong values refused {refused} of {tried}");
    assert!(unsure * 6 <= count, "undecided {unsure} of {count}");
    assert_eq!(refused, tried);
}

#[test]
fn real_line() {
    sweep(1, 400, |r| (r.u(-1., 1.), 0.));
    sweep(2, 200, |r| (-(10f64.powf(r.u(0., 6.))), 0.));
    sweep(3, 200, |r| (1. - 10f64.powf(r.u(-12., -1.)), 0.));
}
#[test]
fn cut() {
    sweep(4, 200, |r| (r.u(1.01, 4.), if r.u(0., 1.) < 0.5 { 0. } else { -0. }));
}
#[test]
fn plane() {
    sweep(5, 400, |r| (r.u(-2., 3.), r.u(-2., 2.)));
    sweep(6, 200, |r| (0.5 + r.u(-0.2, 0.2), 0.866 + r.u(-0.2, 0.2)));
    sweep(7, 100, |r| (r.u(-1e3, 1e3), r.u(-1e3, 1e3)));
}
#[test]
fn at_one() {
    let mut r = Rng(8);
    for _ in 0..300 {
        let (a, b) = (r.u(-8., 8.), r.u(-8., 8.));
        let c = a + b + r.u(0.01, 5.);
        let v = real(a, b, c, 1.0);
        assert_eq!(v.status, Status::Ok);
        assert_eq!(check(a, b, c, (1., 0.), 1., (v.value, 0.), (v.err, 0.)), Verdict::Accept, "{a:?} {b:?} {c:?}");
        let w = f64::from_bits(v.value.to_bits() + 3);
        assert!(matches!(check(a, b, c, (1., 0.), 1., (w, 0.), (v.err, 0.)), Verdict::Refuse(..)));
    }
}
/// Right values this check once refused (reviews of the first version).
#[test]
fn right_values_are_not_refused() {
    let mut r = Rng(9);
    let mut p = vec![(-2.462620417142521, -7.177944449276064, 9.686936139496712, (5.9948630276140165, -0.)), (44.850389699587055, 31.27799336763998, -13.417357469311874, (-0.11904962278777287, 0.))];
    for _ in 0..3000 {
        p.push((r.u(-40., 40.), r.u(-40., 40.), r.u(-40., 40.), (r.u(-3., 6.), if r.u(0., 1.) < 0.3 { 0. } else { r.u(-3., 3.) })));
    }
    let (mut yes, mut no) = (0, 0);
    for (a, b, c, z) in p {
        let v = complex(a, b, c, z.0, z.1);
        let side = if z.1.is_sign_negative() { -1. } else { 1. };
        match check(a, b, c, z, side, (v.re, v.im), (v.err_re, v.err_im)) {
            Verdict::Accept => yes += 1,
            Verdict::Undecided => no += 1,
            x => panic!("{x:?} {a:?} {b:?} {c:?} {z:?} {v:?}"),
        }
    }
    println!("parameters to 40: accepted {yes}, undecided {no}");
    assert!(yes > no);
}
/// The first version's wrong values with `Ok`: 1.0 where F is 48.1 and 13.7.
#[test]
fn underflowed_bounds() {
    for (a, b, c, x) in [(-1.5348153659500164e-293, -4.38818359375, -25.006591796875, 0.9999999999999967), (-1.5e-293, -4.375, -25.0625, 1. - 2f64.powi(-48))] {
        assert!(matches!(check(a, b, c, (x, 0.), 1., (1.0, 0.), (1.6e-27, 0.)), Verdict::Refuse(..)));
        let v = real(a, b, c, x);
        assert!(!matches!(check(a, b, c, (x, 0.), 1., (v.value, 0.), (v.err, 0.)), Verdict::Refuse(..)), "{v:?}");
        assert!((v.value - 1.0).abs() > 10.0);
    }
}
/// Outputs of the kinds a wrong program gives.
#[test]
fn broken_outputs() {
    let refuse = |a, b, c, z, side, v: (f64, f64)| {
        let e = (v.0.abs() * 1.2e-16, v.1.abs() * 1.2e-16);
        assert!(matches!(check(a, b, c, z, side, v, e), Verdict::Refuse(..)), "{a} {b} {c} {z:?}");
    };
    // 1/(1-z)^b for a = c = -1, the series ending at z^1 (1 + 2z) wanted
    refuse(-1., 2., -1., (0.5, 0.), 1., (4., 0.));
    // above and below the cut exchanged: F(1,1;2;2) = i pi/2 above
    refuse(1., 1., 2., (2., 0.), 1., (0., -1.5707963267948966));
    assert_eq!(check(1., 1., 2., (2., 0.), 1., (0., 1.5707963267948966), (1e-25, 1.2e-16)), Verdict::Accept);
    // the logarithmic term left out, c perturbed by 1e-9, a series cut short
    refuse(1., 1., 2., (0.9, 0.), 1., (1.0, 0.));
    refuse(0.5, 0.5, 1., (0.9, 0.), 1., (real(0.5, 0.5, 1. + 1e-9, 0.9).value, 0.));
    refuse(0.5, 0.5, 1., (0.5, 0.), 1., (1.18034059, 0.));
}
