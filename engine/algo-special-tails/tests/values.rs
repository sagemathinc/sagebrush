//! Against mpmath (values.py) and against integrals of the densities (check/).
use tails::*;

fn call(name: &str, v: &[f64]) -> f64 {
    match name {
        "norm_sf" => norm_sf(v[0]),
        "chi2_cdf" => chi2_cdf(v[0], v[1]),
        "chi2_sf" => chi2_sf(v[0], v[1]),
        "t_two_sided" => t_two_sided(v[0], v[1]),
        "f_cdf" => f_cdf(v[0], v[1], v[2]),
        "f_sf" => f_sf(v[0], v[1], v[2]),
        "ln_gamma" => ln_gamma(v[0]),
        _ => panic!("{name}"),
    }
}

/// Every value within 1e-15 of itself, times 1 + |ln value| (not for the normal law), and times what the arguments' own rounding does: sqrt(df).
#[test]
fn values_of_mpmath() {
    let mut worst: std::collections::BTreeMap<&str, (f64, f64, &str)> = Default::default();
    let mut n = 0;
    for line in include_str!("data/values.txt").lines() {
        let mut w = line.split(' ');
        let name = w.next().unwrap();
        let v: Vec<f64> = w.map(|s| s.parse().unwrap()).collect();
        let (args, want) = (&v[..v.len() - 1], v[v.len() - 1]);
        let got = call(name, args);
        let off = ((got - want) / want).abs();
        let df = args[1..].iter().fold(1.0f64, |m, d| m.max(*d));
        let scaled = off / (1.0 + if name == "ln_gamma" || name == "norm_sf" { 0.0 } else { want.ln().abs() }) / df.sqrt();
        let w = worst.entry(name).or_insert((0.0, 0.0, ""));
        w.0 = w.0.max(off);
        if !(scaled <= w.1) {
            (w.1, w.2) = (scaled, line);
        }
        n += 1;
    }
    println!("{worst:#?}");
    assert!(n > 2500);
    for (name, (_, scaled, line)) in worst {
        assert!(scaled < 1e-15, "{name}: {scaled:e} at {line}");
    }
}

#[test]
fn integrals_of_the_densities() {
    let near = |got: f64, want: f64, what: &str| assert!((got - want).abs() <= 1e-9 * want, "{what}: {got:e} {want:e}");
    for a in [0.05, 0.3, 0.5, 1.0, 2.5, 9.9, 10.1, 40.0, 700.0] {
        for x in [0.01, 0.4, 0.99, 1.01, 3.0, 9.0, 11.0, 50.0, 650.0, 800.0] {
            let ((p, q), (cp, cq)) = (gamma_pq(a, x), tails_check::gamma(a, x));
            if cp > 1e-290 && cq > 1e-290 {
                near(p, cp, &format!("P({a}, {x})"));
                near(q, cq, &format!("Q({a}, {x})"));
            }
        }
        for b in [0.07, 0.5, 1.0, 3.0, 9.9, 25.0, 3000.0] {
            for r in [1e-4, 0.01, 0.2, 0.9, 1.1, 8.0, 12.0, 300.0] {
                let ((p, q), (cp, cq)) = (beta_pq(a, b, r / (1.0 + r), 1.0 / (1.0 + r)), tails_check::odds(a, b, r));
                if cp > 1e-290 && cq > 1e-290 {
                    near(p, cp, &format!("I({a}, {b}, odds {r})"));
                    near(q, cq, &format!("1 - I({a}, {b}, odds {r})"));
                }
            }
        }
    }
}

/// A quantile put back into its tail gives the probability, to the change that one rounding of x makes.
#[test]
fn quantiles_go_back() {
    let ps = [1e-290, 1e-100, 1e-20, 1e-5, 0.01, 0.025, 0.3, 0.4999, 0.5, 0.5001, 0.7, 0.95, 0.975, 0.9999, 1.0 - 1e-12];
    let dfs = [0.02, 0.5, 1.0, 2.0, 3.7, 10.0, 19.9, 20.1, 100.0, 12345.6, 1e7, 3e10];
    let back = |x: f64, tail: &dyn Fn(f64) -> f64, p: f64, what: &str| {
        if x == 0.0 || x.is_infinite() || x.abs() < 1e-290 || x.abs() > 1e290 {
            return; // beyond the floats
        }
        let around = (tail(x * (1.0 + 4e-15)) - tail(x * (1.0 - 4e-15))).abs();
        assert!((tail(x) - p).abs() <= around + 4e-13 * p, "{what} at {p}: x = {x}, back {:e}", tail(x));
    };
    for p in ps {
        for d in dfs {
            back(chi2_ppf(p, d), &|x| chi2_cdf(x, d), p, &format!("chi2_ppf {d}"));
            back(chi2_isf(p, d), &|x| chi2_sf(x, d), p, &format!("chi2_isf {d}"));
            back(gamma_ppf(p, d), &|x| gamma_pq(d, x).0, p, &format!("gamma_ppf {d}"));
            back(gamma_isf(p, d), &|x| gamma_pq(d, x).1, p, &format!("gamma_isf {d}"));
            back(t_two_sided_isf(p, d), &|x| t_two_sided(x, d), p, &format!("t_two_sided_isf {d}"));
            back(t_ppf(p, d), &|x| t_cdf(x, d), p, &format!("t_ppf {d}"));
            back(t_isf(p, d), &|x| t_sf(x, d), p, &format!("t_isf {d}"));
            for e in [0.3, 1.0, 5.0, 20.5, 400.0, f64::INFINITY] {
                back(f_ppf(p, d, e), &|x| f_cdf(x, d, e), p, &format!("f_ppf {d} {e}"));
                back(f_isf(p, d, e), &|x| f_sf(x, d, e), p, &format!("f_isf {d} {e}"));
                if e < 1e3 {
                    back(beta_ppf(p, d, e), &|x| if x < 1.0 { beta_pq(d, e, x, 1.0 - x).0 } else { p }, p, &format!("beta_ppf {d} {e}"));
                }
            }
        }
        back(norm_ppf(p), &norm_cdf, p, "norm_ppf");
        back(norm_isf(p), &norm_sf, p, "norm_isf");
    }
    // table.py
    for (got, want) in [
        (norm_ppf(0.975), 1.9599639845400539),
        (norm_isf(1e-10), 6.3613409024040562),
        (chi2_isf(0.05, 1.0), 3.8414588206941259),
        (t_ppf(0.975, 10.0), 2.2281388519862742),
        (f_isf(0.05, 5.0, 10.0), 3.3258345304130119),
    ] {
        assert!((got - want).abs() <= 1e-14 * want, "{got} {want}");
    }
    assert_eq!(norm_ppf(0.5), 0.0);
    assert_eq!(t_ppf(0.5, 3.0), 0.0);
}

#[test]
fn edges() {
    let inf = f64::INFINITY;
    assert_eq!((chi2_sf(0.0, 3.0), chi2_sf(-1.0, 3.0), chi2_sf(inf, 3.0), chi2_cdf(inf, 3.0)), (1.0, 1.0, 0.0, 1.0));
    assert_eq!((norm_sf(inf), norm_sf(-inf), norm_sf(0.0), norm_sf(1e200), norm_cdf(1e200)), (0.0, 1.0, 0.5, 0.0, 1.0));
    assert_eq!((t_two_sided(0.0, 4.0), t_two_sided(inf, 4.0), t_sf(-inf, 4.0), t_two_sided(-inf, inf)), (1.0, 0.0, 1.0, 0.0));
    assert_eq!((f_sf(0.0, 2.0, 3.0), f_sf(inf, 2.0, 3.0), f_cdf(inf, 2.0, 3.0), f_sf(-1.0, 2.0, 3.0)), (1.0, 0.0, 1.0, 1.0));
    assert_eq!((chi2_ppf(0.0, 2.0), chi2_ppf(1.0, 2.0), chi2_isf(0.0, 2.0), chi2_isf(1.0, 2.0)), (0.0, inf, inf, 0.0));
    assert_eq!((norm_ppf(0.0), norm_ppf(1.0), t_isf(1.0, 2.0), beta_ppf(1.0, 2.0, 3.0)), (-inf, inf, -inf, 1.0));
    for bad in [
        chi2_sf(f64::NAN, 2.0), chi2_sf(1.0, 0.0), chi2_sf(1.0, f64::NAN), chi2_sf(1.0, -2.0), t_sf(f64::NAN, 2.0), t_two_sided(1.0, 0.0),
        t_two_sided(f64::NAN, inf), f_sf(f64::NAN, 1.0, 2.0), f_sf(1.0, 0.0, 2.0), f_sf(1.0, 2.0, -1.0), norm_sf(f64::NAN), norm_ppf(1.1), norm_ppf(-0.1),
        norm_ppf(f64::NAN), chi2_ppf(0.5, 0.0), t_ppf(0.5, 0.0), t_ppf(0.5, f64::NAN), f_ppf(0.5, 0.0, 1.0), beta_pq(1.0, 1.0, 0.5, 0.6).0, ln_gamma(0.0), ln_gamma(-1.5),
    ] {
        assert!(bad.is_nan(), "{bad}");
    }
    // the first term far out, where t^2 overflows: t = 1e200, df = 1 has the tail 2/(pi t)
    let far = t_two_sided(1e200, 1.0) * 1e200 * std::f64::consts::FRAC_PI_2;
    assert!((far - 1.0).abs() < 1e-14, "{far}");
    // both sides of each change of formula agree
    for (a, b) in [
        (t_two_sided(0.9999999999e20, 1.0) * 0.9999999999, t_two_sided(1.0000000001e20, 1.0) * 1.0000000001),
        (gamma_pq(0.999e10, 0.999e10 + 3e5).1, tails_far(0.999e10, 3e5)),
        (gamma_pq(1.001e10, 1.001e10 - 3e5).0, tails_far(1.001e10, -3e5)),
    ] {
        assert!((a / b - 1.0).abs() < 1e-9, "{a:e} {b:e}");
    }
}

/// The smaller tail at a + d.
fn tails_far(a: f64, d: f64) -> f64 {
    tails_check::gamma(a, a + d).0.min(tails_check::gamma(a, a + d).1)
}
