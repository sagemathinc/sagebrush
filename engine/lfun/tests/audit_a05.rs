//! Codex audit A05: the incomplete Gamma function at a = -m + eps with m! past
//! the doubles, and complex reciprocal and division across the whole range.
use sagebrush_lfun::{gamma_inc, Scaled, C64};

fn close(got: C64, re: f64, im: f64, tol: f64) -> bool {
    let d = (got.re - re).hypot(got.im - im);
    d <= tol * re.hypot(im).max(f64::MIN_POSITIVE)
}

#[test]
fn a05_f1_gamma_inc_near_poles_past_170() {
    // Gamma(a, 1) at negative a, mpmath and Sage 10.10 (PARI incgam) at 60+ digits; -170 is the
    // control (m! still a double), -171 onward overflowed m! and gave NaN
    let cases: [(f64, f64, f64, f64); 6] = [
        (-170.0, 0.0, 0.0021512677633681862079, 0.0),
        (-171.0, 0.0, 0.0021387612480004335403, 0.0),
        (-172.0, 0.0, 0.0021263993018804760933, 0.0),
        (-200.0, 0.0, 0.0018302004508904433815, 0.0),
        (-1000.0, 0.0, 0.00036751156209851746081, 0.0),
        (-200.125, 0.1, 0.0018290625784807580575, 0.00000090937052981173348306),
    ];
    for (ar, ai, re, im) in cases {
        let g = gamma_inc(C64::new(ar, ai), C64::real(1.0)).unwrap().value();
        assert!(g.is_finite() && close(g, re, im, 1e-12), "Gamma({} + {}i, 1) = {:?}, expected {} + {}i", ar, ai, g, re, im);
    }
}

#[test]
fn a05_gamma_inc_near_poles_past_170_across_z() {
    // Gamma(a, z) at and near the poles a = -171, -172, -200, -1000 (eps 0, 0.1, -0.125 + 0.1 i, within
    // Re a >= -1000), for
    // z = 2^-6, 1, 8 and 30 wherever the value is a normal double: mpmath at 60 digits (Sage 10.10/PARI
    // incgam agrees at the two rows from Codex's #2367 review).  z^a past the doubles
    // (Gamma(-171, 2^-6) = 4.1e306 was NaN) and the alternating sum's cancellation at z = 30
    // (Gamma(-171, 30) was -8.7e-260 for +1.2e-268), relative error below 1e-12.
    let cases: [(f64, f64, f64, f64, f64); 29] = [
        (-171.0, 0.0, 0.015625, 4.13955516638888e+306, 0.0),
        (-171.0, 0.0, 1.0, 0.0021387612480004334, 0.0),
        (-171.0, 0.0, 8.0, 6.987058239787275e-161, 0.0),
        (-171.0, 0.0, 30.0, 1.2020192845835114e-268, 0.0),
        (-170.9, 0.0, 0.015625, 2.7326858087105252e+306, 0.0),
        (-170.9, 0.0, 1.0, 0.002140005352296884, 0.0),
        (-170.9, 0.0, 8.0, 8.606883613533005e-161, 0.0),
        (-170.9, 0.0, 30.0, 1.689815771353305e-268, 0.0),
        (-171.125, 0.1, 0.015625, 6.36541736850295e+306, -2.806842093821197e+306),
        (-171.125, 0.1, 1.0, 0.002137207429023523, 1.2415755484278723e-06),
        (-171.125, 0.1, 8.0, 5.267393363712021e-161, 1.1144594905063142e-161),
        (-171.125, 0.1, 30.0, 7.401258291669055e-269, 2.62323045950128e-269),
        (-172.0, 0.0, 1.0, 0.002126399301880476, 0.0),
        (-172.0, 0.0, 8.0, 8.685325761788396e-162, 0.0),
        (-172.0, 0.0, 30.0, 3.986924995502273e-270, 0.0),
        (-171.9, 0.0, 1.0, 0.002127629062356867, 0.0),
        (-171.9, 0.0, 8.0, 1.0698831127809648e-161, 0.0),
        (-171.9, 0.0, 30.0, 5.604861998062319e-270, 0.0),
        (-172.125, 0.1, 1.0, 0.002124863390064705, 1.2272753142079456e-06),
        (-172.125, 0.1, 8.0, 6.547710472710019e-162, 1.3853240230563864e-162),
        (-172.125, 0.1, 30.0, 2.4549005239862e-270, 8.700844492189113e-271),
        (-200.0, 0.0, 1.0, 0.0018302004508904434, 0.0),
        (-200.0, 0.0, 8.0, 3.885999633266793e-187, 0.0),
        (-199.9, 0.0, 1.0, 0.0018311114061476106, 0.0),
        (-199.9, 0.0, 8.0, 4.786527097085247e-187, 0.0),
        (-200.125, 0.1, 1.0, 0.001829062578480758, 9.093705298117334e-07),
        (-200.125, 0.1, 8.0, 2.929904737552106e-187, 6.196627675484972e-188),
        (-1000.0, 0.0, 1.0, 0.00036751156209851747, 0.0),
        (-999.9, 0.0, 1.0, 0.0003675482801350182, 0.0),
    ];
    let mut bad = vec![];
    for (ar, ai, z, re, im) in cases {
        let g = gamma_inc(C64::new(ar, ai), C64::real(z)).unwrap().value();
        if !(g.is_finite() && close(g, re, im, 1e-12)) {
            bad.push(format!("Gamma({} + {}i, {}) = {:?}, expected {:e} + {:e}i", ar, ai, z, g, re, im));
        }
    }
    assert!(bad.is_empty(), "{} of 29 off: {:?}", bad.len(), bad);
}

#[test]
fn a05_division_near_ties_decided_exactly() {
    // parts within about 1e-44 (relative) of a midpoint between two doubles, which double-double
    // precision can't decide (one ulp off before): (a, b, c, d, re, im) as bits, the parts the
    // exact rational quotient correctly rounded (Python fractions); from the numeric review's grid
    let rows: [[u64; 6]; 7] = [
        [0xc008000000000000, 0x20c0000000000000, 0xdf40000000000000, 0xca90f13a705b307b, 0x20b8000000000000, 0x8c0969d7a888c8b9],
        [0x17a23c5f8fcfb2c0, 0x4008000000000000, 0x3fd3333333333333, 0xdf20000000000000, 0xa0d8000000000000, 0x018ccccccccccccd],
        [0x0020000000000000, 0xa53994c9fc39ce20, 0xe570000000000000, 0x99457dddbaa51348, 0x8000000000000000, 0x0000665327f0e739],
        [0x61572cff05a93e2e, 0x96687e92154ef7ac, 0x8000000000000003, 0x3ff0000000000000, 0x9e5161bf443eeea3, 0xe1572cff05a93e2e],
        [0x0000000000000001, 0x2159df2a8949e57e, 0x1a70000000000000, 0x0000000000000003, 0x2953675fe6f76c1f, 0x46d9df2a8949e57e],
        [0x4008000000000000, 0x8000000000000000, 0xa0a0000000000000, 0x1d35f7e64cf775b2, 0xdf58000000000000, 0xdbf079ecb9b99845],
        [0xec29788f6ad570b2, 0x4008000000000000, 0x20a0000000000000, 0x0000000000000003, 0xfff0000000000000, 0x67c31a6b90201486],
    ];
    for r in rows {
        let v: Vec<f64> = r.iter().map(|&b| f64::from_bits(b)).collect();
        let q = C64::new(v[0], v[1]) / C64::new(v[2], v[3]);
        assert!(q.re.to_bits() == v[4].to_bits() || (q.re == 0.0 && v[4] == 0.0), "({:e} + {:e} i) / ({:e} + {:e} i): re {:e}, want {:e}", v[0], v[1], v[2], v[3], q.re, v[4]);
        assert!(q.im.to_bits() == v[5].to_bits() || (q.im == 0.0 && v[5] == 0.0), "({:e} + {:e} i) / ({:e} + {:e} i): im {:e}, want {:e}", v[0], v[1], v[2], v[3], q.im, v[5]);
    }
}

#[test]
fn a05_scaled_value_past_the_exponential() {
    // m e^ln when e^ln alone leaves the doubles but the product doesn't: e^720 overflows, and
    // 3.06e-7 e^(720 + i/2) = 1.32e306 + 7.22e305 i (mpmath, the same m); 0 * inf gave NaN
    let m = (-15.0f64).exp();
    let v = Scaled { ln: C64::new(720.0, 0.5), m: C64::real(m) }.value();
    assert!(close(v, 1.3209845151149012e306, 7.216571296523629e305, 1e-13), "{:?}", v);
}

#[test]
fn a05_gamma_inc_near_minus_170_up_to_z_170() {
    // Gamma(a, z) near a = -170 for z = 120 to 170 (z up to |a|, still the near-pole path): at
    // z = 164 and 170 the bracket is subnormal, and 1 / |bracket| overflowed, giving Ok(NaN)
    // (Codex's 2c7807a5 review: Gamma(-170, 170), ln -1048.9161494178293 by Sage 10.10/PARI).
    // ln of the value against mpmath at 200 digits (at 60 its integer-a values here are wrong):
    // (a, z, ln Gamma(a, z))
    let cases: [(f64, f64, f64, f64, f64); 12] = [
        (-170.0, 0.0, 120.0, -939.5449038887009, 0.0),
        (-170.0, 0.0, 150.0, -1007.577785041907, 0.0),
        (-170.0, 0.0, 164.0, -1036.7899028293918, 0.0),
        (-170.0, 0.0, 170.0, -1048.9161494178293, 0.0),
        (-169.9, 0.0, 120.0, -939.0658108099848, 0.0),
        (-169.9, 0.0, 150.0, -1007.0764098771956, 0.0),
        (-169.9, 0.0, 164.0, -1036.2796176187649, 0.0),
        (-169.9, 0.0, 170.0, -1048.4022762761033, 0.0),
        (-170.125, 0.1, 120.0, -940.1437701302145, 0.4790928724391983),
        (-170.125, 0.1, 150.0, -1008.2045039100379, 0.5013749953329152),
        (-170.125, 0.1, 164.0, -1037.4277592621238, 0.5102850551538811),
        (-170.125, 0.1, 170.0, -1049.5584907672535, 0.51387299169163),
    ];
    for (ar, ai, z, lr, li) in cases {
        let s = gamma_inc(C64::new(ar, ai), C64::real(z)).unwrap();
        let l = s.ln + s.m.ln();
        let dim = (l.im - li + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI) - std::f64::consts::PI;
        assert!(l.re.is_finite() && (l.re - lr).abs() <= 1e-12 * lr.abs() && dim.abs() <= 1e-9, "Gamma({} + {}i, {}): ln {:?}, expected {} + {}i", ar, ai, z, l, lr, li);
    }
}

#[test]
fn a05_gamma_inc_near_large_poles_at_large_z() {
    // a near -500 and -1000 with z up to |a|: the near-pole sum, cut at 400 terms, was no value
    // for z past about 150 (Gamma(-500.2, 350.14) came out e^-2593 for e^-3287) and overflowed
    // to NaN past z of about 700 (a NaN loss never took the continued fraction); z = 10 at
    // -1000 is the control, its sum cut short harmlessly.  ln of the value against mpmath at
    // 600 digits (at 200, its integer-a values here are off): (a, z, ln Gamma(a, z))
    let cases: [(f64, f64, f64, f64, f64); 8] = [
        (-500.2, 0.0, 350.14, -3287.2243243550115, 0.0),
        (-500.0, 0.0, 150.0, -2661.794974671334, 0.0),
        (-500.125, 0.1, 500.1250099975005, -3615.239415854699, 0.6215856838715652),
        (-1000.0, 0.0, 500.0, -6721.921541056134, 0.0),
        (-1000.0, 0.0, 950.0, -7814.037819053825, 0.0),
        (-999.9, 0.0, 299.96999999999997, -6010.252298537636, 0.0),
        (-999.9, 0.0, 999.9, -7914.465560902668, 0.0),
        (-1000.0, 0.0, 10.0, -2319.502808416316, 0.0),
    ];
    for (ar, ai, z, lr, li) in cases {
        let s = gamma_inc(C64::new(ar, ai), C64::real(z)).unwrap();
        let l = s.ln + s.m.ln();
        let dim = (l.im - li + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI) - std::f64::consts::PI;
        assert!(l.re.is_finite() && (l.re - lr).abs() <= 1e-12 * lr.abs() && dim.abs() <= 1e-9, "Gamma({} + {}i, {}): ln {:?}, expected {} + {}i", ar, ai, z, l, lr, li);
    }
}

#[test]
fn a05_gamma_inc_near_minus_170_below_the_doubles() {
    // Gamma(a, 100) for a near -170 is about 1e-386: the bracket and z^a times the sum, each about
    // 1e-307, cancel; the near-pole path gave 7.4e-308 (the term's own size was left out of its
    // scale, so the cancellation went unseen).  Checked as ln of the value (ln + ln m of the
    // Scaled), against mpmath at 60 digits: (a, ln Gamma(a, 100))
    let cases: [(f64, f64, f64, f64); 5] = [
        (-170.0, 0.0, -888.4787256833905, 0.0),
        (-169.9, 0.0, -888.0178392411435, 0.0),
        (-169.999, 0.0, -888.4741168196416, 0.0),
        (-169.999999, 0.0, -888.4787210745268, 0.0),
        (-170.125, 0.1, -889.0548336128534, 0.46088620420462784),
    ];
    for (ar, ai, lr, li) in cases {
        let s = gamma_inc(C64::new(ar, ai), C64::real(100.0)).unwrap();
        let l = s.ln + s.m.ln();
        let dim = (l.im - li + std::f64::consts::PI).rem_euclid(2.0 * std::f64::consts::PI) - std::f64::consts::PI;
        assert!((l.re - lr).abs() <= 1e-12 * lr.abs() && dim.abs() <= 1e-9, "Gamma({} + {}i, 100): ln {:?}, expected {} + {}i", ar, ai, l, lr, li);
        assert!(s.value().abs() <= 1e-300, "Gamma({} + {}i, 100) = {:?}, below the doubles", ar, ai, s.value());
    }
}

#[test]
fn a05_f2_reciprocal_and_division_keep_representable_results() {
    // 1/(1e308 + 1e308 i) = (1 - i)/2e308, parts about 5e-309 (Smith's denominator overflowed: 0)
    for s in [1.0, -1.0] {
        let z = C64::new(1e308, s * 1e308);
        let r = z.recip();
        let want = 4.99999999999999994510468185279772e-309;
        assert!((r.re - want).abs() <= 1e-15 * want && (r.im + s * want).abs() <= 1e-15 * want, "1/{:?} = {:?}", z, r);
        assert_eq!(z / z, C64::ONE, "{:?} / itself", z);
    }
    // the quotient of a tiny number by itself is 1, though its reciprocal isn't a double (inf + NaN i)
    let t = C64::new(1e-309, 1e-309);
    assert_eq!(t / t, C64::ONE);
    let t = C64::new(5e-324, -5e-324);
    assert_eq!(t / t, C64::ONE);
    // across the range: (a z) / z = a for a few a, each z from 2^-1070 to 2^1020
    for k in [-1070, -900, -520, -100, 0, 100, 520, 900, 1020] {
        // (2^k built in two steps: powi(-1070) is 1 / 2^1070, which overflows first)
        let p2 = if k < -1000 { 2f64.powi(-1000) * 2f64.powi(k + 1000) } else { 2f64.powi(k) };
        let z = C64::new(p2 * 0.75, p2 * -0.5);
        assert!(close(z / z, 1.0, 0.0, 1e-15), "2^{}: {:?}", k, z / z);
        let r = z.recip() * z;
        if r.is_finite() {
            assert!(close(r, 1.0, 0.0, 1e-15), "2^{}: {:?}", k, r);
        }
    }
    // each part on its own: z / 1 and z / i are exact, whatever the parts' sizes, independently,
    // and the smaller part of a lopsided z survives (scaling the dividend by its own larger part
    // flushed it: (1e308 + 1e-308 i) / 1 was 1e308)
    let parts = [0.0, 5e-324, 1e-310, 1e-308, 1e-200, 1e-100, 0.5, 1.0, 3.0, 1e100, 1e200, 1e300, 1e308, f64::MAX];
    for &x in &parts {
        for &y in &parts {
            for (sx, sy) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                let z = C64::new(sx * x, sy * y);
                let q1 = z / C64::ONE;
                assert!(q1.re == z.re && q1.im == z.im, "{:?} / 1 = {:?}", z, q1);
                let qi = z / C64::I;
                assert!(qi.re == z.im && qi.im == -z.re, "{:?} / i = {:?}", z, qi);
                let qm = z / C64::new(-2.0, 0.0);
                assert!(qm.re == z.re / -2.0 && qm.im == z.im / -2.0, "{:?} / -2 = {:?}", z, qm);
            }
        }
    }
    // a lopsided divisor of moderate quotient: (1e308 + 1e-308 i) / (2 + 0 i) keeps its 5e-309
    let q = C64::new(1e308, 1e-308) / C64::new(2.0, 0.0);
    assert_eq!((q.re, q.im), (5e307, 5e-309));
    // a dividend with one part subnormal and the other huge, over non-powers of two: each part as
    // its own real division gives it (z.re / d, correctly rounded), not rounded small, then
    // scaled up ((2^-1074, 2^1020) / 0.1 gave 16 ulps, not 10)
    for d in [0.1, 0.3, 3.0, 7.5, 1e-5, 1e5] {
        for (x, y) in [(f64::from_bits(1), 2f64.powi(1020)), (f64::from_bits(7), 1e300), (1e300, f64::from_bits(3)), (2f64.powi(-1030), 1e308)] {
            let q = C64::new(x, y) / C64::real(d);
            assert!(q.re == x / d && q.im == y / d, "({:e}, {:e}) / {} = {:?}, want ({:e}, {:e})", x, y, d, q, x / d, y / d);
        }
    }
    // each part correctly rounded at both ends of the doubles (Sage 10.10 exact rationals rounded to
    // binary64, Codex's #2367 review): a real part next to the largest double came out infinite, and
    // a subnormal one 0, when the part was rounded at its terms' scale and then scaled
    let q = C64::new(f64::MAX, 15.0 * 2f64.powi(993)) / C64::new(1.0, 5.0 * 2f64.powi(-29));
    assert_eq!((q.re, q.im), (f64::MAX, -4.1855804968213545e299), "{:?}", q);
    let t = f64::from_bits(1);
    let q = C64::new(t, t) / C64::new(2.0, 2f64.powi(-60));
    assert_eq!((q.re, q.im), (t, 0.0), "{:?}", q);
    // controls: moderate inputs keep the bits Smith's formulas gave
    let c = C64::new(3.0, 4.0).recip();
    assert_eq!((c.re, c.im), (0.12, -0.16));
    let c = C64::new(1e-308, 1e-308).recip();
    assert!(close(c, 5.0000000000000004534e307, -5.0000000000000004534e307, 1e-15), "{:?}", c);
    assert_eq!(C64::new(1.0, 2.0) / C64::new(3.0, -4.0), C64::new(1.0, 2.0) * C64::new(3.0, -4.0).recip());
}

/// Whether a division operand is outside the range where Smith's formulas are kept (complex.rs
/// moderate(): a nonzero part outside 2^-500..2^500, or two nonzero parts more than 2^500 apart).
fn wide(re: f64, im: f64) -> bool {
    let out = |v: f64| v != 0.0 && !(v.abs() > 2f64.powi(-500) && v.abs() < 2f64.powi(500));
    // (floor(log2 |v|) from the bits, subnormals included, as complex.rs's ilog2)
    let e = |v: f64| {
        let bits = v.to_bits() & !(1u64 << 63);
        let x = (bits >> 52) as i32;
        if x == 0 { 63 - (bits & ((1u64 << 52) - 1)).leading_zeros() as i32 - 1074 } else { x - 1023 }
    };
    out(re) || out(im) || (re != 0.0 && im != 0.0 && (e(re) - e(im)).abs() > 500)
}

/// A hex double ("0x1.8p+3", "-0x0.0p+0", "inf"), as Python's float.hex writes it.
fn hexf(s: &str) -> f64 {
    let (neg, s) = s.strip_prefix('-').map_or((false, s), |r| (true, r));
    let v = if s == "inf" {
        f64::INFINITY
    } else {
        let s = s.strip_prefix("0x").unwrap();
        let (m, e) = s.split_once('p').unwrap();
        let (ip, fp) = m.split_once('.').unwrap_or((m, ""));
        let mut mant = u64::from_str_radix(ip, 16).unwrap() as f64;
        let mut scale = 1.0 / 16.0;
        for ch in fp.chars() {
            mant += ch.to_digit(16).unwrap() as f64 * scale;
            scale /= 16.0;
        }
        // (mant < 2^53 exactly; then the binary exponent, in two steps past the doubles' range)
        let e: i32 = e.parse().unwrap();
        let half = e / 2;
        mant * 2f64.powi(half) * 2f64.powi(e - half)
    };
    if neg { -v } else { v }
}

#[test]
fn a05_division_against_exact_references() {
    // 3000 quotients with independent exponents for all four parts (zeros, subnormals, both ends,
    // tiny ratios times huge parts), each part against its exact rational quotient correctly
    // rounded (tests/complex_div_reference.json, made with Python's fractions; the note there says
    // how): equal to it when an operand is outside the moderate range (the double-double path), and
    // otherwise within 8 eps (|n1| + |n2|) / (c^2 + d^2), n1 and n2 that part's two products, the
    // componentwise bound Smith's formulas promise (the file's tolerance column adds 4 * 2^-1074,
    // which is taken back off: that floor let a subnormal part come out 0)
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/complex_div_reference.json");
    let d: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let rows = d["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 3000);
    let mut bad = vec![];
    for row in rows {
        let v: Vec<f64> = row.as_array().unwrap().iter().map(|x| hexf(x.as_str().unwrap())).collect();
        let q = C64::new(v[0], v[1]) / C64::new(v[2], v[3]);
        // (outside the moderate range each part is correctly rounded: equal to the reference;
        // inside it, Smith's formulas within the componentwise bound, with no absolute floor)
        let ok = |got: f64, want: f64, tol: f64| {
            if wide(v[0], v[1]) || wide(v[2], v[3]) {
                got == want
            } else {
                got.is_finite() && (got - want).abs() <= tol - 4.0 * f64::from_bits(1)
            }
        };
        if !ok(q.re, v[4], v[6]) || !ok(q.im, v[5], v[7]) {
            bad.push(format!("({:e} + {:e} i) / ({:e} + {:e} i) = {:?}, want ({:e}, {:e})", v[0], v[1], v[2], v[3], q, v[4], v[5]));
        }
    }
    assert!(bad.is_empty(), "{} of 3000 off, first: {:?}", bad.len(), &bad[..bad.len().min(5)]);
}

#[test]
fn a05_huge_part_over_a_divisor_with_a_tiny_part() {
    // a huge dividend part over a divisor whose smaller part is tiny, on both sides of Smith's
    // branch (the round before scaled y before multiplying by r: inf); against exact references
    // (Python fractions on the exact doubles; 1e-320 is the subnormal 9.99988671826831e-321)
    let cases: [(f64, f64, f64, f64, f64, f64); 5] = [
        (0.0, 1e308, 1.0, 1e-308, 0.9999999999999999, 1e308),
        (0.0, 1e308, 1.0, 5e-324, 4.9406564584124655e-16, 1e308),
        (0.0, 1e300, 1.0, 1e-320, 9.99988867182683e-21, 1e300),
        (1e300, 0.0, 1.0, 1e-320, 1e300, -9.99988867182683e-21),
        (0.0, 1e300, 1e-320, 1.0, 1e300, 9.99988867182683e-21),
    ];
    for (a, b, c, d, re, im) in cases {
        let q = C64::new(a, b) / C64::new(c, d);
        assert!(q.is_finite() && (q.re - re).abs() <= 4.0 * f64::EPSILON * re.abs().max(1e-300) && (q.im - im).abs() <= 4.0 * f64::EPSILON * im.abs().max(1e-300),
            "({:e} + {:e} i) / ({:e} + {:e} i) = {:?}, want ({:e}, {:e})", a, b, c, d, q, re, im);
    }
}
