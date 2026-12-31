//! Values against check/'s enclosures: random arguments in the regions where the obvious formulas
//! cancel, and broken values that check/ must refuse.
use misc_check::{check, Fun, Refusal};
use misc_elementary as m;

/// splitmix64 (Steele, Lea, Flood 2014)
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn uni(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * ((self.next() >> 11) as f64 / (1u64 << 53) as f64)
    }
    fn sign(&mut self) -> f64 {
        if self.next() & 1 == 0 { 1.0 } else { -1.0 }
    }
    /// a size between 10^a and 10^b
    fn log(&mut self, a: f64, b: f64) -> f64 {
        10f64.powf(self.uni(a, b))
    }
    /// next to c
    fn off(&mut self, c: f64) -> f64 {
        c * (1.0 + self.sign() * self.log(-17.0, -1.0))
    }
    fn int(&mut self, a: u64, b: u64) -> f64 {
        (a + self.next() % (b - a + 1)) as f64
    }
}
fn value(f: Fun, a: &[f64]) -> f64 {
    match f {
        Fun::Exprel => m::exprel(a[0]),
        Fun::Powm1 => m::powm1(a[0], a[1]),
        Fun::Cosm1 => m::cosm1(a[0]),
        Fun::Log1pmx => m::log1pmx(a[0]),
        Fun::Log1mexp => m::log1mexp(a[0]),
        Fun::Softplus => m::softplus(a[0]),
        Fun::Logaddexp => m::logaddexp(a[0], a[1]),
        Fun::Logsumexp => m::logsumexp(a),
        Fun::Xlogy => m::xlogy(a[0], a[1]),
        Fun::Xlog1py => m::xlog1py(a[0], a[1]),
        Fun::Boxcox => m::boxcox(a[0], a[1]),
        Fun::Boxcox1p => m::boxcox1p(a[0], a[1]),
        Fun::InvBoxcox => m::inv_boxcox(a[0], a[1]),
        Fun::InvBoxcox1p => m::inv_boxcox1p(a[0], a[1]),
        Fun::Huber => m::huber(a[0], a[1]),
        Fun::PseudoHuber => m::pseudo_huber(a[0], a[1]),
        Fun::Radian => m::radian(a[0], a[1], a[2]),
        Fun::Round => m::round(a[0]),
        Fun::Gammasgn => m::gammasgn(a[0]),
        Fun::Sindg => m::sindg(a[0]),
        Fun::Cosdg => m::cosdg(a[0]),
        Fun::Tandg => m::tandg(a[0]),
        Fun::Cotdg => m::cotdg(a[0]),
        Fun::Sinc => m::sinc(a[0]),
        Fun::Diric => m::diric(a[0], a[1]),
        Fun::OwensT => m::owens_t(a[0], a[1]),
    }
}
/// `n` arguments each: none may be refused, and at least nine in ten must be covered
fn run(f: Fun, n: usize, mut gen: impl FnMut(&mut Rng, usize) -> Vec<f64>) {
    let mut r = Rng(20261223);
    let mut good = 0;
    for i in 0..n {
        let a = gen(&mut r, i);
        let v = value(f, &a);
        match check(f, &a, v) {
            Ok(()) => good += 1,
            Err(Refusal::Wrong) => panic!("{f:?}{a:?} = {v:e} refused"),
            Err(_) => {}
        }
        // a value 100 ulps off must be refused
        if i % 16 == 0 && v.is_normal() && !matches!(f, Fun::Logaddexp | Fun::Logsumexp | Fun::Round | Fun::Gammasgn) && check(f, &a, v) == Ok(()) {
            let w = f64::from_bits(v.to_bits() + 100);
            if w.is_finite() {
                assert_eq!(check(f, &a, w), Err(Refusal::Wrong), "{f:?}{a:?}: {v:e} moved by 100 ulps");
            }
            assert_eq!(check(f, &a, -v), Err(Refusal::Wrong), "{f:?}{a:?}: sign");
        }
    }
    assert!(10 * good >= 9 * n, "{f:?}: only {good} of {n} decided");
}
const N: usize = 3000;

/// All pairs of awkward finite numbers: every value is accepted or outside the domain, none is left
/// undecided, and where it is finite an infinity would be refused.
#[test]
fn awkward_pairs() {
    let v = [0.0, 5e-324, 1e-310, 2.2250738585072014e-308, 1e-160, 1e-20, 1e-9, 0.5, 0.7, 1.0, 1.0000000000000002, 1.5, 2.0, 3.0, 7.0, 39.0, 40.5, 45.0, 90.0, 709.7, 716.3, 745.0, 746.0, 1e5, 9007199254740992.0, 1e155, 1e300, f64::MAX];
    let all: Vec<f64> = v.iter().flat_map(|&x| [x, -x]).collect();
    let one = [Fun::Exprel, Fun::Cosm1, Fun::Log1pmx, Fun::Log1mexp, Fun::Softplus, Fun::Round, Fun::Gammasgn, Fun::Sindg, Fun::Cosdg, Fun::Tandg, Fun::Cotdg, Fun::Sinc];
    let two = [Fun::Powm1, Fun::Logaddexp, Fun::Logsumexp, Fun::Xlogy, Fun::Xlog1py, Fun::Boxcox, Fun::Boxcox1p, Fun::InvBoxcox, Fun::InvBoxcox1p, Fun::Huber, Fun::PseudoHuber, Fun::Diric, Fun::OwensT];
    let (mut good, mut n) = (0, 0);
    let mut look = |f: Fun, a: &[f64]| {
        let v = value(f, a);
        n += 1;
        match check(f, a, v) {
            Ok(()) => good += 1,
            Err(Refusal::NotCovered) => return,
            e => panic!("{f:?}{a:?} = {v:e}: {e:?}"),
        }
        if v.abs() < 1.79e308 && !matches!(f, Fun::Round | Fun::Gammasgn) {
            assert_eq!(check(f, a, f64::INFINITY), Err(Refusal::Wrong), "{f:?}{a:?} infinite");
        }
    };
    for &x in &all {
        for f in one {
            look(f, &[x]);
        }
        for &y in &all {
            for f in two {
                look(f, &[x, y]);
            }
            for z in [0.0, 5e-324, -8e-321, 1.0, -1e300] {
                look(Fun::Radian, &[x, y, z]);
            }
        }
    }
    assert!(3 * good > 2 * n, "{good} of {n}");
}
/// A largest argument 0, or next to it, and the others so small that their sum is a subnormal number;
/// and sums at which the logarithm is twice as large as the result.
#[test]
fn sums_next_to_zero() {
    for (n, x) in [(4, -745.2), (1000, -750.0), (3000, -744.0), (1, -745.2), (2000, -1100.0)] {
        for m in [0.0, -0.0, 5e-324, -5e-324, -1e-310, 1e-300] {
            let mut a = vec![x; n];
            a.insert(n / 2, m);
            assert_eq!(check(Fun::Logsumexp, &a, m::logsumexp(&a)), Ok(()), "{n} {x} {m:e}");
        }
    }
    run(Fun::Logsumexp, 1000, |r, i| {
        let mut a: Vec<f64> = (0..1 + i % 30).map(|_| r.uni(-760.0, -700.0)).collect();
        a.push(if i % 3 == 0 { 0.0 } else { r.sign() * r.log(-323.0, -290.0) });
        a
    });
    run(Fun::Logsumexp, N, |r, _| {
        let mu = r.log(-12.0, -2.0);
        let s = (2.0 * mu).exp_m1();
        let part = r.uni(0.5, 1.0);
        vec![-mu, (s * part).ln() - mu, (s * (1.0 - part)).ln() - mu]
    });
}

#[test]
fn one_variable() {
    run(Fun::Exprel, N, |r, i| vec![match i % 3 { 0 => r.sign() * r.log(-300.0, 0.0), 1 => r.uni(-50.0, 50.0), _ => r.uni(690.0, 718.0) }]);
    run(Fun::Cosm1, N, |r, i| {
        let k = r.int(1, 1 << 40) as f64;
        vec![match i % 4 { 0 => r.log(-150.0, 0.0), 1 => r.uni(-10.0, 10.0), 2 => std::f64::consts::TAU * k, _ => r.log(3.0, 300.0) }]
    });
    run(Fun::Log1pmx, N, |r, i| vec![match i % 4 { 0 => r.sign() * r.log(-150.0, -0.4), 1 => -1.0 + r.log(-16.0, -0.3), 2 => r.off(-0.5), _ => r.uni(-1.0, 3.0) }]);
    run(Fun::Log1mexp, N, |r, i| vec![-match i % 2 { 0 => r.log(-300.0, 0.0), _ => r.uni(0.0, 700.0) }]);
    run(Fun::Softplus, N, |r, i| vec![match i % 2 { 0 => r.sign() * r.log(-300.0, 0.0), _ => r.uni(-700.0, 700.0) }]);
    run(Fun::Sinc, N, |r, i| vec![match i % 3 { 0 => r.uni(-10.0, 10.0), 1 => r.int(0, 1000) + r.log(-12.0, 0.0), _ => r.log(-8.0, 16.0) }]);
}
#[test]
fn degrees() {
    for f in [Fun::Sindg, Fun::Cosdg, Fun::Tandg, Fun::Cotdg] {
        run(f, N, |r, i| {
            vec![match i % 5 {
                0 => r.uni(-360.0, 360.0),
                1 => 90.0 * r.int(0, 9) + r.log(-14.0, 0.0),
                2 => r.sign() * r.log(-300.0, 0.0),
                3 => r.sign() * r.log(3.0, 300.0),
                _ => 15.0 * r.int(0, 100) + 1.0,
            }]
        });
    }
}
#[test]
fn powers() {
    run(Fun::Powm1, N, |r, i| {
        let x = if i % 2 == 0 { r.off(1.0) } else { r.log(-300.0, 300.0) };
        let z = if i % 3 == 0 { r.sign() * r.log(-17.0, 0.0) } else { r.uni(-740.0, 705.0) };
        let l = x.ln();
        vec![x, if l == 0.0 { 1.0 } else { z / l }]
    });
    run(Fun::Powm1, N, |r, _| vec![-r.log(-10.0, 10.0), r.sign() * r.int(0, 30)]);
    for f in [Fun::Boxcox, Fun::Boxcox1p] {
        run(f, N, |r, i| {
            let y = match i % 3 { 0 => r.sign() * r.log(-17.0, -1.0), 1 => r.log(-5.0, 300.0), _ => -1.0 + r.log(-15.0, -1.0) };
            let x = if f == Fun::Boxcox { 1.0 + y } else { y };
            let l = y.ln_1p();
            let z = match i % 4 { 0 => r.sign() * r.log(-300.0, 0.0), 1 => r.uni(700.0, 725.0), _ => r.uni(-740.0, 700.0) };
            vec![x, z / l]
        });
    }
    for f in [Fun::InvBoxcox, Fun::InvBoxcox1p] {
        run(f, N, |r, i| match i % 4 {
            0 => vec![r.uni(-740.0, 700.0), r.sign() * r.log(-300.0, -9.0)],
            1 => {
                let l = r.sign() * r.log(-2.0, 8.0);
                vec![-(1.0 - r.log(-15.0, -1.0)) / l, l]
            }
            _ => {
                let (l, e) = (r.sign() * r.log(-8.0, 2.0), r.uni(-740.0, 700.0));
                vec![(l * e).clamp(-30.0, 600.0).exp_m1() / l, l]
            }
        });
    }
}
#[test]
fn sums_and_losses() {
    run(Fun::Xlogy, N, |r, i| vec![r.uni(-9.0, 9.0), if i % 2 == 0 { r.off(1.0) } else { r.log(-300.0, 300.0) }]);
    run(Fun::Xlog1py, N, |r, i| vec![r.uni(-9.0, 9.0), if i % 2 == 0 { r.sign() * r.log(-300.0, 0.0) } else { r.log(-3.0, 300.0) }]);
    run(Fun::Logaddexp, N, |r, i| {
        let p = r.log(-16.0, -0.31);
        if i % 2 == 0 { vec![p.ln(), (-p).ln_1p()] } else { vec![r.uni(-500.0, 500.0), r.uni(-500.0, 500.0)] }
    });
    run(Fun::Logsumexp, N, |r, i| (0..1 + i % 40).map(|_| r.uni(-1.0, 1.0) * [1.0, 40.0, 600.0][i % 3]).collect());
    for f in [Fun::Huber, Fun::PseudoHuber] {
        run(f, N, |r, i| {
            let d = r.log(-100.0, 100.0);
            vec![d, r.sign() * if i % 2 == 0 { r.off(d) } else { d * r.log(-40.0, 40.0) }]
        });
    }
    run(Fun::Radian, N, |r, i| {
        let d = r.uni(-360.0, 360.0);
        if i % 2 == 0 { vec![d, r.uni(-60.0, 60.0), r.uni(-60.0, 60.0)] } else { vec![d, -60.0 * d, r.sign() * r.log(-300.0, 0.0)] }
    });
    run(Fun::Round, N, |r, i| vec![if i % 2 == 0 { r.sign() * (r.int(0, 1 << 51) + 0.5) } else { r.sign() * r.log(-3.0, 16.0) }]);
    run(Fun::Gammasgn, N, |r, _| vec![r.uni(-9999.0, 100.0)]);
}
#[test]
fn dirichlet() {
    run(Fun::Diric, N, |r, i| {
        let n = if i % 2 == 0 { r.int(1, 40) } else { r.log(1.0, 15.9).floor() };
        let x = match i % 4 {
            0 | 1 => std::f64::consts::TAU * r.int(1, 1 << 30),
            2 => r.uni(-20.0, 20.0),
            _ => r.sign() * r.log(-20.0, 200.0),
        };
        vec![x, n]
    });
}
#[test]
fn owen() {
    run(Fun::OwensT, 420, |r, i| {
        let h = match i % 5 { 0 => r.log(-300.0, 0.0), 1 => r.off(8.75 / 1.5), 2 => r.off(0.67), 3 => r.off(0.8), _ => r.uni(0.0, [6.0, 20.0, 38.0][i % 3]) };
        let a = match i % 7 { 0 => r.off(1.0), 1 => r.off(1.5), 2 => r.log(-300.0, 0.0), 3 => r.log(0.0, 300.0), 4 => r.off(8.75 / h.max(1e-300)), _ => r.uni(0.0, 5.0) };
        vec![h * r.sign(), a.min(1e300) * r.sign()]
    });
}
/// r^2 overflows, r^2/2 does not
#[test]
fn losses_of_large_residuals() {
    for (d, r) in [(1e155, 1.5e154), (1.8e154, -1.8e154), (1e300, 1.88e154)] {
        assert_eq!(check(Fun::Huber, &[d, r], m::huber(d, r)), Ok(()), "{d:e} {r:e}");
        assert_eq!(check(Fun::PseudoHuber, &[d, r], m::pseudo_huber(d, r)), Ok(()), "{d:e} {r:e}");
    }
}
/// t = n x/2 where sin(t)/t begins to differ from 1, for an x so small that sin(x/2) is x/2
#[test]
fn dirichlet_near_zero() {
    for t in [2e-9, 3e-8, 8e-8, 9.5e-8, 2e-7, 1e-6] {
        for n in [1e3, 1e6, 1e12] {
            let x = 2.0 * t / n;
            assert_eq!(check(Fun::Diric, &[x, n], m::diric(x, n)), Ok(()), "{x:e} {n}");
        }
    }
}
/// Where Owen's T changes from the integral itself to the formula for large a
#[test]
fn owen_beyond_three_halves() {
    for i in 0..=20 {
        for h in [0.0, 0.01, 0.3, 1.0, 2.0, 3.4] {
            let a = 1.5 + 0.05 * i as f64;
            assert_eq!(check(Fun::OwensT, &[h, a], m::owens_t(h, a)), Ok(()), "{h} {a}");
        }
    }
}
