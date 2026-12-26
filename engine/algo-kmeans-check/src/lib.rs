//! Checks k-means results and seedings without the pack's code.
//! `check_fit`: certificates from the data, labels and centres alone (nearest centres, exact means, inertia), and a plain `replay` of the whole
//! iteration, which says whether every decision in it was clear; if so, the labels, the count and the reason for stopping must agree too.
//! `check_seeds` replays a seeding. `optimum` tries every partition. Sums are exact (a long fixed-point number).

pub struct Problem<'a> {
    /// n rows of d numbers
    pub x: &'a [f64],
    pub n: usize,
    pub d: usize,
    pub w: Option<&'a [f64]>,
}

#[derive(Clone, Copy, Debug)]
pub struct Rules {
    pub max_iter: u32,
    pub tol: f64,
    pub center: bool,
    pub stop_on_equal_labels: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    Labels,
    Tolerance,
    Limit,
}

#[derive(Clone, Debug)]
pub struct Outcome {
    pub labels: Vec<u32>,
    pub inertia: f64,
    pub centers: Vec<f64>,
    pub iterations: u32,
    pub why: Why,
}

/// An exact sum of products of two f64: digits of 32 bits, the lowest worth 2^-2200.
#[derive(Clone)]
pub struct Exact(Vec<i64>);
const LOW: i32 = -2200;

fn parts(x: f64) -> (i128, i32) {
    let b = x.to_bits();
    let (e, m) = ((b >> 52 & 0x7ff) as i32, (b & ((1 << 52) - 1)) as i128);
    let (m, e) = if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) };
    (if x < 0.0 { -m } else { m }, e)
}

impl Default for Exact {
    fn default() -> Self {
        Exact(vec![0; 150])
    }
}

impl Exact {
    pub fn add(&mut self, a: f64, b: f64) {
        let ((ma, ea), (mb, eb)) = (parts(a), parts(b));
        let (m, at) = (ma * mb, (ea + eb - LOW) as usize);
        let (mut rest, s) = (m.unsigned_abs(), if m < 0 { -1 } else { 1 });
        // the first piece fills up a digit
        let (mut q, shift) = (at / 32, at % 32);
        self.0[q] += s * (((rest << shift) & 0xffff_ffff) as i64);
        rest >>= 32 - shift;
        while rest > 0 {
            q += 1;
            self.0[q] += s * ((rest & 0xffff_ffff) as i64);
            rest >>= 32;
        }
    }
    /// Within a unit or so in the last place; exact zero stays zero.
    pub fn value(&self) -> f64 {
        let mut d = self.0.clone();
        let mut carry = 0i64;
        for x in d.iter_mut() {
            let t = *x + carry;
            *x = t & 0xffff_ffff;
            carry = t >> 32;
        }
        if carry < 0 {
            let mut minus = self.clone();
            minus.0.iter_mut().for_each(|x| *x = -*x);
            return -minus.value();
        }
        let Some(top) = d.iter().rposition(|x| *x != 0) else { return 0.0 };
        let digit = |q: usize| if q <= top { d[top - q] as f64 } else { 0.0 };
        let v = digit(0) + digit(1) * 2f64.powi(-32) + digit(2) * 2f64.powi(-64);
        times_power(v, 32 * top as i32 + LOW)
    }
}

pub fn times_power(mut x: f64, mut e: i32) -> f64 {
    while e.abs() > 500 {
        x *= 2f64.powi(500 * e.signum());
        e -= 500 * e.signum();
    }
    x * 2f64.powi(e)
}

fn square(x: &[f64], c: &[f64]) -> f64 {
    x.iter().zip(c).map(|(x, c)| (x - c).powi(2)).sum()
}

/// The squared distance if no order of f64 operations can round it.
fn exact_square(x: &[f64], c: &[f64]) -> Option<f64> {
    let (mut sum, mut unit) = (0f64, i32::MAX);
    for (x, c) in x.iter().zip(c) {
        let t = x - c;
        let mut e = Exact::default();
        e.add(*x, 1.0);
        e.add(*c, -1.0);
        e.add(t, -1.0);
        let (m, q) = parts(t);
        if e.value() != 0.0 || m == 0 && t != 0.0 {
            return None;
        }
        if m != 0 {
            let z = m.trailing_zeros() as i32;
            if 53 - z > 26 {
                return None;
            }
            unit = unit.min(2 * (q + z));
            sum += t * t;
        }
    }
    (sum == 0.0 || sum < 2f64.powi(52) * 2f64.powi(unit)).then_some(sum)
}

/// Which of two squared distances is smaller? `None` if rounding could decide it. `size`: the largest |value|.
fn compare(a: (&[f64], &[f64]), b: (&[f64], &[f64]), size: f64) -> Option<std::cmp::Ordering> {
    let (p, q) = (square(a.0, a.1), square(b.0, b.1));
    let blur = 1e-14 * size * (a.0.len() as f64).sqrt();
    if (p - q).abs() > 1e-11 * p.max(q) + 4.0 * blur * p.max(q).sqrt() + 4.0 * blur * blur {
        return p.partial_cmp(&q);
    }
    if a.1 == b.1 && a.0 == b.0 {
        return Some(std::cmp::Ordering::Equal);
    }
    exact_square(a.0, a.1)?.partial_cmp(&exact_square(b.0, b.1)?)
}

struct Scaled {
    x: Vec<f64>,
    init: Vec<f64>,
    w: Vec<f64>,
    e: i32,
    ew: i32,
    size: f64,
}

/// Brings values and weights near 1 by powers of two.
fn rescale(p: &Problem, init: &[f64]) -> Scaled {
    let top = p.x.iter().chain(init).fold(0f64, |m, x| m.max(x.abs()));
    let log = |t: f64| if t == 0.0 { 0 } else { t.log2().floor() as i32 };
    let e = log(top);
    let w = p.w.map_or(vec![1.0; p.n], |w| w.to_vec());
    let ew = log(w.iter().copied().fold(0.0, f64::max));
    let all = |v: &[f64], e: i32| v.iter().map(|x| times_power(*x, -e)).collect::<Vec<_>>();
    Scaled { x: all(p.x, e), init: all(init, e), w: all(&w, ew), e, ew, size: times_power(top, -e) }
}

fn mean(items: &[(f64, f64)]) -> f64 {
    let (mut s, mut t) = (Exact::default(), Exact::default());
    for (w, x) in items {
        s.add(*w, *x);
        t.add(*w, 1.0);
    }
    let q = s.value() / t.value();
    // one correction by the exact residual
    for (w, _) in items {
        s.add(*w, -q);
    }
    q + s.value() / t.value()
}

/// The whole iteration, done plainly. The flag: was every decision clear, i.e. not at the mercy of rounding?
pub fn replay(p: &Problem, init: &[f64], k: usize, r: &Rules) -> (Outcome, bool) {
    let mut s = rescale(p, init);
    let (n, d) = (p.n, p.d);
    let mut clear = true;
    let column = |x: &[f64], f: usize| (0..n).map(|i| (1.0, x[i * d + f])).collect::<Vec<_>>();
    let mut offset = vec![0.0; d];
    if r.center {
        for f in 0..d {
            offset[f] = mean(&column(&s.x, f));
            (0..n).for_each(|i| s.x[i * d + f] -= offset[f]);
            (0..k).for_each(|j| s.init[j * d + f] -= offset[f]);
        }
    }
    // from the first value on, so that the mean is as fine as the spread
    let variance: f64 = (0..d).map(|f| { let c: Vec<_> = column(&s.x, f).iter().map(|(_, x)| (1.0, x - s.x[f])).collect(); let m = mean(&c); c.iter().map(|(_, x)| (x - m).powi(2)).sum::<f64>() / n as f64 }).sum::<f64>() / d as f64;
    let row = |i: usize| &s.x[i * d..(i + 1) * d];
    let nearest = |c: &[f64], clear: &mut bool| -> Vec<u32> {
        (0..n)
            .map(|i| {
                let mut best = 0;
                for j in 1..k {
                    match compare((row(i), &c[j * d..(j + 1) * d]), (row(i), &c[best * d..(best + 1) * d]), s.size) {
                        Some(std::cmp::Ordering::Less) => best = j,
                        None => {
                            *clear = false;
                            if square(row(i), &c[j * d..(j + 1) * d]) < square(row(i), &c[best * d..(best + 1) * d]) {
                                best = j;
                            }
                        }
                        _ => {}
                    }
                }
                best as u32
            })
            .collect()
    };
    let weight = |of: &[u32], j: usize| { let mut t = Exact::default(); (0..n).filter(|i| of[*i] as usize == j).for_each(|i| t.add(s.w[i], 1.0)); t.value() };
    let mut c = s.init.clone();
    let mut old: Option<Vec<u32>> = None;
    let (mut t, mut why) = (0, Why::Limit);
    let mut labels = vec![];
    while t < r.max_iter {
        t += 1;
        labels = nearest(&c, &mut clear);
        let mut of = labels.clone();
        let empty: Vec<usize> = (0..k).filter(|j| weight(&of, *j) == 0.0).collect();
        let own = |i: usize| &c[labels[i] as usize * d..(labels[i] as usize + 1) * d];
        if !empty.is_empty() && (0..n).any(|i| row(i) != own(i)) {
            let mut left: Vec<usize> = (0..n).collect();
            for j in empty {
                let mut far = left[0];
                for &i in &left[1..] {
                    match compare((row(i), own(i)), (row(far), own(far)), s.size) {
                        Some(std::cmp::Ordering::Greater) => far = i,
                        None => clear = false,
                        _ => {}
                    }
                }
                left.retain(|i| *i != far);
                of[far] = j as u32;
            }
        }
        let load: Vec<f64> = (0..k).map(|j| weight(&of, j)).collect();
        let most = load.iter().copied().fold(0.0, f64::max);
        let heaviest = load.iter().position(|w| *w == most).unwrap();
        if load.contains(&0.0) && load.iter().any(|w| *w != most && *w > most * (1.0 - 1e-12)) {
            clear = false;
        }
        let mut new = vec![0.0; k * d];
        for j in 0..k {
            let from = if load[j] > 0.0 { j } else { heaviest };
            for f in 0..d {
                new[j * d + f] = mean(&(0..n).filter(|i| of[*i] as usize == from).map(|i| (s.w[i], row(i)[f])).collect::<Vec<_>>());
            }
        }
        let shift = square(&new, &c);
        let fixed = new == c;
        if !fixed && shift < 1e-26 * s.size * s.size {
            clear = false;
        }
        c = new;
        if old.as_ref() == Some(&labels) && (fixed || r.stop_on_equal_labels) {
            why = Why::Labels;
            break;
        }
        let limit = r.tol * variance;
        if shift != limit && (shift - limit).abs() < 1e-9 * shift.max(limit) {
            clear = false;
        }
        if shift <= limit {
            why = Why::Tolerance;
            break;
        }
        old = Some(labels.clone());
    }
    if why != Why::Labels {
        labels = nearest(&c, &mut clear);
    }
    let mut total = Exact::default();
    (0..n).for_each(|i| total.add(s.w[i], square(row(i), &c[labels[i] as usize * d..(labels[i] as usize + 1) * d])));
    let centers = c.chunks(d).flat_map(|c| c.iter().zip(&offset).map(|(x, m)| times_power(x + m, s.e)).collect::<Vec<_>>()).collect();
    (Outcome { labels, inertia: times_power(total.value(), 2 * s.e + s.ew), centers, iterations: t, why }, clear)
}

/// What rounding can do in one column (all in the scale of `Scaled`), derived in PROVENANCE.md, "Shifted columns".
struct Column {
    /// The largest |value| that the iteration works with: |x|, or |x - m| if the column mean m is taken off.
    reach: f64,
    /// The error of a centre as returned, beside that of a mean without a shift.
    mean: f64,
    /// The error of x - c for returned centres c.
    shown: f64,
}

fn columns(s: &Scaled, n: usize, d: usize, center: bool, centers: &[f64]) -> Vec<Column> {
    let eps = f64::EPSILON;
    let unit = times_power(f64::from_bits(1), -s.e);
    (0..d)
        .map(|f| {
            let x = || (0..n).map(|i| s.x[i * d + f]);
            let c = || centers.iter().skip(f).step_by(d);
            let m = if center { mean(&x().map(|x| (1.0, x)).collect::<Vec<_>>()) } else { 0.0 };
            let reach = x().fold(0f64, |t, x| t.max((x - m).abs())) + 2.0 * eps * m.abs();
            // a centre below the normal numbers was rounded to a multiple of 2^-1074
            let coarse = if unit > 1e-150 && c().any(|c| c.abs() < f64::MIN_POSITIVE) { 0.51 * unit } else { 0.0 };
            let top = c().fold(0f64, |t, c| t.max(times_power(*c, -s.e).abs()));
            let (mean, shown) = if center { (2.0 * eps * reach, 0.55 * eps * (reach + top)) } else { (0.0, 0.0) };
            Column { reach, mean: mean + coarse, shown: shown + coarse }
        })
        .collect()
}

/// Is `got` right? `Ok(true)`: it agrees with a replay in which every decision was clear. `Ok(false)`: some decision was within rounding; only the certificates were
/// checked. Where squares of differences, or their products with weights, underflow (SPEC.md, Section 6), they may do so here and not in the crate, or the other way round:
/// with such data right results can be refused.
pub fn check_fit(p: &Problem, init: &[f64], k: usize, r: &Rules, got: &Outcome) -> Result<bool, String> {
    let (n, d) = (p.n, p.d);
    if got.labels.len() != n || got.centers.len() != k * d || got.labels.iter().any(|j| *j as usize >= k) {
        return Err("shape".into());
    }
    if got.iterations == 0 || got.iterations > r.max_iter || got.why == Why::Limit && got.iterations != r.max_iter {
        return Err("impossible count of iterations".into());
    }
    let s = rescale(p, init);
    // a centre is a mean of points, never far beyond them; so NaN and infinities are refused, too
    if got.inertia.is_nan() || got.centers.iter().any(|c| !(times_power(*c, -s.e).abs() <= 2.0 * s.size)) {
        return Err("a value that is not finite, or a centre far from all points".into());
    }
    let (right, clear) = replay(p, init, k, r);
    let c: Vec<f64> = got.centers.iter().map(|x| times_power(*x, -s.e)).collect();
    let row = |i: usize| &s.x[i * d..(i + 1) * d];
    let center = |j: usize| &c[j * d..(j + 1) * d];
    let empty = |j: usize| (0..n).all(|i| got.labels[i] as usize != j || s.w[i] == 0.0);
    let any_empty = (0..k).any(empty);
    let stale = r.stop_on_equal_labels && any_empty; // that rule may return labels that don't fit
    let columns = columns(&s, n, d, r.center, &got.centers);
    let norm = |v: &dyn Fn(&Column) -> f64| columns.iter().map(|c| v(c).powi(2)).sum::<f64>().sqrt();
    // x - c may differ from what labels and inertia were made with by a vector of this length; it enters both sides of a comparison
    let off = norm(&|c| c.shown);
    let blur = 2.0 * off;
    let rounding = (d as f64 + 8.0) * f64::EPSILON;
    for i in (0..n).filter(|_| !stale) {
        let mine = got.labels[i] as usize;
        let own = square(row(i), center(mine));
        for j in 0..k {
            let other = square(row(i), center(j));
            if own.sqrt() * (1.0 - rounding) > other.sqrt() * (1.0 + rounding) + blur + 1e-150 {
                return Err(format!("point {i} is nearer to centre {j} than to its own, {mine}"));
            }
            if j < mine && blur == 0.0 && (center(j) == center(mine) || exact_square(row(i), center(mine)).is_some_and(|a| exact_square(row(i), center(j)) == Some(a))) {
                return Err(format!("point {i} is as near to centre {j} as to {mine}"));
            }
        }
    }
    if got.why == Why::Labels && !any_empty {
        for j in 0..k {
            for f in 0..d {
                let (mut rest, mut w, mut size) = (Exact::default(), 0.0, 0.0);
                for i in (0..n).filter(|i| got.labels[*i] as usize == j) {
                    rest.add(s.w[i], row(i)[f]);
                    rest.add(s.w[i], -center(j)[f]);
                    w += s.w[i];
                    size += s.w[i] * row(i)[f].abs();
                }
                let m = n as f64 * f64::EPSILON;
                if rest.value().abs() / w > 1.1 * f64::EPSILON * center(j)[f].abs() + (m * m + 3.0 * m * f64::EPSILON) * size / w + columns[f].mean + 1e-150 {
                    return Err(format!("centre {j}, column {f} is not the mean of its points: off by {:e}", rest.value() / w));
                }
            }
        }
    }
    let mut total = Exact::default();
    (0..n).for_each(|i| total.add(s.w[i], square(row(i), center(got.labels[i] as usize))));
    let inertia = times_power(total.value(), 2 * s.e + s.ew);
    // the sum of w |v + e|^2 differs from that of w |v|^2, here t, by at most this, if every |e| <= e
    let all: f64 = s.w.iter().sum();
    let change = |t: f64, e: f64| 2.0 * e * (t * all).sqrt() + all * e * e;
    let blurred = times_power(change(total.value(), off), 2 * s.e + s.ew);
    let both_infinite = inertia == f64::INFINITY && got.inertia == f64::INFINITY;
    if !both_infinite && ((inertia - got.inertia).abs() > 2.0 * rounding * inertia + blurred + 1e-320 || got.inertia.is_nan()) {
        return Err(format!("inertia {:e}, not {:e}", inertia, got.inertia));
    }
    if clear {
        if got.labels != right.labels {
            return Err("other labels than a replay".into());
        }
        if (got.iterations, got.why) != (right.iterations, right.why) {
            return Err(format!("{:?} after {}, not {:?} after {}", right.why, right.iterations, got.why, got.iterations));
        }
        // both are the means rounded twice at most, plus second-order terms
        let m = n as f64 * f64::EPSILON;
        let second = 4.0 * m * m + 8.0 * m * f64::EPSILON;
        let near = |(q, (a, b)): (usize, (&f64, &f64))| {
            let (a, b, c) = (times_power(*a, -s.e), times_power(*b, -s.e), &columns[q % d]);
            (a - b).abs() <= 2.0 * f64::EPSILON * b.abs() + second * c.reach + 2.0 * c.mean + 1e-150
        };
        if !got.centers.iter().zip(&right.centers).enumerate().all(near) {
            return Err("other centres than a replay".into());
        }
        // with shifted columns the centres returned are too coarse for the inertia, but the replay has it from the shifted values
        if r.center {
            let apart = norm(&|c| (5.0 * f64::EPSILON + second) * c.reach);
            let most = total.value() + change(total.value(), off);
            let blurred = times_power(change(most, apart), 2 * s.e + s.ew);
            let both_infinite = right.inertia == f64::INFINITY && got.inertia == f64::INFINITY;
            if !both_infinite && (right.inertia - got.inertia).abs() > 4.0 * rounding * right.inertia + blurred + 1e-320 {
                return Err(format!("inertia {:e}, a replay has {:e}", got.inertia, right.inertia));
            }
        }
    }
    Ok(clear)
}

/// Are all products a b, and all sums of them, free of rounding in f64? (Whatever the scale: all are multiples of one power of two, and the total is below 2^52 of it.)
fn without_rounding(pairs: impl Iterator<Item = (f64, f64)>) -> bool {
    let (mut sum, mut unit) = (0f64, i32::MAX);
    for (a, b) in pairs.filter(|(a, b)| *a != 0.0 && *b != 0.0) {
        let low = |x: f64| { let (m, e) = parts(x); e + m.trailing_zeros() as i32 };
        unit = unit.min(low(a) + low(b));
        sum += a * b;
    }
    sum == 0.0 || unit > -1000 && sum < 2f64.powi(52) * 2f64.powi(unit)
}

/// The rows that can be the first whose running sum of v passes u times the whole (strictly, or not): one row, or several where rounding leaves it open.
fn first_past(v: &[f64], u: f64, strictly: bool, sharp: bool) -> Vec<usize> {
    let mut all = Exact::default();
    v.iter().for_each(|x| all.add(*x, 1.0));
    let all = all.value();
    let goal = u * all;
    let mut rest = Exact::default();
    rest.add(u, all);
    rest.add(goal, -1.0);
    // sums and a product without rounding, and a comparison with 0, have one answer
    let blur = if sharp && rest.value() == 0.0 || goal == 0.0 { 0.0 } else { 1e-13 * all };
    let mut run = Exact::default();
    let mut open = vec![];
    for (i, x) in v.iter().enumerate() {
        run.add(*x, 1.0);
        let t = run.value();
        let passes = |goal: f64| t > goal || !strictly && t == goal;
        // a row that adds nothing passes only if the one before it does
        if passes(goal - blur) && (open.is_empty() || *x > 0.0) {
            open.push(i);
        }
        if passes(goal + blur) {
            break;
        }
    }
    if open.is_empty() { vec![v.len() - 1] } else { open }
}

/// A candidate row, its new potential, the new squared distances, and whether all of that is free of rounding.
struct Candidate {
    row: usize,
    potential: f64,
    near: Vec<f64>,
    sharp: bool,
}

impl Candidate {
    /// Can the potential be below (or, with `equal`, not above) that of `o`, as far as rounding leaves it open?
    fn can_beat(&self, o: &Candidate, equal: bool) -> bool {
        if self.near == o.near {
            return equal;
        }
        let (a, b) = (self.potential, o.potential);
        !(self.sharp && o.sharp) && (a - b).abs() <= 1e-12 * a.max(b) || a < b || equal && a == b
    }
}

/// Follows a greedy k-means++ seeding row by row. Every row must be one that the rule can give after the rows before it. `Ok(true)`: at each step there was only one.
/// `Ok(false)`: at some step rounding left several open, and `got` has one of them.
/// Underflow: as for `check_fit`.
pub fn check_seeds(p: &Problem, k: usize, trials: usize, first: f64, draws: &[f64], got: &[usize]) -> Result<bool, String> {
    if got.len() != k || got.iter().any(|i| *i >= p.n) || draws.len() != (k - 1) * trials {
        return Err("shape".into());
    }
    let s = rescale(p, &[]);
    let row = |i: usize| &s.x[i * p.d..(i + 1) * p.d];
    let whole = |v: &[f64]| without_rounding(v.iter().copied().zip(s.w.iter().copied()));
    let open = first_past(&s.w, first, true, whole(&vec![1.0; p.n]));
    if !open.contains(&got[0]) {
        return Err(format!("the first row is {}, not one of {open:?}", got[0]));
    }
    let mut clear = open.len() == 1;
    let exact = |c: usize| (0..p.n).all(|i| exact_square(row(i), row(c)).is_some());
    let mut sharp = exact(got[0]);
    let mut near: Vec<f64> = (0..p.n).map(|i| square(row(i), row(got[0]))).collect();
    for (t, u) in draws.chunks(trials).enumerate() {
        let v: Vec<f64> = near.iter().zip(&s.w).map(|(d, w)| d * w).collect();
        let certain = sharp && whole(&near);
        // for each draw the rows it can give
        let of_draw: Vec<Vec<usize>> = u.iter().map(|u| first_past(&v, *u, false, certain)).collect();
        let mut rows = of_draw.concat();
        rows.sort_unstable();
        rows.dedup();
        let all: Vec<Candidate> = rows
            .iter()
            .map(|&c| {
                let now: Vec<f64> = (0..p.n).map(|i| near[i].min(square(row(i), row(c)))).collect();
                let mut t = Exact::default();
                now.iter().zip(&s.w).for_each(|(d, w)| t.add(*d, *w));
                Candidate { row: c, potential: t.value(), sharp: sharp && exact(c) && whole(&now), near: now }
            })
            .collect();
        let find = |c: usize| &all[rows.binary_search(&c).unwrap()];
        // c is kept for draw q if each earlier draw can give a row that is worse, and each later one a row that is not better
        let kept = |c: &Candidate| {
            (0..trials).any(|q| {
                of_draw[q].contains(&c.row) && (0..trials).all(|o| o == q || of_draw[o].iter().any(|&b| b == c.row || c.can_beat(find(b), o > q)))
            })
        };
        let possible: Vec<usize> = all.iter().filter(|c| kept(c)).map(|c| c.row).collect();
        let next = got[t + 1];
        if !possible.contains(&next) {
            return Err(format!("row {} of the seeding is {next}, not one of {possible:?}", t + 1));
        }
        clear &= possible.len() == 1;
        let c = find(next);
        sharp = sharp && exact(next);
        near = c.near.clone();
    }
    Ok(clear)
}

/// Is t = 2 + floor(ln k), for 1 <= k < 2^50?
pub fn check_trials(k: usize, t: usize) -> bool {
    t >= 2 && ((t - 2) as f64).exp() <= k as f64 && ((t - 1) as f64).exp() > k as f64
}

/// The least inertia over all partitions into at most k parts; for n up to 10 or so.
pub fn optimum(p: &Problem, k: usize) -> f64 {
    fn go(p: &Problem, k: usize, of: &mut Vec<usize>, used: usize, best: &mut f64) {
        if of.len() == p.n {
            let mut total = 0.0;
            for j in 0..used {
                for f in 0..p.d {
                    let of_j = || (0..p.n).filter(|i| of[*i] == j).map(|i| (p.w.map_or(1.0, |w| w[i]), p.x[i * p.d + f]));
                    let w: f64 = of_j().map(|t| t.0).sum();
                    if w > 0.0 {
                        let m = of_j().map(|t| t.0 * t.1).sum::<f64>() / w;
                        total += of_j().map(|t| t.0 * (t.1 - m).powi(2)).sum::<f64>();
                    }
                }
            }
            *best = best.min(total);
            return;
        }
        for j in 0..(used + 1).min(k) {
            of.push(j);
            go(p, k, of, used.max(j + 1), best);
            of.pop();
        }
    }
    let mut best = f64::INFINITY;
    go(p, k, &mut vec![], 0, &mut best);
    best
}
