//! The consensus matrix from resampled clusterings, its distribution, and the summaries.

use crate::data::compact;
use crate::{filled, poll, Cancel, Error, Meter};
use std::cmp::Ordering;
use std::collections::HashMap;

/// Counts of runs stay below 2^31: products of two of them, and differences of such products, are exact in 64 bits.
const MAX_RUNS: usize = i32::MAX as usize;

/// One clustering of a resampled set: item indices and their labels.
#[derive(Debug, Clone, Copy)]
pub struct Run<'a> {
    pub items: &'a [u32],
    pub labels: &'a [u32],
}

/// A fraction num/den. The functions of this crate compare thresholds by value, exactly, and refuse den = 0.
/// `==` compares the two numbers, not the values: 2/4 != 1/2.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Frac {
    pub num: u32,
    pub den: u32,
}

impl Frac {
    pub fn new(num: u32, den: u32) -> Frac {
        Frac { num, den }
    }
    pub fn value(&self) -> f64 {
        self.num as f64 / self.den as f64
    }
    fn order(&self, o: &Frac) -> Ordering {
        (self.num as u64 * o.den as u64).cmp(&(o.num as u64 * self.den as u64))
    }
}

/// Counts of runs: 2 bytes each where that is enough.
#[derive(Debug, Clone, PartialEq)]
enum Counts {
    Short(Vec<u16>),
    Long(Vec<u32>),
}

impl Counts {
    fn new(len: usize, runs: usize) -> Result<Counts, Error> {
        if runs <= u16::MAX as usize {
            Ok(Counts::Short(filled(len, 0, "consensus matrix")?))
        } else {
            Ok(Counts::Long(filled(len, 0, "consensus matrix")?))
        }
    }
    fn set(&mut self, i: usize, v: u32) {
        match self {
            Counts::Short(c) => c[i] = v as u16,
            Counts::Long(c) => c[i] = v,
        }
    }
    fn get(&self, i: usize) -> u32 {
        match self {
            Counts::Short(c) => c[i] as u32,
            Counts::Long(c) => c[i],
        }
    }
    fn len(&self) -> usize {
        match self {
            Counts::Short(c) => c.len(),
            Counts::Long(c) => c.len(),
        }
    }
}

/// For i < j: how often i and j were in the same cluster, and how often in the same resample.
#[derive(Debug, Clone, PartialEq)]
pub struct ConsensusMatrix {
    n: usize,
    together: Counts,
    sampled: Counts,
}

/// A mean and the number of defined pairs it is over.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MeanOver {
    pub mean: f64,
    pub pairs: u64,
}

/// Position of (i, j), i < j, in the upper triangle stored by rows.
pub(crate) fn at(n: usize, i: usize, j: usize) -> usize {
    i * (2 * n - i - 1) / 2 + (j - i - 1)
}

impl ConsensusMatrix {
    pub fn build(n: usize, runs: &[Run], cancel: Cancel) -> Result<ConsensusMatrix, Error> {
        if n < 2 {
            return Err(Error::BadParameter("at least 2 items are needed"));
        }
        // (`at` computes n (n - 1) before it halves; items are named in `u32`)
        let pairs = n.checked_mul(n - 1).filter(|_| n <= u32::MAX as usize).ok_or(Error::TooLarge("items"))? / 2;
        if runs.is_empty() {
            return Err(Error::Empty("runs"));
        }
        if runs.len() > MAX_RUNS {
            return Err(Error::TooLarge("runs"));
        }
        // First pass: check every run; the largest number of clusters decides the number of bit planes.
        let mut seen = filled(n, None, "runs")?;
        let mut most = 1;
        for (h, r) in runs.iter().enumerate() {
            poll(cancel)?;
            most = most.max(distinct_items(h, r, &mut seen)?.2);
        }
        let planes = (usize::BITS - (most - 1).leading_zeros()) as usize;
        let words = runs.len().div_ceil(64);
        let width = words * (planes + 1);
        // Per item: bits "present in run h", then the bits of its label, plane by plane.
        let mut bits = filled(n.checked_mul(width).ok_or(Error::TooLarge("runs"))?, 0u64, "runs")?;
        for (h, r) in runs.iter().enumerate() {
            poll(cancel)?;
            let (items, labels, _) = distinct_items(h, r, &mut seen)?;
            for (&i, &l) in items.iter().zip(&labels) {
                let row = &mut bits[i as usize * width..(i as usize + 1) * width];
                row[h / 64] |= 1 << (h % 64);
                for q in 0..planes {
                    row[(q + 1) * words + h / 64] |= ((l >> q & 1) as u64) << (h % 64);
                }
            }
        }
        let mut together = Counts::new(pairs, runs.len())?;
        let mut sampled = Counts::new(pairs, runs.len())?;
        let mut c = 0;
        let mut meter = Meter::new(cancel);
        for i in 0..n {
            poll(cancel)?;
            let a = &bits[i * width..(i + 1) * width];
            for b in bits[(i + 1) * width..].chunks_exact(width) {
                meter.spend(width)?;
                let (mut s, mut t) = (0u32, 0u32);
                for w in 0..words {
                    let both = a[w] & b[w];
                    let mut differ = 0;
                    for q in 1..=planes {
                        differ |= a[q * words + w] ^ b[q * words + w];
                    }
                    s += both.count_ones();
                    t += (both & !differ).count_ones();
                }
                sampled.set(c, s);
                together.set(c, t);
                c += 1;
            }
        }
        Ok(ConsensusMatrix { n, together, sampled })
    }

    pub fn items(&self) -> usize {
        self.n
    }

    /// (times together, times both sampled); `None` when never sampled together or out of range. (i, i) is (1, 1).
    pub fn get(&self, i: usize, j: usize) -> Option<(u32, u32)> {
        if i >= self.n || j >= self.n {
            return None;
        }
        if i == j {
            return Some((1, 1));
        }
        let c = at(self.n, i.min(j), i.max(j));
        (self.sampled.get(c) > 0).then(|| (self.together.get(c), self.sampled.get(c)))
    }

    pub(crate) fn pairs(&self) -> impl Iterator<Item = (u32, u32)> + '_ {
        (0..self.sampled.len()).map(|c| (self.together.get(c), self.sampled.get(c)))
    }

    pub fn distribution(&self, cancel: Cancel) -> Result<Distribution, Error> {
        let top = self.pairs().map(|p| p.1).max().unwrap_or(0) as usize;
        let mut undefined = 0u64;
        let mut raw: Vec<(Frac, u64)> = Vec::new();
        let side = top + 1;
        if side <= 2048 {
            let mut table = filled(side * side, 0u64, "distribution")?;
            for (c, (t, s)) in self.pairs().enumerate() {
                if c % (1 << 20) == 0 {
                    poll(cancel)?;
                }
                table[s as usize * side + t as usize] += 1;
            }
            undefined = table[0];
            for s in 1..side {
                for t in 0..=s {
                    if table[s * side + t] > 0 {
                        raw.push((reduced(t as u32, s as u32), table[s * side + t]));
                    }
                }
            }
        } else {
            let mut map: HashMap<(u32, u32), u64> = HashMap::new();
            for (c, (t, s)) in self.pairs().enumerate() {
                if c % (1 << 20) == 0 {
                    poll(cancel)?;
                }
                if s == 0 {
                    undefined += 1;
                } else {
                    *map.entry((t, s)).or_insert(0) += 1;
                }
            }
            raw.extend(map.into_iter().map(|((t, s), c)| (reduced(t, s), c)));
        }
        poll(cancel)?;
        raw.sort_unstable_by(|a, b| a.0.order(&b.0));
        let mut values: Vec<(Frac, u64)> = Vec::new();
        for (f, c) in raw {
            match values.last_mut() {
                Some(l) if l.0 == f => l.1 += c,
                _ => values.push((f, c)),
            }
        }
        let defined = values.iter().map(|v| v.1).sum();
        if defined == 0 {
            return Err(Error::NoDefinedPair);
        }
        Ok(Distribution { values, defined, undefined })
    }

    /// For labels of all items: the consensus of each cluster and, by item then cluster, the item consensus.
    /// Clusters are numbered by first appearance of their label. `None`: no defined pair.
    #[allow(clippy::type_complexity)]
    pub fn cluster_item(&self, labels: &[u32], cancel: Cancel) -> Result<(Vec<Option<MeanOver>>, Vec<Vec<Option<MeanOver>>>), Error> {
        if labels.len() != self.n {
            return Err(Error::Length("labels", self.n, labels.len()));
        }
        let (lab, k) = compact(labels)?;
        let cells = self.n.checked_mul(k).ok_or(Error::TooLarge("items * clusters"))?;
        let mut item = filled(cells, (0f64, 0u64), "item consensus")?;
        let mut clus = filled(k, (0f64, 0u64), "item consensus")?;
        let mut c = 0;
        for i in 0..self.n {
            poll(cancel)?;
            for j in i + 1..self.n {
                let (t, s) = (self.together.get(c), self.sampled.get(c));
                c += 1;
                if s == 0 {
                    continue;
                }
                let m = t as f64 / s as f64;
                let (a, b) = (lab[i] as usize, lab[j] as usize);
                let add = |e: &mut (f64, u64)| {
                    e.0 += m;
                    e.1 += 1;
                };
                add(&mut item[i * k + b]);
                add(&mut item[j * k + a]);
                if a == b {
                    add(&mut clus[a]);
                }
            }
        }
        let mean = |&(s, c): &(f64, u64)| (c > 0).then(|| MeanOver { mean: s / c as f64, pairs: c });
        Ok((clus.iter().map(mean).collect(), item.chunks_exact(k).map(|r| r.iter().map(mean).collect()).collect()))
    }
}

/// The different items of run h, their labels renamed to 0, 1, ..., and the number of labels.
fn distinct_items(h: usize, r: &Run, seen: &mut [Option<u32>]) -> Result<(Vec<u32>, Vec<u32>, usize), Error> {
    if r.items.is_empty() {
        return Err(Error::Empty("a run"));
    }
    if r.labels.len() != r.items.len() {
        return Err(Error::Length("labels of a run", r.items.len(), r.labels.len()));
    }
    seen.fill(None);
    let (mut items, mut labels) = (Vec::new(), Vec::new());
    for (&i, &l) in r.items.iter().zip(r.labels) {
        let e = seen.get_mut(i as usize).ok_or(Error::BadIndex(i as usize))?;
        match *e {
            None => {
                *e = Some(l);
                items.push(i);
                labels.push(l);
            }
            Some(m) if m != l => return Err(Error::ConflictingLabels(h, i)),
            _ => {}
        }
    }
    let (l, k) = compact(&labels)?;
    Ok((items, l, k))
}

/// 0 <= u1 < u2 <= 1, no denominator 0.
pub(crate) fn check_thresholds(u1: Frac, u2: Frac) -> Result<(), Error> {
    if u1.den == 0 || u2.den == 0 || u1.order(&u2) != Ordering::Less || u2.num > u2.den {
        return Err(Error::BadParameter("0 <= u1 < u2 <= 1 is needed"));
    }
    Ok(())
}

fn reduced(t: u32, s: u32) -> Frac {
    let (mut a, mut b) = (s, t);
    while b > 0 {
        (a, b) = (b, a % b);
    }
    Frac { num: t / a.max(1), den: s / a.max(1) }
}

/// The distribution of M_ij over the defined pairs i < j. Only [`ConsensusMatrix::distribution`] makes one, so that
/// values in [0,1] and counts that fit are certain.
///
/// ```compile_fail,E0451
/// let d = choose_k::Distribution { values: vec![(choose_k::Frac::new(2, 1), 1)], defined: 1, undefined: 0 };
/// ```
#[derive(Debug, Clone, PartialEq)]
pub struct Distribution {
    values: Vec<(Frac, u64)>,
    defined: u64,
    undefined: u64,
}

impl Distribution {
    /// Different values, increasing, as reduced fractions, with the number of pairs.
    pub fn values(&self) -> &[(Frac, u64)] {
        &self.values
    }
    /// Number of pairs that were sampled together at least once.
    pub fn defined(&self) -> u64 {
        self.defined
    }
    /// Number of pairs never sampled together.
    pub fn undefined(&self) -> u64 {
        self.undefined
    }
    /// Number of defined pairs with M <= c.
    pub fn count_le(&self, c: Frac) -> Result<u64, Error> {
        if c.den == 0 {
            return Err(Error::BadParameter("a threshold has denominator 0"));
        }
        Ok(self.values.iter().filter(|v| v.0.order(&c) != Ordering::Greater).map(|v| v.1).sum())
    }
    pub fn cdf(&self, c: Frac) -> Result<f64, Error> {
        Ok(self.count_le(c)? as f64 / self.defined.max(1) as f64)
    }
    /// (number of pairs with u1 < M <= u2, number of defined pairs).
    pub fn ambiguous(&self, u1: Frac, u2: Frac) -> Result<(u64, u64), Error> {
        check_thresholds(u1, u2)?;
        Ok((self.count_le(u2)? - self.count_le(u1)?, self.defined))
    }
    /// sum_{i>=2} (x_i - x_{i-1}) CDF(x_i): formula (6) of the paper as printed.
    pub fn area_printed(&self) -> f64 {
        let mut below = 0u64;
        let mut area = 0.0;
        let mut last: Option<Frac> = None;
        for (x, c) in &self.values {
            below += c;
            if let Some(l) = last {
                // One rounding for the difference of two fractions.
                let num = x.num as i64 * l.den as i64 - l.num as i64 * x.den as i64;
                area += num as f64 / (x.den as u64 * l.den as u64) as f64 * below as f64;
            }
            last = Some(*x);
        }
        area / self.defined.max(1) as f64
    }
    /// The integral of the CDF over [0,1] = 1 - mean of M.
    pub fn area_step(&self) -> f64 {
        self.values.iter().map(|(x, c)| (x.den - x.num) as f64 / x.den as f64 * *c as f64).sum::<f64>() / self.defined.max(1) as f64
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeltaIndex {
    /// Delta(k) = (A(k+1) - A(k))/A(k) for k > 2: formula (7) as printed.
    AsPrinted,
    /// Delta(k) = (A(k) - A(k-1))/A(k-1) for k > 2: as in the figures of the paper.
    Shifted,
}

/// Relative change of the areas A(2), A(3), ...; Delta(2) = A(2). Entry 0 belongs to k = 2.
/// With `running_max` the old area is the largest one so far.
pub fn delta(areas: &[f64], index: DeltaIndex, running_max: bool) -> Vec<Option<f64>> {
    let mut best = Vec::with_capacity(areas.len());
    let mut m = f64::NEG_INFINITY;
    for &a in areas {
        m = if running_max { m.max(a) } else { a };
        best.push(m);
    }
    let change = |old: usize| {
        let (a, b) = (best.get(old)?, areas.get(old + 1)?);
        Some((b - a) / a).filter(|d| d.is_finite())
    };
    (0..areas.len())
        .map(|i| match (i, index) {
            (0, _) => Some(areas[0]),
            (_, DeltaIndex::AsPrinted) => change(i),
            (_, DeltaIndex::Shifted) => change(i - 1),
        })
        .collect()
}

/// The k with the smallest ambiguity num/den, the first in the list on ties. Advice, not a test.
pub fn suggest_k(pac: &[(usize, (u64, u64))]) -> Result<usize, Error> {
    if pac.iter().any(|p| p.1 .1 == 0) {
        return Err(Error::NoDefinedPair);
    }
    let less = |a: (u64, u64), b: (u64, u64)| (a.0 as u128 * b.1 as u128) < (b.0 as u128 * a.1 as u128);
    let mut it = pac.iter();
    let mut best = it.next().ok_or(Error::Empty("list of k"))?;
    for p in it {
        if less(p.1, best.1) {
            best = p;
        }
    }
    Ok(best.0)
}
