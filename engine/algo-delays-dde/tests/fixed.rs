//! Fixed numbers. The constants below are not output of this crate: scripts/reference.py computes them with a second program for the method of SPEC.md, in
//! 40-digit arithmetic, and prints them in this form. They hold the mesh, y, y', the interpolant, the events and every counter, with each option that changes them.
//! The other tests here use closed forms, or limits that SPEC.md states.
use nu_ode_dde::*;

type R = Result<(), ()>;

struct Fixed {
    /// steps, rejected, failed, sweeps, f_calls, g_calls, history_calls
    stats: [usize; 7],
    end: f64,
    breaks: &'static [(f64, u8)],
    /// (index of the mesh point, t, y, y')
    mesh: &'static [(usize, f64, &'static [f64], &'static [f64])],
    /// t1, y1 and yp1 of the last step
    last: (f64, &'static [f64], &'static [f64]),
    /// (t, y, y') inside steps
    eval: &'static [(f64, &'static [f64], &'static [f64])],
    events: &'static [(f64, usize, &'static [f64])],
}

fn near(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-9 * b.abs() + 1e-12
}
fn all_near(a: &[f64], b: &[f64]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| near(*a, *b))
}

fn check(s: &Solution, w: &Fixed) {
    let c = s.stats;
    assert_eq!([c.steps, c.rejected, c.failed, c.sweeps, c.f_calls, c.g_calls, c.history_calls], w.stats);
    assert_eq!((s.step_count(), s.n(), s.start(), c.rtol_raised), (w.stats[0], w.last.1.len(), 0.0, false));
    assert!(near(s.end(), w.end) && s.status == if s.end() < w.last.0 - 1e-6 { Status::TerminalEvent } else { Status::Done });
    assert_eq!(s.breaks().iter().map(|b| (b.t, b.order)).collect::<Vec<_>>(), w.breaks);
    let (m, n) = (s.mesh(), s.n());
    assert!(m.t.len() == w.stats[0] + 1 && m.y.len() == n * m.t.len() && m.yp.len() == m.y.len() && m.t[0] == 0.0);
    for &(i, t, y, yp) in w.mesh {
        assert!(near(m.t[i], t) && all_near(&m.y[n * i..n * (i + 1)], y) && all_near(&m.yp[n * i..n * (i + 1)], yp), "{i}: {} {t}", m.t[i]);
        let (v, u) = (s.step(i).unwrap(), s.step(i - 1).unwrap());
        assert!(near(v.t0, t) && all_near(v.y0, y) && all_near(v.yp0, yp) && u.t1 == v.t0 && u.end == v.t0 && u.y1 == v.y0);
    }
    let v = s.step(s.step_count() - 1).unwrap();
    assert!(near(v.t1, w.last.0) && all_near(v.y1, w.last.1) && all_near(v.yp1, w.last.2) && v.end == s.end() && s.step(s.step_count()).is_none());
    for &(t, y, yp) in w.eval {
        for side in [Side::Left, Side::Right] {
            let (mut a, mut b) = (vec![0.0; n], vec![0.0; n]);
            assert!(s.eval(t, side, Some(&mut a), Some(&mut b)) && all_near(&a, y) && all_near(&b, yp), "{t}: {a:?} {b:?}");
        }
        let (a, b) = s.eval_many(&[t, t], None).unwrap();
        assert!(all_near(&a, &[y, y].concat()) && all_near(&b, &[yp, yp].concat()));
        // the last component alone
        let (a, b) = s.eval_many(&[t], Some(&[n - 1])).unwrap();
        assert!(all_near(&a, &y[n - 1..]) && all_near(&b, &yp[n - 1..]));
    }
    assert_eq!(s.events.len(), w.events.len());
    for (e, &(t, i, y)) in s.events.iter().zip(w.events) {
        assert!(near(e.t, t) && e.index == i && all_near(&e.y, y), "{e:?}");
    }
}

const MAX: Fixed = Fixed {
    stats: [80, 9, 0, 0, 271, 0, 90],
    end: 4.0,
    breaks: &[(0.0, 0), (2.5e-1, 1), (5.0e-1, 2), (7.5e-1, 3), (1.0, 1), (1.25, 2), (1.5, 3), (2.0, 2), (2.25, 3), (3.0, 3)],
    mesh: &[(1, 6.2124416684995815e-3, &[2.014591638243716, 1.0015587335040943], &[2.3227990386206875, 2.5696680871819388e-1]), (26, 1.3233367871952933, &[3.6707143690502021e-1, 3.1875379873192293e-1], &[-7.6804133665029824e-1, -1.3740449453124412]), (40, 2.1116400785207541, &[2.4381175729435838e-2, -1.2345470670396202e-1], &[-2.0066850719045818e-1, 3.3523503678777704e-1]), (79, 3.9685237537167856, &[5.2902792251140594e-2, -1.8315646926098439e-1], &[-1.9344150079319374e-1, 1.2542899185368169e-2])],
    last: (4.0, &[4.6745692043370275e-2, -1.8188283128236867e-1], &[-1.9751419171367459e-1, 6.83353876838229e-2]),
    eval: &[(3.75e-1, &[2.0820048234692207, 1.1795551561819619], &[-1.965443645248671, 4.4309021917696106e-1]), (2.5, &[-2.4453739295874889e-2, 8.1896618566102269e-2], &[-4.3315912765595663e-2, 5.7019975885779273e-1]), (3.96875, &[5.2859022872485625e-2, -1.8315358599307573e-1], &[-1.9347647617063384e-1, 1.2944968136975992e-2])],
    events: &[],
};
const TWO: Fixed = Fixed {
    stats: [76, 5, 0, 0, 245, 0, 83],
    end: 4.0,
    breaks: &[(0.0, 1), (2.5e-1, 2), (5.0e-1, 3), (1.0, 2), (1.25, 3), (2.0, 3)],
    mesh: &[(1, 7.3223236590745645e-3, &[1.011816463059228, 9.9450307044712147e-1], &[1.6012385691292304, -7.4621938450323778e-1]), (25, 1.3087140941429883, &[2.7389500203834069e-1, 2.1323382725726784e-1], &[-3.4560595922717444e-1, -1.03106162839229]), (38, 2.1078347769355412, &[3.4354832130405842e-2, -1.1724883030257994e-1], &[-2.0808246382067722e-1, 3.4863592050268367e-1]), (75, 3.9398439199892954, &[6.5045924914306655e-2, -1.7879719431320212e-1], &[-1.9231611211742744e-1, -4.0514628552318652e-2])],
    last: (4.0, &[5.3184204293449461e-2, -1.7802709585369017e-1], &[-2.0105190422151773e-1, 6.6077840124514995e-2]),
    eval: &[(3.75e-1, &[1.1945237731827565, 8.1784641121338812e-1], &[-8.1113538267478705e-1, -1.8619995987892468e-1]), (2.5, &[-1.7207197631019424e-2, 8.8878564172886047e-2], &[-4.3792485269334164e-2, 5.5997067921359381e-1]), (3.96875, &[5.9412035251783709e-2, -1.792274661418363e-1], &[-1.9726028004588044e-1, 1.0735027630095075e-2])],
    events: &[],
};
const RMS: Fixed = Fixed {
    stats: [59, 6, 0, 0, 198, 0, 87],
    end: 4.0,
    breaks: &[(0.0, 1), (2.5e-1, 2), (5.0e-1, 1), (7.5e-1, 2), (1.0, 2), (1.25, 3), (1.5, 2), (1.75, 3), (2.0, 3), (2.5, 3)],
    mesh: &[(1, 7.6781127007447637e-3, &[1.0123859451816616, 9.942376520190483e-1], &[1.5999952902405934, -7.457798406727573e-1]), (19, 1.0, &[4.2266775273031943e-1, 5.3348984029178687e-1], &[-7.5760990141812708e-1, -9.5022670951572883e-1]), (29, 1.6102300371021987, &[1.7321421457946588e-1, -4.8797972230172138e-2], &[-3.2888212202543238e-1, -6.4538651291053334e-1]), (58, 3.9547167331756709, &[6.2167514964887003e-2, -1.7920152864136453e-1], &[-1.9503874466251125e-1, -1.4177024622006066e-2])],
    last: (4.0, &[5.3186622013542208e-2, -1.7802493380493182e-1], &[-2.0105350114334718e-1, 6.6080759468185602e-2]),
    eval: &[(3.75e-1, &[1.194525763519439, 8.1784109817986554e-1], &[-8.1079010728880099e-1, -1.8630334748173485e-1]), (2.5, &[-1.7210513844115734e-2, 8.8892971565600309e-2], &[-4.3769361421542227e-2, 5.5992489743005223e-1]), (3.96875, &[5.941449833246443e-2, -1.7922563971742638e-1], &[-1.9726308598891826e-1, 1.0734771869561044e-2])],
    events: &[],
};
const SWEEPS: Fixed = Fixed {
    stats: [26, 1, 7, 57, 275, 0, 6],
    end: 3.0,
    breaks: &[(0.0, 1), (1.5625e-2, 2), (3.125e-2, 3)],
    mesh: &[(1, 1.5625e-2, &[9.8432414538896858e-1], &[-1.0097624464995043]), (8, 8.109784510755053e-1, &[-6.4391521700682677e-1], &[-1.2332633025552903]), (13, 1.4623466679786482, &[3.9905454747312712e-1], &[2.3691822884223209]), (25, 2.9008548716246096, &[4.5328751275040642e-2], &[2.8513432658182262])],
    last: (3.0, &[3.1711431333213718e-1], &[2.5593468962728368]),
    eval: &[(5.0e-1, &[9.5718238878907044e-2], &[-2.9287568269698881]), (2.75, &[-3.6713395457874026e-1], &[2.4505217986078653])],
    events: &[],
};
const EVENTS: Fixed = Fixed {
    stats: [84, 7, 0, 0, 275, 216, 1],
    end: 3.6652035547639543,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 1.0e-3, &[9.9999983333333333e-4, 9.999995e-1], &[9.999995e-1, -9.9999983333333333e-4]), (28, 1.2834943369366579, &[9.5900279234022829e-1, 2.8336266306853349e-1], &[2.8336266306853349e-1, -9.5900279234022829e-1]), (42, 1.7255429045040569, &[9.8804008122240271e-1, -1.5412856940941177e-1], &[-1.5412856940941177e-1, -9.8804008122240271e-1]), (83, 3.6166307445376823, &[-4.5736298389068534e-1, -8.892548598997395e-1], &[-8.892548598997395e-1, 4.5736298389068534e-1])],
    last: (3.672607166509429, &[-5.0639775273647069e-1, -8.6227350860466283e-1], &[-8.6227350860466283e-1, 5.0639775273647069e-1]),
    eval: &[(3.0, &[1.4111611861789889e-1, -9.8997216415793168e-1], &[-9.8997283045185936e-1, -1.4111202265525652e-1])],
    events: &[(0.0, 0, &[0.0, 1.0]), (1.5707958328842702, 1, &[9.9998955805060313e-1, -3.5825695938442338e-16]), (3.1415916650584386, 0, &[-7.2699341120512796e-16, -9.9997909431125811e-1]), (3.6652035547639543, 2, &[-5.0000000000000089e-1, -8.6599902764733094e-1])],
};
const FROM_ZERO: Fixed = Fixed {
    stats: [7, 0, 0, 0, 23, 0, 1],
    end: 1.0,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 1.0e-4, &[1.0e-4], &[1.0]), (2, 6.0e-4, &[6.0e-4], &[1.0]), (3, 3.1e-3, &[3.1e-3], &[1.0]), (6, 3.906e-1, &[3.906e-1], &[1.0])],
    last: (1.0, &[1.0], &[1.0]),
    eval: &[],
    events: &[],
};
const AT_REST: Fixed = Fixed {
    stats: [10, 0, 0, 0, 32, 0, 1],
    end: 1.0,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 1.0e-6, &[1.0], &[0.0]), (3, 3.1e-5, &[1.0], &[0.0]), (5, 7.81e-4, &[1.0], &[0.0]), (9, 4.88281e-1, &[1.0], &[0.0])],
    last: (1.0, &[1.0], &[0.0]),
    eval: &[],
    events: &[],
};
const NO_SLOPE_YET: Fixed = Fixed {
    stats: [7, 0, 0, 0, 23, 0, 1],
    end: 1.0,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 1.0e-4, &[1.000000005], &[1.0e-4]), (2, 6.0e-4, &[1.00000018], &[6.0e-4]), (3, 3.1e-3, &[1.000004805], &[3.1e-3]), (6, 3.906e-1, &[1.07628418], &[3.906e-1])],
    last: (1.0, &[1.5], &[1.0]),
    eval: &[],
    events: &[],
};
const FAST: Fixed = Fixed {
    stats: [34, 0, 0, 0, 104, 0, 1],
    end: 1.5625e-2,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 2.1544346900318837e-4, &[8.0609780849820886e-1], &[-8.0609780849820886e+2]), (11, 3.4862605361010398e-3, &[3.0422493074796761e-2], &[-3.0422493074796761e+1]), (17, 5.4487507763597506e-3, &[4.2587195090571588e-3], &[-4.2587195090571588]), (33, 1.4609810704618483e-2, &[1.7106685312306781e-7], &[-1.7106685312306781e-4])],
    last: (1.5625e-2, &[5.5722991979054172e-8], &[-5.5722991979054172e-5]),
    eval: &[],
    events: &[],
};
const BENT: Fixed = Fixed {
    stats: [13, 0, 0, 0, 41, 0, 1],
    end: 4.0,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 6.2996052494743658e-3, &[1.0008566965784788], &[2.6198420997897463e-1]), (4, 5.9528776273370534e-1, &[8.0933032868373423], &[2.3821510509348214e+1]), (6, 1.3952877627337053, &[3.9950511694315913e+1], &[5.5821510509348214e+1]), (12, 3.6976438813668527, &[2.7448838190700813e+2], &[1.4791575525467411e+2])],
    last: (4.0, &[3.2104e+2], &[1.6001e+2]),
    eval: &[],
    events: &[],
};
const TOO_LONG: Fixed = Fixed {
    stats: [42, 8, 0, 0, 151, 0, 1],
    end: 1.0,
    breaks: &[(0.0, 1)],
    mesh: &[(1, 6.5407621488302416e-3, &[7.2062824520269471e-1], &[-3.6024871497985905e+1]), (14, 9.191573284583034e-2, &[1.1447897090305162e-2], &[-4.8047912166942774e-1]), (21, 1.4375174980569749e-1, &[3.2187915119089114e-3], &[-1.7187825789748075e-2]), (41, 9.6224534983136527e-1, &[1.885077130431688e-2], &[1.9706784615521288e-2])],
    last: (1.0, &[1.9598668028064604e-2], &[2.006659859676979e-2]),
    eval: &[],
    events: &[],
};

fn opts(rtol: f64, atol: &[f64]) -> Options {
    Options { rtol, atol: atol.to_vec(), ..Options::default() }
}

/// y1' = -3 y1 y2(t-1) + y2(t-1/4) - y1/2, y2' = y1 - 2 y2(t-1/4) + sin(3t)/2, with phi = (1 + t/2, cos 2t)
fn pair(t: f64, y: &[f64], z: &[f64], d: &mut [f64]) -> R {
    d[0] = -3.0 * y[0] * z[1] + z[3] - y[0] / 2.0;
    d[1] = y[0] - 2.0 * z[3] + (3.0 * t).sin() / 2.0;
    Ok(())
}
fn wave(t: f64, y: &mut [f64]) -> R {
    y[0] = 1.0 + t / 2.0;
    y[1] = (2.0 * t).cos();
    Ok(())
}

#[test]
fn two_lags_in_each_norm() {
    for (w, o) in [
        (&MAX, Options { y0: Some(vec![2.0, 1.0]), ..opts(1e-4, &[1e-6, 1e-3]) }),
        (&TWO, Options { norm: Norm::Two, ..opts(1e-4, &[1e-5]) }),
        (&RMS, Options { norm: Norm::Rms, jumps: vec![Break { t: 0.5, order: 1 }], ..opts(1e-4, &[1e-5, 1e-4]) }),
    ] {
        let a = solve(Rhs::Lagged(&mut pair), Problem::new(2, &[1.0, 0.25], History::Function(&mut wave), 0.0, 4.0), &o).unwrap();
        check(&a, w);
        // the same numbers when f asks for the earlier values itself
        let mut f = |t: f64, y: &[f64], past: &mut Past<'_, ()>, d: &mut [f64]| -> R {
            let mut z = [0.0; 4];
            past.value(t - 1.0, &mut z[..2]);
            past.value(t - 0.25, &mut z[2..]);
            pair(t, y, &z, d)
        };
        let b = solve(Rhs::Past(&mut f), Problem::new(2, &[1.0, 0.25], History::Function(&mut wave), 0.0, 4.0), &o).unwrap();
        check(&b, w);
    }
}

#[test]
fn steps_longer_than_the_lag() {
    let mut f = |t: f64, _: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = -6.0 * z[0] + 5.0 * (4.0 * t).cos(); Ok(()) };
    let mut one = |_: f64, y: &mut [f64]| -> R { y[0] = 1.0; Ok(()) };
    let p = Problem::new(1, &[1.0 / 64.0], History::Function(&mut one), 0.0, 3.0);
    check(&solve(Rhs::Lagged(&mut f), p, &Options { max_step: Some(1.0), ..opts(1e-2, &[1e-3]) }).unwrap(), &SWEEPS);
}

#[test]
fn events_of_three_kinds() {
    let mut f = |_: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = y[1]; d[1] = -y[0]; Ok(()) };
    let mut g = |_: f64, y: &[f64], _: &[f64], v: &mut [f64]| -> R { v[0] = y[0]; v[1] = y[1]; v[2] = y[0] + 0.5; Ok(()) };
    let mut start = |_: f64, y: &mut [f64]| -> R { y[0] = 0.0; y[1] = 1.0; Ok(()) };
    let mut p = Problem::new(2, &[], History::Function(&mut start), 0.0, 8.0);
    p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[false, false, true], direction: &[0, -1, -1] });
    check(&solve(Rhs::Lagged(&mut f), p, &opts(1e-5, &[1e-7])).unwrap(), &EVENTS);
}

#[test]
fn the_first_steps_length() {
    type F = fn(f64, f64) -> f64;
    let d = Options::default;
    let long = || Options { max_step: Some(1.0), ..d() };
    for (w, f, y0, tf, o) in [
        (&FROM_ZERO, (|_, _| 1.0) as F, 0.0, 1.0, long()),
        (&AT_REST, |_, _| 0.0, 1.0, 1.0, long()),
        (&NO_SLOPE_YET, |t, _| t, 1.0, 1.0, long()),
        (&FAST, |_, y| -1000.0 * y, 1.0, 1.0 / 64.0, d()),
        (&BENT, |t, _| 0.01 + 40.0 * t, 1.0, 4.0, d()),
        (&TOO_LONG, |t, y| -50.0 * y + t, 1.0, 1.0, Options { initial_step: Some(1.0), ..long() }),
    ] {
        let mut rhs = |t: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = f(t, y[0]); Ok(()) };
        let mut start = |_: f64, y: &mut [f64]| -> R { y[0] = y0; Ok(()) };
        check(&solve(Rhs::Lagged(&mut rhs), Problem::new(1, &[], History::Function(&mut start), 0.0, tf), &o).unwrap(), w);
    }
}

/// y' = 0 from y(0) = y0, to t = 1.
fn still(lags: &[f64], y0: &[f64], o: &Options) -> Result<Solution, Error<()>> {
    let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> R { d.fill(0.0); Ok(()) };
    solve(Rhs::Lagged(&mut f), Problem::new(y0.len(), lags, History::Constant(y0), 0.0, 1.0), o)
}

/// The limits SPEC.md states ("Input rules", "Output"), each on both sides.
#[test]
fn stated_limits() {
    let d = Options::default();
    let eps = f64::EPSILON;
    assert!(still(&[100.5 * eps], &[1.0], &Options { max_steps: 1, ..d.clone() }).is_ok());
    assert!(matches!(still(&[99.5 * eps], &[1.0], &d), Err(Error::Input(_))));
    // 1e300 is the largest usable value
    assert_eq!(still(&[], &[1e300], &d).unwrap().status, Status::Done);
    let s = still(&[], &[1.001e300], &d).unwrap();
    assert_eq!((s.status, s.end()), (Status::NonFinite, 0.0));
    // rtol is raised below 100 eps, not at it, and not from 0
    for (rtol, raised) in [(99.0 * eps, true), (100.0 * eps, false), (0.0, false)] {
        assert_eq!(still(&[], &[1.0], &Options { rtol, ..d.clone() }).unwrap().stats.rtol_raised, raised);
    }
    // 4n + 3 numbers for a step; n (lags + 16) at least
    let steps = |max_stored: usize| still(&[], &[1.0; 5], &Options { max_stored, ..d.clone() }).map(|s| (s.status, s.step_count()));
    let all = still(&[], &[1.0; 5], &d).unwrap().step_count();
    assert_eq!(steps(23 * all), Ok((Status::Done, all)));
    assert_eq!(steps(23 * all - 1), Ok((Status::MemoryLimit, all - 1)));
    assert!(steps(80).is_ok() && matches!(steps(79), Err(Error::Input(_))));
}

#[test]
fn defaults_and_small_functions() {
    let want = Options {
        rtol: 1e-3, atol: vec![1e-6], norm: Norm::Max, max_step: None, initial_step: None, y0: None, jumps: vec![],
        max_steps: usize::MAX, max_breaks: usize::MAX, max_stored: usize::MAX, pause: usize::MAX,
    };
    let mut o = Options::default();
    assert_eq!(o, want);
    o.set_jumps(&[1.0, 2.0, 3.0], 2.0);
    assert_eq!(o.jumps, [Break { t: 1.0, order: 0 }, Break { t: 2.0, order: 0 }, Break { t: 3.0, order: 1 }]);
    let p: Problem<'_, ()> = Problem::new(2, &[3.0], History::Constant(&[4.0, 5.0]), 6.0, 7.0);
    assert!((p.n, p.lags, p.t0, p.tf) == (2, &[3.0][..], 6.0, 7.0) && matches!(p.history, History::Constant(&[4.0, 5.0])));
    assert!(p.prior.is_none() && p.events.is_none() && p.on_step.is_none());
    // outside the range, or an index too large: nothing is written
    let s = still(&[], &[1.0], &o).unwrap();
    let mut y = [7.0];
    assert!(!s.eval(1.5, Side::Left, Some(&mut y), None) && !s.eval(f64::NAN, Side::Right, Some(&mut y), None) && y == [7.0]);
    assert!(s.eval_many(&[0.5, -0.1], None).is_none() && s.eval_many(&[0.5], Some(&[1])).is_none());
}

/// `Past::value` for y = (1 + t, 2 - t), of which it is to fill fewer or more than two entries.
#[test]
fn past_values_of_any_length() {
    let mut phi = |t: f64, y: &mut [f64]| -> R { y[0] = 1.0 + t; y[1] = 2.0 - t; Ok(()) };
    let mut f = |t: f64, _: &[f64], past: &mut Past<'_, ()>, d: &mut [f64]| -> R {
        for s in [t - 5.0, t - 0.5, 0.25 * t, t] {
            let (mut one, mut two, mut three) = ([9.0], [9.0; 2], [9.0; 3]);
            past.value(s, &mut one);
            past.value(s, &mut two);
            past.value(s, &mut three);
            assert!((two[0] - 1.0 - s).abs() < 1e-14 && (two[1] - 2.0 + s).abs() < 1e-14, "{t} {s} {two:?}");
            assert!(one == two[..1] && three[..2] == two && three[2] == 9.0);
        }
        d[0] = 1.0;
        d[1] = -1.0;
        Ok(())
    };
    // (without initial_step there is one call before the first step, in which a value between t0 and t is only a guess, y(t0))
    let o = Options { initial_step: Some(0.1), ..Options::default() };
    let s = solve(Rhs::Past(&mut f), Problem::new(2, &[0.5], History::Function(&mut phi), 0.0, 3.0), &o).unwrap();
    assert!(s.status == Status::Done && all_near(&s.eval_many(&[3.0], None).unwrap().0, &[4.0, -1.0]));
}
