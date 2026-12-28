//! The cases shared by `tests/values.rs` and `examples/dump.rs`: a label and the crate's numbers.
//! `check/reference.py` computes the same labels with mpmath from the definitions into `tests/values.txt`.
use quad_hankel_abel::*;

pub fn cases() -> Result<Vec<(String, Vec<f64>)>, Error> {
    let mut out: Vec<(String, Vec<f64>)> = Vec::new();
    let mut put = |s: &str, v: Vec<f64>| out.push((s.to_string(), v));
    let c: Cancel = &never;
    let opt = Options::default();

    let pts = [(2.3, 1.0), (0.3, 50.0), (3.7, 10.0), (-0.3, 5.0), (0.0, 10.0), (20.5, 40.0), (60.25, 40.0), (0.5, 2.0), (-0.5, 2.0), (120.0, 5.0), (0.0, 1.0), (1.0, 30.0), (45.0, 30.0), (50.0, 32.0), (-0.4999999, 5e-324), (0.0, 1.5e308), (0.5, 1.5e308)];
    put("bessel_j", pts.iter().map(|&(v, x)| bessel_j(v, x)).collect::<Result<_, _>>()?);
    for (s, v) in [("0", 0.0), ("2.5", 2.5), ("100.5", 100.5), ("-0.25", -0.25)] {
        put(&format!("bessel_zeros {s}"), bessel_zeros(v, 6, c)?);
    }

    // here the gap between two zeros is above pi by less than one unit in the last place
    let z = bessel_zeros(1.0, 200_000, c)?;
    put("bessel_zeros 1 high", vec![z[69_999], z[99_999], z[199_999]]);

    // structure of f far out in half waves: rings, a gap, edges, a hard core. NaN: not converged
    let sure = |e: Estimate| if e.converged { e.value } else { f64::NAN };
    let ring = |at: f64, w: f64| move |r: f64| (-(r - at).powi(2) / (2.0 * w * w)).exp();
    let radial = |dim| Transform::Radial { dim, norm: Norm::Angular, inverse: false };
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, opt)?;
    put("ring wide", vec![sure(q.eval(&mut ring(20.0, 1.0), 1.909_091_043_931_665_3, c)?), sure(q.eval(&mut ring(20.0, 1.0), 2.5, c)?)]);
    put("ring narrow", vec![sure(q.eval(&mut ring(5.0, 0.1), 23.6, c)?)]);
    put("ring gap", vec![sure(q.eval(&mut |r| ring(2.0, 0.1)(r) + 0.5 * ring(5.0, 0.1)(r), 15.0, c)?)]);
    put("ring radial", vec![sure(Quadrature::new(radial(3), opt)?.eval(&mut ring(20.0, 1.0), 1.9, c)?), sure(Quadrature::new(radial(1), opt)?.eval(&mut ring(20.0, 1.0), 2.5, c)?)]);
    put("edge two", vec![sure(q.eval(&mut |r| if r < 0.5 { 1.0 } else if r < 1.0 { 0.5 } else { 0.0 }, 150.0, c)?)]);
    put("edge gauss", vec![sure(q.eval(&mut |r| if r < 1.0 { (-r * r).exp() } else { 0.0 }, 100.0, c)?)]);
    put("edge smooth", vec![sure(Quadrature::new(radial(3), opt)?.eval(&mut |r| 1.0 / (1.0 + (2.0 * (r - 6.0)).exp()), 10.0, c)?)]);
    let mut g = |r: f64| if r < 1.0 { 0.0 } else { 1.0 + (1.0 - r).exp() * (2.0 * std::f64::consts::PI * (r - 1.0)).cos() };
    put("hard core", [40.0, 50.0, 60.0].iter().map(|&k| Ok(sure(structure_factor(&mut g, 0.5, 3, k, &opt, c)?))).collect::<Result<_, Error>>()?);
    // g - 1 is rounding noise over most of the first half wave
    put("noisy tail", [0.3, 0.4, 0.05].iter().map(|&k| Ok(sure(structure_factor(&mut |r| 1.0 - (-r * r).exp(), 0.1, 3, k, &opt, c)?))).collect::<Result<_, Error>>()?);
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol: 1e-9, ..opt })?;
    put("ring loose", vec![sure(q.eval(&mut ring(0.788, 0.0765), 44.467, c)?)]);
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, Options { rtol: 1e-5, ..opt })?;
    put("ring looser", vec![sure(q.eval(&mut ring(0.788, 0.0765), 44.467, c)?)]);

    // e^-r under every transform, at k = 0, 0.7, 3
    let mut list = vec![
        ("hankel 0", Transform::Hankel { order: 0.0 }),
        ("hankel 1.5", Transform::Hankel { order: 1.5 }),
        ("sqrt -0.5", Transform::HankelSqrt { order: -0.5 }),
        ("sqrt 1", Transform::HankelSqrt { order: 1.0 }),
        ("spherical 0", Transform::Spherical { l: 0 }),
        ("spherical 2", Transform::Spherical { l: 2 }),
    ];
    let mut names = Vec::new();
    for dim in 1..=3 {
        for (s, norm) in [("angular", Norm::Angular), ("unitary", Norm::Unitary), ("ordinary", Norm::Ordinary)] {
            for inverse in [false, true] {
                names.push((format!("radial {dim} {s} {inverse}"), Transform::Radial { dim, norm, inverse }));
            }
        }
    }
    list.extend(names.iter().map(|(s, t)| (s.as_str(), *t)));
    for (s, t) in &list {
        let mut q = Quadrature::new(*t, opt)?;
        let mut f = |r: f64| (-r).exp();
        let v = [0.0, 0.7, 3.0].iter().map(|&k| Ok(q.eval(&mut f, k, c)?.value)).collect::<Result<Vec<_>, Error>>()?;
        put(&format!("eval {s}"), v);
        // Ogata's formula needs an integer power r^p (SPEC.md section 3)
        if s.starts_with("hankel") || s.starts_with("radial 2") {
            put(&format!("ogata {s}"), vec![q.eval_ogata(&mut f, 0.7, c)?.value, q.eval_ogata(&mut f, 3.0, c)?.value]);
        }
        put(&format!("finite {s}"), vec![q.eval_finite(&mut f, 0.0, 2.0, c)?.value, q.eval_finite(&mut f, 3.0, 2.0, c)?.value]);
    }
    // orders whose first zero is beyond the first nodes of the coarse levels
    put("ogata high order", [(68.0, 0.5), (70.0, 1.0), (300.0, 4.0), (1000.0, 2.0)].iter().map(|&(order, k)| Ok(sure(Quadrature::new(Transform::Hankel { order }, opt)?.eval_ogata(&mut |r| 1.0 / r, k, c)?))).collect::<Result<_, Error>>()?);
    // convergent, just above the turning point r = v; the second f rises first
    let at = |order, f: &mut dyn FnMut(f64) -> f64| Ok(sure(Quadrature::new(Transform::Hankel { order }, opt)?.eval(f, 1.0, c)?));
    put("high order power", [20.0, 300.0, 1000.0].iter().map(|&v| at(v, &mut |r| r.powf(-0.6))).collect::<Result<_, Error>>()?);
    put("high order rising", [50.0, 300.0].iter().map(|&v| at(v, &mut |r| r * r * (-r / 50.0).exp())).collect::<Result<_, Error>>()?);
    put("plain", vec![plain_integral(&mut |r| (-r).exp() * r.sqrt(), f64::INFINITY, &opt, c)?.value, plain_integral(&mut |r| r.cos(), 2.0, &opt, c)?.value]);
    put("abel_fn", vec![abel_transform_fn(&mut |r| (-r).exp(), 0.75, f64::INFINITY, &opt, c)?.value, abel_transform_fn(&mut |r| (-r).exp(), 0.75, 2.0, &opt, c)?.value]);
    // f ends at R: for these y the largest radius used to be rounded above R
    let half = |top: f64, y: f64| abel_transform_fn(&mut |r| (top * top - r * r).sqrt(), y, top, &opt, c);
    put("abel_fn edge", vec![half(1.0, 0.08)?.value, half(2.5, 0.15)?.value]);
    // a core below the nodes of the coarse levels
    let mut q = Quadrature::new(Transform::Hankel { order: 0.0 }, opt)?;
    put("ogata core", [(1.0, 5.0), (0.0, 2.0)].iter().map(|&(w, k)| Ok(sure(q.eval_ogata(&mut |r| w / r + (-r * r / 2.0).exp(), k, c)?))).collect::<Result<_, Error>>()?);
    put("structure", vec![structure_factor(&mut |r| 1.0 - (-r).exp(), 0.05, 3, 1.5, &opt, c)?.value, structure_factor(&mut |r| 1.0 - (-r).exp(), 0.3, 2, 1.5, &opt, c)?.value]);
    put("pair", vec![pair_correlation(&mut |k| 1.0 - (-k).exp(), 0.05, 3, 1.5, &opt, c)?.value]);

    let q = Qdht::new(1.5, 4, 2.0, c)?;
    let f = [1.0, -0.5, 0.25, 2.0];
    put("qdht r", q.r().to_vec());
    put("qdht k", q.k().to_vec());
    put("qdht k_max", vec![q.k_max()]);
    put("qdht matrix", q.matrix().to_vec());
    put("qdht forward", q.forward(&f, c)?);
    put("qdht inverse", q.inverse(&f, c)?);
    let d = q.defect(c)?;
    put("qdht defect", vec![d.max, d.frobenius]);
    // order 0, two nodes: here the largest entry of T T - I is negative
    let d = Qdht::new(0.0, 2, 1.0, c)?.defect(c)?;
    put("qdht defect 0 2", vec![d.max, d.frobenius]);
    put("qdht eval_at", vec![q.eval_at(&f, 0.3, c)?, q.eval_at(&f, 1.9, c)?]);
    put("qdht sample", q.sample(&[0.7, 0.8, 1.0, 1.2, 1.3, 1.5], &[1.0, 0.0, 2.0, -1.0, 0.5, 3.0])?);

    for (n, mu, off, q) in [(5usize, 0.0, 0.0, 0.0), (6, 0.0, 0.3, 0.0), (6, 1.25, -0.2, 0.4), (7, -1.75, 0.1, 0.2)] {
        let p = Fftlog::new(n, 0.4, mu, off, q, c)?;
        let a: Vec<f64> = (0..n).map(|j| [1.0, 2.0, -0.5, 3.0, 0.25, 1.5, -1.0][j]).collect();
        put(&format!("fftlog {n} {mu} {off} {q} f"), p.forward(&a, c)?);
        put(&format!("fftlog {n} {mu} {off} {q} i"), p.inverse(&a, c)?);
    }
    // `converged` where the kernel underflows: 0 where that matters (the review of round 7), 1 where it does not
    let mut flags = Vec::new();
    for (t, k, rtol) in [
        (Transform::Hankel { order: 3.5 }, 5.275698277092563e-94, 1e-13),
        (Transform::Spherical { l: 2 }, 2.8605396061291164e-131, 1e-13),
        (Transform::Hankel { order: 300.0 }, 0.06184194656131465, 1e-3),
        (Transform::Hankel { order: 300.0 }, 1.0, 1e-13),
        (Transform::Hankel { order: 30.0 }, 0.01, 1e-13),
    ] {
        let e = Quadrature::new(t, Options { rtol, ..Options::default() })?.eval(&mut |r| 1e200 * (-r).exp(), k, c)?;
        flags.push(f64::from(u8::from(e.converged)));
    }
    put("underflow flags", flags);
    put("low_ringing", vec![low_ringing_offset(0.1, 0.0, 0.0, 0.0)?, low_ringing_offset(0.3, 1.5, 0.7, -0.25)?]);
    let grid: Vec<f64> = (0..9).map(|j| 0.2 * (0.35 * f64::from(j)).exp()).collect();
    let (r0, dln) = log_grid(&grid)?;
    put("log_grid", vec![r0, dln]);
    let a = [0.5, 0.7, 1.0, 1.2, 1.3, 1.0, 0.6, 0.2, 0.05];
    for (s, t, o) in [
        ("radial3", Transform::Radial { dim: 3, norm: Norm::Ordinary, inverse: false }, LogOptions { bias: 0.1, offset: 0.2, low_ringing: false, pad: 0, alias_tol: 1e-6 }),
        ("spherical1", Transform::Spherical { l: 1 }, LogOptions { bias: 0.0, offset: 0.0, low_ringing: true, pad: 3, alias_tol: 0.9 }),
    ] {
        for inverse in [false, true] {
            let x = if inverse { log_inverse(t, r0, dln, &a, &o, c)? } else { log_transform(t, r0, dln, &a, &o, c)? };
            put(&format!("log {s} {inverse} grid"), x.grid);
            put(&format!("log {s} {inverse} values"), x.values);
            put(&format!("log {s} {inverse} rest"), vec![x.offset, x.in_ends, x.out_ends, f64::from(u8::from(x.aliasing))]);
        }
    }

    let (r, f, y) = ([0.5, 0.75, 1.5, 2.0], [2.0, 1.0, 1.5, 0.5], [0.0, 0.25, 0.6, 0.75, 1.9, 2.0, 3.0]);
    put("abel constant", abel_forward(&r, &f, &y, Inner::Constant, c)?);
    put("abel zero", abel_forward(&r, &f, &y, Inner::Zero, c)?);
    // in units of 1e-160 the squares of the radii underflow
    let small = |v: &[f64]| v.iter().map(|x| x * 1e-160).collect::<Vec<f64>>();
    put("abel tiny", abel_forward(&small(&r), &f, &small(&y), Inner::Constant, c)?.iter().map(|v| v * 1e160).collect());
    // y so small that its reciprocal overflows
    put("abel tiny y", abel_forward(&[0.0, 1.0, 2.0], &[1.0, 0.25, 0.5], &[1e-307, 1e-308, 5e-324], Inner::Zero, c)?);
    // cells of 1e-6 and 1e-10 of their radius
    let thin = |t: f64| [1.0, 1.0 + t, 1.0 + 3.0 * t, 1.0 + 4.0 * t];
    for (s, t) in [("1e-6", 1e-6), ("1e-10", 1e-10)] {
        let r = thin(t);
        put(&format!("abel thin {s}"), abel_forward(&r, &[0.0, 1.0, 3.0, -1.0], &[0.0, 0.5, 1.0, 1.0 + 1.5 * t, r[2]], Inner::Zero, c)?);
    }
    for (s, m) in [
        ("onion", AbelMethod::OnionPeeling),
        ("three", AbelMethod::ThreePoint),
        ("basex", AbelMethod::Basex { sigma: 0.75, count: 4, q2: 0.1, correct: false }),
        ("basex corrected", AbelMethod::Basex { sigma: 0.75, count: 4, q2: 0.1, correct: true }),
        ("basex edge", AbelMethod::Basex { sigma: 1.0, count: 7, q2: 0.0025, correct: true }),
    ] {
        let d = AbelInverse::new(m, 6, 0.5, c)?;
        put(&format!("inverse {s} matrix"), d.matrix().to_vec());
        put(&format!("inverse {s} noise"), d.noise().to_vec());
        put(&format!("inverse {s} apply"), d.apply(&[3.0, 2.5, 2.0, 1.0, 0.5, 0.25], c)?);
    }

    let s = [0.0, 0.1, 0.5, 2.0, 3.0, 2.2, 0.4, 0.2, 0.0];
    let e = find_center_1d(&s, c)?;
    put("center 1d", vec![e.position, e.asymmetry]);
    // fringes: the hill next to the right one is lower by less than 1 %
    let fringes = |c: f64, k: f64, b: f64| (0..200).map(|i| f64::from(i) - c).map(|x| (-x * x / 512.0).exp() * ((k * x).cos() + b)).collect::<Vec<f64>>();
    let at = [(100.2, 2.0, 0.0), (99.8, 2.0, 0.0), (100.2, 2.4, 1.0), (100.3, 2.4, 1.0)];
    put("center fringes", at.iter().map(|&(x, k, b)| Ok(find_center_1d(&fringes(x, k, b), c)?.position)).collect::<Result<_, Error>>()?);
    let image = [0.0, 0.1, 0.0, 0.0, 0.2, 1.0, 0.8, 0.1, 0.3, 2.0, 1.5, 0.0, 0.0, 0.9, 0.5, 0.1, 0.0, 0.1, 0.1, 0.0];
    let (a, b) = find_center_2d(&image, 5, 4, c)?;
    put("center 2d", vec![a.position, a.asymmetry, b.position, b.asymmetry]);
    Ok(out)
}
