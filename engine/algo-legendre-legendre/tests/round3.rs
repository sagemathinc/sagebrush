//! Arrays next to pi, mirrored angles, NaN.
mod calls;
use calls::*;

#[test]
fn harmonic_arrays_near_pi() {
    // true values by two references each; the entry (n, m), number i
    for (n, m, t, i, want) in [
        (3884usize, 0, 3.1409735711979656, 0, 1.0617929075104482e-11),
        (9301, 0, 3.14133411189689, 0, 2.8350420782742681e-11),
        (39065, 0, 3.1415310947832342, 0, 4.4123134448948334e-11),
        (96259, 0, 3.1415676708550224, 0, -8.6175101884220475e-10),
        (100000, 0, 3.1415374530846933, 0, -9.114616442609805e-10),
    ] {
        let v: [f64; 3] = *sph_legendre_p_all(n as i64, m, t).unwrap().get(n, m).unwrap();
        assert_eq!(v[i], want, "{n} {m} {t}");
        assert_eq!(sph_legendre_p(n as i64, m, t).unwrap()[i], want);
        let y = sph_harm_y_all(n as i64, m, t, 0.0).unwrap().get(n, m).unwrap().y;
        assert_eq!(y, (want, 0.0), "{n} {m} {t}");
    }
}

#[test]
fn harmonics_mirrored() {
    // N(pi - u) = (-1)^(n-m) N(u), the first derivative with the other sign; the same next to other multiples of pi. The turns are
    // doubles, so only to about 10^-13.
    for (n, m) in [(4i64, 0i64), (5, 0), (5, 1), (6, 1), (7, 2), (7, -3), (8, 4)] {
        for (turn, down) in [(std::f64::consts::PI, true), (-std::f64::consts::PI, true), (2.0 * std::f64::consts::PI, false), (3.0 * std::f64::consts::PI, true)] {
            for u in [0.01, 0.4, 1.2] {
                let (a, b) = (sph_legendre_p(n, m, u).unwrap(), sph_legendre_p(n, m, if down { turn - u } else { turn + u }).unwrap());
                let s = if down && (n - m) % 2 != 0 { -1.0 } else { 1.0 };
                let size = a.iter().fold(0f64, |s, v| s.max(v.abs()));
                for (i, s) in [s, if down { -s } else { s }, s].into_iter().enumerate() {
                    assert!((b[i] - s * a[i]).abs() < 1e-13 * size, "{n} {m} {turn} {u} {i}: {} {}", a[i], b[i]);
                }
            }
        }
    }
}

#[test]
fn nan_stays_nan() {
    let (x, a) = (f64::NAN, Branch::Auto);
    let all = |v: [f64; 3]| v.iter().all(|v| v.is_nan());
    for (n, m) in [(0, 0), (3, 2), (1, 5), (1, 0), (2, 7)] {
        for flags in 0..4 {
            let (cut, norm) = (flags & 1 == 1, flags & 2 == 2);
            assert!(all(assoc_legendre_p(n, m, x, cut, norm).unwrap()), "{n} {m}");
            assert!(all(assoc_legendre_p(n, -m, x, cut, norm).unwrap()), "{n} -{m}");
            assert!(assoc_legendre_p_all(n, m, x, cut, norm).unwrap().as_slice().iter().all(|v| all(*v)), "{n} {m}");
        }
        assert!(all(p(a, n, m, x, Norm::None).unwrap()) && all(q(a, n, m, x).unwrap()), "{n} {m}");
        assert!(q_all(a, m, n, x).unwrap().iter().all(|v| all(*v)));
        assert!(lpmv(m as f64, n as f64, x).unwrap().is_nan() && all(sph_legendre_p(n, m, x).unwrap()), "{n} {m}");
        assert!(sph_harm_y(n, m, 1.0, x).unwrap().y.0.is_nan() && sph_harm_y(n, m, x, 1.0).unwrap().y.0.is_nan());
    }
}
