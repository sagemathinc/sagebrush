//! Fixed copies, dominance, periodicity, and the groups of equal items in order of falling ratio.
use crate::{Bound, Error, Meter, Stop, MAX_ITEMS};
use std::cmp::Ordering;

pub(crate) struct Group {
    pub p: u64,
    pub w: u64,
    /// Copies that can be used: at most `cap / w`.
    pub u: u64,
    /// Range in `Reduced::members`.
    pub from: usize,
    pub to: usize,
}

pub(crate) struct Reduced {
    pub n: usize,
    /// Capacity left after the fixed copies.
    pub cap: u64,
    pub groups: Vec<Group>,
    /// Item indices by group, rising in each group.
    pub members: Vec<u32>,
    /// Bound per item, at most `cap / w`.
    pub bound: Vec<u64>,
    pub fixed: Vec<(u32, u64)>,
    pub fixed_weight: u64,
    /// Profit of the fixed copies.
    pub base: u128,
    /// Common factors taken out of the profits and weights of the groups; `cap` is divided by `unit_w`.
    pub unit_p: u64,
    pub unit_w: u64,
}

fn gcd(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// A bijection of the 64-bit numbers without visible order.
fn mix(w: u64) -> u64 {
    let v = (w ^ (w >> 32)).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    v ^ (v >> 29)
}

fn cross(p: u64, w: u64) -> u128 {
    p as u128 * w as u128
}

/// `Greater` when item a has the better ratio.
fn ratio(p: &[u64], w: &[u64], a: usize, b: usize) -> Ordering {
    cross(p[a], w[b]).cmp(&cross(p[b], w[a]))
}

fn alloc<T: Clone>(v: T, n: usize) -> Result<Vec<T>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    out.resize(n, v);
    Ok(out)
}

pub(crate) fn stopped(s: Stop) -> Error {
    match s {
        Stop::Cancel => Error::Cancelled,
        Stop::Limit => Error::Memory,
    }
}

pub(crate) fn poll(meter: &mut Meter) -> Result<(), Error> {
    meter.poll().map_err(stopped)
}

/// In a loop over the items: a poll now and then.
#[inline]
pub(crate) fn pass(j: usize, meter: &mut Meter) -> Result<(), Stop> {
    if j % SORT == SORT - 1 {
        meter.poll()
    } else {
        Ok(())
    }
}

/// Longest run that is sorted, passed over, or put into groups, between two polls.
const SORT: usize = 1 << 17;

/// Sort, with polls. `order` must never call two entries equal; then the result doesn't depend on how the list is halved.
pub(crate) fn sort<T>(v: &mut [T], order: &impl Fn(&T, &T) -> Ordering, meter: &mut Meter) -> Result<(), Stop> {
    if v.len() <= SORT {
        v.sort_unstable_by(order);
        return meter.poll();
    }
    let mid = v.len() / 2;
    v.select_nth_unstable_by(mid, order);
    meter.poll()?;
    let (low, high) = v.split_at_mut(mid);
    sort(low, order, meter)?;
    sort(high, order, meter)
}

pub(crate) fn reduce(p: &[u64], w: &[u64], b: &[Bound], capacity: u64, canonical: bool, meter: &mut Meter) -> Result<Reduced, Error> {
    let n = p.len();
    if w.len() != n || b.len() != n {
        return Err(Error::Length);
    }
    if n > MAX_ITEMS {
        return Err(Error::TooManyItems);
    }
    let mut fixed = Vec::new();
    let mut base = 0u128;
    let mut overflow = false;
    let mut bound = alloc(0u64, n)?;
    for j in 0..n {
        pass(j, meter).map_err(stopped)?;
        if p[j] == 0 || w[j] > capacity {
            continue;
        }
        if w[j] == 0 {
            match b[j] {
                Bound::Unbounded => return Err(Error::Unbounded(j)),
                Bound::Finite(c) => {
                    if c > 0 {
                        fixed.push((j as u32, c));
                        match base.checked_add(cross(p[j], c)) {
                            Some(s) => base = s,
                            None => overflow = true,
                        }
                    }
                }
            }
            continue;
        }
        let most = capacity / w[j];
        bound[j] = match b[j] {
            Bound::Unbounded => most,
            Bound::Finite(c) => c.min(most),
        };
    }
    if overflow {
        return Err(Error::Overflow);
    }
    poll(meter)?;
    let mut cap = capacity;
    let mut fixed_weight = 0;
    if b.contains(&Bound::Unbounded) {
        dominance(p, w, b, &mut bound, meter).map_err(stopped)?;
        if let Some((i, k)) = period(p, w, b, &bound, capacity, canonical, meter).map_err(stopped)? {
            cap -= k * w[i];
            fixed_weight = k * w[i];
            base = base.checked_add(cross(p[i], k)).ok_or(Error::Overflow)?;
            fixed.push((i as u32, k));
            for j in 0..n {
                pass(j, meter).map_err(stopped)?;
                if bound[j] > 0 {
                    bound[j] = bound[j].min(cap / w[j]);
                }
            }
        }
        poll(meter)?;
    }

    // Sort by ratio, then mixed weights, then index: neighbours of equal ratio should differ, or subset sums fill badly. The integer part of 2^64 p/w decides nearly every comparison.
    let live = bound.iter().filter(|&&u| u > 0).count();
    let mut keyed: Vec<(u128, u32)> = Vec::new();
    keyed.try_reserve_exact(live).map_err(|_| Error::Memory)?;
    for j in 0..n {
        pass(j, meter).map_err(stopped)?;
        if bound[j] > 0 {
            keyed.push((((p[j] as u128) << 64) / w[j] as u128, j as u32));
        }
    }
    let order = |a: &(u128, u32), c: &(u128, u32)| {
        let (i, j) = (a.1 as usize, c.1 as usize);
        c.0.cmp(&a.0).then_with(|| ratio(p, w, j, i)).then_with(|| mix(w[i]).cmp(&mix(w[j]))).then(i.cmp(&j))
    };
    sort(&mut keyed, &order, meter).map_err(stopped)?;
    let mut members = Vec::new();
    members.try_reserve_exact(live).map_err(|_| Error::Memory)?;
    let mut groups: Vec<Group> = Vec::new();
    for (k, &(_, j)) in keyed.iter().enumerate() {
        pass(k, meter).map_err(stopped)?;
        let i = j as usize;
        members.push(j);
        let end = members.len();
        match groups.last_mut() {
            Some(g) if g.p == p[i] && g.w == w[i] => {
                g.u = g.u.saturating_add(bound[i]).min(cap / g.w);
                g.to = end;
            }
            _ => {
                groups.try_reserve(1).map_err(|_| Error::Memory)?;
                groups.push(Group { p: p[i], w: w[i], u: bound[i], from: end - 1, to: end });
            }
        }
    }
    let (unit_p, unit_w) = groups.iter().fold((0, 0), |u, g| (gcd(u.0, g.p), gcd(u.1, g.w)));
    let (unit_p, unit_w) = (unit_p.max(1), unit_w.max(1));
    if unit_p > 1 || unit_w > 1 {
        for g in &mut groups {
            g.p /= unit_p;
            g.w /= unit_w;
        }
        cap /= unit_w;
    }
    Ok(Reduced { n, cap, groups, members, bound, fixed, fixed_weight, base, unit_p, unit_w })
}

/// Set the bound of items to 0 that an unbounded item makes useless, also for the canonical solution.
fn dominance(p: &[u64], w: &[u64], b: &[Bound], bound: &mut [u64], meter: &mut Meter) -> Result<(), Stop> {
    let free = |j: usize| b[j] == Bound::Unbounded;
    let mut best: Option<usize> = None;
    for j in 0..p.len() {
        pass(j, meter)?;
        if bound[j] > 0 && free(j) {
            best = match best {
                Some(i) if ratio(p, w, j, i) != Ordering::Greater => Some(i),
                _ => Some(j),
            };
        }
    }
    let Some(i) = best else { return meter.poll() };
    for j in 0..p.len() {
        pass(j, meter)?;
        if j == i || bound[j] == 0 || w[j] < w[i] {
            continue;
        }
        let a = w[j] / w[i];
        let have = cross(p[i], a);
        let equal = have == p[j] as u128 && a * w[i] == w[j];
        if have >= p[j] as u128 && (!equal || i < j) {
            bound[j] = 0;
        }
    }
    let mut order: Vec<u32> = (0..p.len() as u32).filter(|&j| bound[j as usize] > 0).collect();
    let key = |j: u32| (w[j as usize], std::cmp::Reverse(p[j as usize]), j);
    sort(&mut order, &|&a, &b| key(a).cmp(&key(b)), meter)?;
    let mut top = 0;
    for &j in &order {
        let j = j as usize;
        // An unbounded item seen before is not heavier; if weight and profit are equal its index is smaller.
        if top >= p[j] {
            bound[j] = 0;
        } else if free(j) {
            top = p[j];
        }
    }
    meter.poll()
}

/// The item and the number of copies that periodicity fixes.
fn period(p: &[u64], w: &[u64], b: &[Bound], bound: &[u64], cap: u64, canonical: bool, meter: &mut Meter) -> Result<Option<(usize, u64)>, Stop> {
    let mut best: Option<usize> = None;
    for j in 0..p.len() {
        pass(j, meter)?;
        if bound[j] == 0 {
            continue;
        }
        let better = match best {
            None => true,
            Some(i) => match ratio(p, w, j, i) {
                Ordering::Greater => true,
                Ordering::Less => false,
                // In canonical mode the first of the best items must be unbounded; otherwise prefer unbounded, then light.
                Ordering::Equal => {
                    !canonical && b[j] == Bound::Unbounded && (b[i] != Bound::Unbounded || w[j] < w[i])
                }
            },
        };
        if better {
            best = Some(j);
        }
    }
    let Some(i) = best.filter(|&i| b[i] == Bound::Unbounded) else { return Ok(None) };
    let heaviest = (0..p.len()).filter(|&j| j != i && bound[j] > 0).map(|j| w[j]).max().unwrap_or(0);
    let used = cross(w[i] - 1, heaviest);
    let k = (cap as u128).saturating_sub(used) / w[i] as u128;
    Ok((k > 0).then_some((i, k as u64)))
}

impl Reduced {
    /// Counts per group to counts per item: members fill in index order.
    pub fn spread(&self, count: &[u64]) -> Vec<u64> {
        let mut x = vec![0; self.n];
        for (g, &c) in self.groups.iter().zip(count) {
            let mut left = c;
            for &j in &self.members[g.from..g.to] {
                let t = left.min(self.bound[j as usize]);
                x[j as usize] = t;
                left -= t;
            }
        }
        x
    }
    /// Number of pieces 1, 2, 4, ..., rest over all groups.
    pub fn piece_count(&self) -> u64 {
        self.groups.iter().map(|g| (64 - g.u.leading_zeros()) as u64).sum()
    }
}

/// Split `u` copies in pieces 1, 2, 4, ..., rest, so that the subset sums are 0..=u.
pub(crate) fn split(mut u: u64) -> impl Iterator<Item = u64> {
    let mut m = 1u64;
    std::iter::from_fn(move || {
        if u == 0 {
            return None;
        }
        let t = m.min(u);
        u -= t;
        m = m.saturating_mul(2);
        Some(t)
    })
}
