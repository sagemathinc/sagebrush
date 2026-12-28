//! Queries: one by one, or a grid of them axis by axis. Both give the same bits (SPEC.md, proof 7).
use crate::axis::{modes, place, Place, Stencil, W};
use crate::interpolant::{free, ldexp, Axis, Rule};
use crate::steps::{find, on_axis, FILL, GONE, NONE};
use crate::{permute, poll, size, to_columns, Cancel, Error, Interpolant, Method, Order, Outside, Points, CHUNK};
use std::cell::Cell;

/// Scattered queries, or all points of a grid (row-major).
pub(crate) enum Queries<'a> {
    Points(Points<'a>, usize),
    /// The axes, and for each the number of queries in one step of it.
    Grid(&'a [&'a [f64]], Vec<usize>),
}

impl Queries<'_> {
    pub fn coordinate(&self, a: usize, from: usize, to: usize, out: &mut Vec<f64>) {
        match self {
            Queries::Points(p, d) => p.coordinate(a, *d, from, to, out),
            Queries::Grid(x, step) => {
                let n = x[a].len();
                out.extend((from..to).map(|i| x[a][i / step[a] % n]))
            }
        }
    }
}

/// Under `Error`: the first axis with a query outside, and its first one.
pub(crate) fn refuse(x: &[Vec<f64>], q: &Queries, nq: usize, o: &[Outside], cancel: Cancel) -> Result<(), Error> {
    let mut c = Vec::new();
    for (a, x) in x.iter().enumerate().filter(|(a, _)| o[*a] == Outside::Error) {
        let (lo, hi) = (x[0], x[x.len() - 1]);
        for from in (0..nq).step_by(CHUNK) {
            poll(cancel)?;
            c.clear();
            q.coordinate(a, from, nq.min(from + CHUNK), &mut c);
            if let Some(i) = c.iter().position(|q| !(*q >= lo && *q <= hi)) {
                return Err(Error::Outside(from + i, a));
            }
        }
    }
    Ok(())
}

/// Flags of a query: NONE = NaN, FILL - a = filled by axis a, 0 = neither.
fn mark(flag: &mut usize, p: Place, a: usize, instead: f64) -> (f64, bool) {
    match p {
        Place::At(q, moved) => return (q, moved),
        Place::Fill(_) => if *flag == 0 { *flag = FILL - a },
        Place::Nan | Place::Refused => *flag = NONE,
    }
    (instead, false)
}
fn filler(flag: usize, o: &[Outside]) -> f64 {
    match o.get(FILL.wrapping_sub(flag)) {
        Some(Outside::Constant(v)) => *v,
        _ => f64::NAN,
    }
}

/// The contraction for one query of a block. The last axis is the innermost.
struct Tree<'a> {
    c: &'a [f64],
    r: usize,
    st: &'a [Vec<Stencil>],
    stride: Vec<usize>,
    reads: Cell<usize>,
    stop: Cell<bool>,
    cancel: Cancel<'a>,
}

impl Tree<'_> {
    fn tick(&self, n: usize) {
        let t = self.reads.get() + n;
        self.reads.set(t);
        if t >= CHUNK {
            self.reads.set(0);
            if (self.cancel)() {
                self.stop.set(true);
            }
        }
    }
    #[inline]
    fn leaf<const L: usize>(&self, at: usize) -> [f64; L] {
        let mut o = [0.0; L];
        o.copy_from_slice(&self.c[at..at + L]);
        o
    }
    fn node<const L: usize>(&self, a: usize, j: usize, off: usize, lane: usize) -> [f64; L] {
        let mut y = [[0.0; L]; W];
        let Some(st) = self.st.get(a) else { return self.leaf(off * self.r + lane) };
        let s = &st[j];
        let step = self.stride[a];
        let mut at = off + s.at * step;
        if a + 1 == self.st.len() {
            for y in y.iter_mut().take(s.width) {
                *y = self.leaf(at * self.r + lane);
                at += step;
            }
            self.tick(L * W);
        } else {
            if self.stop.get() {
                return [0.0; L];
            }
            for y in y.iter_mut().take(s.width) {
                *y = self.node(a + 1, j, at, lane);
                at += step;
            }
        }
        s.mix(&y)
    }
}

const LANES: usize = 8;

/// `mix` along one axis: [pre][len][post] to [pre][stencils][post].
fn pass(v: &[f64], pre: usize, len: usize, st: &[Stencil], post: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    fn part<const L: usize>(b: &[f64], s: &Stencil, post: usize, at: usize, o: &mut [f64]) {
        let mut y = [[0.0; L]; W];
        for (k, y) in y.iter_mut().enumerate().take(s.width) {
            y.copy_from_slice(&b[(s.at + k) * post + at..][..L]);
        }
        o[at..at + L].copy_from_slice(&s.mix(&y));
    }
    let mut out = vec![0.0; pre * st.len() * post];
    let mut work = 0;
    for (b, o) in v.chunks_exact(len * post).zip(out.chunks_exact_mut((st.len() * post).max(1))) {
        for (s, o) in st.iter().zip(o.chunks_exact_mut(post)) {
            work += post * W;
            if work >= CHUNK {
                work = 0;
                poll(cancel)?;
            }
            let whole = post - post % LANES;
            for at in (0..whole).step_by(LANES) {
                part::<LANES>(b, s, post, at, o);
            }
            for at in whole..post {
                part::<1>(b, s, post, at, o);
            }
        }
    }
    Ok(out)
}

impl Interpolant {
    fn orders(&self, nu: &[usize]) -> Result<Vec<usize>, Error> {
        let d = self.ax.len();
        if nu.is_empty() {
            return Ok(vec![0; d]);
        }
        if nu.len() != d {
            return Err(Error::Length);
        }
        let smooth = matches!(self.method, Method::Linear | Method::Convolution | Method::Spline | Method::Quintic);
        if !smooth && nu.iter().any(|&n| n > 0) {
            return Err(Error::Method);
        }
        Ok(nu.to_vec())
    }

    /// Which queries are outside the grid (a NaN coordinate isn't outside).
    pub fn is_outside(&self, points: Points, cancel: Cancel) -> Result<Vec<bool>, Error> {
        let d = self.ax.len();
        let nq = points.count(d)?;
        let mut out = vec![false; nq];
        let mut c = Vec::new();
        for (a, x) in self.ax.iter().enumerate() {
            let (lo, hi) = (x.x[0], x.x[x.x.len() - 1]);
            for (b, o) in out.chunks_mut(CHUNK).enumerate() {
                poll(cancel)?;
                c.clear();
                points.coordinate(a, d, b * CHUNK, b * CHUNK + o.len(), &mut c);
                for (o, &q) in o.iter_mut().zip(&c) {
                    *o |= q < lo || q > hi;
                }
            }
        }
        Ok(out)
    }

    /// The values (or derivatives of orders nu; `[]`: none) at scattered points. `outside`: one mode, or one for each axis.
    pub fn eval(&self, points: Points, nu: &[usize], outside: &[Outside], cancel: Cancel) -> Result<Vec<f64>, Error> {
        poll(cancel)?;
        let d = self.ax.len();
        let nq = points.count(d)?;
        size([nq, self.grid.r])?;
        let nu = self.orders(nu)?;
        let o = modes(outside, d)?;
        let q = Queries::Points(points, d);
        refuse(&self.grid.x, &q, nq, &o, cancel)?;
        let v = self.each(&q, nq, &nu, &o, cancel)?;
        self.deliver(v, &[nq], cancel)
    }

    fn deliver(&self, v: Vec<f64>, dims: &[usize], cancel: Cancel) -> Result<Vec<f64>, Error> {
        if self.grid.order == Order::F { to_columns(v, dims, self.grid.r, cancel) } else { Ok(v) }
    }

    /// The exponent of what is computed: of the data, and of the axes in derivatives (d/dx = 2^unit d/dX; from the 6th on all are 0).
    fn exponent(&self, nu: &[usize]) -> i32 {
        self.ax.iter().zip(nu).fold(self.gain, |e, (x, &n)| e.saturating_add(x.unit * n.min(6) as i32))
    }

    /// One query after the other; sizes and modes are checked. [query][trailing].
    fn each(&self, q: &Queries, nq: usize, nu: &[usize], o: &[Outside], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let r = self.grid.r;
        if let Method::Step(how) = self.method {
            let mut out = Vec::with_capacity(nq * r);
            for c in find(&self.grid.x, q, nq, how, o, cancel)?.chunks((CHUNK / r).max(1)) {
                poll(cancel)?;
                for &i in c {
                    if i >= GONE {
                        out.resize(out.len() + r, filler(i, o));
                    } else {
                        out.extend_from_slice(&self.grid.v[i * r..(i + 1) * r]);
                    }
                }
            }
            return Ok(out);
        }
        let mut out = vec![0.0; nq * r];
        let free = matches!(self.method, Method::Pchip | Method::Makima);
        // One-point axes take no part, but for the first one with a derivative: it makes everything inside it 0
        let nil = self.ax.iter().zip(nu).position(|(x, &n)| x.rule.is_none() && n > 0);
        let used = |a: usize| self.ax[a].rule.is_some() || nil == Some(a);
        let axes: Vec<&Axis> = (0..self.ax.len()).filter(|&a| used(a)).map(|a| &self.ax[a]).collect();
        const B: usize = 256;
        let mut raw = Vec::with_capacity(B);
        let mut flags = Vec::with_capacity(B);
        let mut c: Vec<Vec<(f64, bool)>> = vec![Vec::with_capacity(B); axes.len()];
        let mut st: Vec<Vec<Stencil>> = vec![Vec::with_capacity(B); axes.len()];
        let mut hints = vec![0; axes.len()];
        let busy = Cell::new(0);
        let e = self.exponent(nu);
        for (b, out) in out.chunks_mut(B * r).enumerate() {
            let (from, n) = (b * B, out.len() / r);
            busy.set(busy.get() + n * self.ax.len());
            if busy.get() >= CHUNK {
                busy.set(0);
                poll(cancel)?;
            }
            flags.clear();
            flags.resize(n, 0usize);
            let mut k = 0;
            for (a, x) in self.ax.iter().enumerate() {
                let (lo, hi) = (x.x[0], x.x[x.x.len() - 1]);
                raw.clear();
                q.coordinate(a, from, from + n, &mut raw);
                let used = used(a);
                if used {
                    c[k].clear();
                }
                for (&q, f) in raw.iter().zip(&mut flags) {
                    let p = mark(f, place(q, lo, hi, o[a], x.rule.is_none()), a, lo);
                    if used {
                        c[k].push(p);
                    }
                }
                if used {
                    if !free {
                        st[k].clear();
                        x.stencils(&c[k], nu[a], &mut st[k]);
                        if x.from > 0 {
                            for s in &mut st[k] {
                                // (one before the first held is far beyond the last: found below)
                                s.at = s.at.wrapping_sub(x.from);
                            }
                        }
                    }
                    k += 1;
                }
            }
            // (`resume` was given a part of the coefficients: do these queries read others?)
            if self.grid.v.is_empty() && st.iter().zip(&axes).any(|(s, x)| s.iter().zip(&flags).any(|(s, &f)| {
                f == 0 && s.width > 0 && s.at.checked_add(s.width).is_none_or(|to| to > x.len)
            })) {
                return Err(Error::Length);
            }
            if free {
                self.windows(&axes, &c, &flags, &mut hints, out, cancel)?;
            } else {
                let t = Tree {
                    c: self.coefs(), r, st: &st, stride: axes.iter().map(|x| x.stride).collect(),
                    reads: Cell::new(busy.get()), stop: Cell::new(false), cancel,
                };
                for (j, out) in out.chunks_exact_mut(r).enumerate().filter(|(j, _)| flags[*j] == 0) {
                    let whole = r - r % LANES;
                    for lane in (0..whole).step_by(LANES) {
                        out[lane..lane + LANES].copy_from_slice(&t.node::<LANES>(0, j, 0, lane));
                    }
                    for (lane, o) in out.iter_mut().enumerate().skip(whole) {
                        *o = t.node::<1>(0, j, 0, lane)[0];
                    }
                    if t.stop.get() {
                        return Err(Error::Cancelled);
                    }
                }
                busy.set(t.reads.get());
            }
            if e != 0 {
                for v in out.iter_mut() {
                    *v = ldexp(*v, e);
                }
            }
            for (out, &f) in out.chunks_exact_mut(r).zip(&flags).filter(|(_, &f)| f != 0) {
                out.fill(filler(f, o));
            }
        }
        Ok(out)
    }

    /// Pchip and makima: each query from its own window, last axis first.
    fn windows(&self, axes: &[&Axis], c: &[Vec<(f64, bool)>], flags: &[usize], hints: &mut [usize], out: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        let r = self.grid.r;
        let mut w = vec![(0, 0); axes.len()];
        let mut dims = vec![r; axes.len() + 1];
        let mut step = vec![1isize; axes.len() + 1];
        let mut work = CHUNK;
        for (j, out) in out.chunks_exact_mut(r).enumerate().filter(|(j, _)| flags[*j] == 0) {
            if work >= CHUNK {
                work = 0;
                poll(cancel)?;
            }
            let mut start = 0;
            for (a, x) in axes.iter().enumerate() {
                w[a] = x.window(c[a][j].0, &mut hints[a]);
                dims[a + 1] = w[a].1 - w[a].0 + 1;
                step[a + 1] = (x.stride * r) as isize;
                start += w[a].0 * x.stride * r;
            }
            // [trailing][window]: no larger than the data
            let mut v = permute(&self.grid.v, &dims, &step, start, cancel)?;
            for (a, x) in axes.iter().enumerate().rev() {
                let (lo, hi) = w[a];
                if let (Some(Rule::Free(rule, _)), true) = (&x.rule, hi > lo) {
                    work += 8 * v.len();
                    v = free(&x.scaled[lo..=hi], &v, &[x.scale(c[a][j].0)], rule, false, cancel)?;
                }
            }
            for (o, v) in out.iter_mut().zip(&v) {
                // (no -0: `Pp` may give 0 for it)
                *o = v + 0.0;
            }
        }
        Ok(())
    }

    /// The values at all points of the grid with these axes (any order of the coordinates, repetitions allowed).
    pub fn eval_grid(&self, axes: &[&[f64]], nu: &[usize], outside: &[Outside], cancel: Cancel) -> Result<Vec<f64>, Error> {
        poll(cancel)?;
        let d = self.ax.len();
        if axes.len() != d {
            return Err(Error::Length);
        }
        let r = self.grid.r;
        let dims: Vec<usize> = axes.iter().map(|q| q.len()).collect();
        let total = size(dims.iter().copied().chain([r]))?;
        let nu = self.orders(nu)?;
        let o = modes(outside, d)?;
        if total == 0 {
            return Ok(Vec::new());
        }
        for (a, q) in axes.iter().enumerate() {
            let one = Queries::Points(Points::Columns(std::slice::from_ref(q)), 1);
            refuse(&self.grid.x[a..a + 1], &one, q.len(), &o[a..a + 1], cancel).map_err(|e| match e {
                Error::Outside(i, _) => Error::Outside(i, a),
                e => e,
            })?;
        }
        let v = match self.passes(axes, total, &nu, &o, cancel)? {
            Some(v) => v,
            None => {
                let mut step = vec![1; d];
                for a in (1..d).rev() {
                    step[a - 1] = step[a] * dims[a];
                }
                self.each(&Queries::Grid(axes, step), total / r, &nu, &o, cancel)?
            }
        };
        self.deliver(v, &dims, cancel)
    }

    /// Axis by axis; None if that is not worth it, takes too much memory, or meets an overflow (or an axis too long for `Pp`) in pchip or makima.
    fn passes(&self, q: &[&[f64]], total: usize, nu: &[usize], o: &[Outside], cancel: Cancel) -> Result<Option<Vec<f64>>, Error> {
        if self.ax.iter().any(|x| x.len != Interpolant::entries(self.method, x.x.len())) {
            return Ok(None);
        }
        let r = self.grid.r;
        let free_rule = matches!(self.method, Method::Pchip | Method::Makima);
        // The size of each intermediate array, and the work (in numbers read), here and one by one
        let room = (4 * total.max(self.coefs().len())).clamp(CHUNK, crate::MAX_LEN);
        let (mut here, mut single) = (0.0, total as f64);
        let mut post = r;
        for (x, q) in self.ax.iter().zip(q).rev() {
            let pre = x_pre(&self.ax, x);
            let Some(n) = pre.checked_mul(post).and_then(|n| n.checked_mul(q.len())) else { return Ok(None) };
            if n > room || q.len() > 1 << 20 {
                return Ok(None);
            }
            let width = match &x.rule {
                None | Some(Rule::Step) => 1,
                Some(Rule::Line) => 2,
                Some(Rule::Quintic(_)) => 6,
                Some(Rule::Free(_, reach)) => (2 + 2 * reach).min(x.len),
                _ => 4,
            };
            here += n as f64 * width as f64;
            if free_rule {
                here += 8.0 * pre as f64 * post as f64 * x.len as f64;
            }
            single *= width as f64;
            post *= q.len();
        }
        if free_rule {
            single += 200.0 * (total / r) as f64 * q.len() as f64;
        }
        // (outside these limits a window can overflow where the line doesn't, or the other way round)
        if here > 2.0 * single || (free_rule && !self.tame) {
            return Ok(None);
        }
        let mut flags: Vec<Vec<usize>> = Vec::with_capacity(q.len());
        let mut v: Vec<f64> = Vec::new();
        post = r;
        for (a, (x, q)) in self.ax.iter().zip(q).enumerate().rev() {
            poll(cancel)?;
            let (lo, hi) = (x.x[0], x.x[x.x.len() - 1]);
            let limits = x.rule.is_none() || matches!(x.rule, Some(Rule::Step));
            let mut f = vec![0; q.len()];
            let c: Vec<(f64, bool)> = q.iter().zip(&mut f).map(|(&q, f)| mark(f, place(q, lo, hi, o[a], limits), a, lo)).collect();
            flags.push(f);
            let from: &[f64] = if a + 1 == self.ax.len() { self.coefs() } else { &v };
            if let Some(Rule::Free(rule, _)) = &x.rule {
                let c: Vec<f64> = c.iter().map(|c| x.scale(c.0)).collect();
                let mut out = vec![0.0; from.len() / x.len * q.len()];
                let done = crate::interpolant::along(from, x.len, post, cancel, &mut |y, _| free(&x.scaled, y, &c, rule, true, cancel),
                    &mut |o, j, i, z| out[(o * q.len() + j) * post + i] = z);
                match done {
                    Err(Error::Overflow | Error::TooLarge) => return Ok(None),
                    r => r?,
                }
                v = out;
                if v.iter().any(|v| v.abs() > 2f64.powi(450)) {
                    return Ok(None);
                }
            } else {
                let mut st = Vec::with_capacity(q.len());
                if let Method::Step(how) = self.method {
                    let c: Vec<f64> = c.iter().map(|c| c.0).collect();
                    st.extend(on_axis(&x.x, &c, how, cancel)?.into_iter().map(|i| i.map_or(Stencil::VOID, Stencil::one)));
                } else {
                    x.stencils(&c, nu[a], &mut st);
                }
                v = pass(from, x_pre(&self.ax, x), x.len, &st, post, cancel)?;
            }
            post *= q.len();
        }
        flags.reverse();
        if free_rule {
            for v in &mut v {
                *v += 0.0;
            }
        }
        let e = self.exponent(nu);
        if e != 0 {
            for v in &mut v {
                *v = ldexp(*v, e);
            }
        }
        if flags.iter().any(|f| f.iter().any(|&f| f != 0)) {
            let mut work = 0;
            for (i, v) in v.chunks_exact_mut(r).enumerate() {
                let (mut i, mut flag) = (i, 0);
                for f in flags.iter().rev() {
                    let g = f[i % f.len()];
                    i /= f.len();
                    // (NaN wins, then the first axis)
                    if g != 0 && flag != NONE {
                        flag = g;
                    }
                }
                if flag != 0 {
                    v.fill(filler(flag, o));
                }
                work += r + flags.len();
                if work >= CHUNK {
                    work = 0;
                    poll(cancel)?;
                }
            }
        }
        Ok(Some(v))
    }
}

/// The entries of the coefficient array before axis x.
fn x_pre(ax: &[Axis], x: &Axis) -> usize {
    ax[0].stride * ax[0].len / (x.stride * x.len)
}
