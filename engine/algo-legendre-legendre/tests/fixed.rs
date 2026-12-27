//! Fixed values for every public function, with every option, and for every output field. tests/fixed.txt was computed apart
//! from this crate, with 60 digits (tools/make_fixed.py, mpmath): the results must be the doubles nearest to those numbers.
mod calls;
use calls::*;

fn branch(s: &str) -> Branch {
    match s {
        "Inside" => Branch::Inside,
        "Outside" => Branch::Outside,
        "Auto" => Branch::Auto,
        _ => panic!("{s}"),
    }
}
fn norm(s: &str) -> Norm {
    match s {
        "None" => Norm::None,
        "Full" => Norm::Full,
        "Spherical" => Norm::Spherical,
        "Schmidt" => Norm::Schmidt,
        "FullNoPhase" => Norm::FullNoPhase,
        "Geodetic" => Norm::Geodetic,
        _ => panic!("{s}"),
    }
}
/// The twelve numbers, by the names of the fields.
fn flat(h: &Harmonic) -> [f64; 12] {
    let ([t, p], [tt, tp, pp]) = (h.grad, h.hess);
    [h.y.0, h.y.1, t.0, t.1, p.0, p.1, tt.0, tt.1, tp.0, tp.1, pp.0, pp.1]
}
/// All entries by `as_slice`, after comparing them with `get`, `n` and `m`: degree first, then the orders 0, 1, .., m, -m, .., -1.
fn entries<T: Clone + PartialEq + std::fmt::Debug>(t: &Table<T>, n: i64, m: i64) -> Vec<T> {
    assert_eq!((t.n as i64, t.m as i64), (n, m));
    let by_get: Vec<T> = (0..=t.n).flat_map(|j| (0..=m).chain(-m..0).map(move |k| t.get(j, k).unwrap().clone())).collect();
    assert_eq!(by_get, t.as_slice());
    by_get
}

fn call(t: &[&str]) -> Result<Vec<f64>, Error> {
    let i = |k: usize| t[k].parse::<i64>().unwrap();
    let f = |k: usize| t[k].parse::<f64>().unwrap();
    Ok(match t[0] {
        "p" => p(branch(t[1]), i(2), i(3), f(4), norm(t[5]))?.to_vec(),
        "p_all" => entries(&p_all(branch(t[1]), i(2), i(3), f(4), norm(t[5]))?, i(2), i(3)).concat(),
        "legendre" => legendre(i(1), f(2), norm(t[3]))?,
        "assoc_legendre_p" => assoc_legendre_p(i(1), i(2), f(3), t[4] == "3", t[5] == "Full")?.to_vec(),
        "assoc_legendre_p_all" => entries(&assoc_legendre_p_all(i(1), i(2), f(3), t[4] == "3", t[5] == "Full")?, i(1), i(2)).concat(),
        "lpmv" => vec![lpmv(f(1), f(2), f(3))?],
        "q" => q(branch(t[1]), i(2), i(3), f(4))?.to_vec(),
        "q_all" => q_all(branch(t[1]), i(2), i(3), f(4))?.concat(),
        "sph_legendre_p" => sph_legendre_p(i(1), i(2), f(3))?.to_vec(),
        "sph_legendre_p_all" => entries(&sph_legendre_p_all(i(1), i(2), f(3))?, i(1), i(2)).concat(),
        "sph_harm_y" => flat(&sph_harm_y(i(1), i(2), f(3), f(4))?).to_vec(),
        "sph_harm_y_all" => entries(&sph_harm_y_all(i(1), i(2), f(3), f(4))?, i(1), i(2)).iter().flat_map(flat).collect(),
        _ => panic!("{t:?}"),
    })
}

#[test]
fn fixed_values() {
    let (mut calls, mut numbers, mut bad) = (0, 0, Vec::new());
    for l in include_str!("fixed.txt").lines() {
        let (a, b) = l.split_once(" = ").unwrap();
        let t: Vec<&str> = a.split(' ').collect();
        let want: Vec<f64> = b.split(' ').map(|s| s.parse().unwrap()).collect();
        let v = call(&t).unwrap();
        assert_eq!(v.len(), want.len(), "{a}");
        for (i, (v, w)) in v.iter().zip(&want).enumerate() {
            if v != w {
                bad.push(format!("{a} [{i}]: {v:?}, not {w:?}"));
            }
        }
        calls += 1;
        numbers += want.len();
    }
    assert!(bad.is_empty(), "{} of {numbers} numbers:\n{}", bad.len(), bad[..bad.len().min(20)].join("\n"));
    assert!((calls, numbers) == (421, 5782), "{calls} {numbers}");
}

#[test]
fn limits_of_the_sizes() {
    assert_eq!(N_MAX, 16_777_215);
    // P_n(1) = 1, P_n'(1) = n (n+1)/2, P_n''(1) = (n-1) n (n+1) (n+2)/8 at the largest degree; one more is refused
    assert_eq!(p(Branch::Auto, 1_000_000, 0, 1.0, Norm::None), Ok([1.0, 500000500000.0, 1.25000249999875e23]));
    let n = N_MAX as i128;
    assert_eq!(p(Branch::Auto, N_MAX, 0, 1.0, Norm::None), Ok([1.0, (n * (n + 1) / 2) as f64, ((n - 1) * n * (n + 1) * (n + 2) / 8) as f64]));
    let e = Some(Error::TooLarge);
    assert_eq!(p(Branch::Auto, 16_777_216, 0, 1.0, Norm::None).err(), e);
    assert_eq!(p(Branch::Auto, 1, 16_777_216, 0.5, Norm::None).err(), e);
    assert_eq!(q(Branch::Auto, 16_777_216, 0, 0.5).err(), e);
    assert_eq!(q(Branch::Auto, 1, 16_777_216, 0.5).err(), e);
    assert_eq!(legendre(16_777_216, 0.5, Norm::None).err(), e);
    assert_eq!(lpmv(0.0, 16_777_216.0, 0.5).err(), e);
    assert_eq!(assoc_legendre_p(16_777_216, 0, 0.5, false, false).err(), e);
    assert_eq!(assoc_legendre_p_all(16_777_216, 0, 0.5, false, false).err(), e);
    assert_eq!(p_all(Branch::Auto, 16_777_216, 0, 0.5, Norm::None).err(), e);
    assert_eq!(q_all(Branch::Auto, 0, 16_777_216, 0.5).err(), e);
    assert_eq!(sph_legendre_p(16_777_216, 0, 0.5).err(), e);
    assert_eq!(sph_legendre_p_all(16_777_216, 0, 0.5).err(), e);
    assert_eq!(sph_harm_y(16_777_216, 0, 0.5, 0.0).err(), e);
    assert_eq!(sph_harm_y_all(0, 16_777_216, 0.5, 0.0).err(), e);
}

#[test]
fn infinite_angles_give_nan() {
    let inf = f64::INFINITY;
    for x in [inf, -inf] {
        assert!(sph_legendre_p(2, 1, x).unwrap().iter().all(|v| v.is_nan()));
        assert!(sph_legendre_p_all(2, 1, x).unwrap().as_slice().iter().flatten().all(|v| v.is_nan()));
        for (t, p) in [(x, 0.3), (0.3, x), (x, x)] {
            assert!(flat(&sph_harm_y(2, 1, t, p).unwrap()).iter().all(|v| v.is_nan()), "{t} {p}");
            assert!(sph_harm_y_all(2, 1, t, p).unwrap().as_slice().iter().flat_map(flat).all(|v| v.is_nan()), "{t} {p}");
        }
    }
}

#[test]
fn lpmv_at_the_ends() {
    // (1-x^2)^(m/2) is 0 there and the value finite; P_n(1) = 1, P_n(-1) = (-1)^n. Only |x| > 1 gives NaN.
    for (m, v, x, want) in [(1.0, 2.0, 1.0, 0.0), (3.0, 4.0, -1.0, 0.0), (-2.0, 3.0, 1.0, 0.0), (0.0, 2.0, 1.0, 1.0), (0.0, 3.0, -1.0, -1.0)] {
        assert_eq!(lpmv(m, v, x), Ok(want), "{m} {v} {x}");
    }
    assert!(lpmv(1.0, 2.0, 1.0 + f64::EPSILON).unwrap().is_nan());
}
