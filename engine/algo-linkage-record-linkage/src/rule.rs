use crate::{reserve, sort, tick, Cancel, Error, Model, PatternCounts, Sum};

/// The Fellegi-Sunter rule for given error rates.
#[derive(Debug, Clone, PartialEq)]
pub struct Rule {
    /// Probabilities of link, review, non-link for each pattern.
    pub actions: Vec<[f64; 3]>,
    /// P(link | U), at most mu.
    pub false_links: f64,
    /// P(non-link | M), at most lambda.
    pub missed: f64,
    /// P(review | M).
    pub review_m: f64,
    /// P(review | U).
    pub review_u: f64,
    /// Least log2(m/u) of a pattern that may be linked.
    pub upper: Option<f64>,
    /// Largest log2(m/u) of a pattern that may be a non-link.
    pub lower: Option<f64>,
    /// The wanted rates can be met without review.
    pub overlap: bool,
}

/// From the front of `order`, how much of each pattern can be taken before
/// its cost sums to `budget`.
fn take(order: &[usize], cost: &[f64], budget: f64, split: bool) -> Vec<f64> {
    let mut share = vec![0.0; cost.len()];
    let mut used = Sum::default();
    for g in order {
        let mut next = used;
        next.add(cost[*g]);
        if next.get() <= budget * (1.0 + 1e-12) {
            share[*g] = 1.0;
            used = next;
        } else {
            if split {
                share[*g] = ((budget - used.get()) / cost[*g]).clamp(0.0, 1.0);
            }
            break;
        }
    }
    share
}

/// The optimal linkage rule at the levels `mu` and `lambda`; `m` and `u` are
/// the probabilities of the patterns up to a common factor each.
pub fn decision_rule(m: &[f64], u: &[f64], mu: f64, lambda: f64, randomised: bool, cancel: Cancel) -> Result<Rule, Error> {
    if m.len() != u.len() || m.is_empty() {
        return Err(Error::Shape("masses of the patterns"));
    }
    if !(0.0..=1.0).contains(&mu) || !(0.0..=1.0).contains(&lambda) {
        return Err(Error::Range("error rates must be in [0, 1]"));
    }
    let normal = |v: &[f64]| -> Result<Vec<f64>, Error> {
        let mut s = Sum::default();
        v.iter().for_each(|x| s.add(*x));
        if v.iter().any(|x| !(*x >= 0.0)) || !(s.get() > 0.0 && s.get().is_finite()) {
            return Err(Error::Range("masses must be >= 0 with a positive finite sum"));
        }
        Ok(v.iter().map(|x| x / s.get()).collect())
    };
    let (m, u) = (normal(m)?, normal(u)?);
    let mut order: Vec<usize> = (0..m.len()).filter(|g| m[*g] > 0.0 || u[*g] > 0.0).collect();
    // division rounds monotonically, so no quotient orders two patterns wrongly;
    // u/m decides where m/u is infinite, by overflow or because u = 0
    let by_ratio = |a: &usize, b: &usize| {
        let q = |x: &[f64], y: &[f64], g: usize| x[g] / y[g];
        q(&m, &u, *b).total_cmp(&q(&m, &u, *a)).then(q(&u, &m, *a).total_cmp(&q(&u, &m, *b))).then(a.cmp(b))
    };
    sort(&mut order, &by_ratio, cancel)?;
    let link = take(&order, &u, mu, randomised);
    order.reverse();
    let mut non = take(&order, &m, lambda, randomised);
    let overlap = order.iter().any(|g| link[*g] + non[*g] > 1.0 + 1e-12);
    if overlap {
        order.iter().for_each(|g| non[*g] = 1.0 - link[*g]);
    }
    let actions: Vec<[f64; 3]> = link.iter().zip(&non).map(|(a, c)| [*a, (1.0 - a - c).max(0.0), *c]).collect();
    let mass = |k: usize, w: &[f64]| {
        let mut s = Sum::default();
        actions.iter().zip(w).for_each(|(a, x)| s.add(a[k] * x));
        s.get()
    };
    let ratio = |g: &usize| m[*g].log2() - u[*g].log2();
    Ok(Rule {
        false_links: mass(0, &u),
        missed: mass(2, &m),
        review_m: mass(1, &m),
        review_u: mass(1, &u),
        upper: order.iter().filter(|g| link[**g] > 0.0).map(ratio).reduce(f64::min),
        lower: order.iter().filter(|g| non[**g] > 0.0).map(ratio).reduce(f64::max),
        overlap,
        actions,
    })
}

/// Codes, m and u masses of all patterns without missing fields.
pub fn pattern_space(model: &Model, max_patterns: usize, cancel: Cancel) -> Result<Vec<(u64, f64, f64)>, Error> {
    model.check()?;
    let levels = model.levels();
    let n: u64 = levels.iter().map(|l| *l as u64).product();
    if n > max_patterns as u64 {
        return Err(Error::TooLarge("number of patterns"));
    }
    let mut out = reserve(n as usize)?;
    for mut x in 0..n {
        tick(x as usize, cancel)?;
        let (mut code, mut place, mut pm, mut pu) = (0, 1, 1.0, 1.0);
        for f in &model.fields {
            let l = x % f.m.len() as u64;
            x /= f.m.len() as u64;
            code += place * (l + 1);
            place *= f.m.len() as u64 + 1;
            pm *= f.m[l as usize];
            pu *= f.u[l as usize];
        }
        out.push((code, pm, pu));
    }
    Ok(out)
}

/// Codes and estimated m and u masses of the patterns seen: the counts split
/// by the posterior, each class divided by its sum.
pub fn estimated_masses(counts: &PatternCounts, model: &Model, cancel: Cancel) -> Result<Vec<(u64, f64, f64)>, Error> {
    if model.levels() != counts.levels() {
        return Err(Error::Shape("model and counts have different levels"));
    }
    let mut out = reserve(counts.items().len())?;
    for (k, (code, c)) in counts.items().iter().enumerate() {
        tick(k, cancel)?;
        if *c > 0.0 {
            let w = model.score(&PatternCounts::decode(counts.levels(), *code)?)?;
            out.push((*code, c * w.posterior, c * model.complement(w.weight)));
        }
    }
    let (sm, su) = out.iter().fold((0.0, 0.0), |s, x| (s.0 + x.1, s.1 + x.2));
    if !(sm > 0.0 && su > 0.0) {
        return Err(Error::Numerical("a class has no mass"));
    }
    out.iter_mut().for_each(|x| *x = (x.0, x.1 / sm, x.2 / su));
    Ok(out)
}
