//! What took time to make, as plain numbers: a triangulation, a k-d tree, gradients. For a caller that can keep arrays but no object between
//! two calls; what is made of them again gives the same results to the last bit, without the triangulation being computed again.

use crate::cubic::Gradients;
use crate::dd::Dw;
use crate::mesh::{Mesh, INF};
use crate::space::{Geo, Geometry, Space};
use crate::{data, kd, to_frame, Data, Error, Interp, Meter, Nearest, Options, Stop};

/// The triangulation of `Interp`, for points in D dimensions and cells of K = D + 1 vertices. Vertices are distinct points, in
/// lexicographic order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Kept<const K: usize> {
    /// the vertex of each data point
    pub vertex: Vec<u32>,
    /// the vertices of each cell; u32::MAX is the one at infinity
    pub cells: Vec<[u32; K]>,
    /// for each cell and vertex, 4 times the cell across the facet opposite, plus the place there of the vertex opposite
    pub across: Vec<[u32; K]>,
    /// the cells without the vertex at infinity, which come first
    pub finite: usize,
}

/// The k-d tree of `Nearest`.
#[derive(Clone, Debug, PartialEq)]
pub struct KeptTree {
    /// the vertex of each data point
    pub vertex: Vec<u32>,
    /// the vertices in the tree's order
    pub order: Vec<u32>,
    /// for each inner node, in heap order, the axis and the value where it is split
    pub axis: Vec<u8>,
    pub cut: Vec<f64>,
}

const WRONG: Error = Error::Internal("the kept numbers don't fit the points");

/// The data as `data` makes it, for points whose vertices are known. Coincident points: the values of the first.
fn again<const D: usize, const K: usize>(points: &[[f64; D]], vertex: Vec<u32>, values: &[f64], nv: usize, opt: &Options, stop: &Meter) -> Result<Data<D>, Error>
where
    Geo: Geometry<D, K>,
{
    let n = points.len();
    if n == 0 {
        return Err(Error::Empty);
    }
    if nv == 0 || n.checked_mul(nv) != Some(values.len()) {
        return Err(Error::Length);
    }
    if opt.rescale {
        return Err(Error::Option("kept numbers are of points that are scaled already"));
    }
    let count = vertex.iter().fold(0, |m, &v| m.max(v as usize + 1));
    if vertex.len() != n || count > n {
        return Err(WRONG);
    }
    let mut first = vec![u32::MAX; count];
    for (i, &v) in vertex.iter().enumerate().rev() {
        stop.spend(1)?;
        first[v as usize] = i as u32;
    }
    let (mut o, mut val, mut top) = (Vec::with_capacity(count), Vec::with_capacity(count * nv), vec![0.0f64; nv]);
    for &i in &first {
        stop.spend(1 + nv)?;
        let i = i as usize;
        let p = to_frame(&None, points.get(i).ok_or(WRONG)?).map(|x| x + 0.0);
        if p.iter().any(|x| !x.is_finite()) {
            return Err(Error::NonFinite(i));
        }
        o.push(p);
        let row = &values[i * nv..(i + 1) * nv];
        val.extend_from_slice(row);
        for (t, x) in top.iter_mut().zip(row) {
            *t = if x.is_finite() { t.max(x.abs()) } else { *t };
        }
    }
    stop.ask()?;
    Ok(Data { space: Space::new::<K>(o), vertex, first, nv, val, top, frame: None, max: opt.max_results })
}

impl<const D: usize, const K: usize> Interp<D, K>
where
    Geo: Geometry<D, K>,
{
    fn made(points: &[[f64; D]], opt: &Options, stop: &Meter) -> Result<Kept<K>, Error> {
        let Data { space, vertex, .. } = data::<D, K>(points, &vec![0.0; points.len()], 1, opt, stop)?;
        let Mesh { v, nbr, finite, .. } = Mesh::<D, K>::new(space, opt.max_cells, opt.at_once, stop)?;
        Ok(Kept { vertex, cells: v, across: nbr, finite })
    }

    fn again(kept: Kept<K>, points: &[[f64; D]], values: &[f64], nv: usize, opt: &Options, stop: &Meter) -> Result<Self, Error> {
        let Kept { vertex, cells, across, finite } = kept;
        let d = again::<D, K>(points, vertex, values, nv, opt, stop)?;
        let (n, count) = (d.first.len(), cells.len());
        if across.len() != count || finite == 0 || finite > count {
            return Err(WRONG);
        }
        for (c, (v, p)) in cells.iter().zip(&across).enumerate() {
            stop.spend(1)?;
            let ok = |&v: &u32| (v as usize) < n || v == INF && c >= finite;
            if !(v.iter().all(ok) && p.iter().all(|&p| ((p >> 2) as usize) < count && ((p & 3) as usize) < K)) {
                return Err(WRONG);
            }
        }
        let m = Mesh { space: d.space.clone(), v: cells, nbr: across, finite };
        Self::on(d, m, stop)
    }
}

macro_rules! kept {
    ($d:literal, $k:literal) => {
        impl Interp<$d, $k> {
            /// The triangulation alone, without values. `Options::rescale` isn't kept: scale the points yourself.
            pub fn triangulate(points: &[[f64; $d]], opt: &Options, stop: Stop) -> Result<Kept<$k>, Error> {
                Self::made(points, opt, &Meter::new(stop))
            }

            /// `new` for points whose triangulation is known; of coincident points the values of the first are used. Numbers that don't belong
            /// to these points give an error or, if they could be those of others, wrong results.
            pub fn from_kept(kept: Kept<$k>, points: &[[f64; $d]], values: &[f64], nv: usize, opt: &Options, stop: Stop) -> Result<Self, Error> {
                Self::again(kept, points, values, nv, opt, &Meter::new(stop))
            }
        }

        impl Nearest<$d> {
            /// The tree alone. `Options::rescale` isn't kept: scale the points yourself.
            pub fn tree(points: &[[f64; $d]], opt: &Options, stop: Stop) -> Result<KeptTree, Error> {
                let stop = &Meter::new(stop);
                let d = data::<$d, $k>(points, &vec![0.0; points.len()], 1, opt, stop)?;
                let (order, axis, cut) = kd::Tree::new(&d.space, stop)?.parts();
                Ok(KeptTree { vertex: d.vertex, order, axis, cut })
            }

            /// `new` for points whose tree is known; as `Interp2::from_kept`.
            pub fn from_kept(kept: KeptTree, points: &[[f64; $d]], values: &[f64], nv: usize, opt: &Options, stop: Stop) -> Result<Self, Error> {
                let stop = &Meter::new(stop);
                let KeptTree { vertex, order, axis, cut } = kept;
                let d = again::<$d, $k>(points, vertex, values, nv, opt, stop)?;
                let t = kd::Tree::again(&d.space, order, &axis, &cut).ok_or(WRONG)?;
                Ok(Nearest { d, t })
            }
        }
    };
}
kept!(2, 3);
kept!(3, 4);

impl Gradients {
    /// The gradients as they are kept: for each distinct point and column four numbers. (`Interp2::gradient_values` rounds them.)
    pub fn parts(&self) -> Vec<f64> {
        self.g.iter().flat_map(|g| [g[0].hi, g[0].lo, g[1].hi, g[1].lo]).collect()
    }

    /// Those that `parts` gave, for the same points and values.
    pub fn from_parts(parts: &[f64]) -> Gradients {
        let g = parts.as_chunks().0.iter().map(|&[a, b, c, d]| [Dw { hi: a, lo: b }, Dw { hi: c, lo: d }]).collect();
        Gradients { g, sweeps: 0, converged: true }
    }
}
