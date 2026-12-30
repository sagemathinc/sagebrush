#![allow(dead_code, unused_imports)]
#[path = "../check/verify.rs"]
pub mod verify;
use nu_cone_sdp_ipm::{solve, Block, Certificate, Entry, Options, Problem, Solution, Status};
pub use verify::{Data, Item, Rng};

pub fn problem(d: &Data) -> Problem {
    let blocks: Vec<Block> = d.shape.iter().map(|&(n, diag)| if diag { Block::Diag(n) } else { Block::Dense(n) }).collect();
    let e: Vec<Entry> = d.items.iter().map(|&(mat, block, row, col, value)| Entry { mat, block, row, col, value }).collect();
    Problem::new(&blocks, &d.b, &e).unwrap()
}

pub fn data(shape: &[(usize, bool)], b: &[f64], items: &[Item]) -> Data {
    Data { shape: shape.to_vec(), b: b.to_vec(), items: items.to_vec() }
}

/// solves and checks the claim that is made, by the independent checker
pub fn solved(d: &Data) -> Solution {
    let s = solve(&problem(d), &Options::default(), &|| false).unwrap();
    claim(d, &s).unwrap_or_else(|e| panic!("{:?}: {e}", s.status));
    s
}

pub fn claim(d: &Data, s: &Solution) -> Result<(), String> {
    claim_at(d, s, 1e-8)
}

/// every claim of a solution: its measures, its status, its certificate
pub fn claim_at(d: &Data, s: &Solution, tol: f64) -> Result<(), String> {
    let (x, z) = (verify::unpack(&d.shape, &s.x).ok_or("shape of X")?, verify::unpack(&d.shape, &s.s).ok_or("shape of S")?);
    let want = d.measures(&x, &s.y, &z);
    let m = &s.measures;
    // the error that sums in twofold precision may have by themselves (SPEC.md, section 3): (N u)^2 times the sum of the
    // absolute values of the N terms. It shows only where terms above 1e20 cancel
    let (norms, (beta, gamma)) = (d.norms(), d.units());
    let twofold = |n: usize, terms: f64| ((n + 2) as f64 * f64::EPSILON).powi(2) * terms;
    let (mut ax, mut slack) = (vec![0.0; d.b.len() + 1], 0.0);
    for &(k, b, i, j, v) in &d.items {
        ax[k] += 2.0 * (v * x[b][i][j]).abs();
        slack += 2.0 * (v * if k == 0 { 1.0 } else { s.y[k - 1] }).abs();
    }
    let all = d.items.len() * 2;
    let by: f64 = d.b.iter().zip(&s.y).map(|(b, y)| (b * y).abs()).sum();
    let xs: f64 = x.iter().flatten().flatten().zip(z.iter().flatten().flatten()).map(|(x, z)| (x * z).abs()).sum();
    let den = 1.0 + want[7].abs() + want[8].abs();
    let room = [ax[1..].iter().sum(), slack, ax[0] + by, xs, ax[1..].iter().zip(&norms[1..]).map(|(t, a)| t / a).sum::<f64>() / beta, slack / gamma];
    let room = [room[0], room[1], room[2] / den, room[3] / den, room[4], room[5]].map(|t| twofold(all, t));
    for (k, got) in [m.dimacs[0], m.dimacs[2], m.dimacs[4], m.dimacs[5], m.primal_residual, m.dual_residual].into_iter().enumerate() {
        if !((got - want[k]).abs() <= 1e-9 * want[k].abs() + 1e-17 + room[k]) {
            return Err(format!("measure {k}: reported {got:e}, exact {:e}", want[k]));
        }
    }
    if m.dimacs[1] != 0.0 || m.dimacs[3] != 0.0 {
        return Err("e2 or e4 is not 0".into());
    }
    let size = |m: &verify::Mat| m.iter().flatten().flatten().fold(0.0f64, |s, v| s.hypot(*v));
    // objectives: the rounding of a sum in twofold precision
    let terms: f64 = d.items.iter().filter(|e| e.0 == 0).map(|&(_, b, i, j, v)| 2.0 * (v * x[b][i][j]).abs()).sum();
    for (name, got, want, room) in [
        ("<C,X>", s.primal_objective, want[7], 1e-28 * terms), ("b'y", s.dual_objective, want[8], 1e-28 * by),
        ("|X|", m.primal_size, size(&x) / beta, 0.0), ("|S|", m.dual_size, size(&z) / gamma, 0.0),
    ] {
        if !((got - want).abs() <= 1e-12 * want.abs() + room + 1e-300) {
            return Err(format!("{name}: reported {got:e}, exact {want:e}"));
        }
    }
    if s.dual_interior.as_ref().is_some_and(|y| !d.dual_feasible(y)) {
        return Err("dual_interior is not feasible".into());
    }
    let within = d.check_optimal(&s.x, &s.y, &s.s, 1.0001 * tol);
    match (&s.status, &s.certificate) {
        (Status::Optimal, None) => {
            let (p, q) = within?;
            let inner = s.dual_interior.as_ref().ok_or("Optimal without an interior point")?;
            if !s.primal_interior {
                return Err("Optimal without an interior point".into());
            }
            d.check_value(p.max(q), &s.y, inner, tol)
        }
        (Status::IllPosed, None) => within.map(|_| ()),
        (Status::PrimalInfeasible, Some(Certificate::Primal { y, shortfall, proved })) => {
            if *shortfall * beta > tol || *proved != (*shortfall == 0.0) {
                return Err(format!("shortfall {shortfall:e}, proved {proved}"));
            }
            d.check_primal_infeasible(y, *shortfall)
        }
        (Status::DualInfeasible, Some(Certificate::Dual { x, shortfall })) => {
            if !(*shortfall * gamma <= tol) {
                return Err(format!("shortfall {shortfall:e}"));
            }
            d.check_dual_infeasible(x, *shortfall)
        }
        (Status::Stalled | Status::IterationLimit, None) => {
            // 0.99: a case on the border may be judged differently
            if d.check_optimal(&s.x, &s.y, &s.s, 0.99 * tol).is_ok() { Err(format!("{:?}, but the tolerances hold", s.status)) } else { Ok(()) }
        }
        _ => Err("status without its certificate".into()),
    }
}

pub fn optimal(d: &Data, value: f64) -> Solution {
    let s = solved(d);
    assert_eq!(s.status, Status::Optimal, "{:?}", s.measures);
    let t = 3e-8 * (1.0 + value.abs());
    assert!((s.primal_objective - value).abs() < t && (s.dual_objective - value).abs() < t, "{} {} {value}", s.primal_objective, s.dual_objective);
    s
}
