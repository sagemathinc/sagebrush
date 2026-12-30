//! The pack's values against check/ (integers only, no code shared), and broken values, which it must refuse.
use parabolic_cylinder_check::*;
use spf_parabolic_cylinder::*;

fn next(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e3779b97f4a7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}
fn uni(s: &mut u64, lo: f64, hi: f64) -> f64 {
    lo + (hi - lo) * (next(s) >> 11) as f64 / 9007199254740992.0
}
/// v moved by n units in the last place
fn off(v: f64, n: i64) -> f64 {
    f64::from_bits((v.to_bits() as i64 + n) as u64)
}

fn by_series(g: Fun, f: fn(f64, f64) -> Pair, seed: u64) {
    let mut s = seed;
    for i in 0..120 {
        let r = if i % 2 == 0 { 6.0 } else { 25.0 };
        let (a, x) = (uni(&mut s, -r, r), uni(&mut s, -r, r) * 0.7);
        let p = f(a, x);
        check(g, a, x, p.f.value, p.d.value, 2).unwrap_or_else(|m| panic!("{g:?} {a:?} {x:?}: {m}"));
        if i % 5 == 0 {
            assert!(check(g, a, x, off(p.f.value, 20), p.d.value, 8).is_err());
            assert!(check(g, a, x, p.f.value, off(p.d.value, -20), 8).is_err());
            assert!(check(g, a, x, -p.f.value, p.d.value, 8).is_err());
            assert!(check(g, a, x, p.d.value, p.f.value, 8).is_err());
            assert!(check(g, off(a, 1 << 40), x, p.f.value, p.d.value, 8).is_err());
        }
    }
}
#[test]
fn u_by_its_power_series() {
    by_series(Fun::U, pcfu, 11);
}
#[test]
fn v_by_its_power_series() {
    by_series(Fun::V, pcfv, 12);
}
#[test]
fn w_by_its_power_series() {
    by_series(Fun::W, pcfw, 13);
}
#[test]
fn d_and_scipys_v_by_their_power_series() {
    by_series(Fun::D, pcfd, 14);
    by_series(Fun::Vv, pcfvv, 15);
}

#[test]
fn wronskians() {
    let mut s = 2u64;
    for _ in 0..3000 {
        let (a, x) = (uni(&mut s, -60.0, 60.0), uni(&mut s, 0.0, 14.0));
        let (u, v, w, z) = (pcfu(a, x), pcfv(a, x), pcfw(a, x), pcfw(a, -x));
        let t = |p: &Pair| (p.f.value, p.d.value);
        wronskian(true, t(&u), t(&v), 8).unwrap_or_else(|m| panic!("{a} {x}: {m}"));
        wronskian(false, t(&w), t(&z), 8).unwrap_or_else(|m| panic!("{a} {x}: {m}"));
        assert!(wronskian(true, (off(u.f.value, 40), u.d.value), t(&v), 8).is_err() || (u.f.value * v.d.value).abs() < 0.5 * (u.d.value * v.f.value).abs());
        assert!(wronskian(false, t(&w), t(&w), 8).is_err());
    }
}

#[test]
fn integer_orders_are_hermite_functions() {
    let mut s = 3u64;
    for i in 0..400 {
        let n = (next(&mut s) % if i % 2 == 0 { 12 } else { 400 }) as u32;
        let x = uni(&mut s, -30.0, 30.0);
        let p = pcfd(n as f64, x);
        if p.f.status == Status::Ok && p.d.status == Status::Ok {
            hermite(n, x, p.f.value, p.d.value, 2).unwrap_or_else(|m| panic!("D_{n}({x:?}): {m}"));
            assert!(hermite(n, x, off(p.f.value, 20), p.d.value, 8).is_err());
            assert!(hermite(n + 1, x, p.f.value, p.d.value, 8).is_err());
        }
    }
}

/// The two doubles beside a zero of f or f', found by bisection: still 0.51 ulp.
#[test]
fn beside_the_zeros() {
    let mut s = 4u64;
    let mut n = 0;
    let fs: [(Fun, fn(f64, f64) -> Pair); 3] = [(Fun::U, pcfu), (Fun::V, pcfv), (Fun::W, pcfw)];
    for i in 0..90 {
        let (g, f) = fs[i % 3];
        let which = |p: &Pair| if i % 2 == 0 { p.f } else { p.d };
        let a = if g == Fun::W { uni(&mut s, -20.0, 20.0) } else { uni(&mut s, -40.0, 0.0) };
        let (mut lo, mut hi) = (uni(&mut s, -14.0, 14.0), 0.0);
        let v = which(&f(a, lo)).value;
        for k in 1..60 {
            hi = lo + 0.05 * k as f64;
            if which(&f(a, hi)).value * v < 0.0 {
                break;
            }
        }
        if which(&f(a, hi)).value.signum() == v.signum() {
            continue;
        }
        while { let m = 0.5 * (lo + hi); m > lo && m < hi } {
            let m = 0.5 * (lo + hi);
            if which(&f(a, m)).value.signum() == v.signum() { lo = m } else { hi = m }
        }
        for x in [lo, hi] {
            let p = f(a, x);
            assert!(p.f.status == Status::Ok && p.d.status == Status::Ok, "{g:?} {a:?} {x:?} {p:?}");
            check(g, a, x, p.f.value, p.d.value, 2).unwrap_or_else(|m| panic!("{g:?} {a:?} {x:?}: {m}"));
        }
        n += 1;
    }
    assert!(n > 40, "{n}");
}

/// Right values, spoiled in six ways: check/ must take the right ones and refuse every spoiled one.
#[test]
fn spoiled_values_are_refused() {
    let mut s = 5u64;
    let fs: [(Fun, fn(f64, f64) -> Pair); 5] = [(Fun::U, pcfu), (Fun::V, pcfv), (Fun::W, pcfw), (Fun::D, pcfd), (Fun::Vv, pcfvv)];
    let ulps = |v: f64, n: i64| f64::from_bits((v.to_bits() as i64 + n) as u64);
    for i in 0..60 {
        let (g, f) = fs[i % 5];
        let (a, x) = (uni(&mut s, -9.0, 9.0), uni(&mut s, -7.0, 7.0));
        let p = f(a, x);
        let (y, d) = (p.f.value, p.d.value);
        check(g, a, x, y, d, 2).unwrap_or_else(|m| panic!("{g:?} {a} {x}: {m}"));
        let near = f(a * (1.0 + 1e-11), x);
        for (what, y, d) in [
            ("f 4 ulp off", ulps(y, if i % 2 == 0 { 4 } else { -4 }), d),
            ("f' 4 ulp off", y, ulps(d, if i % 2 == 0 { 4 } else { -4 })),
            ("sign of f", -y, d),
            ("sign of f'", y, -d),
            ("exchanged", d, y),
            ("order off by 1e-11", near.f.value, near.d.value),
        ] {
            assert!(check(g, a, x, y, d, 2).is_err(), "{what}: {g:?} {a} {x}");
        }
    }
}
