//! The one place that hands an answer of lp-dual to lp-check: every number that the answer states goes along. Used by
//! the tests and by examples/run.rs.
use lp_check::{BasisTest, Lp, Point, Side};
use lp_dual::{Options, Problem, Proof, Solution, Status, VarStatus};

/// A short description of what was proved, or what is wrong. LIMIT, CANCELLED and NUMERICAL claim nothing about the
/// problem, but their numbers and their basis are checked all the same.
pub fn judge(p: &Problem, s: &Solution, o: &Options) -> Result<String, String> {
    let (c, rl, ru) = (&p.c, &p.rl, &p.ru);
    let q = Lp { m: p.m, n: p.n, colptr: &p.colptr, rowind: &p.rowind, values: &p.values, c, rl, ru, l: &p.l, u: &p.u };
    let side: Vec<Side> = s
        .basis
        .cols
        .iter()
        .chain(&s.basis.rows)
        .map(|b| match b {
            VarStatus::Basic => Side::Basic,
            VarStatus::AtLower => Side::Lower,
            VarStatus::AtUpper => Side::Upper,
            VarStatus::Free => Side::Free,
        })
        .collect();
    let r = &s.residuals;
    let at = Point {
        x: &s.x,
        y: &s.y,
        z: &s.z,
        side: &side,
        objective: s.objective,
        primal: r.primal,
        dual: r.dual,
        gap: r.gap,
    };
    // Three infinite residuals say that x, y, z and the objective mean nothing.
    let state = || {
        if [r.primal, r.dual, r.gap] == [f64::INFINITY; 3] {
            q.overflowed(&at).map(|_| BasisTest::Untested)
        } else {
            q.state(&at)
        }
    };
    let basis = |b: BasisTest| match b {
        BasisTest::Nonsingular => "",
        BasisTest::Singular => " basis-singular",
        BasisTest::Untested => " basis-untested",
    };
    match (s.status, &s.proof) {
        (Status::Optimal, Proof::None) => {
            let b = q.optimal(&at, o.primal_tol, o.dual_tol)?;
            Ok(format!("ok gap={:.1e}{}", r.gap, basis(b)))
        }
        (Status::Infeasible, Proof::Farkas { y, z, margin, radius }) if *radius == f64::INFINITY => {
            q.farkas(y, z, *margin, *radius)?;
            Ok(format!("ok proved{}", basis(state()?)))
        }
        (Status::InfeasibleWithin, Proof::Farkas { y, z, margin, radius }) if *radius >= 1e7 && radius.is_finite() => {
            q.farkas(y, z, *margin, *radius)?;
            Ok(format!("ok radius={radius:.1e}{}", basis(state()?)))
        }
        (Status::Infeasible, Proof::CrossedRow(i)) => q.crossed(p.n.saturating_add(*i), &at).map(|_| "ok crossed".into()),
        (Status::Infeasible, Proof::CrossedCol(j)) if *j < p.n => q.crossed(*j, &at).map(|_| "ok crossed".into()),
        (Status::Unbounded, Proof::Ray { d, cost, defect }) => {
            let b = q.unbounded(&at, o.primal_tol, (d, *cost, *defect), true)?;
            Ok(format!("ok ray{}", basis(b)))
        }
        (Status::NearUnbounded, Proof::Ray { d, cost, defect }) => {
            let b = q.unbounded(&at, o.primal_tol, (d, *cost, *defect), false)?;
            Ok(format!("ok defect={defect:.1e}{}", basis(b)))
        }
        (Status::Limit | Status::Cancelled | Status::Numerical, Proof::None) => {
            let b = state()?;
            Ok(format!("no answer, residuals {:.1e} {:.1e}{}", r.primal, r.dual, basis(b)))
        }
        other => Err(format!("status and proof do not go together: {other:?}")),
    }
}
