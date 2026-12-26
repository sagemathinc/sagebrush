//! The solver's numbers against the exact tableaux of check/, and orders measured on a real problem.
use ode_sdirk::{solve, Options, Output, Pair, Problem, Status, Tableau, Tol};
use sdirk_check::tableau::{close, esdirk43, esdirk54, of_doubles, tr_bdf2, Exact};

const PAIRS: [Pair; 3] = [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54];

fn exact(t: &Tableau) -> Exact {
    of_doubles(t.order, t.estimate_order, &t.c, &t.a, &t.d, &t.dense).unwrap()
}

/// Conditions on the doubles themselves, the second estimate and the dense output included.
#[test]
fn doubles() {
    for (pair, paper) in PAIRS.into_iter().zip([tr_bdf2(), esdirk43(), esdirk54()]) {
        let t = pair.tableau();
        let e = exact(&t);
        assert!(close(&e, &paper, 15), "{pair:?}");
        assert_eq!(e.conditions(13), Ok(()), "{pair:?}");
    }
}

/// Every single coefficient changed by 1e-10 of its size (at least 1e-11) is seen.
#[test]
fn a_changed_digit_is_seen() {
    let mut count = 0;
    for pair in PAIRS {
        let good = pair.tableau();
        assert_eq!(exact(&good).conditions(13), Ok(()));
        let mut change = |f: &dyn Fn(&mut Tableau) -> &mut f64| {
            let mut t = good.clone();
            let x = f(&mut t);
            *x += (x.abs() * 1e-10).max(1e-11);
            assert!(exact(&t).conditions(13).is_err());
            count += 1;
        };
        let s = good.c.len();
        for i in 1..s {
            change(&|t| &mut t.c[i]);
            for j in 0..=i {
                change(&|t| &mut t.a[i][j]);
            }
        }
        for k in 0..good.d.len() {
            for j in 0..s {
                change(&|t| &mut t.d[k][j]);
            }
        }
        for k in 0..good.dense.len() {
            for j in 0..s {
                change(&|t| &mut t.dense[k][j]);
            }
        }
    }
    println!("{count} changes, all seen");
}

/// The smooth non-autonomous problem: van der Pol, mu = 2, with a forcing cos t.
fn forced(t: f64, y: &[f64], o: &mut [f64]) -> Result<(), ()> {
    o[0] = y[1];
    o[1] = 2.0 * (1.0 - y[0] * y[0]) * y[1] - y[0] + t.cos();
    Ok(())
}

fn fixed(pair: Pair, m: usize, tf: f64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let o = Options { pair, rtol: Tol::Scalar(1e-11), atol: Tol::Scalar(1e-11), fixed_steps: Some(m), dense: true, ..Options::default() };
    let s = solve(&mut Problem::new(forced), &[1.0, 0.5], &Output::Steps(0.0, tf), &o).unwrap();
    assert_eq!(s.status, Status::Done);
    assert_eq!(s.stats.steps, m);
    let d = s.dense.unwrap();
    // in the middle of the steps
    let mut mid = vec![];
    for w in d.mesh().windows(2) {
        mid.extend(d.eval(0.37 * w[0] + 0.63 * w[1]).unwrap());
    }
    (s.y[2 * m..].to_vec(), mid, s.errors)
}

fn slope(e: &[f64]) -> f64 {
    (e[0] / e[1]).log2()
}

/// Global order 2, 4, 5 and the estimate's 3, 4, 5 when the step is halved.
#[test]
fn orders() {
    for (pair, m, order, estimate) in [(Pair::TrBdf2, 400, 2.0, 3.0), (Pair::Esdirk43, 80, 4.0, 4.0), (Pair::Esdirk54, 80, 5.0, 5.0)] {
        let best = fixed(Pair::Esdirk54, 3000, 3.0).0;
        let mut e = vec![];
        let mut est = vec![];
        for k in [1, 2, 4] {
            let (y, _, errors) = fixed(pair, k * m, 3.0);
            e.push((y[0] - best[0]).abs().max((y[1] - best[1]).abs()));
            est.push(errors.iter().sum::<f64>() / errors.len() as f64);
        }
        println!("{pair:?} global {:.3} {:.3} estimate {:.3} {:.3}", slope(&e), slope(&e[1..]), slope(&est), slope(&est[1..]));
        assert!((slope(&e[1..]) - order).abs() < 0.15, "{pair:?} {e:?}");
        assert!((slope(&est[1..]) - estimate).abs() < 0.1, "{pair:?} {est:?}");
    }
}

/// Dense output: local error of one step of order 4 (Hermite) and 5.
#[test]
fn dense_order() {
    for (pair, want) in PAIRS.into_iter().zip([3.0, 5.0, 5.0]) {
        let mut e = vec![];
        for h in [0.1, 0.05, 0.025] {
            let (_, mid, _) = fixed(pair, 1, h);
            let o = Options { pair: Pair::Esdirk54, rtol: Tol::Scalar(1e-12), atol: Tol::Scalar(1e-12), fixed_steps: Some(20), ..Options::default() };
            let s = solve(&mut Problem::new(forced), &[1.0, 0.5], &Output::Steps(0.0, 0.63 * h), &o).unwrap();
            e.push((mid[0] - s.y[40]).abs().max((mid[1] - s.y[41]).abs()));
        }
        println!("{pair:?} dense, local {:.3} {:.3}", slope(&e), slope(&e[1..]));
        assert!(slope(&e[1..]) > want - 0.3, "{pair:?} {e:?}");
    }
}

/// Prothero and Robinson, L = -1e6: the order drops, the error stays small (SPEC.md, "Not claimed").
#[test]
fn order_drops_on_stiff_problems() {
    for (pair, m) in PAIRS.into_iter().zip([20, 20, 20]) {
        let mut e = vec![];
        for k in [1, 2, 4] {
            let mut p = Problem::new(|t: f64, y: &[f64], o: &mut [f64]| {
                o[0] = -1e6 * (y[0] - t.cos()) - t.sin();
                Ok::<(), ()>(())
            });
            let o = Options { pair, rtol: Tol::Scalar(1e-13), atol: Tol::Scalar(1e-13), fixed_steps: Some(k * m), ..Options::default() };
            let s = solve(&mut p, &[1.0], &Output::Steps(0.0, 1.0), &o).unwrap();
            assert_eq!(s.status, Status::Done);
            e.push((s.y[k * m] - 1f64.cos()).abs());
        }
        println!("{pair:?} errors {:.2e} {:.2e} {:.2e}: slopes {:.2} {:.2}", e[0], e[1], e[2], slope(&e), slope(&e[1..]));
        assert!(e[0] < 1e-8);
    }
}
