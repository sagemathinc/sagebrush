//! Independent check of a claimed knapsack result. Shares no code with the solver.

/// `bounds[j] = None` means no bound.
#[derive(Clone, Debug)]
pub struct Instance {
    pub profits: Vec<u64>,
    pub weights: Vec<u64>,
    pub bounds: Vec<Option<u64>>,
    pub capacity: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Label {
    Optimal,
    Approximate,
    Limit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    Greedy,
    Core,
    WeightTable,
    ProfitTable,
}

/// What was asked of the solver.
#[derive(Clone, Copy, Debug)]
pub struct Request {
    pub canonical: bool,
    /// `None`: the solver chooses.
    pub method: Option<How>,
    pub work_limit: u64,
    /// A work or memory limit was set that may end the search early.
    pub limited: bool,
    /// The approximation was called with eps = num/den.
    pub eps: Option<(u64, u64)>,
    /// The callback returned true at some call.
    pub cancelled: bool,
}

/// An error returned by the solver.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    Length,
    TooManyItems,
    Epsilon,
    Unbounded(usize),
    Overflow,
    Cancelled,
}

#[derive(Clone, Debug)]
pub struct Claim {
    pub value: u128,
    pub x: Vec<u64>,
    pub weight: u64,
    pub label: Label,
    pub upper_bound: u128,
    pub canonical: bool,
    pub method: How,
    pub work: u64,
}

/// Optimum and canonical solution from a second method.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Truth {
    pub value: u128,
    pub weight: u64,
    pub x: Option<Vec<u64>>,
}

impl Instance {
    pub fn len(&self) -> usize {
        self.profits.len()
    }
    pub fn is_empty(&self) -> bool {
        self.profits.is_empty()
    }
    /// Largest useful count of an item; `None` if the profit is unbounded.
    pub fn limit(&self, j: usize) -> Option<u64> {
        if self.profits[j] == 0 {
            return Some(0);
        }
        let b = self.bounds[j];
        match self.capacity.checked_div(self.weights[j]) {
            Some(q) => Some(b.map_or(q, |b| b.min(q))),
            None => b,
        }
    }
}

/// Feasible, sums right, conventions respected, linear bound and label consistent. Does not prove optimality.
pub fn certificate(inst: &Instance, c: &Claim) -> Result<(), String> {
    if c.x.len() != inst.len() {
        return Err("length of x".into());
    }
    let (mut value, mut weight) = (0u128, 0u128);
    for j in 0..inst.len() {
        if inst.bounds[j].is_some_and(|b| c.x[j] > b) {
            return Err(format!("item {j} over its bound"));
        }
        if c.x[j] > 0 && (inst.profits[j] == 0 || inst.weights[j] > inst.capacity) {
            return Err(format!("item {j} must not be taken"));
        }
        if inst.weights[j] == 0 && inst.limit(j) != Some(c.x[j]) {
            return Err(format!("item {j} has weight 0 and must be at its bound"));
        }
        value = value.checked_add(inst.profits[j] as u128 * c.x[j] as u128).ok_or("value overflows")?;
        weight = weight.checked_add(inst.weights[j] as u128 * c.x[j] as u128).ok_or("weight overflows")?;
    }
    if weight > inst.capacity as u128 {
        return Err(format!("weight {weight} over capacity {}", inst.capacity));
    }
    if value != c.value || weight != c.weight as u128 {
        return Err("value or weight does not match x".into());
    }
    if c.upper_bound < c.value {
        return Err("upper bound below value".into());
    }
    if c.value > linear_bound(inst) {
        return Err("value above the linear bound".into());
    }
    if c.label == Label::Optimal && c.upper_bound != c.value {
        return Err("optimal, but the upper bound is open".into());
    }
    if c.canonical && c.label != Label::Optimal {
        return Err("canonical, but not optimal".into());
    }
    Ok(())
}

/// Compare a claim that passes [`certificate`] with the truth.
pub fn against(inst: &Instance, c: &Claim, t: &Truth) -> Result<(), String> {
    certificate(inst, c)?;
    if c.value > t.value {
        return Err(format!("value {} above the optimum {}", c.value, t.value));
    }
    if c.label == Label::Optimal && c.value != t.value {
        return Err(format!("labelled optimal with {}, optimum {}", c.value, t.value));
    }
    if c.upper_bound < t.value {
        return Err(format!("upper bound {} below the optimum {}", c.upper_bound, t.value));
    }
    if c.canonical {
        if c.weight != t.weight {
            return Err(format!("canonical with weight {}, least is {}", c.weight, t.weight));
        }
        if t.x.as_ref().is_some_and(|x| *x != c.x) {
            return Err("not the canonical solution".into());
        }
    }
    Ok(())
}

/// The product as three 64-bit digits, highest first.
fn product(a: u128, b: u64) -> [u64; 3] {
    let low = (a as u64) as u128 * b as u128;
    let mid = (a >> 64) * b as u128 + (low >> 64);
    [(mid >> 64) as u64, mid as u64, low as u64]
}

/// `value >= (1 - num/den) * optimum`, exactly.
pub fn ratio_holds(value: u128, optimum: u128, num: u64, den: u64) -> bool {
    product(value, den) >= product(optimum, den - num)
}

/// The error that the input alone forces, before any search.
pub fn forced_error(inst: &Instance, eps: Option<(u64, u64)>) -> Option<Refusal> {
    if inst.weights.len() != inst.len() || inst.bounds.len() != inst.len() {
        return Some(Refusal::Length);
    }
    if inst.len() > 1 << 26 {
        return Some(Refusal::TooManyItems);
    }
    if eps.is_some_and(|(a, b)| a == 0 || a >= b) {
        return Some(Refusal::Epsilon);
    }
    if let Some(j) = (0..inst.len()).find(|&j| inst.limit(j).is_none()) {
        return Some(Refusal::Unbounded(j));
    }
    let mut sum = 0u128;
    for j in (0..inst.len()).filter(|&j| inst.weights[j] == 0) {
        match sum.checked_add(inst.profits[j] as u128 * inst.limit(j).unwrap() as u128) {
            Some(s) => sum = s,
            None => return Some(Refusal::Overflow),
        }
    }
    None
}

/// Everything the solver returned, against the instance, the request, and (if known) the truth.
pub fn judge(inst: &Instance, req: &Request, out: &Result<Claim, Refusal>, truth: Option<&Truth>) -> Result<(), String> {
    let c = match out {
        Err(e) => {
            return match (forced_error(inst, req.eps), e) {
                (_, Refusal::Cancelled) if req.cancelled => Ok(()),
                (Some(f), _) if f == *e => Ok(()),
                (None, Refusal::Overflow) if truth.is_none() && linear_bound(inst) == u128::MAX => Ok(()),
                (f, _) => Err(format!("error {e:?}, expected {f:?}")),
            }
        }
        Ok(c) => c,
    };
    if req.cancelled {
        return Err("a result after the callback asked to stop".into());
    }
    if let Some(f) = forced_error(inst, req.eps) {
        return Err(format!("a result where {f:?} was due"));
    }
    match truth {
        Some(t) => against(inst, c, t)?,
        None => certificate(inst, c)?,
    }
    match req.eps {
        None if c.label == Label::Approximate => return Err("approximate, but not asked for".into()),
        Some(_) if c.canonical => return Err("canonical from the approximation".into()),
        Some((num, den)) if c.label != Label::Limit => {
            if truth.is_some_and(|t| !ratio_holds(c.value, t.value, num, den)) {
                return Err("ratio not reached".into());
            }
        }
        _ => {}
    }
    if c.canonical && !req.canonical {
        return Err("canonical, but not asked for".into());
    }
    if !req.limited && (c.label == Label::Limit || (req.eps.is_none() && c.canonical != req.canonical)) {
        return Err("stopped at a limit, but none was set".into());
    }
    if c.work > req.work_limit {
        return Err("more work than the limit".into());
    }
    if req.method.is_some_and(|m| m != c.method && c.method != How::Greedy) {
        return Err("another method than the one asked for".into());
    }
    if c.method == How::Greedy && c.work > 0 && !req.canonical {
        return Err("work without a search".into());
    }
    Ok(())
}

/// Floor of the linear relaxation, by repeatedly taking the best remaining ratio (saturating).
pub fn linear_bound(inst: &Instance) -> u128 {
    let mut total = 0u128;
    let mut items: Vec<(u128, u128, u128)> = Vec::new();
    for j in 0..inst.len() {
        let u = inst.limit(j).unwrap_or(u64::MAX) as u128;
        if inst.weights[j] == 0 {
            total = total.saturating_add(u * inst.profits[j] as u128);
        } else if u > 0 {
            items.push((inst.profits[j] as u128, inst.weights[j] as u128, u));
        }
    }
    items.sort_by(|a, b| (b.0 * a.1).cmp(&(a.0 * b.1)));
    let mut room = inst.capacity as u128;
    for (p, w, u) in items {
        if u * w <= room {
            room -= u * w;
            total = total.saturating_add(u * p);
        } else {
            // floor(room * p / w), where room * p < 2^128
            return total.saturating_add(room * p / w);
        }
    }
    total
}

/// Table over items and exact weights; the canonical solution is read off item by item. For small n * C.
pub fn by_table(inst: &Instance) -> Truth {
    let (n, cap) = (inst.len(), inst.capacity as usize);
    // best[i][c]: best profit of items i.. with weight exactly c
    let mut best = vec![vec![None::<u128>; cap + 1]; n + 1];
    best[n][0] = Some(0);
    for i in (0..n).rev() {
        let (p, w, u) = (inst.profits[i] as u128, inst.weights[i] as usize, inst.limit(i).expect("bounded profit"));
        for c in 0..=cap {
            let mut b = None;
            if w == 0 {
                b = best[i + 1][c].map(|v| v + p * u as u128);
            } else {
                for k in 0..=u {
                    let used = k as usize * w;
                    if used > c {
                        break;
                    }
                    b = b.max(best[i + 1][c - used].map(|v| v + k as u128 * p));
                }
            }
            best[i][c] = b;
        }
    }
    let value = best[0].iter().flatten().max().copied().unwrap();
    let weight = best[0].iter().position(|&v| v == Some(value)).unwrap();
    let mut x = vec![0; n];
    let (mut c, mut v) = (weight, value);
    for i in 0..n {
        let (p, w, u) = (inst.profits[i] as u128, inst.weights[i] as usize, inst.limit(i).unwrap());
        let mut k = if w == 0 { u } else { u.min((c / w) as u64) };
        loop {
            let left = c - if w == 0 { 0 } else { k as usize * w };
            if k as u128 * p <= v && best[i + 1][left] == Some(v - k as u128 * p) {
                x[i] = k;
                c = left;
                v -= k as u128 * p;
                break;
            }
            k -= 1;
        }
    }
    Truth { value, weight: weight as u64, x: Some(x) }
}

/// One row over capacities, by a sliding window maximum in each residue class: optimum and least weight, O(n C) time and O(C) memory.
pub fn by_row(inst: &Instance) -> Truth {
    let cap = inst.capacity as usize;
    let mut row = vec![0u128; cap + 1];
    for j in 0..inst.len() {
        let (p, u) = (inst.profits[j] as u128, inst.limit(j).expect("bounded profit"));
        if inst.weights[j] == 0 {
            row.iter_mut().for_each(|v| *v += p * u as u128);
            continue;
        }
        if u == 0 {
            continue;
        }
        let w = inst.weights[j] as usize;
        for r in 0..w {
            // new[r + q w] = max over q-u <= t <= q of old[r + t w] + (q - t) p
            let mut window: std::collections::VecDeque<(usize, u128)> = Default::default();
            for (q, c) in (r..=cap).step_by(w).enumerate() {
                let v = row[c];
                while window.back().is_some_and(|&(t, o)| o + (q - t) as u128 * p <= v) {
                    window.pop_back();
                }
                window.push_back((q, v));
                if (q - window[0].0) as u64 > u {
                    window.pop_front();
                }
                row[c] = window[0].1 + (q - window[0].0) as u128 * p;
            }
        }
    }
    let value = row[cap];
    Truth { value, weight: row.iter().position(|&v| v == value).unwrap() as u64, x: None }
}

/// Every solution vector, in falling lexicographic order. For small search spaces.
pub fn by_enumeration(inst: &Instance) -> Truth {
    fn go(inst: &Instance, i: usize, room: u64, value: u128, x: &mut Vec<u64>, best: &mut Truth) {
        if i == inst.len() {
            let weight = inst.capacity - room;
            // The first of equals is the lexicographically largest.
            if best.x.is_none() || value > best.value || (value == best.value && weight < best.weight) {
                *best = Truth { value, weight, x: Some(x.clone()) };
            }
            return;
        }
        let (p, w, u) = (inst.profits[i], inst.weights[i], inst.limit(i).expect("bounded profit"));
        let (from, to) = match room.checked_div(w) {
            None => (u, u),
            Some(q) => (0, u.min(q)),
        };
        for k in (from..=to).rev() {
            x.push(k);
            go(inst, i + 1, room - k * w, value + k as u128 * p as u128, x, best);
            x.pop();
        }
    }
    let mut best = Truth { value: 0, weight: 0, x: None };
    go(inst, 0, inst.capacity, 0, &mut Vec::new(), &mut best);
    best
}

/// Meet in the middle for 0/1 instances of up to about 40 items with any weights: optimum and least weight.
pub fn by_halves(inst: &Instance) -> Truth {
    let n = inst.len();
    let all = |from: usize, to: usize| {
        let mut sums = vec![(0u128, 0u128)];
        for j in from..to {
            let u = inst.limit(j).expect("bounded profit");
            assert!(u <= 1, "0/1 instances only");
            if u == 1 {
                let more: Vec<_> =
                    sums.iter().map(|&(w, p)| (w + inst.weights[j] as u128, p + inst.profits[j] as u128)).collect();
                sums.extend(more);
            }
        }
        sums.retain(|s| s.0 <= inst.capacity as u128);
        sums.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)));
        let mut front: Vec<(u128, u128)> = Vec::new();
        for s in sums {
            if front.last().is_none_or(|l| s.1 > l.1) {
                front.push(s);
            }
        }
        front
    };
    let (a, b) = (all(0, n / 2), all(n / 2, n));
    let mut best = (0u128, 0u128);
    let mut k = b.len();
    for &(w, p) in &a {
        while b[k - 1].0 + w > inst.capacity as u128 {
            k -= 1;
        }
        let (tw, tp) = (w + b[k - 1].0, p + b[k - 1].1);
        if tp > best.1 || (tp == best.1 && tw < best.0) {
            best = (tw, tp);
        }
    }
    Truth { value: best.1, weight: best.0 as u64, x: None }
}
