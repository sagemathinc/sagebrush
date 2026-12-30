//! Refusals, limits, hand values, extreme numbers and known minima.
use annealing::*;
use std::cell::Cell;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
}
impl Source for Rng {
    fn uniform(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 2f64.powi(53)
    }
    fn normal(&mut self) -> f64 {
        let r = (-2.0 * (1.0 - self.uniform()).ln()).sqrt();
        r * (std::f64::consts::TAU * self.uniform()).cos()
    }
}

/// A function with a compass search as the local minimizer, which stops the run after `left` calls.
struct F<T: Fn(&[f64]) -> f64> {
    f: T,
    left: usize,
    calls: usize,
}
fn f<T: Fn(&[f64]) -> f64>(f: T) -> F<T> {
    F { f, left: usize::MAX, calls: 0 }
}
impl<T: Fn(&[f64]) -> f64> F<T> {
    fn call(&mut self) -> Option<()> {
        self.calls += 1;
        self.left = self.left.checked_sub(1)?;
        Some(())
    }
    fn compass(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
        self.call()?;
        out.copy_from_slice(x);
        let (mut best, mut h, mut n) = ((self.f)(x), 0.1, 1);
        for _ in 0..60 {
            let mut better = false;
            for i in 0..out.len() {
                for s in [h, -h] {
                    let old = out[i];
                    out[i] += s;
                    n += 1;
                    if (self.f)(out) < best {
                        (best, better) = ((self.f)(out), true);
                    } else {
                        out[i] = old;
                    }
                }
            }
            if !better {
                h /= 2.0;
            }
        }
        Some(Local { fun: best, evaluations: n, success: true })
    }
}
impl<T: Fn(&[f64]) -> f64> Landscape for F<T> {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        self.call()?;
        Some((self.f)(x))
    }
    fn search(&mut self, x: &[f64], _: f64, out: &mut [f64]) -> Option<Local> {
        self.compass(x, out)
    }
}
impl<T: Fn(&[f64]) -> f64> Surface for F<T> {
    fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
        self.compass(x, out)
    }
}

fn sphere(x: &[f64]) -> f64 {
    x.iter().map(|v| v * v).sum()
}

fn rastrigin(x: &[f64]) -> f64 {
    x.iter().map(|v| v * v - 10.0 * (std::f64::consts::TAU * v).cos() + 10.0).sum()
}

const A: Annealing = Annealing {
    maxiter: 100,
    initial_temp: 5230.0,
    restart_temp_ratio: 2e-5,
    visit: 2.62,
    accept: -5.0,
    maxfun: 10_000_000,
    no_local_search: false,
    x0: None,
};
const H: Hopping =
    Hopping { niter: 100, temperature: 1.0, stepsize: 0.5, interval: 50, niter_success: None, target_accept_rate: 0.5, stepwise_factor: 0.9 };

#[test]
fn what_is_refused() {
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    let a = |lo: &[f64], hi: &[f64], o: Annealing| dual_annealing(&mut f(sphere), lo, hi, &o, &mut Rng(1)).map(|r| r.nit);
    assert_eq!(a(&[], &[], A), Err(Error::Shape));
    assert_eq!(a(&[0.0], &[1.0, 1.0], A), Err(Error::Shape));
    assert_eq!(a(&[0.0], &[1.0], Annealing { x0: Some(&[]), ..A }), Err(Error::Shape));
    for (l, h) in [(1.0, 1.0), (1.0, 0.0), (nan, 1.0), (0.0, nan), (-inf, 0.0), (0.0, inf), (-1e308, 1e308), (-5e307, 5e307)] {
        assert_eq!(a(&[0.0, l], &[1.0, h], A), Err(Error::Bounds), "{l} {h}");
    }
    for x in [-0.1, 1.1, nan] {
        assert_eq!(a(&[0.0], &[1.0], Annealing { x0: Some(&[x]), ..A }), Err(Error::Start));
    }
    for v in [0.0, -1.0, inf, nan] {
        assert_eq!(a(&[0.0], &[1.0], Annealing { initial_temp: v, ..A }), Err(Error::Option));
        assert_eq!(a(&[0.0], &[1.0], Annealing { restart_temp_ratio: v, ..A }), Err(Error::Option));
    }
    assert_eq!(a(&[0.0], &[1.0], Annealing { restart_temp_ratio: 1.0, ..A }), Err(Error::Option));
    for v in [1.0, 3.0, 0.5, 4.0, nan, inf] {
        assert_eq!(a(&[0.0], &[1.0], Annealing { visit: v, ..A }), Err(Error::Option));
        assert!(visiting_step(v, 1.0, 1.0, 1.0).is_nan());
    }
    for v in [1.0, 2.0, nan, -inf] {
        assert_eq!(a(&[0.0], &[1.0], Annealing { accept: v, ..A }), Err(Error::Option));
    }
    assert_eq!(a(&[0.0], &[1.0], Annealing { maxfun: 0, ..A }), Err(Error::Option));

    let h = |x: &[f64], o: Hopping| basin_hopping(&mut f(sphere), x, &o, &mut Rng(1)).map(|r| r.nit);
    assert_eq!(h(&[], H), Err(Error::Shape));
    assert_eq!(h(&[0.0, nan], H), Err(Error::Start));
    assert_eq!(h(&[inf], H), Err(Error::Start));
    for v in [-1.0, nan, inf] {
        assert_eq!(h(&[0.0], Hopping { temperature: v, ..H }), Err(Error::Option));
        assert_eq!(h(&[0.0], Hopping { stepsize: v, ..H }), Err(Error::Option));
    }
    assert_eq!(h(&[0.0], Hopping { stepsize: 1e308, ..H }), Err(Error::Option));
    assert_eq!(h(&[0.0], Hopping { interval: 0, ..H }), Err(Error::Option));
    for v in [0.0, 1.0, nan] {
        assert_eq!(h(&[0.0], Hopping { target_accept_rate: v, ..H }), Err(Error::Option));
        assert_eq!(h(&[0.0], Hopping { stepwise_factor: v, ..H }), Err(Error::Option));
    }
}

struct Bad(f64, f64);
impl Source for Bad {
    fn uniform(&mut self) -> f64 {
        self.0
    }
    fn normal(&mut self) -> f64 {
        self.1
    }
}

#[test]
fn a_bad_source() {
    for (u, g) in [(1.0, 0.5), (-0.1, 0.5), (f64::NAN, 0.5), (0.5, f64::NAN), (0.5, f64::INFINITY)] {
        assert_eq!(dual_annealing(&mut f(sphere), &[0.0], &[1.0], &A, &mut Bad(u, g)).map(|r| r.nit), Err(Error::Source));
        if g == 0.5 {
            assert_eq!(basin_hopping(&mut f(sphere), &[0.5], &H, &mut Bad(u, g)).map(|r| r.nit), Err(Error::Source));
        }
    }
    // zeros of the normal numbers: no step, or one cut at the limit
    for g in [0.0, 5e-324] {
        assert!(dual_annealing(&mut f(sphere), &[-1.0], &[1.0], &A, &mut Bad(0.5, g)).is_ok_and(|r| r.fun < 1e-9));
    }
}

#[test]
fn cancelled_at_every_call() {
    let o = Annealing { maxiter: 5, ..A };
    let run = |left| {
        let mut p = F { left, ..f(rastrigin) };
        (dual_annealing(&mut p, &[-5.0; 2], &[5.0; 2], &o, &mut Rng(4)).map(|r| r.nit), p.calls)
    };
    let (all, calls) = run(usize::MAX);
    assert_eq!(all, Ok(5));
    assert!((0..calls).all(|left| run(left) == (Err(Error::Cancelled), left + 1)));
    let run = |left| {
        let mut p = F { left, ..f(rastrigin) };
        (basin_hopping(&mut p, &[1.0; 2], &H, &mut Rng(4)).map(|r| r.nit), p.calls)
    };
    assert_eq!(run(usize::MAX), (Ok(100), 101));
    assert!((0..101).all(|left| run(left) == (Err(Error::Cancelled), left + 1)));
}

#[test]
fn limits_are_kept() {
    for maxfun in 1..200 {
        let count = Cell::new(0);
        let mut p = f(|x: &[f64]| {
            count.set(count.get() + 1);
            rastrigin(x)
        });
        let o = Annealing { maxfun, no_local_search: true, ..A };
        let r = dual_annealing(&mut p, &[-5.0; 2], &[5.0; 2], &o, &mut Rng(maxfun)).expect("run");
        assert_eq!((r.nfev, count.get(), r.status, r.success), (maxfun, maxfun, Status::MaxEvaluations, false));
        assert_eq!(r.nit as u64, (maxfun - 1) / 4 - u64::from(maxfun > 1 && maxfun % 4 == 1));
    }
    let o = Annealing { maxiter: 0, ..A };
    let r = dual_annealing(&mut f(sphere), &[-5.0; 2], &[5.0; 2], &o, &mut Rng(1)).expect("run");
    assert_eq!((r.nfev, r.nit, r.status), (1, 0, Status::Completed));
    // 1001 starts without a value
    let mut p = f(|_: &[f64]| f64::NAN);
    assert_eq!(dual_annealing(&mut p, &[-5.0; 2], &[5.0; 2], &A, &mut Rng(1)).map(|r| r.nit), Err(Error::NotFinite));
    assert_eq!(p.calls, 1001);
}

#[test]
fn hand_values() {
    let near = |a: f64, b: f64| assert!((a / b - 1.0).abs() < 1e-14, "{a} {b}");
    // at q = 2 the step is T g1 / |g2|
    near(visiting_step(2.0, 3.0, 0.5, -0.25), 6.0);
    near(visiting_step(2.0, 1e-6, -2.0, 0.5), -4e-6);
    assert_eq!(visiting_step(2.0, 3.0, 0.0, 0.0), 0.0);
    assert_eq!(visiting_step(2.0, 3.0, 1.0, 0.0), f64::INFINITY);
    // the first temperature of a cycle is the initial one; at q = 2 the others are T/2, T/3...
    near(temperature(5230.0, 2.62, 0), 5230.0);
    near(temperature(6.0, 2.0, 1), 3.0);
    near(temperature(6.0, 2.0, 4), 1.2);
    // near q = 1 it falls as 1/ln(k + 2)
    near(temperature(6.0, 1.0 + f64::EPSILON, 2), 3.0);
    // [1 - (1 - q) d/t]^(1/(1 - q)): sqrt(1/4), and nothing from d/t = 1/(1 - q) on
    near(acceptance(-1.0, 0.375, 1.0), 0.5);
    assert_eq!((acceptance(-1.0, 0.5, 1.0), acceptance(-1.0, 7.0, 1.0), acceptance(-5.0, 0.0, 1.0)), (0.0, 0.0, 1.0));
}

#[test]
fn temperatures_at_the_ends_of_the_range() {
    let near = |a: f64, b: f64| assert!((a / b - 1.0).abs() < 1e-13, "{a:e} {b:e}");
    // the first temperature is the initial one, also where initial (2^(q-1) - 1) is below 2.2e-308 or beyond the largest f64
    for initial in [5e-324, 1e-320, 1e-310, 2.3e-308, 1e-300, 1e300, 1e308, f64::MAX] {
        for q in [1.0 + f64::EPSILON, 1.0 + 1e-15, 1.0 + 1e-9, 1.01, 1.5, 2.0, 2.62, 2.999] {
            let t = temperature(initial, q, 0);
            assert!((t - initial).abs() <= 4e-16 * initial, "{initial:e} {q} {t:e}");
        }
    }
    // near q = 1 the others are initial ln 2 / ln(k + 2); at q = 2 initial / (k + 1); at q = 2.5, k = 2 initial (2^1.5 - 1) / 7
    near(temperature(1e-300, 1.0 + f64::EPSILON, 2), 5e-301);
    near(temperature(1e-307, 1.0 + f64::EPSILON, 2), 5e-308);
    near(temperature(1e308, 2.0, 3), 2.5e307);
    near(temperature(1.7e308, 2.5, 2), 1.7e308 / 7.0 * (8f64.sqrt() - 1.0));
}

#[test]
fn steps_at_the_ends_of_the_range() {
    let near = |a: f64, b: f64| assert!((a / b - 1.0).abs() < 1e-12, "{a:e} {b:e}");
    // at q = 2 the step is T g1 / |g2|, also where T / |g2| is beyond the largest f64 or below 2.2e-308
    near(visiting_step(2.0, 1e308, 0.01, 0.1), 1e307);
    near(visiting_step(2.0, 1e308, -0.01, -0.1), -1e307);
    near(visiting_step(2.0, 1e300, 1e-300, 1e-300), 1e300);
    near(visiting_step(2.0, 5.0, 3e-320, 1e-320), 5.0 * (3e-320 / 1e-320));
    near(visiting_step(2.0, 1e-300, 1e10, 1e15), 1e-305);
    near(visiting_step(2.0, 1e-300, -1e30, 1e30), -1e-300);
    assert_eq!(visiting_step(2.0, 1e308, 1.0, 0.1), f64::INFINITY);
    assert_eq!(visiting_step(2.0, 1e308, -1.0, 0.1), f64::NEG_INFINITY);
    assert_eq!(visiting_step(2.0, 1e308, 0.0, 0.1), 0.0);
}

#[test]
fn runs_at_the_ends_of_the_temperatures() {
    // each did nothing but restart until maxfun, or took infinite temperatures
    for (initial_temp, visit) in [(1e-310, 1.0 + 1e-15), (1e-310, 1.0 + f64::EPSILON), (1e-300, 1.0 + 1e-12), (1e308, 2.9), (f64::MAX, 2.5)] {
        let o = Annealing { maxiter: 20, initial_temp, visit, maxfun: 5000, no_local_search: true, ..A };
        let r = dual_annealing(&mut f(sphere), &[-1.0], &[1.0], &o, &mut Rng(1)).expect("run");
        assert_eq!((r.nit, r.nfev, r.status), (20, 41, Status::Completed), "{initial_temp:e} {visit}");
    }
}

/// The points evaluated in one iteration from 0 in [0, 1] with the same steps of 0.25 (at q = 2 and T = 0.25), or 0.
fn points(g: f64, f0: impl Fn(f64) -> f64) -> Vec<f64> {
    let seen = std::cell::RefCell::new(vec![]);
    let mut p = f(|x: &[f64]| {
        seen.borrow_mut().push(x[0]);
        f0(x[0])
    });
    struct Same(f64, usize);
    impl Source for Same {
        fn uniform(&mut self) -> f64 {
            0.0
        }
        fn normal(&mut self) -> f64 {
            self.1 += 1;
            if self.1 % 2 == 0 { 1.0 } else { self.0 }
        }
    }
    let o = Annealing { maxiter: 1, visit: 2.0, initial_temp: 0.25, no_local_search: true, x0: Some(&[0.0]), ..A };
    dual_annealing(&mut p, &[0.0], &[1.0], &o, &mut Same(g, 0)).expect("run");
    seen.into_inner()
}

#[test]
fn single_steps() {
    let near = |a: Vec<f64>, b: [f64; 3]| assert!(a.len() == 3 && a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-14), "{a:?}");
    // downhill, and flat: each step starts from the last point
    near(points(1.0, |x| -x), [0.0, 0.25, 0.5]);
    near(points(1.0, |_| 1.0), [0.0, 0.25, 0.5]);
    // a rise of probability 0 isn't accepted, even if the uniform number is 0
    near(points(1.0, |x| 1e3 * x), [0.0, 0.25, 0.25]);
    // around the end of the box, and away from its lower end
    near(points(-1.0, |x| x), [0.0, 0.75, 0.75]);
    near(points(0.0, |x| x), [0.0, 1e-10, 1e-10]);
}

#[test]
fn extreme_numbers() {
    // boxes narrower than 1e-10, and very wide ones
    for (a, b) in [(1.0, 1.0f64.next_up()), (1.0, 1.0 + 1e-12), (-1e-300, 1e-300), (-4e307, 4e307), (1e300, 8e307), (0.0, f64::from_bits(1))] {
        for visit in [1.0 + 1e-15, 1.35, 2.62, 3.0 - 1e-15] {
            for sign in [1.0, -1.0] {
                let inside = Cell::new(true);
                let mut p = f(|x: &[f64]| {
                    inside.set(inside.get() && a <= x[0] && x[0] <= b);
                    sign * x[0]
                });
                let o = Annealing { visit, no_local_search: true, initial_temp: 1e4, ..A };
                let r = dual_annealing(&mut p, &[a], &[b], &o, &mut Rng(7)).expect("run");
                assert!(inside.get() && r.fun == sign * r.x[0], "{a} {b} {visit}");
                assert_eq!(r.nit, 100);
            }
        }
    }
    // a restart that finds a better point keeps it
    for seed in 0..50 {
        let least = Cell::new(f64::INFINITY);
        let mut p = f(|x: &[f64]| {
            least.set(least.get().min(rastrigin(x)));
            rastrigin(x)
        });
        let o = Annealing { restart_temp_ratio: 0.9, no_local_search: true, maxiter: 10, visit: 1.1, initial_temp: 1e-3, ..A };
        let r = dual_annealing(&mut p, &[-5.0], &[5.0], &o, &mut Rng(seed)).expect("run");
        assert_eq!(r.fun, least.get());
    }
}

#[test]
fn step_sizes() {
    // flat: all steps are accepted, and the size grows at each interval; at a well, none is and it shrinks
    let sizes = |well: bool| {
        let last = Cell::new(0.0);
        let far = Cell::new(0.0f64);
        struct P<'a>(bool, &'a Cell<f64>, &'a Cell<f64>);
        impl Surface for P<'_> {
            fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
                self.2.set((x[0] - self.1.get()).abs());
                out.copy_from_slice(x);
                let fun = if self.0 && x[0] != 0.0 { 1.0 } else { 0.0 };
                Some(Local { fun, evaluations: 1, success: true })
            }
            fn hopped(&mut self, x: &[f64], _: f64, accepted: bool) -> bool {
                if accepted {
                    self.1.set(x[0]);
                }
                false
            }
        }
        let o = Hopping { niter: 9, interval: 3, stepsize: 1.0, temperature: 0.0, stepwise_factor: 0.5, ..H };
        let r = basin_hopping(&mut P(well, &last, &far), &[0.0], &o, &mut Bad(0.0, 0.0)).expect("run");
        assert_eq!((r.nit, r.nfev, r.x[0], r.success), (9, 10, 0.0, true));
        far.get()
    };
    assert_eq!((sizes(false), sizes(true)), (8.0, 0.125));
}

#[test]
fn the_least_temperatures() {
    // a rise of 1e-310 has probability 0.996 at 2.3e-308 and 0.983 at 5.7e-309; below 5.6e-309 the temperature acts as 0
    let accepted = |temperature: f64| {
        let rise = |x: &[f64]| if x[0] == 0.0 { 0.0 } else { 1e-310 };
        struct P<T>(T, bool);
        impl<T: Fn(&[f64]) -> f64> Surface for P<T> {
            fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local> {
                out.copy_from_slice(x);
                Some(Local { fun: (self.0)(x), evaluations: 1, success: true })
            }
            fn hopped(&mut self, _: &[f64], _: f64, accepted: bool) -> bool {
                self.1 = accepted;
                false
            }
        }
        let mut p = P(rise, false);
        basin_hopping(&mut p, &[0.0], &Hopping { niter: 1, temperature, ..H }, &mut Bad(0.0, 0.0)).expect("run");
        p.1
    };
    assert_eq!([2.3e-308, 5.7e-309, 5.5e-309, 5e-324, 0.0].map(accepted), [true, true, false, false, false]);
}

#[test]
fn known_minima() {
    for seed in 0..20 {
        let r = dual_annealing(&mut f(rastrigin), &[-5.12; 4], &[5.12; 4], &Annealing { maxiter: 1000, ..A }, &mut Rng(seed)).expect("run");
        assert!(r.fun < 1e-9, "{r:?}");
    }
    // clusters with the energy r^-12 - 2 r^-6 of each pair: 2, 3 and 4 points can all have the distance 1
    let cluster = |x: &[f64]| {
        let mut e = 0.0;
        for i in 0..x.len() / 3 {
            for j in 0..i {
                let w = (0..3).map(|k| (x[3 * i + k] - x[3 * j + k]).powi(2)).sum::<f64>().powi(-3);
                e += w * w - 2.0 * w;
            }
        }
        e
    };
    for (n, least) in [(6, -1.0), (9, -3.0), (12, -6.0)] {
        for seed in 0..5 {
            let mut r = Rng(seed);
            let x0: Vec<f64> = (0..n).map(|_| 3.0 * r.uniform() - 1.5).collect();
            let r = basin_hopping(&mut f(cluster), &x0, &H, &mut r).expect("run");
            assert!((r.fun - least).abs() < 1e-3, "{n} {r:?}");
        }
    }
}

#[test]
fn any_numbers() {
    let mut r = Rng(77);
    let odd = [0.0, -0.0, 1.0, -1.0, 0.5, 2.0, 3.0, 2.9999, 1.0001, 1e-320, 1e308, -1e308, f64::MAX, f64::MIN, f64::NAN, f64::INFINITY, f64::NEG_INFINITY];
    let (mut done, mut refused) = (0, 0);
    for _ in 0..40_000 {
        let good = r.below(4) > 0;
        let number = |r: &mut Rng| if good || r.below(2) == 0 { r.uniform() } else { odd[r.below(odd.len())] };
        let n = r.below(4);
        let lo: Vec<f64> = (0..n).map(|_| number(&mut r)).collect();
        let hi: Vec<f64> = lo.iter().map(|x| if good { x + 1e-9 + r.uniform() } else { odd[r.below(odd.len())] }).collect();
        let x0: Vec<f64> = lo.iter().map(|x| if good { x + 1e-10 } else { number(&mut r) }).collect();
        let y = odd[r.below(odd.len())];
        let o = Annealing {
            maxiter: r.below(8) as u64,
            initial_temp: number(&mut r),
            restart_temp_ratio: number(&mut r),
            visit: 1.0 + 2.0 * number(&mut r),
            accept: number(&mut r),
            maxfun: r.below(60) as u64,
            no_local_search: r.below(2) == 0,
            x0: if r.below(2) == 0 { Some(&x0) } else { None },
        };
        let mut p = f(|x: &[f64]| if x[0] > 0.5 { y } else { x[0] });
        match dual_annealing(&mut p, &lo, &hi, &o, &mut r) {
            Err(_) => refused += 1,
            Ok(m) => {
                done += 1;
                assert!(m.fun.is_finite() && (0..n).all(|i| lo[i] <= m.x[i] && m.x[i] <= hi[i]));
            }
        }
        let o = Hopping {
            niter: r.below(8) as u64,
            temperature: number(&mut r),
            stepsize: number(&mut r),
            interval: r.below(4) as u64,
            niter_success: if r.below(2) == 0 { Some(r.below(4) as u64) } else { None },
            target_accept_rate: number(&mut r),
            stepwise_factor: number(&mut r),
        };
        match basin_hopping(&mut p, &x0, &o, &mut r) {
            Err(_) => refused += 1,
            Ok(m) => {
                done += 1;
                assert!(!m.fun.is_nan() && m.x.iter().all(|x| x.is_finite()) && m.success == m.fun.is_finite());
            }
        }
        let v: Vec<f64> = (0..4).map(|_| if r.below(2) == 0 { odd[r.below(odd.len())] } else { 3.0 * r.uniform() }).collect();
        let _ = (visiting_step(v[0], v[1], v[2], v[3]), acceptance(v[0], v[1], v[2]), temperature(v[0], v[1], r.below(9) as u64));
    }
    assert!(done > 10_000 && refused > 10_000, "{done} {refused}");
}

/// The trials of a run without local searches.
fn trials(width: f64, seed: u64) -> Vec<f64> {
    let seen = std::cell::RefCell::new(vec![]);
    let mut p = f(|x: &[f64]| {
        seen.borrow_mut().push(x[0]);
        0.0
    });
    let o = Annealing { maxiter: 1000, no_local_search: true, ..A };
    dual_annealing(&mut p, &[0.0], &[width], &o, &mut Rng(seed)).expect("run");
    seen.into_inner()
}

#[test]
fn narrow_boxes_are_searched() {
    // as evenly as wide ones: 2000 trials in 10 parts of the box, and no nearer to its lower end than a thousandth of it
    for width in [1e-300, 1e-20, 1e-12, 1e-11, 1e-10, 3e-10, 1e-9, 1e-8, 1e-6, 1.0] {
        let seen = trials(width, 5);
        let mut parts = [0; 10];
        for x in &seen {
            parts[((x / width * 10.0) as usize).min(9)] += 1;
        }
        assert!(parts.iter().all(|c| (120..=290).contains(c)), "{width} {parts:?}");
        assert!(seen[1..].iter().all(|&x| x >= 0.999 * 1e-10f64.min(1e-3 * width)), "{width}");
    }
    // one narrow variable among others: a minimum in it that the local search from the other side misses
    let g = |unit: f64| {
        move |x: &[f64]| {
            let t = x[1] / unit;
            (x[0] - 1.0).powi(2) + (4.0 * (t - 0.8)).powi(2).min((4.0 * (t - 0.2)).powi(2) - 1.0)
        }
    };
    for unit in [1e-11, 1.0] {
        let found = (0..100).filter(|&s| {
            let r = dual_annealing(&mut f(g(unit)), &[-5.0, 0.0], &[5.0, unit], &Annealing { maxiter: 1000, ..A }, &mut Rng(s)).expect("run");
            r.fun < -0.99
        });
        assert_eq!(found.count(), 100, "{unit}");
    }
}

/// Notes what is reported, and stops at a target.
struct Told {
    target: f64,
    told: Vec<(f64, Found)>,
}
impl Landscape for Told {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        Some(x[0].abs())
    }
    fn search(&mut self, _: &[f64], _: f64, _: &mut [f64]) -> Option<Local> {
        None
    }
    fn best(&mut self, x: &[f64], fun: f64, by: Found) -> bool {
        assert_eq!(x[0].abs(), fun);
        self.told.push((fun, by));
        fun < self.target
    }
}

#[test]
fn every_new_best_point_is_reported() {
    let o = Annealing { restart_temp_ratio: 0.5, no_local_search: true, maxiter: 20, ..A };
    let (mut restarts, mut stopped, mut stopped_by_restart) = (0, 0, 0);
    for seed in 0..1000 {
        let mut p = Told { target: -1.0, told: vec![] };
        let r = dual_annealing(&mut p, &[-5.0], &[5.0], &o, &mut Rng(seed)).expect("run");
        // the start is the only point that isn't told, and each one is better than the last
        assert!(p.told.last().is_none_or(|t| t.0 == r.fun) && p.told.windows(2).all(|t| t[1].0 < t[0].0));
        restarts += p.told.iter().filter(|t| t.1 == Found::Restart).count();
        let mut p = Told { target: 0.05, told: vec![] };
        let r = dual_annealing(&mut p, &[-5.0], &[5.0], &o, &mut Rng(seed)).expect("run");
        if r.status == Status::Stopped {
            stopped += 1;
            stopped_by_restart += usize::from(p.told.last().is_some_and(|t| t.1 == Found::Restart));
            assert!(r.fun < 0.05 && r.fun == p.told[p.told.len() - 1].0);
        } else {
            // the start itself may be below the target
            assert!(r.fun >= 0.05 || p.told.is_empty());
        }
    }
    assert!(restarts > 300 && stopped > 300 && stopped_by_restart > 100, "{restarts} {stopped} {stopped_by_restart}");
}

/// A flat function with a local minimizer that claims `each` evaluations and never helps.
struct Claims {
    each: u64,
    searches: usize,
}
impl Landscape for Claims {
    fn value(&mut self, _: &[f64]) -> Option<f64> {
        Some(0.0)
    }
    fn search(&mut self, _: &[f64], fun: f64, _: &mut [f64]) -> Option<Local> {
        self.searches += 1;
        Some(Local { fun, evaluations: self.each, success: true })
    }
}
impl Surface for Claims {
    fn minimize(&mut self, _: &[f64], _: &mut [f64]) -> Option<Local> {
        Some(Local { fun: 0.0, evaluations: self.each, success: true })
    }
}

#[test]
fn counts_of_the_local_minimizer() {
    // the second search is the chain's, in iteration 1000: 1 + 2000 evaluations, and 10 of each search; the limit is met there
    let run = |maxfun, each| {
        let mut p = Claims { each, searches: 0 };
        let r = dual_annealing(&mut p, &[0.0], &[1.0], &Annealing { maxiter: 1005, maxfun, ..A }, &mut Rng(1)).expect("run");
        (r.nit, r.nfev, r.status, p.searches)
    };
    assert_eq!(run(2021, 10), (999, 2021, Status::MaxEvaluations, 2));
    assert_eq!(run(2012, 10), (999, 2021, Status::MaxEvaluations, 2));
    assert_eq!(run(2011, 10), (999, 2011, Status::MaxEvaluations, 1));
    // a claimed number that would pass the end of the count stays there
    assert_eq!(run(u64::MAX, u64::MAX), (0, u64::MAX, Status::MaxEvaluations, 1));
    let r = basin_hopping(&mut Claims { each: u64::MAX - 1, searches: 0 }, &[0.0], &Hopping { niter: 3, ..H }, &mut Rng(1)).expect("run");
    assert_eq!((r.nit, r.nfev), (3, u64::MAX));
}
