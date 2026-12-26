//! Grids in two and three dimensions with the sum of absolute differences as penalty, exact: a region is cut at its mean by a minimum
//! cut, until its mean is the answer. Everything is in integers.
use crate::scale::{finite, moved, quotient, whole, Span, Step};
use crate::{admit, filled, room, Cancel, Clock, Error};
use std::ops::{Add, Neg, Sub};

/// Which samples are neighbours. The directions, in the order used for penalties and flows, as steps (plane, row, column):
/// `Faces`: (0,0,1), (0,1,0), and with more than one plane (1,0,0). `Corners` (one plane only): (0,0,1), (0,1,0), (0,1,1), (0,1,-1).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Near {
    Faces,
    Corners,
}

#[derive(Clone, Copy, Debug)]
pub enum GridPenalty<'a> {
    /// The same for every edge.
    Same(f64),
    /// One number for each direction of `Near`.
    Directions(&'a [f64]),
    /// l[d * n + i] for the edge from sample i in direction d. Places without an edge are not read.
    Each(&'a [f64]),
}

/// The minimiser. Sample i has the value num[r] / size[r] * 2^exponent with r = region[i]. Regions that touch can have equal values.
#[derive(Clone, Debug, PartialEq)]
pub struct Regions {
    pub region: Vec<u32>,
    pub num: Vec<i128>,
    pub size: Vec<u32>,
    pub exponent: i32,
    /// The minimiser for the data as given differs from this one by at most this much in every sample; 0 when nothing was rounded.
    pub moved: f64,
    /// The proof: flow[d * n + i] goes from sample i to its neighbour in direction d, in units of 2^exponent between two regions, and
    /// of 2^exponent / size[r] inside region r. 0 where there is no edge.
    pub flow: Vec<i128>,
}

impl Regions {
    /// Each value correctly rounded: one word for each sample and each region, within the limit.
    pub fn values(&self, max_words: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let (n, regions) = (self.region.len() as u128, self.num.len() as u128);
        admit(n.max(regions), n + regions, max_words)?;
        let mut clock = Clock::new(cancel);
        let (mut v, mut x) = (room(regions)?, room(n)?);
        for (num, size) in self.num.iter().zip(&self.size) {
            clock.tick()?;
            v.push(quotient(*num, *size as u64, self.exponent));
        }
        for r in &self.region {
            clock.tick()?;
            // no such region: only in an answer put together by hand
            x.push(v.get(*r as usize).copied().unwrap_or(f64::NAN));
        }
        Ok(x)
    }
}

/// The most 64-bit words `grid` takes for n samples and `directions` directions, its answer included; `each`: a penalty for each edge.
pub fn grid_words(n: u64, directions: u32, each: bool) -> u128 {
    let (n, d) = (n as u128, directions as u128);
    // penalties for the directions; two numbers for each sample; flows, and penalties, in up to two words; the flows once more for the answer; its regions
    8 + 4 * n + 2 * d * n * (1 + each as u128) + 2 * d * n + 2 * n + n.div_ceil(2)
        // region, order, queue, label, place of the neighbours
        + 4 * n.div_ceil(2) + n.div_ceil(8)
}

trait Int: Copy + Ord + Default + Add<Output = Self> + Sub<Output = Self> + Neg<Output = Self> {
    fn of(v: i128) -> Self;
    fn wide(self) -> i128;
    fn times(self, k: u32) -> Self;
    /// self * a / b, towards zero
    fn rescale(self, a: u32, b: u32) -> Self;
}
impl Int for i64 {
    fn of(v: i128) -> Self {
        v as i64
    }
    fn wide(self) -> i128 {
        self as i128
    }
    #[inline(always)]
    fn times(self, k: u32) -> Self {
        self * k as i64
    }
    #[inline(always)]
    fn rescale(self, a: u32, b: u32) -> Self {
        if self.unsigned_abs() < 1 << 31 { self * a as i64 / b as i64 } else { (self as i128 * a as i128 / b as i128) as i64 }
    }
}
impl Int for i128 {
    fn of(v: i128) -> Self {
        v
    }
    fn wide(self) -> i128 {
        self
    }
    #[inline(always)]
    fn times(self, k: u32) -> Self {
        self * k as i128
    }
    #[inline(always)]
    fn rescale(self, a: u32, b: u32) -> Self {
        // the same number without the long product
        self / b as i128 * a as i128 + self % b as i128 * a as i128 / b as i128
    }
}

/// Sizes for the numbers: |y| <= y, l <= l, `degree` neighbours, n samples (SPEC.md, "Range").
fn bits(y: u128, l: u128, degree: u32, n: usize) -> Option<(bool, bool)> {
    let (n, dl) = (n as u128, l.checked_mul(degree as u128)?);
    let top = y.checked_add(dl)?.checked_mul(2)?.checked_add(dl.checked_mul(3)?)?.checked_mul(n)?;
    Some((top < 1 << 62, top < 1 << 126))
}

struct Shape {
    n: usize,
    /// Step in the list of samples for each direction, and the number of directions.
    step: [usize; 4],
    count: usize,
}
impl Shape {
    /// The neighbours of a sample, as bits: 2d for the one in direction d, 2d+1 for the one against it.
    fn sides(dims: [usize; 3], near: Near, at: [usize; 3]) -> u8 {
        let ([_, r, c], [z, i, j]) = (dims, at);
        let mut m = 0;
        let mut set = |bit: u32, yes: bool| m |= (yes as u8) << bit;
        set(0, j + 1 < c);
        set(1, j > 0);
        set(2, i + 1 < r);
        set(3, i > 0);
        if near == Near::Corners {
            set(4, i + 1 < r && j + 1 < c);
            set(5, i > 0 && j > 0);
            set(6, i + 1 < r && j > 0);
            set(7, i > 0 && j + 1 < c);
        } else {
            set(4, z + 1 < dims[0]);
            set(5, z > 0);
        }
        m
    }
}

/// Penalties: one for each direction, or one for each edge.
struct Caps<T> {
    each: bool,
    v: Vec<T>,
}

struct Work<'a, 'b, T> {
    s: &'b Shape,
    caps: &'b Caps<T>,
    sides: &'b [u8],
    /// Sample minus the flow that leaves its region.
    y: Vec<T>,
    /// What is left of y - mean after the flow, times the size of the region.
    extra: Vec<T>,
    /// Inside a region in units of 1 / its size, else in units of 1.
    flow: Vec<T>,
    label: Vec<u32>,
    region: &'b mut [u32],
    queue: Vec<u32>,
    clock: Clock<'a>,
}

const FAR: u32 = u32::MAX;

impl<T: Int> Work<'_, '_, T> {
    /// The neighbour on side b, the number of the edge, and whether the edge starts here.
    #[inline(always)]
    fn side(&self, i: usize, b: usize) -> (usize, usize, bool) {
        let (d, step) = (b >> 1, self.s.step[b >> 1]);
        if b & 1 == 0 { (i + step, d * self.s.n + i, true) } else { (i - step, d * self.s.n + i - step, false) }
    }
    #[inline(always)]
    fn cap(&self, e: usize, b: usize) -> T {
        self.caps.v[if self.caps.each { e } else { b >> 1 }]
    }
    /// Flow out of i through the edge.
    #[inline(always)]
    fn out(&self, e: usize, starts: bool) -> T {
        if starts { self.flow[e] } else { -self.flow[e] }
    }

    /// Labels: the length of the shortest way to a sample with extra < 0 along edges with room, FAR without one. The queue then holds
    /// the samples reached, nearest first. m is the size of the region.
    fn distances(&mut self, set: &[u32], m: u32) -> Result<(), Error> {
        let zero = T::default();
        self.queue.clear();
        for i in set {
            self.clock.tick()?;
            let sink = self.extra[*i as usize] < zero;
            self.label[*i as usize] = if sink { 0 } else { FAR };
            if sink {
                self.queue.push(*i);
            }
        }
        let mut at = 0;
        while at < self.queue.len() {
            self.clock.tick()?;
            let j = self.queue[at] as usize;
            at += 1;
            let mut sides = self.sides[j];
            while sides != 0 {
                let b = sides.trailing_zeros() as usize;
                sides &= sides - 1;
                let (i, e, starts) = self.side(j, b);
                // room from i to j: cap - (flow out of i) = cap + (flow out of j)
                if self.region[i] == self.region[j] && self.label[i] == FAR && self.cap(e, b).times(m) + self.out(e, starts) > zero {
                    self.label[i] = self.label[j] + 1;
                    self.queue.push(i as u32);
                }
            }
        }
        Ok(())
    }

    /// Moves the extra of the region towards the samples that lack some, until no way is left. True when nothing is left over.
    fn balance(&mut self, set: &[u32], m: u32) -> Result<bool, Error> {
        let zero = T::default();
        self.distances(set, m)?;
        loop {
            // first in, first out; at most m samples wait, each at most once
            let mut wait = 0;
            for q in 0..self.queue.len() {
                self.clock.tick()?;
                let i = self.queue[q];
                if self.extra[i as usize] > zero {
                    self.queue[wait] = i;
                    wait += 1;
                }
            }
            if wait == 0 {
                break;
            }
            self.queue.resize(set.len(), 0);
            let (mut head, mut lifts) = (0, 0);
            while wait > 0 && lifts < m {
                let i = self.queue[head] as usize;
                head = if head + 1 == set.len() { 0 } else { head + 1 };
                wait -= 1;
                // discharge
                while self.extra[i] > zero {
                    self.clock.tick()?;
                    let (mut low, mut sides) = (FAR, self.sides[i]);
                    while sides != 0 {
                        let b = sides.trailing_zeros() as usize;
                        sides &= sides - 1;
                        let (j, e, starts) = self.side(i, b);
                        if self.region[j] != self.region[i] || self.label[j] == FAR {
                            continue;
                        }
                        let room = self.cap(e, b).times(m) - self.out(e, starts);
                        if room <= zero {
                            continue;
                        }
                        if self.label[i] == self.label[j] + 1 {
                            let some = room.min(self.extra[i]);
                            self.flow[e] = if starts { self.flow[e] + some } else { self.flow[e] - some };
                            self.extra[i] = self.extra[i] - some;
                            let had = self.extra[j];
                            self.extra[j] = had + some;
                            if had <= zero && had + some > zero {
                                let tail = head + wait;
                                self.queue[if tail >= set.len() { tail - set.len() } else { tail }] = j as u32;
                                wait += 1;
                            }
                            if self.extra[i] == zero {
                                break;
                            }
                            if some == room {
                                continue;
                            }
                        }
                        low = low.min(self.label[j]);
                    }
                    if self.extra[i] > zero {
                        lifts += 1;
                        // m labels 0 .. m-1 are enough for a way inside the region
                        self.label[i] = if low >= m - 1 { FAR } else { low + 1 };
                        if self.label[i] == FAR {
                            break;
                        }
                    }
                }
            }
            self.distances(set, m)?;
        }
        // extras add up to zero, so none above zero means none at all
        for i in set {
            self.clock.tick()?;
            if self.extra[*i as usize] != zero {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// One region: `set` holds its samples, `was` is the unit of its flows. The number of samples at or above the mean, moved to the
    /// front of `set`; all of them when the mean is the answer. And the sum of its y.
    fn region(&mut self, set: &mut [u32], was: u32) -> Result<(usize, T), Error> {
        let (zero, m) = (T::default(), set.len() as u32);
        let mut sum = zero;
        for i in set.iter() {
            self.clock.tick()?;
            sum = sum + self.y[*i as usize];
            for d in 0..self.s.count {
                let i = *i as usize;
                if self.sides[i] >> (2 * d) & 1 == 1 && self.region[i + self.s.step[d]] == self.region[i] {
                    let e = d * self.s.n + i;
                    self.flow[e] = self.flow[e].rescale(m, was);
                }
            }
        }
        for i in set.iter() {
            self.clock.tick()?;
            let i = *i as usize;
            let mut extra = self.y[i].times(m) - sum;
            let mut sides = self.sides[i];
            while sides != 0 {
                let b = sides.trailing_zeros() as usize;
                sides &= sides - 1;
                let (j, e, starts) = self.side(i, b);
                if self.region[j] == self.region[i] {
                    extra = extra - self.out(e, starts);
                }
            }
            self.extra[i] = extra;
        }
        if self.balance(set, m)? {
            return Ok((set.len(), sum));
        }
        // the samples without a way to a lack are the upper part: all edges from them to the others are full
        self.queue.clear();
        let mut upper = 0;
        for q in 0..set.len() {
            self.clock.tick()?;
            let i = set[q];
            if self.label[i as usize] == FAR {
                set[upper] = i;
                upper += 1;
            } else {
                self.queue.push(i);
            }
        }
        set[upper..].copy_from_slice(&self.queue);
        let name = self.region[set[0] as usize] + upper as u32;
        for i in &set[upper..] {
            self.region[*i as usize] = name;
        }
        for i in &set[..upper] {
            self.clock.tick()?;
            let i = *i as usize;
            let mut sides = self.sides[i];
            while sides != 0 {
                let b = sides.trailing_zeros() as usize;
                sides &= sides - 1;
                let (j, e, starts) = self.side(i, b);
                if self.region[j] == name {
                    let cap = self.cap(e, b);
                    self.flow[e] = if starts { cap } else { -cap };
                    self.y[i] = self.y[i] - cap;
                    self.y[j] = self.y[j] + cap;
                }
            }
        }
        Ok((upper, sum))
    }
}

struct Problem<'a> {
    y: &'a [f64],
    penalty: GridPenalty<'a>,
    shape: Shape,
    sides: Vec<u8>,
    /// No penalty above zero: the answer is y, and cutting would be slow for some data.
    free: bool,
    e: i32,
}

struct Answer {
    region: Vec<u32>,
    num: Vec<i128>,
    size: Vec<u32>,
    flow: Vec<i128>,
}

fn solve<T: Int>(p: &Problem, cancel: Cancel) -> Result<Answer, Error> {
    let (n, count) = (p.shape.n, p.shape.count);
    let mut clock = Clock::new(cancel);
    let int = |x: f64| T::of(whole(x, p.e).map_or(0, |v| v.0));
    let (each, list) = match &p.penalty {
        GridPenalty::Same(l) => (false, std::slice::from_ref(l)),
        GridPenalty::Directions(l) => (false, *l),
        GridPenalty::Each(l) => (true, *l),
    };
    let size = if each { count * n } else { count };
    let mut caps = Caps { each, v: room(size as u128)? };
    for i in 0..size {
        clock.tick()?;
        let there = !each || p.sides[i % n] >> (2 * (i / n)) & 1 == 1;
        caps.v.push(if there { int(if list.len() == 1 { list[0] } else { list[i] }) } else { T::default() });
    }
    let samples = n as u128;
    let mut region = filled(samples, 0u32, cancel)?;
    let mut set: Vec<u32> = room(samples)?;
    let mut w = Work {
        s: &p.shape, caps: &caps, sides: &p.sides,
        y: room(samples)?,
        extra: filled(samples, T::default(), cancel)?,
        flow: filled(samples * count as u128, T::default(), cancel)?,
        label: filled(samples, 0, cancel)?,
        region: &mut region, queue: room(samples)?, clock,
    };
    for (i, x) in p.y.iter().enumerate() {
        w.clock.tick()?;
        w.y.push(int(*x));
        set.push(i as u32);
    }
    let (mut num, mut sizes) = (room(samples)?, room(samples)?);
    // regions still to do: first and last place in `set`, and the unit of their flows. The larger half waits, so 32 are enough
    let mut todo = [(0usize, 0usize, 1u32); 33];
    let mut waiting = usize::from(n > 0);
    todo[0] = (0, n, 1);
    while waiting > 0 {
        w.clock.tick()?;
        waiting -= 1;
        let (lo, hi, was) = todo[waiting];
        let part = &mut set[lo..hi];
        let (upper, sum) = if p.free || part.len() == 1 {
            if p.free {
                w.region[part[0] as usize] = lo as u32;
            }
            (1, w.y[part[0] as usize])
        } else {
            w.region(part, was)?
        };
        if upper == hi - lo || p.free {
            // from here on the flows inside this region stay
            num.push(sum.wide());
            sizes.push(upper as u32);
            for i in &set[lo..lo + upper] {
                // its name until the end: how many regions were done before it, in `label`
                w.label[*i as usize] = num.len() as u32 - 1;
            }
            if p.free && lo + 1 < hi {
                todo[waiting] = (lo + 1, hi, 1);
                waiting += 1;
            }
        } else {
            let (a, b, unit) = ((lo, lo + upper), (lo + upper, hi), (hi - lo) as u32);
            let (large, small) = if 2 * upper >= hi - lo { (a, b) } else { (b, a) };
            todo[waiting] = (large.0, large.1, unit);
            todo[waiting + 1] = (small.0, small.1, unit);
            waiting += 2;
        }
    }
    let Work { label, flow, mut clock, y, extra, queue, .. } = w;
    drop((y, extra, queue, set));
    let mut wide = room(flow.len() as u128)?;
    for z in &flow {
        clock.tick()?;
        wide.push(z.wide());
    }
    Ok(Answer { region: label, num, size: sizes, flow: wide })
}

/// The minimiser of 1/2 sum_i (y_i - x_i)^2 + sum over neighbours l_ij |x_i - x_j|. dims: planes, rows, columns; a picture has one plane.
#[allow(clippy::too_many_arguments)]
pub fn grid(
    y: &[f64], dims: [usize; 3], near: Near, penalty: GridPenalty, step: Step, max_words: usize, cancel: Cancel,
) -> Result<Regions, Error> {
    let n = y.len();
    let count = if near == Near::Corners { 4 } else if dims[0] > 1 { 3 } else { 2 };
    let cells = (dims[0] as u128 * dims[1] as u128).checked_mul(dims[2] as u128);
    let (list, each): (&[f64], bool) = match &penalty {
        GridPenalty::Same(l) => (std::slice::from_ref(l), false),
        GridPenalty::Directions(l) => (l, false),
        GridPenalty::Each(l) => (l, true),
    };
    let right = match penalty {
        GridPenalty::Same(_) => true,
        GridPenalty::Directions(_) => list.len() == count,
        GridPenalty::Each(_) => list.len() as u128 == count as u128 * n as u128,
    };
    if cells != Some(n as u128) || near == Near::Corners && dims[0] > 1 || !right {
        return Err(Error::Shape);
    }
    admit(n as u128, grid_words(n as u64, count as u32, each), max_words)?;
    let mut clock = Clock::new(cancel);
    finite(y, false, &mut clock)?;
    if !each {
        finite(list, true, &mut clock)?;
    }
    if n == 0 {
        // the only thing left that can be wrong
        Span::NONE.exponent(step, 0, |_| Ok(true))?;
        return Ok(Regions { region: Vec::new(), num: Vec::new(), size: Vec::new(), exponent: 0, moved: 0.0, flow: Vec::new() });
    }
    let wide = dims[2];
    let step_of = if near == Near::Corners { [1, wide, wide + 1, wide.saturating_sub(1)] } else { [1, wide, dims[1] * wide, 0] };
    let shape = Shape { n, step: step_of, count };
    let mut sides = room(n as u128)?;
    let mut span = Span::NONE;
    let mut free = true;
    // directions with an edge
    let mut used = [false; 4];
    for (i, v) in y.iter().enumerate() {
        clock.tick()?;
        let (row, j) = (i / dims[2], i % dims[2]);
        let m = Shape::sides(dims, near, [row / dims[1], row % dims[1], j]);
        for d in 0..count {
            if m >> (2 * d) & 1 == 1 {
                let l = if each { list[d * n + i] } else if list.len() == 1 { list[0] } else { list[d] };
                if each {
                    finite(&[l], true, &mut clock)?;
                }
                span.see(l);
                used[d] = true;
                free &= l == 0.0;
            }
        }
        span.see(*v);
        sides.push(m);
    }
    let degree = 2 * count as u32;
    // the largest numbers for an exponent, and how far samples and penalties move
    let mut sizes = |e: i32| -> Result<Option<(bool, f64, f64)>, Error> {
        let (mut most, mut dy, mut top, mut dl) = (0u128, 0f64, 0u128, 0f64);
        for (i, v) in y.iter().enumerate() {
            clock.tick()?;
            let Some((v, d)) = whole(*v, e) else { return Ok(None) };
            (most, dy) = (most.max(v.unsigned_abs()), dy.max(d));
            for d in 0..if each { count } else { 0 } {
                if sides[i] >> (2 * d) & 1 == 1 {
                    let Some((l, d)) = whole(list[d * n + i], e) else { return Ok(None) };
                    (top, dl) = (top.max(l.unsigned_abs()), dl.max(d));
                }
            }
        }
        for (k, l) in list.iter().enumerate().take(count) {
            if each || !(used[k] || list.len() == 1 && used.contains(&true)) {
                continue;
            }
            let Some((l, d)) = whole(*l, e) else { return Ok(None) };
            (top, dl) = (top.max(l.unsigned_abs()), dl.max(d));
        }
        Ok(bits(most, top, degree, n).filter(|b| b.1).map(|b| (b.0, dy, dl)))
    };
    // 2 (1 + 8) n 2^h + 3 * 8 n 2^h < 2^6 n 2^h
    let log = (usize::BITS - n.leading_zeros()) as i32;
    let e = span.exponent(step, log + 6, |e| Ok(sizes(e)?.is_some()))?;
    let (short, dy, dl) = sizes(e)?.ok_or(Error::Range)?;
    let p = Problem { y, penalty, shape, sides, free, e };
    let a = if short { solve::<i64>(&p, cancel)? } else { solve::<i128>(&p, cancel)? };
    Ok(Regions { region: a.region, num: a.num, size: a.size, exponent: e, moved: moved(dy, dl, degree), flow: a.flow })
}
