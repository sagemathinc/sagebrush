//! Compares every claim of a solution with mip-check.
use mip_bb::*;
use mip_check as chk;

pub fn model<'a>(p: &'a Problem, integer: &'a [bool]) -> chk::Model<'a> {
    chk::Model {
        m: p.m, n: p.n, colptr: &p.colptr, rowind: &p.rowind, values: &p.values, c: &p.c,
        rl: &p.rl, ru: &p.ru, l: &p.l, u: &p.u, integer,
    }
}

pub fn convert(t: &Tree) -> chk::Tree {
    let node = |n: &TreeNode| chk::Node {
        fixing: n.fixing.as_ref().map(|f| (f.y, f.cuts.iter().map(|c| (c.var, c.upper, c.at)).collect())),
        body: match n.body {
            Body::Split { var, at, down, up } => chk::Body::Split { var, at, down, up },
            Body::Leaf { y, infeasible, bound } => chk::Body::Leaf { y, infeasible, bound },
        },
    };
    chk::Tree { nodes: t.nodes.iter().map(node).collect(), vectors: t.vectors.clone() }
}

/// What was verified, or what is wrong.
pub fn judge(p: &Problem, integer: &[bool], s: &Solution, o: &Options) -> Result<String, String> {
    let m = model(p, integer);
    let mut said = String::new();
    if s.bound.is_nan() || s.gap.is_nan() || s.objective.is_nan() {
        return Err("NaN".into());
    }
    if let Some(x) = &s.x {
        chk::point(&m, x, s.objective, 1e-7)?;
        chk::point(&m, x, s.objective, s.violation)?;
        said += "point";
        if s.bound > s.objective {
            return Err("bound above the incumbent".into());
        }
        let gap = (s.objective - s.bound) / s.objective.abs().max(1e-10);
        if !(gap == s.gap || (gap - s.gap).abs() <= 1e-15 * gap) {
            return Err("the gap is wrong".into());
        }
        // SPEC.md, "Statuses": what counts as closed. Whole costs on integer variables leave no room for rounding.
        let whole = p.c.iter().zip(integer).all(|(c, i)| *c == 0.0 || (*i && c.fract() == 0.0 && c.abs() < 4e15));
        let floor = if whole && s.objective.abs() < 2e15 { 0.0 } else { 1e-9 * s.objective.abs() };
        let target = (o.gap_rel * s.objective.abs().max(1e-10)).max(o.gap_abs).max(floor);
        if s.status == Status::Optimal && !(s.objective - s.bound <= target) {
            return Err(format!("OPTIMAL with gap {}", s.gap));
        }
    } else if s.objective != f64::INFINITY || s.status == Status::Optimal {
        return Err("no point".into());
    }
    if s.status == Status::Infeasible && (s.bound != f64::INFINITY || s.x.is_some()) {
        return Err("INFEASIBLE with a point or a bound".into());
    }
    if o.safe && matches!(s.status, Status::Optimal | Status::Infeasible) && !s.proved {
        return Err("not proved in safe mode".into());
    }
    if let (true, Some(t)) = (s.proved, &s.tree) {
        chk::tree(&m, &convert(t), s.bound)?;
        said += " tree";
    }
    if let Some((d, _, defect)) = &s.ray {
        if (*defect == 0.0) != (s.status == Status::UnboundedRelaxation) {
            return Err("defect and status disagree".into());
        }
        if *defect == 0.0 {
            chk::ray(&m, d)?;
            said += " ray";
        }
    }
    Ok(said)
}
