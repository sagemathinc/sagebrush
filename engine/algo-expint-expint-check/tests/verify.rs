//! The pack's values pass (tens of thousands of points), and broken ones are refused.
use spf_expint::*;
use spf_expint_check::{verify, Verdict};

struct Rng(u64);
impl Rng {
    fn u(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn log(&mut self, a: f64, b: f64) -> f64 {
        (a.ln() + self.u() * (b.ln() - a.ln())).exp()
    }
    fn sign(&mut self) -> f64 {
        if self.u() < 0.5 { -1.0 } else { 1.0 }
    }
    fn complex(&mut self, big: f64) -> (f64, f64) {
        let r = if self.u() < 0.6 { self.log(0.05, 60.0) } else { self.log(1e-12, big) };
        let t = (self.u() * 2.0 - 1.0) * std::f64::consts::PI;
        if self.u() < 0.8 {
            return (r * t.cos(), r * t.sin());
        }
        let (a, b) = (r * self.sign(), r * self.log(1e-15, 1.0) * self.sign());
        if self.u() < 0.5 { (a, b) } else { (b, a) }
    }
}
type F = fn(&[f64]) -> (f64, f64);
fn c(z: C64) -> (f64, f64) {
    (z.re, z.im)
}
const REAL: &[(&str, F, f64, f64)] = &[
    ("e1", |a| (e1(a[0]), 0.0), 1e-9, 740.0),
    ("e1_scaled", |a| (e1_scaled(a[0]), 0.0), 1e-9, 790.0),
    ("ei", |a| (ei(a[0]), 0.0), 1e-9, 716.0),
    ("ei_scaled", |a| (ei_scaled(a[0]), 0.0), 1e-9, 790.0),
    ("si", |a| (si(a[0]), 0.0), 1e-9, 1e9),
    ("ci", |a| (ci(a[0]), 0.0), 1e-9, 1e9),
    ("ssi", |a| (ssi(a[0]), 0.0), 1e-9, 1e9),
    ("shi", |a| (shi(a[0]), 0.0), 1e-9, 717.0),
    ("chi", |a| (chi(a[0]), 0.0), 1e-9, 717.0),
    ("li", |a| (li(a[0]), 0.0), 1e-9, 1e300),
];
const COMPLEX: &[(&str, F, u8)] = &[
    ("e1_c", |a| c(e1_c(C64::new(a[0], a[1]))), 0),
    ("ei_c", |a| c(ei_c(C64::new(a[0], a[1]))), 0),
    ("si_c", |a| c(si_c(C64::new(a[0], a[1]))), 1),
    ("ssi_c", |a| c(ssi_c(C64::new(a[0], a[1]))), 1),
    ("ci_c", |a| c(ci_c(C64::new(a[0], a[1]))), 1),
    ("shi_c", |a| c(shi_c(C64::new(a[0], a[1]))), 0),
    ("chi_c", |a| c(chi_c(C64::new(a[0], a[1]))), 0),
    ("li_c", |a| c(li_c(C64::new(a[0], a[1]))), 2),
];
fn must(f: &str, a: &[f64], v: (f64, f64), tol: f64, unknown: &mut usize) {
    match verify(f, a, v, tol) {
        Verdict::Accept => {}
        Verdict::Refuse => panic!("{f} {a:?}: {v:?} refused at {tol}"),
        Verdict::Unknown => { *unknown += 1; if std::env::var("SHOW").is_ok() { eprintln!("? {f} {a:?} {v:?}") } }
    }
}
/// POINTS in the environment: per function, 600 without it
fn points() -> usize {
    std::env::var("POINTS").ok().and_then(|s| s.parse().ok()).unwrap_or(600)
}
/// Runs a group of cases on three threads.
fn spread(n: usize, f: impl Fn(usize) + Sync) {
    let next = std::sync::atomic::AtomicUsize::new(0);
    std::thread::scope(|s| {
        for _ in 0..3 {
            s.spawn(|| loop {
                let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if i >= n {
                    break;
                }
                f(i)
            });
        }
    });
}

#[test]
fn real_functions() {
    spread(REAL.len(), |i| {
        let (name, f, lo, hi) = REAL[i];
        let (mut g, mut unknown) = (Rng(i as u64 + 1), 0);
        for k in 0..points() {
            let mut x = if k % 3 == 0 { g.log(lo, hi) } else { g.log(0.01, 60f64.min(hi)) };
            if !matches!(name, "e1" | "e1_scaled" | "li") && k % 7 == 0 {
                x = -x;
            }
            must(name, &[x], f(&[x]), 4.0, &mut unknown);
        }
        assert_eq!(unknown, 0, "{name}");
    });
}
#[test]
fn complex_functions() {
    spread(COMPLEX.len(), |i| {
        let (name, f, kind) = COMPLEX[i];
        let (mut g, mut unknown) = (Rng(100 + i as u64), 0);
        for _ in 0..points() {
            let (x, y) = loop {
                let (x, y) = g.complex(if kind == 2 { 1e200 } else { 1e6 });
                if kind == 2 || (if kind == 0 { x } else { y }).abs() < 700.0 {
                    break (x, y);
                }
            };
            must(name, &[x, y], f(&[x, y]), 1.0, &mut unknown);
        }
        assert_eq!(unknown, 0, "{name}");
    });
}
#[test]
fn generalised() {
    spread(3, |i| {
        let (mut g, mut unknown) = (Rng(200 + i as u64), 0);
        for k in 0..points() {
            let p = match k % 6 {
                0 | 1 => (g.u() * 40.0).floor(),
                2 => g.u() * 30.0 - 4.0,
                3 => (g.u() * 9.0).floor() - 2.0 + g.sign() * g.log(1e-15, 0.1),
                4 => g.log(30.0, 1e5),
                _ => -g.log(1e-9, 60.0),
            };
            if i < 2 {
                let x = if k % 5 == 0 { g.log(1e-6, 1.0) } else { g.log(0.1, 690.0) };
                let (n, v) = if i == 0 { ("ep", ep(p, x)) } else { ("ep_scaled", ep_scaled(p, x)) };
                must(n, &[p, x], (v, 0.0), 1.0, &mut unknown);
            } else {
                let (x, y) = loop {
                    let (x, y) = g.complex(780.0);
                    if x > -745.0 && x.hypot(y) > 1e-4 {
                        break (x, y);
                    }
                };
                must("ep_c", &[p, x, y], c(ep_c(p, C64::new(x, y))), 1.0, &mut unknown);
            }
        }
        assert!(unknown * 100 <= points(), "{unknown} not decided");
    });
}
/// E_p over the range of p, |z| to 2000: z on both sides of |z| = 1 - p and of |z| = p, next to the axes and the cut, and beyond
/// overflow; huge p.
#[test]
fn generalised_to_the_ends() {
    spread(3, |i| {
        let (mut g, mut unknown) = (Rng(300 + i as u64), 0);
        for k in 0..points() / 2 {
            let mut p = match k % 5 {
                0 | 1 => -g.log(1.0, 1e4),
                2 => -1e4 * g.u(),
                3 => g.log(1.0, 3000.0),
                _ => g.log(1e15, 2e18),
            };
            if k % 5 < 4 && g.u() < 0.6 {
                p = (p.round() + if g.u() < 0.5 { 0.0 } else { g.sign() * g.log(1e-13, 0.1) }).max(P_MIN);
            }
            let r = if g.u() < 0.5 { (1.0 - p).abs().min(1500.0) * (0.8 + 0.4 * g.u()) } else { g.log(1e-3, 1800.0) };
            if i == 0 {
                let r = r.min(1100.0);
                must("ep", &[p, r], (ep(p, r), 0.0), 1.0, &mut unknown);
                continue;
            }
            let t = (g.u() * 2.0 - 1.0) * std::f64::consts::PI;
            // (the checker's own limit is Re z = 1200)
            let r = if t.cos() * r > 1100.0 || k % 4 == 0 { r.min(1100.0) } else { r };
            let (x, y) = match k % 4 {
                0 => (g.sign() * r, g.sign() * r * g.log(1e-12, 1e-2)),
                1 => (-r, g.sign() * (g.u() * 12.0 * r).sqrt()),
                _ => (r * t.cos(), r * t.sin()),
            };
            must("ep_c", &[p, x, y], c(ep_c(p, C64::new(x, y))), 1.0, &mut unknown);
        }
        assert!(unknown * 100 <= points(), "{unknown} not decided");
    });
}
#[test]
fn both_sides_of_the_cuts() {
    let mut u = 0;
    for x in [-0.01, -0.3, -1.0, -4.9, -30.0, -45.9, -46.1, -51.99, -52.01, -300.0] {
        for y in [0.0, -0.0, 1e-300, -1e-300, 1e-11, -1e-9, 1e-3] {
            for (name, f, _) in COMPLEX {
                // (at y = 0, x < 0 the check's own convention is each function's: Ei real, the others by the sign of 0)
                must(name, &[x, y], f(&[x, y]), 1.0, &mut u);
            }
            for p in [2.0, 0.0, -1.0, 0.5, 7.25, 40.0, 1.5, 12.5, -0.5, -4.5, -50.5, -200.5, -200.50000000000003, -1000.5] {
                must("ep_c", &[p, x, y], c(ep_c(p, C64::new(x, y))), 1.0, &mut u);
            }
        }
    }
    assert_eq!(u, 0);
}
/// Values wrong by 50 units, and the errors a wrong branch or a lost term makes, are refused.
#[test]
fn broken_values_are_refused() {
    let k = 1.0 + 50.0 * f64::EPSILON;
    let mut n = 0;
    let mut no = |f: &str, a: &[f64], v: (f64, f64)| {
        assert_eq!(verify(f, a, v, 4.0), Verdict::Refuse, "{f} {a:?} {v:?}");
        n += 1;
    };
    for x in [0.01, 0.3, 0.7, 1.7, 3.0, 7.7, 20.0, 45.0, 120.0, 600.0] {
        for (name, f, ..) in REAL {
            let v = f(&[x]).0;
            no(name, &[x], (v * k, 0.0));
            no(name, &[x], (v / k, 0.0));
            no(name, &[x], (-v, 0.0));
            no(name, &[x], (f64::NAN, 0.0));
        }
        for (a, b) in [(x, 0.4), (-x, 3.0), (0.5, x), (-0.2, -x)] {
            for (name, f, _) in COMPLEX {
                let v = f(&[a, b]);
                let s = v.0.hypot(v.1);
                no(name, &[a, b], (v.0 + 50.0 * f64::EPSILON * s, v.1));
                no(name, &[a, b], (v.0, v.1 - 50.0 * f64::EPSILON * s));
                if s < 1e13 {
                    // the other branch of the logarithm
                    no(name, &[a, b], (v.0, v.1 + 2.0 * std::f64::consts::PI));
                }
            }
        }
        for p in [0.5, 2.0, 5.0, 33.3] {
            no("ep", &[p, x], (ep(p, x) * k, 0.0));
            no("ep", &[p, x], (ep(p + 1e-9, x), 0.0));
        }
    }
    // the first version's values for p < -70 and p > 2^53
    no("ep_c", &[-90.0, -25.0, 3.0], (6657348621.350, 47237352727.028));
    no("ep_c", &[-150.0, -40.0, 0.0], (5.0649e22, 0.0));
    no("ep_c", &[-1005.0, -1000.0, 1.0], (f64::INFINITY, f64::NEG_INFINITY));
    no("ep_c", &[-200.5, -1.0, 0.0], (f64::INFINITY, f64::INFINITY));
    no("ep", &[2e16, 2.999], (ep(2e16, 2.999) * k, 0.0));
    no("e1", &[1.0], (f64::INFINITY, 0.0));
    no("ei", &[700.0], (f64::INFINITY, 0.0));
    assert!(n > 1000);
    assert_eq!(verify("ei", &[717.0], (f64::INFINITY, 0.0), 1.0), Verdict::Accept);
}
/// The two doubles around each real zero, on the axis and off it: relative accuracy there too.
#[test]
fn next_to_the_real_zeros() {
    let mut u = 0;
    let mut n = 0;
    for (name, cname, shift) in [("ci", "ci_c", 0.0), ("ssi", "ssi_c", 0.5)] {
        let f = REAL.iter().find(|r| r.0 == name).unwrap().1;
        let g = COMPLEX.iter().find(|r| r.0 == cname).unwrap().1;
        for k in (1..60u64).chain([100, 1000, 12345, 1 << 20, 1 << 40]) {
            let (mut a, mut b) = ((k as f64 + shift) * std::f64::consts::PI, (k as f64 + shift) * std::f64::consts::PI + 0.4);
            let s = f(&[a]).0 > 0.0;
            if (f(&[b]).0 > 0.0) == s {
                continue;
            }
            while b.to_bits() - a.to_bits() > 1 {
                let m = f64::from_bits((a.to_bits() + b.to_bits()) / 2);
                if (f(&[m]).0 > 0.0) == s { a = m } else { b = m }
            }
            for x in [a, b] {
                must(name, &[x], f(&[x]), 1.5, &mut u);
                for y in [1e-20, 1e-17, -1e-12, 0.99e-10, 1.01e-10, -1e-7, 1e-5, 1.01e-4, 0.01] {
                    must(cname, &[x, y], g(&[x, y]), 1.5, &mut u);
                }
                n += 1;
            }
        }
    }
    assert!(u == 0 && n > 200, "{u} {n}");
}
