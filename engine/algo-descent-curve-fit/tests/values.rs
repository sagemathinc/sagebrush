//! Fixed numbers for every output: computed by check/check.py in 40-digit arithmetic (tests/common/expected.rs),
//! or published where a test says so.
mod common;
#[path = "common/expected.rs"]
mod expected;
use curve_fit::*;
use expected::*;

fn near(what: &str, got: f64, want: f64, rel: f64, abs: f64) {
    assert!(got == want || (got - want).abs() <= rel * want.abs() + abs, "{what}: {got:?} is not {want:?}");
}

#[test]
fn every_output_of_every_case() {
    let out = common::cases::run(false);
    let find = |case: &str, key: &str| out.iter().find(|(c, k, _)| c == case && k == key).map(|o| o.2.clone());
    let mut seen = 0;
    for (case, key, want) in EXPECTED {
        if let Some(k) = key.strip_prefix("profile95_") {
            let k: f64 = k.parse().unwrap();
            let p = &out.iter().find(|(c, key, v)| c == case && key == "profile95" && v[0] == k).unwrap().2;
            near(case, p[1], want[0], 1e-9, 0.0);
            near(case, p[2], want[1], 1e-9, 0.0);
            seen += 1;
            continue;
        }
        let got = find(case, key).unwrap_or_else(|| panic!("{case} {key} is missing"));
        assert_eq!(got.len(), want.len());
        // derivatives by differences where they are hard: fewer digits, and those of a parameter by its error
        let hard = case.starts_with("diff_") || *case == "odr_unix";
        if hard && ["params", "limits95", "limits80", "delta", "eps", "cov", "cor"].contains(key) {
            let se = find(case, "se").unwrap();
            for (i, (g, w)) in got.iter().zip(*want).enumerate() {
                let unit = match *key {
                    "params" => se[i],
                    "delta" => 20.0,
                    "eps" => 0.05,
                    "cov" => se[i % se.len()] * se[i / se.len()],
                    "cor" => 1.0,
                    _ => se[i / 2],
                };
                near(&format!("{case} {key}"), *g, *w, 0.0, if *case == "diff_background" { 1e-3 } else { 1e-5 } * unit);
            }
            seen += 1;
            continue;
        }
        // a peak of height 1 on 1e8: the values have 8 digits less
        let rel = if *case == "diff_background" { 5e-4 } else if hard { 1e-5 } else { 2e-8 };
        // entries far below the largest one are judged by that one
        let top = want.iter().filter(|w| w.is_finite()).fold(0.0f64, |m, w| m.max(w.abs()));
        for (g, w) in got.iter().zip(*want) {
            near(&format!("{case} {key}"), *g, *w, rel, 1e-9 * top.max(if *key == "eps" { 1e-3 } else { 0.0 }));
        }
        seen += 1;
    }
    assert!(seen > 200);
    // for a linear model the profile limits are the t limits, and tau is delta
    for case in ["quad", "quadabs", "quadone"] {
        let l = find(case, "limits95").unwrap();
        for (_, key, p) in out.iter().filter(|o| o.0 == case) {
            let k = p[0] as usize;
            if key == "profile95" {
                near(case, p[1], l[2 * k], 1e-9, 0.0);
                near(case, p[2], l[2 * k + 1], 1e-9, 0.0);
            } else if key == "point" {
                near(case, p[2], p[3], 1e-6, 1e-9);
            }
        }
    }
    // the certificates: at the solution everything is small
    for (case, _, v) in out.iter().filter(|o| o.1 == "certificate") {
        if case.starts_with("early_") {
            continue; // these are among the fixed numbers
        }
        let small = if case.starts_with("diff_") { 1e-4 } else { 1e-6 };
        assert!(v.iter().all(|v| (0.0..small).contains(v)), "{case} {v:?}");
    }
}

#[test]
fn certificate_away_from_the_minimum() {
    // one parameter, y = b: at b = 0 (held there by the limit of one iteration with a tiny radius) r = -y
    let m = PointModel::new(|_, b| b[0]);
    let y = [1.0, 2.0, 4.0];
    let mut pr = Problem::new(&m, Data { x: &[], k: 0, y: &y, sy: None });
    pr.options.max_iter = 1;
    pr.options.radius = 1e-12;
    let f = pr.fit(&[1.0]).unwrap();
    assert_eq!(f.status, Status::IterationLimit);
    // r = (0, -1, -3): tangent part 4/sqrt(3), normal part sqrt(10 - 16/3)
    let (t, n) = (16.0f64 / 3.0, 10.0f64 - 16.0 / 3.0);
    near("offset", f.certificate.relative_offset, (t / (n / 2.0)).sqrt(), 1e-9, 0.0);
    near("cos", f.certificate.cos_angle, (t / 10.0).sqrt(), 1e-9, 0.0);
    near("gradient", f.certificate.scaled_gradient, (t / 10.0).sqrt(), 1e-9, 0.0);
    assert!(!f.certificate.at_rounding_level && !f.certificate.passes(1e-3) && f.certificate.passes(2.0));
}

#[test]
fn laws() {
    for r in T_SF {
        near("t_sf", dist::t_sf(r[0], r[1]), r[2], 1e-12, 0.0);
        if r[1].is_infinite() {
            near("normal_sf", dist::normal_sf(r[0]), r[2], 1e-12, 0.0);
        }
    }
    for r in F_SF {
        near("f_sf", dist::f_sf(r[0], r[1], r[2]), r[3], 1e-12, 0.0);
    }
    for r in T_CRITICAL {
        near("t_critical", dist::t_critical(r[0], r[1]), r[2], 1e-12, 0.0);
    }
    for r in F_CRITICAL {
        near("f_critical", dist::f_critical(r[0], r[1], r[2]), r[3], 1e-12, 0.0);
    }
    for r in LN_GAMMA {
        near("ln_gamma", dist::ln_gamma(r[0]), r[1], 1e-14, 1e-14);
    }
}

#[test]
fn losses() {
    // rho, rho', rho'' at z = 0.25 and z = 4, by hand
    let want = [
        (Loss::Squared, [[0.25, 1.0, 0.0], [4.0, 1.0, 0.0]], 1.0),
        (Loss::SoftL1, [[0.2360679774997897, 0.8944271909999159, -0.35777087639996635], [2.4721359549995796, 0.4472135954999579, -0.044721359549995794]], 1.0),
        (Loss::Huber, [[0.25, 1.0, 0.0], [3.0, 0.5, -0.0625]], 1.345),
        (Loss::Cauchy, [[0.22314355131420976, 0.8, -0.64], [1.6094379124341003, 0.2, -0.04]], 2.385),
        (Loss::Bisquare, [[0.19270833333333334, 0.5625, -1.5], [1.0 / 3.0, 0.0, 0.0]], 4.685),
    ];
    for (l, v, tune) in want {
        for (z, w) in [0.25, 4.0].iter().zip(v) {
            for (a, b) in l.at(*z).iter().zip(w) {
                near("loss", *a, b, 1e-14, 1e-15);
            }
        }
        assert_eq!(l.tuning(), tune);
    }
}

#[test]
fn halton_points() {
    // radical inverses by hand: 5 = 101 in base 2, 12 in base 3, 10 in base 5
    for (a, b) in halton(5, 3).unwrap().iter().zip([0.625, 7.0 / 9.0, 0.04]) {
        near("halton", *a, b, 1e-15, 0.0);
    }
    assert_eq!(halton(1, 5).unwrap(), [0.5, 1.0 / 3.0, 0.2, 1.0 / 7.0, 1.0 / 11.0]);
    // the 1001st prime is 7927
    assert_eq!(halton(1, 1001).unwrap()[1000], 1.0 / 7927.0);
}
