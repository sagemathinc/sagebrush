//! Fixed numbers for every public function and every output field. Where nothing else is said they come from
//! check/reference.py: the method of SPEC.md in 40 digits, by another program (Python, mpmath) that works from
//! the values at the points instead of a recursion. So these tests hold the method itself: orders, step sizes and counts.
use implicit_dae_bdf::*;
use std::cell::Cell;
use std::convert::Infallible;
use std::sync::{atomic::AtomicBool, atomic::Ordering::Relaxed, Arc};
type R = Result<(), Infallible>;

/// to `tol` of the wanted value
fn rel(a: f64, b: f64, tol: f64, what: &str) {
    assert!((a - b).abs() <= tol * b.abs(), "{what}: {a:e}, wanted {b:e}");
}
fn all(a: &[f64], b: &[f64], tol: f64, what: &str) {
    assert_eq!(a.len(), b.len());
    a.iter().zip(b).for_each(|(x, y)| rel(*x, *y, tol, what));
}
fn tol(r: f64, a: f64) -> Options {
    Options { rtol: Tol::Scalar(r), atol: Tol::Scalar(a), ..Options::default() }
}
fn to(end: f64) -> Output {
    Output::Steps { t0: 0.0, end, refine: 1 }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode {
    Parts,
    Combined,
    Differences,
}

/// y1' + 2 y1 y2 = q y1^2, y2 = y1^2, q = 200 (t - 1) after t = 1 with `bend`, else 0 (then y1 = (1 + 4 t)^(-1/2)).
fn cubic(bend: bool, mode: Mode, matrix: Matrix, events: Option<Events<Infallible>>, p0: [f64; 2], out: &Output, o: &Options) -> Result<Solution, Error<Infallible>> {
    let q = move |t: f64| if bend && t > 1.0 { 200.0 * (t - 1.0) } else { 0.0 };
    // (rows of a dense matrix of 2, or of a band with lower = upper = 1)
    let at = if matrix == Matrix::Dense { [0, 1, 2, 3] } else { [1, 2, 3, 4] };
    let fy = move |t: f64, y: &[f64]| [2.0 * y[1] - 2.0 * q(t) * y[0], 2.0 * y[0], -2.0 * y[0], 1.0];
    let jac: Jacobian<Infallible> = match mode {
        Mode::Parts => Jacobian::Parts(Box::new(move |t, y, _, a, b| {
            fy(t, y).iter().zip(at).for_each(|(x, k)| a[k] = *x);
            b[at[0]] = 1.0;
            Ok(Filled::Both)
        })),
        Mode::Combined => Jacobian::Combined(Box::new(move |t, y, _, a, m| {
            fy(t, y).iter().zip(at).for_each(|(x, k)| m[k] = *x);
            m[at[0]] += a;
            Ok(())
        })),
        Mode::Differences => Jacobian::Differences,
    };
    let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        r[0] = p[0] + 2.0 * y[0] * y[1] - q(t) * y[0] * y[0];
        r[1] = y[1] - y[0] * y[0];
        Ok(())
    };
    solve(f, jac, events, &[1.0, 1.0], &p0, out, &Options { matrix, ..o.clone() })
}
const P0: [f64; 2] = [-2.0, -4.0];

struct Want {
    orders: &'static str,
    /// the first step, the middle one (number len/2 from 0) and the last
    h: [f64; 3],
    /// end of the middle one; y and y' there and at the end
    t: f64,
    y: [f64; 8],
    /// steps, error_failures, newton_failures, f_evals, jac_evals, lu, solves
    stats: [usize; 7],
}

#[test]
fn whole_runs() {
    use Mode::*;
    let whole = Options { rtol: Tol::Vector(vec![3e-4, 1e-2]), atol: Tol::Vector(vec![1e-6, 1e-5]), norm: Norm::Whole, ..Options::default() };
    let cases = [
        (false, Parts, 5.0, P0, tol(3e-4, 1e-6)),
        (false, Parts, 5.0, P0, Options { norm: Norm::Max, ..tol(1e-5, 1e-7) }),
        (false, Parts, 5.0, P0, whole.clone()),
        (false, Combined, 5.0, P0, whole.clone()),
        (false, Differences, 5.0, P0, whole),
        (false, Parts, 5.0, P0, Options { max_order: 3, first_step: Some(0.01), max_step: Some(0.2), ..tol(2e-4, 1e-6) }),
        (false, Parts, -0.15, P0, tol(1e-5, 1e-6)),
        (false, Parts, 5.0, P0, Options { variable_index: Some(vec![1, 3]), ..tol(1e-4, 1e-6) }),
        (true, Parts, 1.5, P0, tol(5e-5, 1e-7)),
        (true, Parts, 1.5, P0, Options { norm: Norm::Max, ..tol(1e-3, 1e-5) }),
        // y2' isn't in F and is given as 0: the first step finds it
        (false, Parts, 5.0, [-2.0, 0.0], Options { first_step: Some(0.1), ..tol(2e-4, 1e-6) }),
    ];
    // printed by check/reference.py
    #[rustfmt::skip]
    let wants = [
        // rms
        Want { orders: "1234322222222233333332222233333222222233333333332222333332222333332222233333222222222222222233333", h: [4.7592278785534109e-5, 0.039980330400675056, 0.18473187687057009], t: 1.0045749917760248, y: [0.4463076723374011, 0.199184532585314, -0.17780932263393743, -0.15903277284305996, 0.21814580659463358, 0.047587526681833004, -0.020762234908594936, -0.0090355345173831757], stats: [97, 3, 0, 147, 2, 16, 143] },
        // max
        Want { orders: "123432222222222333333344444443333344444433333333333334444444454444443333333334444443333333333344444444333333334444444444443333334444444444444443333334", h: [1.2625e-6, 0.014901081791078444, 0.095478418857345671], t: 0.7160298005846559, y: [0.5087196547045131, 0.25879582192793866, -0.26330852052775398, -0.26792640364584933, 0.21821943245475531, 0.047619707460328449, -0.020783110214919529, -0.0090706506120002295], stats: [150, 5, 0, 221, 2, 17, 217] },
        // whole
        Want { orders: "12322222222333333344444444555444433333433333333333222222233333", h: [0.00010612453533947239, 0.058544180342637162, 0.22023042492401468], t: 1.0295841354866087, y: [0.44201383653263283, 0.19523724068706719, -0.1735184248454315, -0.15336460153958946, 0.21818815735939407, 0.047608500688739751, -0.0207780285996493, -0.0090491210318378079], stats: [62, 3, 0, 99, 2, 16, 95] },
        // whole, combined
        Want { orders: "1232222222233333334444333333344444444445555543333344444", h: [0.00010612453533947239, 0.058116070454364581, 0.15034498907918846], t: 0.79391008730832324, y: [0.48955754162723233, 0.23967788292383936, -0.23449143291942008, -0.22965844707756347, 0.21818042213815635, 0.047604716090104523, -0.020771497394763283, -0.0091001997483981875], stats: [55, 2, 0, 96, 18, 14, 79] },
        // whole, differences
        Want { orders: "1232222222233333334444333333344444444445555543333344444", h: [0.00010612453533947239, 0.058116070454364581, 0.15034498907918846], t: 0.79391008730832324, y: [0.48955754162723233, 0.23967788292383936, -0.23449143291942008, -0.22965844707756347, 0.21818042213815635, 0.047604716090104523, -0.020771497394763283, -0.0091001997483981875], stats: [55, 2, 0, 116, 14, 14, 79] },
        // cubic order 3, first 0.01, max 0.2
        Want { orders: "11112222222333333333333333333333333333333333333333333333333333333333333333333333333333", h: [0.0025, 0.041437376471278837, 0.097307362014483575], t: 0.63251006100319423, y: [0.53226600691370102, 0.28330467931997434, -0.30159682776121831, -0.32077496389012673, 0.21824279808039061, 0.047630384870741929, -0.020791929150104001, -0.0090504874798024853], stats: [86, 2, 0, 123, 2, 9, 119] },
        // cubic back
        Want { orders: "1234322222222223333333333344444444444", h: [-1.7392527130926086e-6, -0.0064115812015445925, -0.0029528643869568212], t: -0.044879329158099055, y: [1.1040054556708318, 1.2188290107837126, -2.6908591445786704, -5.9414479644993905, 1.5812005006781618, 2.5001913538385519, -7.9065611929053851, -25.002779706553813], stats: [37, 1, 0, 57, 1, 14, 54] },
        // cubic kinds
        Want { orders: "12322222222233333334444444455444443333344333332222333333334444444444", h: [3.570889244992065e-5, 0.060690910198815473, 0.19025430515286308], t: 0.90981126154150844, y: [0.46424688578324426, 0.21553839898087057, -0.20000809822721631, -0.18196678066787922, 0.21823015328038908, 0.047627907269589659, -0.020782234877704128, -0.0090757483676139679], stats: [68, 4, 0, 103, 2, 16, 99] },
        // corner
        Want { orders: "123432222222233333333444444444444444444443333333333333333333333333333322211112222222222222222222223333333444444444444444444444444444444444444555555555555555555444444433333344444455555544444444433333322222222222223333333333333222222222222", h: [7.9215055387217902e-6, 0.0023958234134977148, 0.019814738790233816], t: 1.1173339883700456, y: [1.0068822746568812, 1.0138099312309943, 21.749315246675981, 43.789219727657894, 49.980142910134218, 2498.0129251222332, 100.0844223957247, 10005.22320529877], stats: [237, 12, 0, 413, 6, 41, 405] },
        // corner, max
        Want { orders: "1234322222223333333333222222233333433333333333334444445555555555555555544444443333322222223222222111111112222222222222211112222", h: [0.00012625, 0.0025277336300888493, 0.023119457856145234], t: 1.1437814262159136, y: [2.6124811039483643, 6.8252164341827161, 160.61103402084828, 836.81926190416998, 49.980045973132952, 2498.0144619617132, 100.07443983374665, 10005.143113709547], stats: [127, 11, 1, 265, 6, 30, 257] },
        // cubic from y2' = 0
        Want { orders: "11122222222333333333222223333322222223333333333443333332222222222333333333222222333333334444", h: [0.0015625, 0.045906778408009, 0.13862043353361138], t: 0.98117585903891349, y: [0.45058288187143879, 0.20303354751891286, -0.18303787231338726, -0.16473117071187185, 0.21820647191556841, 0.047613908448543412, -0.020781126834512127, -0.0090760242499532776], stats: [92, 7, 0, 146, 2, 15, 142] },
    ];
    assert_eq!(cases.len(), wants.len());
    for (k, ((bend, mode, end, p0, o), w)) in cases.into_iter().zip(wants).enumerate() {
        for matrix in [Matrix::Dense, Matrix::Banded { lower: 1, upper: 1 }] {
            let what = format!("case {k} {mode:?} {matrix:?}");
            let s = cubic(bend, mode, matrix, None, p0, &to(end), &o).unwrap();
            let orders: String = s.steps.iter().map(|x| x.order.to_string()).collect();
            assert_eq!(orders, w.orders, "{what}");
            let m = s.steps.len() / 2;
            let last = s.steps.len() - 1;
            all(&[s.steps[0].h, s.steps[m].h, s.steps[last].h], &w.h, 1e-5, &what);
            all(&[s.steps[m].t, s.t[m + 1]], &[w.t; 2], 1e-6, &what);
            all(&[&s.y[m + 1][..], &s.yp[m + 1], &s.y[last + 1], &s.yp[last + 1]].concat(), &w.y, 2e-6, &what);
            let t = s.stats;
            // (n = 2, so a band of 3 takes as many values of F as a dense matrix)
            assert_eq!([t.steps, t.error_failures, t.newton_failures, t.f_evals, t.jac_evals, t.lu, t.solves], w.stats, "{what}");
            assert_eq!(t.jac_rejected, 0);
            assert_eq!((s.start.ratio, s.end, s.t.len(), s.t[0], s.t[last + 1]), (0.0, End::Reached, last + 2, 0.0, end), "{what}");
            assert_eq!((&s.y[0][..], &s.yp[0][..], s.events.len(), s.dense), (&[1.0, 1.0][..], &p0[..], 0, None));
            assert_eq!(s.start.index, if matrix == Matrix::Dense && o.variable_index.is_none() { LocalIndex::One } else { LocalIndex::NotTested });
        }
    }
}

/// The polynomials between the steps: `Dense`, `refine`, output times and events show the same ones.
#[test]
fn between_the_steps() {
    let o = Options { dense: true, ..tol(3e-4, 1e-6) };
    let at = [
        (0.5, [0.5772159533151125, 0.33316639649400874, -0.3857459901766355, -0.44675339639660933]),
        (3.0, [0.2772828810336486, 0.076885431239079848, -0.042692659126395164, -0.023680319762538309]),
    ];
    let events = |terminal: bool, direction: [i8; 2]| Some(Events {
        specs: vec![EventSpec { terminal: false, direction: direction[0] }, EventSpec { terminal, direction: direction[1] }],
        g: Box::new(|_: f64, y: &[f64], p: &[f64], g: &mut [f64]| -> R { g[0] = y[0] - 0.5; g[1] = p[0] + 0.125; Ok(()) }),
    });
    let e0 = (0.74951126360564356, [0.5, 0.25002722855731721, -0.2498978436707382, -0.2497808645059163]);
    let e1 = (1.337462286281797, [0.39676824225143867, 0.15743841811770252, -0.125, -0.099571471260573647]);
    let s = cubic(false, Mode::Parts, Matrix::Dense, events(false, [0, 0]), P0, &to(5.0), &o).unwrap();
    let d = s.dense.as_ref().unwrap();
    assert_eq!(d.range(), Some((0.0, 5.0)));
    for (t, want) in at {
        let (y, yp) = d.eval(t).unwrap();
        all(&[y, yp].concat(), &want, 1e-7, "dense");
    }
    assert_eq!((d.eval(-1e-9), d.eval(5.0 + 1e-9), d.eval(f64::NAN)), (None, None, None));
    assert_eq!(Dense::default().range(), None);
    assert_eq!(Dense::default().eval(0.0), None);
    let found = |s: &Solution, want: &[(usize, (f64, [f64; 4]))]| {
        assert_eq!(s.events.iter().map(|e| e.index).collect::<Vec<_>>(), want.iter().map(|w| w.0).collect::<Vec<_>>());
        for (e, (_, (t, v))) in s.events.iter().zip(want) {
            rel(e.t, *t, 1e-7, "event");
            all(&[&e.y[..], &e.yp].concat(), v, 1e-7, "event");
        }
    };
    found(&s, &[(0, e0), (1, e1)]);
    // y1 falls through 1/2, y1' rises through -1/8
    let run = |terminal, direction, out: &Output| cubic(false, Mode::Parts, Matrix::Dense, events(terminal, direction), P0, out, &o).unwrap();
    found(&run(false, [-1, 1], &to(5.0)), &[(0, e0), (1, e1)]);
    found(&run(false, [1, 1], &to(5.0)), &[(1, e1)]);
    found(&run(false, [-1, -1], &to(5.0)), &[(0, e0)]);
    // a terminal one: the outputs stop there, the list of steps ends with the whole step
    let s = run(true, [0, 0], &Output::Times(vec![0.0, 0.5, 3.0]));
    found(&s, &[(0, e0), (1, e1)]);
    assert_eq!((s.end, s.t.len(), s.t[1]), (End::Event, 3, 0.5));
    all(&[&s.y[1][..], &s.yp[1]].concat(), &at[0].1, 1e-7, "output time");
    assert_eq!((s.t[2], &s.y[2], &s.yp[2]), (s.events[1].t, &s.events[1].y, &s.events[1].yp));
    let last = s.steps[s.steps.len() - 1];
    assert!(last.t > s.t[2] && last.t - last.h < s.t[2]);
    assert_eq!(s.dense.unwrap().range(), Some((0.0, s.events[1].t)));
    // refine = 4: three more rows in each step, at quarters
    let (one, four) = (run(false, [0, 0], &to(5.0)), run(false, [0, 0], &Output::Steps { t0: 0.0, end: 5.0, refine: 4 }));
    assert_eq!((four.t.len(), &four.steps), (4 * one.steps.len() + 1, &one.steps));
    for (i, w) in one.t.windows(2).enumerate() {
        let k = 4 * i + 1;
        assert_eq!((four.t[4 * i], four.t[k]), (w[0], w[0] + (w[1] - w[0]) / 4.0));
        let (y, yp) = one.dense.as_ref().unwrap().eval(four.t[k]).unwrap();
        assert_eq!((&four.y[k], &four.yp[k]), (&y, &yp));
    }
}

/// Secant steps find the event in few values of g; bisection alone would take about 50.
#[test]
fn events_are_found_fast() {
    let calls = Cell::new(0);
    let g = Events { specs: vec![EventSpec { terminal: false, direction: 0 }], g: Box::new(|_: f64, y: &[f64], _: &[f64], g: &mut [f64]| -> R { calls.set(calls.get() + 1); g[0] = y[0] - 0.5; Ok(()) }) };
    let s = cubic(false, Mode::Parts, Matrix::Dense, Some(g), P0, &to(5.0), &tol(3e-4, 1e-6)).unwrap();
    let more = calls.get() - (s.steps.len() + 1);
    println!("{more} values of g for one event");
    assert!(s.events.len() == 1 && more <= 12, "{more}");
}

/// beta, gamma, sigma, a, c of a step to 1 from 1/2, 1/4, -1/2, -3/4, -7/4 (rational arithmetic, check/reference.py).
#[test]
fn coefficients_in_fractions() {
    let mesh = [0.5, 0.25, -0.5, -0.75, -1.75, -2.0];
    let beta = [1.0, 2.0, 1.5, 1.8, 1.4, 1.54];
    let gamma = [0.0, 2.0, 10.0 / 3.0, 4.0, 32.0 / 7.0, 380.0 / 77.0];
    let sigma = [1.0, 2.0 / 3.0, 4.0 / 9.0, 8.0 / 21.0, 64.0 / 231.0, 160.0 / 693.0];
    let a = [2.0, 3.0, 11.0 / 3.0, 25.0 / 6.0, 137.0 / 30.0];
    let c = [2.0 / 3.0, 0.5, 19.0 / 42.0, 355.0 / 924.0, 1621.0 / 4620.0];
    for k in 1..=5 {
        let q = coefficients(1.0, &mesh, k).unwrap();
        all(&q.beta, &beta[..=k], 1e-15, "beta");
        all(&q.gamma, &gamma[..=k], 1e-15, "gamma");
        all(&q.sigma, &sigma[..=k], 1e-15, "sigma");
        all(&[q.a, q.c], &[a[k - 1], c[k - 1]], 1e-15, "a, c");
    }
    assert_eq!((coefficients(1.0, &mesh, 0), coefficients(1.0, &mesh, 6), coefficients(1.0, &mesh[..3], 3)), (None, None, None));
}

/// BDF with the step 1/8 for (1 + t) y' = -y - t from y(-i/8) = 1/(1 + i): y and y' at 1.
#[test]
fn fixed_step_in_fractions() {
    let want = [
        [0.26470588235294118, -0.63235294117647059],
        [0.42570374304756854, -0.71285187152378427],
        [0.47366601272861504, -0.73683300636430752],
        [0.50885122401504313, -0.75442561200752156],
        [0.522254310459454, -0.761127155229727],
    ];
    let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = (1.0 + t) * p[0] + y[0] + t; Ok(()) };
    for (k, w) in want.iter().enumerate() {
        let past: Vec<Vec<f64>> = (0..k + 2).map(|i| vec![1.0 / (1 + i) as f64]).collect();
        let (y, yp) = fixed_step(f, 0.0, 0.125, 8, &past).unwrap();
        all(&[y[0], yp[0]], w, 1e-12, &format!("order {}", k + 1));
    }
    let bad = |h: f64, past: &[Vec<f64>]| fixed_step(f, 0.0, h, 1, past).unwrap_err();
    let one = vec![1.0];
    assert_eq!(bad(0.1, &[]), Error::Input(BadInput::Size));
    assert_eq!(bad(0.1, &[one.clone()]), Error::Input(BadInput::Value));
    assert_eq!(bad(0.1, &vec![one.clone(); 7]), Error::Input(BadInput::Value));
    assert_eq!(bad(0.0, &[one.clone(), one.clone()]), Error::Input(BadInput::Value));
    assert_eq!(bad(0.1, &[one.clone(), vec![1.0; 2]]), Error::Input(BadInput::Length));
    let e = fixed_step(|_, _: &[f64], _: &[f64], _: &mut [f64]| Err("mine"), 0.0, 0.1, 1, &[one.clone(), one]);
    assert_eq!(e, Err(Error::User("mine")));
}

/// Refused below 100 rounding units of y (100 * 2^-52 = 2.22e-14), and steps below 16 of t (16 * 2^-52 * 2^30 = 2^-18).
#[test]
fn limits_of_rounding() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    let run = |out: &Output, o: &Options| match solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], out, o) {
        Err(Error::Stopped(w, s)) => (Some(w), s),
        s => (None, Box::new(s.unwrap())),
    };
    for (r, refused) in [(2.21e-14, true), (2.23e-14, false)] {
        assert_eq!(run(&to(1.0), &Options { max_steps: 1, ..tol(r, 0.0) }).0, Some(if refused { Stop::ToleranceTooSmall } else { Stop::MaxSteps }));
    }
    let (t0, unit) = (2f64.powi(30), 2f64.powi(-18));
    let go = |first: f64| run(&Output::Steps { t0, end: t0 + 1.0, refine: 1 }, &Options { first_step: Some(first), max_steps: 1, ..tol(1e-3, 1e-3) }).1.steps[0].h;
    assert_eq!((go(0.5 * unit), go(2.0 * unit)), (unit, 2.0 * unit));
    // the default first step is 32 such units there, a thousandth of a short interval else
    let first = |t0: f64, span: f64, r: f64| run(&Output::Steps { t0, end: t0 + span, refine: 1 }, &Options { max_steps: 1, ..tol(r, r) }).1.steps[0].h;
    assert_eq!(first(t0, 0.001, 1e-3), 2.0 * unit);
    assert_eq!(first(0.0, 0.5, 1e-3), 1e-3 * 0.5);
}

/// The start: y = (1, 1.001), y' = (-2, -3) misses the second equation by 0.0978... of the scale of its tolerances; y = (1, 1),
/// y' = (-2.002, -3) with a larger atol the first by 0.0853...
#[test]
fn ratio_at_the_start() {
    let cases = [(1.001, -2.0, 1e-6, 0.097832032379272093), (1.0, -2.002, 1e-3, 0.085396367238537673)];
    for (mode, (y2, p1, atol, want)) in [Mode::Parts, Mode::Combined, Mode::Differences].into_iter().flat_map(|m| cases.map(|c| (m, c))) {
        let o = Options { rtol: Tol::Vector(vec![1e-4, 1e-2]), atol: Tol::Vector(vec![atol, 1e-5]), ..Options::default() };
        let run = |limit: f64| {
            let jac: Jacobian<Infallible> = match mode {
                Mode::Parts => Jacobian::Parts(Box::new(|_, y, _, a, b| { a.copy_from_slice(&[2.0 * y[1], 2.0 * y[0], -2.0 * y[0], 1.0]); b[0] = 1.0; Ok(Filled::Both) })),
                Mode::Combined => Jacobian::Combined(Box::new(|_, y, _, a, m| { m.copy_from_slice(&[2.0 * y[1] + a, 2.0 * y[0], -2.0 * y[0], 1.0]); Ok(()) })),
                Mode::Differences => Jacobian::Differences,
            };
            let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + 2.0 * y[0] * y[1]; r[1] = y[1] - y[0] * y[0]; Ok(()) };
            solve(f, jac, None, &[1.0, y2], &[p1, -3.0], &to(1.0), &Options { start_limit: limit, ..o.clone() })
        };
        let Err(Error::Inconsistent(s)) = run(0.999 * want) else { panic!() };
        rel(s.ratio, want, 1e-8, "ratio");
        assert_eq!(s.index, LocalIndex::One);
        let s = run(1.001 * want).unwrap();
        rel(s.start.ratio, want, 1e-8, "ratio");
        assert_eq!(s.start.index, LocalIndex::One);
    }
}

/// No size is refused that has an address: F is called with more unknowns, a wider band and more output times than an
/// earlier version took (2000; 2 10^7 numbers of a band; 2^27 numbers of output).
#[test]
fn sizes_are_not_bounded() {
    let run = |n: usize, matrix: Matrix, out: &Output| {
        solve(|_, _: &[f64], _: &[f64], _: &mut [f64]| Err("called"), Jacobian::Differences, None, &vec![1.0; n], &vec![0.0; n], out, &Options { matrix, ..Options::default() }).unwrap_err()
    };
    let band = |lower, upper| Matrix::Banded { lower, upper };
    let times = |m: usize| Output::Times((0..m).map(|i| i as f64).collect());
    assert_eq!(run(2001, Matrix::Dense, &to(1.0)), Error::User("called"));
    assert_eq!(run(20_000, band(400, 200), &to(1.0)), Error::User("called"));
    assert_eq!(run(2000, Matrix::Dense, &times(33_446)), Error::User("called"));
    assert_eq!(run(1_000_001, band(0, 0), &to(1.0)), Error::User("called"));
    assert_eq!(run(3, band(3, 0), &to(1.0)), Error::Input(BadInput::Value));
}

/// What a sink gets, in order.
#[derive(Default, PartialEq, Debug)]
struct Got {
    rows: Vec<(f64, Vec<f64>, Vec<f64>)>,
    events: Vec<(usize, f64)>,
    ends: Vec<f64>,
    enough: usize,
}
impl Sink<Infallible> for Got {
    fn row(&mut self, t: f64, y: &[f64], yp: &[f64]) -> R {
        self.rows.push((t, y.to_vec(), yp.to_vec()));
        Ok(())
    }
    fn event(&mut self, i: usize, t: f64, _: &[f64], _: &[f64]) -> R {
        self.events.push((i, t));
        Ok(())
    }
    fn step(&mut self, s: Step) -> Result<bool, Infallible> {
        assert_eq!((s.hist.len(), s.phi.len(), s.hist[0]), (s.info.order + 1, 2 * (s.info.order + 1), s.info.t));
        self.ends.push(s.end);
        Ok(self.ends.len() == self.enough)
    }
}

/// `solve_to` gives its sink what `solve` keeps, and ends where the sink wants; a terminal event in the first step ends
/// the run, or doesn't.
#[test]
fn sinks() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - y[1]; r[1] = p[1] + y[0]; Ok(()) };
    let event = |at: f64| Some(Events { specs: vec![EventSpec { terminal: true, direction: 0 }; 2], g: Box::new(move |t: f64, y: &[f64], _: &[f64], g: &mut [f64]| -> R { g[0] = t - at; g[1] = y[0]; Ok(()) }) });
    let go = |at: f64, out: &Output, o: &Options, enough: usize| {
        let mut got = Got { enough, ..Got::default() };
        let run = solve_to(f, Jacobian::Differences, event(at), &[0.5, 1.0], &[1.0, -0.5], out, o, &mut got, &|| false).unwrap();
        (run, got)
    };
    let o = Options { first_step: Some(1e-3), ..tol(1e-6, 1e-6) };
    for out in [to(5.0), Output::Steps { t0: 0.0, end: 5.0, refine: 3 }, Output::Times(vec![0.0, 0.1, 1.0, 5.0])] {
        let kept = solve(f, Jacobian::Differences, event(1e9), &[0.5, 1.0], &[1.0, -0.5], &out, &o).unwrap();
        let (run, got) = go(1e9, &out, &o, 0);
        assert_eq!((run.end, run.stats, run.start), (Ok(kept.end), kept.stats, kept.start));
        assert_eq!(kept.end, End::Event);
        assert_eq!(got.rows, kept.t.iter().zip(kept.y.iter().zip(&kept.yp)).map(|(t, (y, p))| (*t, y.clone(), p.clone())).collect::<Vec<_>>());
        assert_eq!(got.events, kept.events.iter().map(|e| (e.index, e.t)).collect::<Vec<_>>());
        assert_eq!((got.ends.len(), got.ends.last()), (kept.steps.len(), kept.t.last()));
    }
    let (run, got) = go(1e9, &to(5.0), &o, 7);
    assert_eq!((run.end, run.stats.steps, got.rows.len()), (Ok(End::Sink), 7, 8));
    // (the event is inside the first step, and the second one, a zero of y1, ends the run)
    let (run, got) = go(5e-4, &to(5.0), &o, 0);
    assert_eq!((run.end, run.stats.steps, got.events.len()), (Ok(End::Event), 1, 1));
    let (run, got) = go(5e-4, &to(5.0), &Options { first_step_ends: false, ..o }, 0);
    assert_eq!((run.end, got.events.len(), got.rows[1].0), (Ok(End::Event), 2, 1e-3));
    assert!(run.stats.steps > 1 && got.events[1].0 == 1);
}

/// `cancel` is asked in every part of the work: wherever it first says yes, the run ends there; and between two questions,
/// here with 60 unknowns, lie at most a few products of a matrix and a vector (none of the factorisations whole).
#[test]
fn cancels() {
    let n = 60;
    let asked = Cell::new(0usize);
    let run = |limit: usize, jac: bool| {
        asked.set(0);
        let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { for i in 0..n { r[i] = if i % 3 == 0 { y[i] - y[(i + 1) % n] } else { p[i] + p[(i + 1) % n] * 0.5 + y[i] } } Ok(()) };
        let j: Jacobian<Infallible> = if jac {
            Jacobian::Parts(Box::new(move |_, _, _, a, b| { for i in 0..n { a[i * n + i] = 1.0; if i % 3 == 0 { a[i * n + (i + 1) % n] = -1.0 } else { b[i * n + i] = 1.0; b[i * n + (i + 1) % n] = 0.5 } } Ok(Filled::Both) }))
        } else {
            Jacobian::Differences
        };
        let cancel = || { asked.set(asked.get() + 1); asked.get() > limit };
        solve_to(f, j, None, &vec![0.0; n], &vec![0.0; n], &to(1e-3), &Options::default(), &mut Nothing, &cancel).map(|r| r.stats.steps)
    };
    for jac in [true, false] {
        let steps = run(usize::MAX, jac).unwrap();
        let all = asked.get();
        assert!(steps > 0 && all > 4 * n, "{all}");
        for limit in 0..all {
            assert_eq!(run(limit, jac), Err(Error::Cancelled), "{limit}");
            assert_eq!(asked.get(), limit + 1);
        }
    }
}
struct Nothing;
impl Sink<Infallible> for Nothing {
    fn row(&mut self, _: f64, _: &[f64], _: &[f64]) -> R {
        Ok(())
    }
    fn event(&mut self, _: usize, _: f64, _: &[f64], _: &[f64]) -> R {
        Ok(())
    }
    fn step(&mut self, _: Step) -> Result<bool, Infallible> {
        Ok(false)
    }
}

/// A stop asked for in the middle ends the run at the next poll: within a step, and between two events.
#[test]
fn stops_when_asked() {
    // (the flag is this thread's own: the other tests don't see it)
    let stopped = |stop_at: usize, events: usize, fixed: bool| -> usize {
        let (flag, calls) = (Arc::new(AtomicBool::new(false)), Cell::new(0));
        let count = || { calls.set(calls.get() + 1); if calls.get() == stop_at { flag.store(true, Relaxed) } };
        let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { if events == 0 { count() } r[0] = p[0] + y[0]; Ok(()) };
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| sagebrush_interrupt::with_session_stop(flag.clone(), || {
            if fixed {
                return fixed_step(f, 0.0, 1e-3, 1_000_000, &[vec![1.0], vec![1.001]]).is_ok();
            }
            // (all the event functions change sign in the first step)
            let g = Events { specs: vec![EventSpec { terminal: false, direction: 0 }; events], g: Box::new(|t: f64, _: &[f64], _: &[f64], g: &mut [f64]| -> R { count(); g.fill(t.powi(3) - 1e-12); Ok(()) }) };
            solve(f, Jacobian::Differences, Some(g).filter(|_| events > 0), &[1.0], &[-1.0], &to(1.0), &Options { first_step: Some(1e-3), ..tol(1e-8, 1e-8) }).is_ok()
        })));
        assert!(r.unwrap_err().is::<sagebrush_interrupt::Interrupted>());
        calls.get()
    };
    assert!(stopped(40, 0, false) <= 45);
    assert!(stopped(40, 0, true) <= 45);
    // (two calls at the ends of the step; then location, one poll for each value)
    assert_eq!(stopped(10, 1000, false), 10);
}
